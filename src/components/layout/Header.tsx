import { NotificationExperience } from '../notifications/NotificationExperience';
import { notificationPresentation } from '../../lib/notificationPresentation';
import type { AppNotification, NotificationType } from '../../store/useNotificationStore';
import { useShallow } from 'zustand/react/shallow';
import { PipEmptyArtwork } from '../mascot/PipEmptyArtwork';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { 
  Moon, 
  Sun, 
  User, 
  Bell, 
  UserRound, 
  FileText, 
  Inbox, 
  MessageSquareText,
  DollarSign,
  Megaphone,
  ArrowLeft,
  ChevronRight,
  Share2,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { AuthModal } from '../auth/AuthModal';
import { LanguageSelector } from './LanguageSelector';
import { useLocale, t } from '../../hooks/useLocale';
import { useNotificationStore, getUnreadNotificationCount } from '../../store/useNotificationStore';
import { formatCurrency } from '../../utils/formatters';
import { supabase } from '../../lib/supabase';
import { Avatar } from '../ui/Avatar';
import { SINGLE_BILL_COPY } from '../singleBill/singleBillCopy';
import { FairShareBrandMark } from '../ui/FairShareBrandMark';
import './HeaderBrand.css';

export type ActivePage = 'home' | 'workspace' | 'history' | 'groups' | 'analytics' | 'profile';

interface HeaderProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  neoSingleBill?: boolean;
  onShare?: () => void;
  onNewBill?: () => void;
}

interface PaymentNotification {
  id: string;
  billId: string;
  billTitle: string;
  fromName: string;
  amount: number;
  currency: string;
}

const notificationActions: Record<'vi' | 'en' | 'ru' | 'zh', Record<NotificationType, string>> = {
  vi: { bill_shared: 'Xem hóa đơn', friend_request: 'Xem lời mời kết bạn', support_reply: 'Xem phản hồi', system_announcement: 'Đọc thông báo', transfer_reported: 'Xem hóa đơn' },
  en: { bill_shared: 'View bill', friend_request: 'Review friend request', support_reply: 'View reply', system_announcement: 'Read announcement', transfer_reported: 'View bill' },
  ru: { bill_shared: 'Открыть счёт', friend_request: 'Посмотреть запрос в друзья', support_reply: 'Посмотреть ответ', system_announcement: 'Читать объявление', transfer_reported: 'Открыть счёт' },
  zh: { bill_shared: '查看账单', friend_request: '查看好友请求', support_reply: '查看回复', system_announcement: '阅读公告', transfer_reported: '查看账单' },
};

const notificationDates = {
  vi: { today: 'Hôm nay', previous: 'Trước đó' },
  en: { today: 'Today', previous: 'Previously' },
  ru: { today: 'Сегодня', previous: 'Ранее' },
  zh: { today: '今天', previous: '较早' },
} as const;

