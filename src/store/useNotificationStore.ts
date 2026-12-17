import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { getAccountIdentities } from '../lib/accountIdentity';
import { useAuthStore } from './useAuthStore';
import { createAdminExpansionService } from '../lib/adminExpansionService';
import { notificationPresentation } from '../lib/notificationPresentation';
import { bounded } from './saveQueue';

export type NotificationType = 'friend_request' | 'bill_shared' | 'support_reply' | 'system_announcement' | 'transfer_reported';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  description: string;
  createdAt: string;
  isRead: boolean;
  acknowledgedAt?: string | null;
  serverIds?: string[];
  data?: {
    source?: unknown;
    fallback_locale?: unknown;
    source_locale?: unknown;
    display_type?: unknown;
    recipient_scope?: unknown;
    requires_acknowledgment?: unknown;
    requestId?: string;
    senderName?: string;
    billTitle?: string;
    billId?: string;
    shareId?: string;
    messageId?: string;
    i18n?: Partial<Record<'vi' | 'en' | 'ru' | 'zh', { title?: string; description?: string }>>;
  };
}

const notificationTypes: NotificationType[] = [
  'friend_request',
  'bill_shared',
  'support_reply',
  'system_announcement',
  'transfer_reported',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function notificationData(value: unknown): AppNotification['data'] | undefined {
  if (!isRecord(value)) return undefined;
  const data: NonNullable<AppNotification['data']> = {
    source: value.source,
    fallback_locale: value.fallback_locale,
    source_locale: value.source_locale,
    display_type: value.display_type,
    recipient_scope: value.recipient_scope,
    requires_acknowledgment: value.requires_acknowledgment,
    requestId: typeof value.requestId === 'string' ? value.requestId : undefined,
    senderName: typeof value.senderName === 'string' ? value.senderName : undefined,
    billTitle: typeof value.billTitle === 'string' ? value.billTitle : undefined,
    billId: typeof value.billId === 'string' ? value.billId : undefined,
    shareId: typeof value.shareId === 'string' ? value.shareId : undefined,
    messageId: typeof value.messageId === 'string' ? value.messageId : undefined,
  };
  if (isRecord(value.i18n)) {
    const translations: NonNullable<typeof data.i18n> = {};
    for (const locale of ['vi', 'en', 'ru', 'zh'] as const) {
      const translation = value.i18n[locale];
      if (!isRecord(translation)) continue;
      translations[locale] = {
        title: typeof translation.title === 'string' ? translation.title : undefined,
        description: typeof translation.description === 'string' ? translation.description : undefined,
      };
    }
    data.i18n = translations;
  }
  return data;
}

function systemNotification(row: unknown, readIds: Set<string>): AppNotification | null {
  if (!isRecord(row) || typeof row.id !== 'string' || !row.id ||
      typeof row.type !== 'string' || !notificationTypes.includes(row.type as NotificationType)) return null;

  return {
    id: row.id,
    type: row.type as NotificationType,
    title: typeof row.title === 'string' && row.title ? row.title : row.type,
    description: typeof row.description === 'string' ? row.description : '',
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    acknowledgedAt: typeof row.acknowledged_at === 'string' && Number.isFinite(Date.parse(row.acknowledged_at)) ? row.acknowledged_at : null,
    isRead: row.is_read === true || readIds.has(row.id),
    data: notificationData(row.data),
  };
}

// Preserve stable synthetic IDs across full and realtime-only refreshes.
// A persisted share/reply for the same event must not produce a second badge.
function mergeNotifications(system: AppNotification[], derived: AppNotification[]): AppNotification[] {
  const byId = new Map(derived.map(row => [row.id, row]));
  const unmatched: AppNotification[] = [];
  for (const row of system) {
    const reference = row.type === 'bill_shared' ? row.data?.shareId
      : row.type === 'support_reply' ? row.data?.messageId : undefined;
    const key = typeof reference === 'string' && reference ? `${row.type}:${reference}` : '';
    const existing = byId.get(key);
    if (existing) {
      byId.set(key, {
        ...existing,
        isRead: existing.isRead || row.isRead,
        serverIds: [...(existing.serverIds ?? []), row.id],
      });
    } else {
      unmatched.push(row);
    }
  }
  return [...unmatched, ...byId.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

interface NotificationState {
  notifications: AppNotification[];
  ownerId: string | null;
  acknowledgeNotification: (id: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  fetchNotifications: (force?: boolean) => Promise<void>;
  scheduleNotificationRefresh: () => void;
  cancelNotificationRefresh: (subscriptionUserId?: string) => void;
  markAsRead: (notificationId: string) => void;
  markAllAsRead: () => void;
}

const readKey = (userId: string) => `fairshare_read_notifications_${userId}`;

function getReadIds(userId: string): Set<string> {
  try {
    const value = JSON.parse(localStorage.getItem(readKey(userId)) || '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveReadIds(userId: string, ids: Set<string>) {
  try {
    localStorage.setItem(readKey(userId), JSON.stringify([...ids]));
  } catch {
    // localStorage may be unavailable in private browsing.
  }
}

// Biến kiểm soát ngoài store để chặn bão request khi đổi tab
let lastFetchTimestamp = 0;
let lastFetchedUserId: string | null = null;
let hasFullNotificationFetch = false;
let isFetchingInProgress = false;
let pendingSystemRefresh = false;
let pendingSystemRefreshUserId: string | null = null;
let notificationRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let notificationRefreshTimerUserId: string | null = null;
let activeFetchUserId: string | null = null;
let activeFetchGeneration: number | null = null;
let fetchGeneration = 0;
const MIN_FETCH_COOLDOWN_MS = 60 * 1000; // Tối đa 1 lần mỗi 60 giây
const NOTIFICATION_BURST_WINDOW_MS = 300;

function clearScheduledNotificationRefresh(userId?: string) {
  if (notificationRefreshTimer !== null &&
      (!userId || notificationRefreshTimerUserId === userId)) {
    clearTimeout(notificationRefreshTimer);
    notificationRefreshTimer = null;
    notificationRefreshTimerUserId = null;
  }
  if (!userId || pendingSystemRefreshUserId === userId) {
    pendingSystemRefresh = false;
    pendingSystemRefreshUserId = null;
  }
}

// PostgREST updates execute when their thenable is consumed. Keep local read
// status usable offline and send one bounded update for the visible server rows.
async function persistRead(userId: string, ids: string[]) {
  if (!supabase || !ids.length) return;
  try {
    const { error } = await bounded(supabase.from('notifications')
      .update({ is_read: true }).eq('user_id', userId).in('id', ids));
    if (error) console.warn('Notification read sync unavailable');
  } catch {
    console.warn('Notification read sync unavailable');
  }
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  ownerId: null,
  isLoading: false,
  error: null,

  fetchNotifications: async (force = false) => {
    const now = Date.now();
    const user = useAuthStore.getState().user;
    if (!user || !supabase) {
      clearScheduledNotificationRefresh();
      fetchGeneration += 1;
      lastFetchedUserId = null;
      hasFullNotificationFetch = false;
      set({ notifications: [], ownerId: null, isLoading: false, error: null });
      return;
    }
    if (isFetchingInProgress) {
      if (force) {
        pendingSystemRefresh = true;
        pendingSystemRefreshUserId = user.id;
      }
      return;
    }
    if (force) {
      if (notificationRefreshTimer !== null) {
        clearTimeout(notificationRefreshTimer);
        notificationRefreshTimer = null;
        notificationRefreshTimerUserId = null;
      }
      pendingSystemRefresh = false;
      pendingSystemRefreshUserId = null;
    }
    if (!force && lastFetchedUserId === user.id && hasFullNotificationFetch &&
        now - lastFetchTimestamp < MIN_FETCH_COOLDOWN_MS) return;

    if (lastFetchedUserId !== user.id) {
      clearScheduledNotificationRefresh();
      hasFullNotificationFetch = false;
      lastFetchTimestamp = 0;
      set({ notifications: [], ownerId: user.id, error: null });
    }
    lastFetchedUserId = user.id;
    const generation = ++fetchGeneration;
    const valid = () => generation === fetchGeneration && useAuthStore.getState().user?.id === user.id;
    activeFetchUserId = user.id;
    activeFetchGeneration = generation;
    isFetchingInProgress = true;
    lastFetchTimestamp = now;
    set({ isLoading: true, error: null });

    try {
      // Forced refreshes originate from the bell and notification events.
      // Only the notifications table needs refreshing; leave friends,
      // shared bills and support replies cached from the normal fetch.
      if (force && lastFetchedUserId === user.id && hasFullNotificationFetch) {
        const { data: systemRows, error } = await bounded(supabase
          .from('notifications')
          .select('id, type, title, description, data, is_read, acknowledged_at, created_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(30));
        if (error) throw error;
        if (!valid()) return;
        const readIds = getReadIds(user.id);
        const systemNotifications = (systemRows || []).flatMap(row => {
          const notification = systemNotification(row, readIds);
          return notification ? [notification] : [];
        });
        const others = get().notifications.filter(item => item.id.includes(':'))
          .map(item => ({ ...item, serverIds: undefined }));
        set({
          notifications: mergeNotifications(systemNotifications, others),
          isLoading: false,
          error: null,
        });
        return;
      }

      // 1. Lời mời kết bạn
      let friendshipQuery = supabase
        .from('friendships')
        .select('id, user_id, friend_id, friend_email, status, created_at')
        .eq('status', 'pending');
      friendshipQuery = user.email
        ? friendshipQuery.or(`friend_id.eq.${user.id},friend_email.ilike.${user.email}`)
        : friendshipQuery.eq('friend_id', user.id);
      const { data: friendshipRows, error: friendshipError } = await bounded(friendshipQuery.order('created_at', { ascending: false }));
      if (friendshipError) throw friendshipError;

      if (!valid()) return;

      // 2. Authorized share metadata; no raw bills join.
      const { data: shareRefs, error: billError } = await bounded(supabase.rpc('fairshare_list_received_share_refs'));
      if (billError) throw billError;
      if (!valid()) return;
      if (!Array.isArray(shareRefs)) throw new Error('Invalid received share references');
      const billRows = shareRefs as Array<{ id: string; bill_id: string; sender_id: string; created_at: string; bill: { id: string; title: string } }>;

      // 3. Phản hồi hỗ trợ từ Admin
      const { data: supportRows, error: supportError } = await bounded(supabase
        .from('support_messages')
        .select('id, admin_reply, replied_at, created_at')
        .eq('user_id', user.id)
        .not('admin_reply', 'is', null)
        .order('replied_at', { ascending: false })
        .limit(10));
      if (supportError) throw supportError;
      if (!valid()) return;

      // 4. Thông báo hệ thống
      const { data: systemRows, error: systemError } = await bounded(supabase
        .from('notifications')
        .select('id, type, title, description, data, is_read, acknowledged_at, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30));
      if (systemError) throw systemError;
      if (!valid()) return;

      // Sender names are optional enrichment, never the source of notification access.
      // Resolve both sets together; a failed lookup must not discard primary rows.
      const senderIds = [...new Set([
        ...(friendshipRows || []).map(row => row.user_id),
        ...(billRows || []).map(row => row.sender_id),
      ].filter((id): id is string => typeof id === 'string' && id.length > 0)
        .map(id => id.toLowerCase()))];
      const senderNames = new Map<string, string | null>();
      let identityLookupFailed = false;
      if (senderIds.length > 0) {
        try {
          const identities = await getAccountIdentities(senderIds);
          if (!valid()) return;
          for (const identity of identities) senderNames.set(identity.id, identity.display_name);
        } catch {
          if (!valid()) return;
          // Retry enrichment on the next full or forced refresh, not in a tight loop.
          identityLookupFailed = true;
        }
      }
      if (!valid()) return;
      const readIds = getReadIds(user.id);

      const friendNotifications: AppNotification[] = (friendshipRows || []).map((row) => {
        const sender = senderNames.get(String(row.user_id).toLowerCase());
        return {
          id: `friend_request:${row.id}`,
          type: 'friend_request',
          title: 'Lời mời kết bạn mới',
          description: `${sender || 'Bạn mới'} muốn kết bạn với bạn`,
          createdAt: row.created_at || new Date().toISOString(),
          isRead: readIds.has(`friend_request:${row.id}`),
          data: { requestId: row.id, senderName: sender ?? undefined },
        };
      });

      const billNotifications: AppNotification[] = (billRows || []).flatMap((row) => {
        const bill = Array.isArray(row.bill) ? row.bill[0] : row.bill;
        if (!bill) return [];
        const sender = senderNames.get(String(row.sender_id).toLowerCase());
        const notificationId = `bill_shared:${row.id}`;
        return [{
          id: notificationId,
          type: 'bill_shared' as const,
          title: 'Hóa đơn được chia sẻ',
          description: `${sender || 'Bạn bè'} đã chia sẻ “${bill.title || 'Hóa đơn'}” với bạn`,
          createdAt: row.created_at || new Date().toISOString(),
          isRead: readIds.has(notificationId),
          data: { billId: bill.id || row.bill_id, senderName: sender ?? undefined, billTitle: bill.title },
        }];
      });

      const supportNotifications: AppNotification[] = (supportRows || []).map((row) => {
        const notificationId = `support_reply:${row.id}`;
        return {
          id: notificationId,
          type: 'support_reply',
          title: 'Phản hồi từ Quản trị viên',
          description: row.admin_reply ?? '',
          createdAt: row.replied_at || row.created_at || new Date().toISOString(),
          isRead: readIds.has(notificationId),
          data: { messageId: row.id },
        };
      });

      const systemNotifications = (systemRows || []).flatMap(row => {
        const notification = systemNotification(row, readIds);
        return notification ? [notification] : [];
      });

      if (!valid()) return;
      hasFullNotificationFetch = !identityLookupFailed;
      set({
        notifications: mergeNotifications(systemNotifications, [...friendNotifications, ...billNotifications, ...supportNotifications]),
        isLoading: false,
        error: null,
      });
    } catch (error) {
      console.error('Không thể tải thông báo:', error);
      if (valid()) set({ isLoading: false, error: error instanceof Error ? error.message : 'Unable to load notifications. Try again.' });
    } finally {
      const ownsFetchLifecycle = activeFetchUserId === user.id && activeFetchGeneration === generation;
      if (ownsFetchLifecycle) {
        if (generation === fetchGeneration && !valid()) set({ isLoading: false });
        isFetchingInProgress = false;
        activeFetchUserId = null;
        activeFetchGeneration = null;
        const currentUserId = useAuthStore.getState().user?.id;
        const shouldRefresh = pendingSystemRefresh && pendingSystemRefreshUserId === currentUserId;
        pendingSystemRefresh = false;
        pendingSystemRefreshUserId = null;
        if (currentUserId && currentUserId !== user.id) {
          clearScheduledNotificationRefresh(user.id);
          void get().fetchNotifications();
        } else if (shouldRefresh && currentUserId === user.id) {
          void get().fetchNotifications(true);
        }
      }
    }
  },

  scheduleNotificationRefresh: () => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId || !supabase) return;
    if (isFetchingInProgress) {
      pendingSystemRefresh = true;
      pendingSystemRefreshUserId = userId;
      return;
    }
    if (notificationRefreshTimer !== null) return;
    pendingSystemRefreshUserId = userId;
    notificationRefreshTimerUserId = userId;
    notificationRefreshTimer = setTimeout(() => {
      notificationRefreshTimer = null;
      notificationRefreshTimerUserId = null;
      if (useAuthStore.getState().user?.id !== pendingSystemRefreshUserId) {
        pendingSystemRefresh = false;
        pendingSystemRefreshUserId = null;
        return;
      }
      pendingSystemRefresh = false;
      pendingSystemRefreshUserId = null;
      void get().fetchNotifications(true);
    }, NOTIFICATION_BURST_WINDOW_MS);
  },

  cancelNotificationRefresh: (subscriptionUserId) => {
    const ownsActiveFetch = !subscriptionUserId || activeFetchUserId === subscriptionUserId;
    const ownsScheduledRefresh = !subscriptionUserId ||
      pendingSystemRefreshUserId === subscriptionUserId ||
      notificationRefreshTimerUserId === subscriptionUserId;
    if (!ownsActiveFetch && !ownsScheduledRefresh) return;
    if (ownsActiveFetch) {
      fetchGeneration += 1;
      isFetchingInProgress = false;
      activeFetchUserId = null;
      activeFetchGeneration = null;
      set({ isLoading: false });
    }
    clearScheduledNotificationRefresh(subscriptionUserId);
    if (ownsActiveFetch || ownsScheduledRefresh) {
      lastFetchedUserId = null;
      hasFullNotificationFetch = false;
      lastFetchTimestamp = 0;
    }
  },

  acknowledgeNotification: async (id) => {
    const auth = useAuthStore.getState();
    const userId = auth.user?.id;
    const session = auth.session;
    const generation = fetchGeneration;
    const row = get().notifications.find(n => n.id === id);
    if (!supabase || !userId || get().ownerId !== userId || !row || !notificationPresentation(row, 'en').requiresAcknowledgment) throw new Error('INVALID_NOTIFICATION');
    if (row.acknowledgedAt) return;
    const current = () => useAuthStore.getState().user?.id === userId && useAuthStore.getState().session === session && get().ownerId === userId;
    const acknowledgedAt = await createAdminExpansionService(supabase, current).acknowledge(id);
    if (!current() || generation !== fetchGeneration) {
      if (current()) get().scheduleNotificationRefresh();
      return;
    }
    set({ notifications: get().notifications.map(n => n.id === id ? { ...n, acknowledgedAt } : n) });
  },

  markAsRead: (notificationId) => {
    const user = useAuthStore.getState().user;
    if (!user || get().ownerId !== user.id) return;
    const ids = getReadIds(user.id);
    const notification = get().notifications.find(row => row.id === notificationId);
    if (!notification) return;
    const serverIds = notification.serverIds ?? (notificationId.includes(':') ? [] : [notificationId]);
    ids.add(notificationId);
    serverIds.forEach(id => ids.add(id));
    saveReadIds(user.id, ids);
    void persistRead(user.id, serverIds);
    set({
      notifications: get().notifications.map((notification) =>
        notification.id === notificationId ? { ...notification, isRead: true } : notification
      ),
    });
  },

  markAllAsRead: () => {
    const user = useAuthStore.getState().user;
    if (!user || get().ownerId !== user.id) return;
    const ids = getReadIds(user.id);
    const serverIds = new Set<string>();
    for (const notification of get().notifications) {
      ids.add(notification.id);
      for (const id of notification.serverIds ?? (notification.id.includes(':') ? [] : [notification.id])) {
        ids.add(id);
        if (!notification.isRead) serverIds.add(id);
      }
    }
    void persistRead(user.id, [...serverIds]);
    saveReadIds(user.id, ids);
    set({
      notifications: get().notifications.map((notification) => ({ ...notification, isRead: true })),
    });
  },
}));

export const getUnreadNotificationCount = (notifications: AppNotification[]) =>
  notifications.reduce((count, notification) => count + (notification.isRead ? 0 : 1), 0);