function normalizeString(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function Header({ activePage, onNavigate, neoSingleBill = false, onShare, onNewBill }: HeaderProps) {
  const [notificationDetail, setNotificationDetail] = useState<{ userId: string; id: string } | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const notificationBell = useRef<HTMLButtonElement>(null);
  const notificationPanel = useRef<HTMLDivElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);

  const { user } = useAuthStore();
  const { profile } = useProfileStore();
  const { theme, toggleTheme, currentBill, history, loadBillFromHistory } = useBillStore(useShallow(state => ({
    theme: state.theme,
    toggleTheme: state.toggleTheme,
    currentBill: state.currentBill,
    history: state.history,
    loadBillFromHistory: state.loadBillFromHistory,
  })));
  const { locale } = useLocale();

  const getLocalizedNotificationText = (notification: {
    type?: string;
    title: string;
    description: string;
    data?: {
      i18n?: Partial<Record<'vi' | 'en' | 'ru' | 'zh', { title?: string; description?: string }>>;
    };
  }) => {
    if (notification.type === 'system_announcement' || notification.type === 'support_reply') return notificationPresentation(notification as AppNotification, locale);
    const translation = notification.data?.i18n?.[locale];
    const transferReportedTitles = {
      vi: 'Báo chuyển tiền',
      ru: 'Уведомление о переводе',
      en: 'Transfer Reported',
      zh: '转账通知',
    } as const;
    const billSharedTitles = {
      vi: 'Chia sẻ hóa đơn',
      ru: 'Доступ к счёту',
      en: 'Bill Shared',
      zh: '账单分享',
    } as const;
    const friendRequestTitles = {
      vi: 'Lời mời kết bạn', en: 'Friend request', ru: 'Запрос в друзья', zh: '好友请求',
    } as const;
    const notifType = notification.type || '';
    const isBillShared =
      notifType === 'bill_shared' || notification.title === 'billSharedTitle';
    const isTransferReported =
      notifType === 'transfer_reported' || notification.title === 'transfer_reported';

    return {
      title:
        isBillShared
          ? billSharedTitles[locale]
          : translation?.title ||
            (isTransferReported
              ? transferReportedTitles[locale]
              : notifType === 'friend_request' ? friendRequestTitles[locale]
                : (notification.title && notification.title !== notifType
                  ? notification.title
                  : t('notifications', locale))),
      description: translation?.description || notification.description,
    };
  };

  const notificationRows = useNotificationStore((state) => state.notifications);
  const notificationOwner = useNotificationStore((state) => state.ownerId);
  const notifications = notificationOwner === user?.id ? notificationRows : [];
  const today = new Date();
  const todayKey = today.toDateString();
  const dateLabels = notificationDates[locale];
  const todayLabel = `${dateLabels.today} · ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(today)}`;
  const isToday = (notification: AppNotification) => new Date(notification.createdAt).toDateString() === todayKey;
  useEffect(() => { setNotificationDetail(null); setIsNotificationsOpen(false); }, [user?.id]);
  const fetchNotifications = useNotificationStore((state) => state.fetchNotifications);
  const scheduleNotificationRefresh = useNotificationStore((state) => state.scheduleNotificationRefresh);
  const cancelNotificationRefresh = useNotificationStore((state) => state.cancelNotificationRefresh);
  const markAsRead = useNotificationStore((state) => state.markAsRead);
  const markAllAsRead = useNotificationStore((state) => state.markAllAsRead);

  // 1. Quét tất cả các hóa đơn trong lịch sử & hóa đơn hiện tại để lọc yêu cầu thanh toán cần xác nhận
  // Bỏ chặn isSharedBill để chuông thông báo quét được cả các bill được chia sẻ
  // 1. Quét thông báo thanh toán - CHỈ HIỂN THỊ DUY NHẤT CHO NGƯỜI NHẬN TIỀN (RECEIVER)
  const pendingPaymentNotifications: PaymentNotification[] = useMemo(() => {
    const allBillsMap = new Map();
    if (Array.isArray(history)) {
      history.forEach((b) => {
        if (b?.id) allBillsMap.set(b.id, b);
      });
    }
    if (currentBill?.id) {
      allBillsMap.set(currentBill.id, currentBill);
    }

    const list: PaymentNotification[] = [];
    const myId = user?.id || profile?.id;
    const myEmail = user?.email?.toLowerCase().trim();
    const myNameNorm = normalizeString(profile?.display_name || user?.user_metadata?.display_name || '');

    allBillsMap.forEach((bill) => {
      const confirmations = bill.transfer_confirmations;
      if (!confirmations || typeof confirmations !== 'object') return;

      const members = Array.isArray(bill.members) ? bill.members : [];

      Object.entries(confirmations).forEach(([key, conf]: [string, any]) => {
        // Có người đã báo gửi tiền nhưng chưa được người nhận xác nhận
        if (conf?.payerConfirmed && !conf?.receiverConfirmed) {
          const [fromTo, amtStr] = key.split(':');
          const [fromId, toId] = (fromTo || '').split('>');

          const fromMember = members.find((m: any) => m.id === fromId);
          const toMember = members.find((m: any) => m.id === toId);

          const fromMemberNameNorm = normalizeString(fromMember?.name || '');
          const toMemberNameNorm = normalizeString(toMember?.name || '');

          // ĐIỀU KIỆN 1: Nếu người xem chính là NGƯỜI TRẢ TIỀN (Payer) -> LOẠI BỎ NGAY LẬP TỨC
          const isMePayer =
            fromId === myId ||
            (myNameNorm && fromMemberNameNorm === myNameNorm) ||
            (fromMember && myEmail && (fromMember as any).email?.toLowerCase().trim() === myEmail);

          if (isMePayer) return;

          // ĐIỀU KIỆN 2: Người xem phải đúng là NGƯỜI NHẬN TIỀN (Receiver)
          const isMeReceiver =
            toId === myId ||
            (myNameNorm && toMemberNameNorm === myNameNorm) ||
            (toMember && myEmail && (toMember as any).email?.toLowerCase().trim() === myEmail);

          if (isMeReceiver) {
            list.push({
              id: `${bill.id}_${key}`,
              billId: bill.id,
              billTitle: bill.title || t('untitledBill', locale) || 'Hóa đơn',
              fromName: fromMember?.name || t('aFriend', locale) || 'Thành viên',
              amount: Number(amtStr) || 0,
              currency: bill.currency || 'VND',
            });
          }
        }
      });
    });

    return list;
  }, [history, currentBill, user?.id, user?.email, profile?.id, profile?.display_name, user?.user_metadata?.display_name, locale]);

  const systemUnreadCount = getUnreadNotificationCount(notifications);
  const unreadCount = systemUnreadCount + pendingPaymentNotifications.length;

  useEffect(() => {
    void fetchNotifications();
  }, [user?.id, fetchNotifications]);

  // Lắng nghe Realtime INSERT vào bảng notifications của Supabase để chuông tự động nhảy tức thì
  useEffect(() => {
    if (!user?.id || !supabase) return;

    const subscribedUserId = user.id;
    const channelName = `realtime_user_notifs_${subscribedUserId}_${Math.random().toString(36).substring(2, 6)}`;
    let isSubscriptionActive = true;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${subscribedUserId}`,
        },
        () => {
          if (!isSubscriptionActive || useAuthStore.getState().user?.id !== subscribedUserId) return;
          // Coalesce INSERT bursts in the store while retaining a trailing refresh.
          scheduleNotificationRefresh();
        }
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${subscribedUserId}` }, () => {
        if (isSubscriptionActive && useAuthStore.getState().user?.id === subscribedUserId) scheduleNotificationRefresh();
      })
      .subscribe();

    return () => {
      isSubscriptionActive = false;
      cancelNotificationRefresh(user.id);
      if (supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [user?.id, scheduleNotificationRefresh, cancelNotificationRefresh]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  useEffect(() => {
    if (isNotificationsOpen) notificationPanel.current?.focus();
  }, [isNotificationsOpen]);

  const relativeFormatter = useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' }), [locale]);
  if (!currentBill) return null;

  const relativeTime = (date: string) => {
    const timestamp = Date.parse(date);
    if (!Number.isFinite(timestamp)) return null;
    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 60) return relativeFormatter.format(-seconds, 'second');
    if (seconds < 3600) return relativeFormatter.format(-Math.floor(seconds / 60), 'minute');
    if (seconds < 86400) return relativeFormatter.format(-Math.floor(seconds / 3600), 'hour');
    return relativeFormatter.format(-Math.floor(seconds / 86400), 'day');
  };

  const isDark = theme === 'dark';
  const groupBillsHeaderCopy = {
    vi: { title: 'Hóa đơn nhóm', description: 'Theo dõi nhiều khoản chi trong một dòng thời gian chung.' },
    en: { title: 'Group bills', description: 'Track multiple expenses in one shared timeline.' },
    ru: { title: 'Групповые счета', description: 'Отслеживайте несколько расходов в общей временной шкале.' },
    zh: { title: '群组账单', description: '在共享时间线上记录多笔支出。' },
  } as const;
  const isTimelineBill = currentBill.mode === 'TIMELINE';
  const copy = {
    vi: { 
      sharedActivity: 'Hoạt động chia sẻ',
      sharedActivityDetail: 'Hóa đơn được chia sẻ, lời mời kết bạn, phản hồi hỗ trợ và thông báo.',
      workspace: 'Workspace', 
      history: 'Lịch sử', 
      groups: 'Bạn bè', 
      analytics: 'Báo cáo',
      profile: 'Cài đặt hồ sơ & Thanh toán', 
      signOut: 'Đăng xuất', 
      account: 'Tài khoản', 
      adminReplyNotification: 'Phản hồi từ Quản trị viên',
      reportedPaidTitle: 'Xác nhận chuyển khoản',
      reportedPaidDesc: 'đã báo chuyển tiền cho hóa đơn',
      tapToOpenBill: '👉 Nhấn để mở hóa đơn và xác nhận',
    },
    en: { 
      sharedActivity: 'Your shared activity',
      sharedActivityDetail: 'Shared bills, friend requests, support replies and announcements.',
      workspace: 'Workspace', 
      history: 'History', 
      groups: 'Groups', 
      analytics: 'Analytics',
      profile: 'Profile & Payment Settings', 
      signOut: 'Sign Out', 
      account: 'Account', 
      adminReplyNotification: 'Admin Response',
      reportedPaidTitle: 'Payment Confirmation',
      reportedPaidDesc: 'reported payment for bill',
      tapToOpenBill: '👉 Tap to open bill and confirm',
    },
    ru: { 
      sharedActivity: 'Совместная активность',
      sharedActivityDetail: 'Общие счета, запросы в друзья, ответы поддержки и объявления.',
      workspace: 'Рабочее пространство', 
      history: 'История', 
      groups: 'Группы', 
      analytics: 'Аналитика',
      profile: 'Настройки профиля и оплаты', 
      signOut: 'Выйти', 
      account: 'Аккаунт', 
      adminReplyNotification: 'Ответ администратора',
      reportedPaidTitle: 'Подтверждение оплаты',
      reportedPaidDesc: 'сообщил(а) об оплате по счёту',
      tapToOpenBill: '👉 Нажмите, чтобы открыть счёт и подтвердить',
    },
    zh: { 
      sharedActivity: '共享活动',
      sharedActivityDetail: '共享账单、好友请求、支持回复和公告。',
      workspace: '工作区', 
      history: '历史记录', 
      groups: '群组', 
      analytics: '统计分析',
      profile: '个人资料与付款设置', 
      signOut: '退出登录', 
      account: '账户', 
      adminReplyNotification: '管理员回复',
      reportedPaidTitle: '转账确认',
      reportedPaidDesc: '已标记支付账单',
      tapToOpenBill: '👉 点击查看账单并确认',
    },
  }[locale];

  const metadata = user?.user_metadata;

  const displayName =
    (profile?.id === user?.id ? profile?.display_name : undefined) ||
    (
      [
        metadata?.display_name,
        metadata?.full_name,
        metadata?.name,
      ].find(
        (value): value is string =>
          typeof value === 'string' && value.trim().length > 0,
      )?.trim()
    ) ||
    user?.email?.split('@')[0] ||
    'Người dùng';

  const avatarUrl = (profile?.id === user?.id ? profile?.avatar_url : undefined) || metadata?.avatar_url || metadata?.picture;

  const navItems = [
    { key: 'home' as const, label: t('navHome', locale) },
    { key: 'workspace' as const, label: copy.workspace },
    { key: 'history' as const, label: copy.history },
    { key: 'groups' as const, label: copy.groups },
    { key: 'analytics' as const, label: copy.analytics },
  ];

  return (
    <>
      <header className="app-header">
        <div className="app-header__inner">
          {neoSingleBill && (
            <button
              type="button"
              className="icon-btn border border-line app-header__mobile-back"
              onClick={() => onNavigate('home')}
              aria-label={t('navHome', locale)}
              title={t('navHome', locale)}
            >
              <ArrowLeft className="h-[18px] w-[18px]" />
            </button>
          )}
          <div className="app-header__brand-mobile fairshare-header-brand" aria-label="FairShare">
            <span className="fairshare-header-brand__mark" aria-hidden="true"><FairShareBrandMark size={32} decorative /></span>
            <span>FairShare</span>
          </div>
          <div className="app-header__page-heading">
            {neoSingleBill ? <>
              <h1><span className="app-header__desktop-title">{isTimelineBill ? groupBillsHeaderCopy[locale].title : SINGLE_BILL_COPY[locale].pageTitle}</span><span className="app-header__mobile-title">{isTimelineBill ? groupBillsHeaderCopy[locale].title : SINGLE_BILL_COPY[locale].mobileTitle}</span></h1>
              <p>{isTimelineBill ? groupBillsHeaderCopy[locale].description : SINGLE_BILL_COPY[locale].pageDescription}</p>
            </> : <span>{t(activePage === 'home' ? 'navHome' : activePage === 'workspace' ? 'navSplit' : activePage === 'history' ? 'navHistory' : activePage === 'groups' ? 'navGroups' : activePage === 'analytics' ? 'navReports' : 'navProfile', locale)}</span>}
          </div>

          {/* Thanh điều hướng giữa Header */}
          {/* Thanh điều hướng giữa Header: Ẩn trên Mobile (dùng MobileNav), chỉ hiện từ tablet/desktop */}
          <nav className="app-header__global-nav">
            {navItems.map((item) => {
              const isActive = activePage === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(item.key)}
                  className={`relative px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer rounded-xl flex items-center gap-1.5 ${
                    isActive
                      ? 'text-accent font-semibold bg-accent-soft'
                      : 'text-ink-2 hover:text-ink hover:bg-surface-2'
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && (
                    <span className="absolute inset-x-2 -bottom-1 h-0.5 rounded-full bg-accent" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Các nút chức năng bên phải */}
          <div className="app-header__actions">
            {neoSingleBill && (
              <button
                type="button"
                className="icon-btn border border-line app-header__mobile-share"
                onClick={onShare}
                aria-label={SINGLE_BILL_COPY[locale].mobileShare}
                title={SINGLE_BILL_COPY[locale].mobileShare}
              >
                <Share2 className="h-[16px] w-[16px]" />
                <span>{SINGLE_BILL_COPY[locale].shareExport}</span>
              </button>
            )}
            <div className="app-header__desktop-preference"><LanguageSelector /></div>
            
            <button
              type="button"
              onClick={toggleTheme}
              className="icon-btn border border-line app-header__desktop-preference"
              aria-label={isDark ? t('switchToLight', locale) : t('switchToDark', locale)}
              title={isDark ? t('switchToLight', locale) : t('switchToDark', locale)}
            >
              {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            {/* Notification Center */}
            <div ref={notificationRef} className="app-header__menu-anchor" onKeyDown={event => {
              if (event.key !== 'Escape' || !isNotificationsOpen) return;
              event.stopPropagation();
              setIsNotificationsOpen(false);
              notificationBell.current?.focus();
            }}>
              <button
                type="button"
                onClick={() => {
                  if (!isNotificationsOpen) {
                    void fetchNotifications(true);
                  }
                  setIsNotificationsOpen((open) => !open);
                }}
                className="icon-btn relative border border-line"
                aria-label={t('notifications', locale)}
                title={t('notifications', locale)}
                ref={notificationBell}
                aria-controls={isNotificationsOpen ? "fs-notification-center" : undefined}
                aria-expanded={isNotificationsOpen}
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-3 w-3">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                    <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-500 ring-2 ring-surface" />
                  </span>
                )}
              </button>

              {isNotificationsOpen && (
                <div ref={notificationPanel} id="fs-notification-center" role="region" aria-labelledby="fs-notification-center-title" tabIndex={-1} className="app-header__dropdown app-header__notifications flex flex-col p-3">
                  <div className="flex items-center justify-between border-b border-line pb-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="app-header__notifications-back"
                        aria-label={t('close', locale)}
                        onClick={() => {
                          setIsNotificationsOpen(false);
                          notificationBell.current?.focus();
                        }}
                      >
                        <ArrowLeft size={18} aria-hidden="true" />
                      </button>
                      <h2 id="fs-notification-center-title" className="text-sm font-semibold">{t('notifications', locale)}</h2>
                      {unreadCount > 0 && (
                        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-400">
                          {unreadCount}
                        </span>
                      )}
                    </div>
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={markAllAsRead}
                        className="text-[11px] text-accent hover:underline cursor-pointer"
                      >
                        {t('markAllAsRead', locale)}
                      </button>
                    )}
                  </div>
                  
                  <div className="app-header__notifications-context">
                    <Bell size={22} className="shrink-0 text-accent" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{copy.sharedActivity}</p>
                      <p className="text-xs text-ink-3">{copy.sharedActivityDetail}</p>
                    </div>
                  </div>
                  <div className="app-header__notifications-feed max-h-84 space-y-1.5 overflow-y-auto pr-1 pt-2">
                    {/* Danh sách thông báo Báo chuyển tiền cần xác nhận (Từ pendingPaymentNotifications) */}
                    {pendingPaymentNotifications.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIsNotificationsOpen(false);
                          loadBillFromHistory(item.billId);
                          onNavigate('workspace');
                        }}
                        className="flex w-full items-start gap-3 rounded-lg border border-pending-text/25 bg-pending-background p-3 text-left text-ink transition cursor-pointer hover:bg-surface-2"
                      >
                        <span className="mt-0.5 shrink-0 rounded-lg bg-pending-background p-2 text-pending-text">
                          <DollarSign className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-1">
                            <span className="block truncate text-xs font-bold text-pending-text">
                              {copy.reportedPaidTitle}
                            </span>
                            <span className="shrink-0 text-[10px] font-mono font-semibold text-pending-text">
                              {formatCurrency(item.amount, item.currency)}
                            </span>
                          </span>
                          <span className="mt-1 block text-xs leading-4 text-ink-2">
                            <b>{item.fromName}</b> {copy.reportedPaidDesc} <i className="text-emerald-300 not-italic">"{item.billTitle}"</i>.
                          </span>
                          <span className="mt-1.5 block text-[10px] text-amber-400/90 font-medium">
                            {copy.tapToOpenBill}
                          </span>
                        </span>
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-pulse" />
                      </button>
                    ))}

                    {/* Danh sách thông báo từ hệ thống Supabase */}
                    {notifications.length === 0 && pendingPaymentNotifications.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 text-center text-ink-2">
                        <PipEmptyArtwork scene="notifications" fallback={<Inbox className="h-8 w-8" />} />
                        <p className="mt-2 text-xs">{t('noNotifications', locale)}</p>
                      </div>
                    ) : (
                      notifications.map((notification, index) => {
                        const notifType = notification.type as string;

                        const localizedText = getLocalizedNotificationText(notification);
                        const currentIsToday = isToday(notification);
                        const showDateHeading = index === 0 || currentIsToday !== isToday(notifications[index - 1]);
                        return (
                          <Fragment key={notification.id}>
                            {showDateHeading && (
                              <h3 className="app-header__notification-date-heading">
                                {currentIsToday ? todayLabel : dateLabels.previous}
                              </h3>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                markAsRead(notification.id);
                                setIsNotificationsOpen(false);

                                if (user && (notifType === 'system_announcement' || notifType === 'support_reply')) {
                                  setNotificationDetail({ userId: user.id, id: notification.id });
                                  return;
                                }

                                const targetBillId = notification.data?.billId || notification.data?.shareId || (notification as any).bill_id;
                                if (targetBillId) {
                                  loadBillFromHistory(targetBillId);
                                }

                                onNavigate(notifType === 'friend_request' ? 'groups' : 'workspace');
                              }}
                              data-unread={!notification.isRead}
                              className={`app-header__notification-card flex w-full items-start gap-3 rounded-xl p-3 text-left transition cursor-pointer ${
                                notification.isRead
                                  ? 'bg-surface-2 text-ink-2 hover:bg-surface'
                                  : 'bg-accent-soft text-ink hover:bg-surface-2'
                              }`}
                            >
                              <span
                                className={`app-header__notification-icon mt-0.5 rounded-lg p-2 shrink-0 ${
                                  notifType === 'system_announcement'
                                    ? 'bg-surface-2 text-accent'
                                    : notifType === 'support_reply'
                                    ? 'bg-confirmed-background text-success'
                                    : notifType === 'friend_request'
                                    ? 'bg-reported-background text-accent'
                                    : notifType === 'transfer_reported'
                                    ? 'bg-pending-background text-pending-text'
                                    : 'bg-accent-soft text-accent'
                                }`}
                              >
                                {notifType === 'system_announcement' ? (
                                  <Megaphone className="h-4 w-4" />
                                ) : notifType === 'support_reply' ? (
                                  <MessageSquareText className="h-4 w-4" />
                                ) : notifType === 'friend_request' ? (
                                  <UserRound className="h-4 w-4" />
                                ) : notifType === 'transfer_reported' ? (
                                  <DollarSign className="h-4 w-4" />
                                ) : (
                                  <FileText className="h-4 w-4" />
                                )}
                              </span>
                              <span className="app-header__notification-content min-w-0 flex-1 [overflow-wrap:anywhere]">
                                <span className="app-header__notification-title block text-xs font-semibold">
                                  {localizedText.title || t('notifications', locale)}
                                </span>
                                <span className="app-header__notification-description mt-1 block text-xs leading-5 text-ink-2">
                                  {localizedText.description}
                                </span>
                                <span className="app-header__notification-time mt-1 block text-[10px] text-ink-3 font-mono">
                                  {relativeTime(notification.createdAt)}
                                </span>
                                {notificationActions[locale][notification.type] && (
                                  <span className="app-header__notification-action">
                                    {notificationActions[locale][notification.type]}
                                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  </span>
                                )}
                              </span>
                              {!notification.isRead && (
                                <span className="app-header__notification-dot mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
                              )}
                            </button>
                          </Fragment>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {neoSingleBill && (
              <div className="app-header__menu-anchor app-header__mobile-more">
                <button
                  type="button"
                  className="icon-btn border border-line"
                  onClick={() => setIsMobileMoreOpen((open) => !open)}
                  aria-label={t('primaryNavigation', locale)}
                  title={t('primaryNavigation', locale)}
                  aria-haspopup="menu"
                  aria-expanded={isMobileMoreOpen}
                >
                  <MoreHorizontal className="h-[18px] w-[18px]" />
                </button>
                {isMobileMoreOpen && (
                  <div role="menu" className="app-header__dropdown app-header__dropdown--mobile-more p-2">
                    {!currentBill.isSharedBill && onNewBill && (
                      <button type="button" role="menuitem" className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium hover:bg-surface-2" onClick={() => { setIsMobileMoreOpen(false); onNewBill(); }}>
                        <Plus className="h-4 w-4 text-accent" />
                        <span>{SINGLE_BILL_COPY[locale].newBill}</span>
                      </button>
                    )}
                    <button type="button" role="menuitem" className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium hover:bg-surface-2" onClick={() => { setIsMobileMoreOpen(false); onNavigate('profile'); }}>
                      <User className="h-4 w-4 text-accent" />
                      <span>{copy.profile}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Avatar leads directly to Profile; account actions live there. */}
            {user ? (
              <button
                type="button"
                className="app-header__account-button"
                title={copy.profile}
                aria-label={copy.profile}
                onClick={() => onNavigate('profile')}
              >
                <Avatar name={displayName} avatarUrl={avatarUrl} size="md" className="border-0" />
                <span className="app-header__account-name">{displayName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthOpen(true)}
                className="icon-btn border border-line"
                aria-label={t('notLoggedIn', locale)}
                title={t('notLoggedIn', locale)}
              >
                <User className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {user && <NotificationExperience key={user.id} userId={user.id} selectedId={notificationDetail?.userId === user.id ? notificationDetail.id : null} onClose={() => { setNotificationDetail(null); setIsNotificationsOpen(true); }} />}
      <AuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />
    </>
  );
}