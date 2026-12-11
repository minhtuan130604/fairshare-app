// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => {
  const auth = { user: { id: 'user-a', email: 'a@example.test', user_metadata: {} } as any | null };
  const channels: any[] = [];
  const notificationQueue: Promise<unknown>[] = [];
  let notificationReads = 0;
  let activeNotificationReads = 0;
  let maxActiveNotificationReads = 0;

  const emptyRows = () => ({ data: [], error: null });
  const supabase = {
    rpc(name: string) {
      if (name !== 'fairshare_list_received_share_refs') throw new Error(`Unexpected RPC: ${name}`);
      return Promise.resolve(emptyRows());
    },
    channel(name: string) {
      const record: any = { name, handlers: [], removed: false, subscribed: false };
      const channel = {
        on(type: string, filter: unknown, callback: (payload: unknown) => void) {
          record.handlers.push({ type, filter, callback });
          return channel;
        },
        subscribe() { record.subscribed = true; return channel; },
      };
      record.channel = channel;
      channels.push(record);
      return channel;
    },
    removeChannel: vi.fn((channel: unknown) => {
      const record = channels.find((candidate) => candidate.channel === channel);
      if (record) record.removed = true;
      return Promise.resolve();
    }),
    from(table: string) {
      const query: any = {};
      for (const method of ['update', 'select', 'eq', 'or', 'in', 'order', 'limit', 'not']) query[method] = vi.fn(() => query);
      query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        const queued = table === 'notifications' ? notificationQueue.shift() : undefined;
        if (table === 'notifications') {
          notificationReads += 1;
          activeNotificationReads += 1;
          maxActiveNotificationReads = Math.max(maxActiveNotificationReads, activeNotificationReads);
        }
        return Promise.resolve(queued ?? emptyRows()).then(resolve, reject).finally(() => {
          if (table === 'notifications') activeNotificationReads -= 1;
        });
      };
      return query;
    },
  };

  return {
    auth, channels, notificationQueue, supabase,
    get notificationReads() { return notificationReads; },
    get activeNotificationReads() { return activeNotificationReads; },
    get maxActiveNotificationReads() { return maxActiveNotificationReads; },
    resetReads() {
      notificationReads = 0;
      activeNotificationReads = 0;
      maxActiveNotificationReads = 0;
      notificationQueue.length = 0;
    },
  };
});

const billState = {
  theme: 'light', currentBill: { id: 'bill-1', title: 'Test bill', mode: 'SINGLE', isSharedBill: false },
  history: [] as Array<{ id: string; transfer_confirmations: Record<string, { payerConfirmed: boolean }> }>, loadBillFromHistory: vi.fn(), toggleTheme: vi.fn(),
};
const profileState = { profile: { id: 'user-a', display_name: 'User A', avatar_url: null } };

vi.mock('../../lib/supabase', () => ({ supabase: testState.supabase }));
vi.mock('../../store/useAuthStore', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: { user: any }) => unknown) => selector ? selector(testState.auth) : testState.auth,
    { getState: () => testState.auth },
  ),
}));
vi.mock('../../store/useBillStore', () => ({ useBillStore: (selector?: (state: typeof billState) => unknown) => selector ? selector(billState) : billState }));
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: (selector?: (state: typeof profileState) => unknown) => selector ? selector(profileState) : profileState }));
vi.mock('../../store/saveQueue', () => ({ bounded: (request: PromiseLike<unknown>) => Promise.resolve(request) }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key }));
vi.mock('../auth/AuthModal', () => ({ AuthModal: () => null }));
vi.mock('./LanguageSelector', () => ({ LanguageSelector: () => null }));
vi.mock('../ui/Avatar', () => ({ Avatar: () => null }));
vi.mock('../ui/FairShareBrandMark', () => ({ FairShareBrandMark: () => null }));
vi.mock('../mascot/PipEmptyArtwork', () => ({ PipEmptyArtwork: () => null }));
vi.mock('../../utils/formatters', () => ({ formatCurrency: () => '$0' }));
vi.mock('../singleBill/singleBillCopy', () => ({ SINGLE_BILL_COPY: { en: { pageTitle: 'Bill', mobileTitle: 'Bill', pageDescription: '', mobileShare: 'Share', shareExport: 'Share', newBill: 'New bill' } } }));

import { Header } from './Header';
import { useNotificationStore } from '../../store/useNotificationStore';

const flush = async () => {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
};
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
};
const notificationRow = (id: string) => ({
  id,
  type: 'system_announcement',
  title: id,
  description: id,
  data: null,
  is_read: false,
  created_at: new Date().toISOString(),
});
const insertHandlers = () => testState.channels
  .filter((channel) => channel.subscribed && !channel.removed)
  .flatMap((channel) => channel.handlers)
  .filter(({ type, filter }: any) => type === 'postgres_changes' && filter?.event === 'INSERT')
  .map(({ callback }: any) => callback as (payload: unknown) => void);

let root: Root | undefined;
let host: HTMLDivElement | undefined;
let previousReactActEnvironment: unknown;

beforeEach(() => {
  previousReactActEnvironment = (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  testState.auth.user = { id: 'user-a', email: 'a@example.test', user_metadata: {} };
  testState.channels.length = 0;
  testState.supabase.removeChannel.mockClear();
  testState.resetReads();
  useNotificationStore.getState().cancelNotificationRefresh();
  useNotificationStore.setState({ notifications: [], isLoading: false, error: null });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  testState.auth.user = null;
  useNotificationStore.getState().cancelNotificationRefresh();
  if (previousReactActEnvironment === undefined) {
    delete (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;
  } else {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: previousReactActEnvironment });
  }
  previousReactActEnvironment = undefined;
  vi.useRealTimers();
});

describe('P3.0C-B.2 notification INSERT burst coalescing', () => {
  it('bounds a burst, refreshes a later event, and does not postpone a continuous burst', async () => {
    await act(async () => {
      root!.render(<Header activePage="home" onNavigate={vi.fn()} />);
      await flush();
    });
    const [onInsert] = insertHandlers();
    expect(onInsert).toBeTypeOf('function');
    expect(testState.notificationReads).toBe(1);

    await act(async () => {
      onInsert({}); onInsert({}); onInsert({});
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(testState.notificationReads).toBe(1);

    await act(async () => vi.advanceTimersByTimeAsync(1));
    await flush();
    expect(testState.notificationReads).toBe(2);

    await act(async () => {
      onInsert({});
      await vi.advanceTimersByTimeAsync(300);
    });
    await flush();
    expect(testState.notificationReads).toBe(3);

    await act(async () => {
      onInsert({});
      await vi.advanceTimersByTimeAsync(100);
      onInsert({});
      await vi.advanceTimersByTimeAsync(100);
      onInsert({});
      await vi.advanceTimersByTimeAsync(100);
    });
    await flush();
    expect(testState.notificationReads).toBe(4);
  });

  it('keeps one active fetch and performs one trailing refresh for events during it', async () => {
    await act(async () => {
      root!.render(<Header activePage="home" onNavigate={vi.fn()} />);
      await flush();
    });
    const [onInsert] = insertHandlers();
    const first = deferred<{ data: unknown[]; error: null }>();
    const second = deferred<{ data: unknown[]; error: null }>();
    testState.notificationQueue.push(first.promise, second.promise);

    await act(async () => {
      onInsert({});
      await vi.advanceTimersByTimeAsync(300);
    });
    await flush();
    expect(testState.notificationReads).toBe(2);
    expect(testState.activeNotificationReads).toBe(1);

    await act(async () => { onInsert({}); onInsert({}); onInsert({}); });
    expect(testState.notificationReads).toBe(2);
    expect(testState.maxActiveNotificationReads).toBe(1);

    await act(async () => {
      first.resolve({ data: [notificationRow('first-refresh')], error: null });
      await flush();
    });
    expect(testState.notificationReads).toBe(3);
    expect(testState.activeNotificationReads).toBe(1);

    await act(async () => {
      second.resolve({ data: [notificationRow('latest-refresh')], error: null });
      await flush();
    });
    expect(testState.activeNotificationReads).toBe(0);
    expect(useNotificationStore.getState().notifications[0]?.id).toBe('latest-refresh');
    expect(testState.maxActiveNotificationReads).toBe(1);
  });

  it('cancels obsolete timer and ignores callbacks after logout', async () => {
    await act(async () => {
      root!.render(<Header activePage="home" onNavigate={vi.fn()} />);
      await flush();
    });
    const [onInsert] = insertHandlers();
    await act(async () => { onInsert({}); });
    testState.auth.user = null;
    await act(async () => root!.unmount());
    root = undefined;
    await act(async () => vi.advanceTimersByTimeAsync(300));
    onInsert({});
    await flush();
    expect(testState.notificationReads).toBe(1);
  });

  it('does not schedule from an old callback after auth changes before subscription cleanup', async () => {
    await act(async () => {
      root!.render(<Header activePage="home" onNavigate={vi.fn()} />);
      await flush();
    });
    const [onInsert] = insertHandlers();
    expect(testState.notificationReads).toBe(1);

    testState.auth.user = { id: 'user-b', email: 'b@example.test', user_metadata: {} };
    await act(async () => {
      onInsert({});
      await vi.advanceTimersByTimeAsync(300);
      await flush();
    });

    expect(testState.notificationReads).toBe(1);
  });
});


it('opens system announcements as readable content instead of navigating to workspace', async () => {
  const navigate = vi.fn();
  await act(async () => { root!.render(<Header activePage="home" onNavigate={navigate} />); await flush(); });
  testState.notificationQueue.push(Promise.resolve({ data: [notificationRow('Read this announcement')], error: null }));
  await act(async () => { (host!.querySelector('[aria-label="notifications"]') as HTMLButtonElement).click(); await flush(); });
  const item = [...host!.querySelectorAll('button')].find(b => b.textContent?.includes('Read this announcement'));
  expect(item).toBeTruthy();
  await act(async () => item!.click());
  expect(host!.querySelector('dialog[open]')?.textContent).toContain('Read this announcement');
  expect(navigate).not.toHaveBeenCalled();
});

it('opens the selected support reply with a localized title and returns to the notification list', async () => {
  const navigate = vi.fn();
  await act(async () => { root!.render(<Header activePage="home" onNavigate={navigate} />); await flush(); });
  testState.notificationQueue.push(Promise.resolve({ data: [
    { ...notificationRow('support-a'), type: 'support_reply', title: 'notificationTitle', description: 'First support answer' },
    { ...notificationRow('support-b'), type: 'support_reply', title: 'notificationTitle', description: 'Second support answer' },
  ], error: null }));
  await act(async () => { (host!.querySelector('[aria-label="notifications"]') as HTMLButtonElement).click(); await flush(); });

  const cards = [...host!.querySelectorAll<HTMLButtonElement>('.app-header__notification-card')];
  expect(cards).toHaveLength(2);
  expect(cards[0].textContent).toContain('Support replied to your message');
  expect(cards[0].textContent).not.toContain('notificationTitle');
  await act(async () => cards.find(card => card.textContent?.includes('Second support answer'))!.click());
  const dialog = host!.querySelector('dialog[open]')!;
  expect(dialog.querySelector('h2')?.textContent).toBe('Support replied to your message');
  expect(dialog.textContent).toContain('Second support answer');
  expect(dialog.textContent).not.toContain('First support answer');
  expect(navigate).not.toHaveBeenCalled();

  const back = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Back to notifications')!;
  await act(async () => back.click());
  expect(host!.querySelector('dialog[open]')).toBeNull();
  expect(document.activeElement).toBe(host!.querySelector('#fs-notification-center'));
});

it('keeps friend and shared bill navigation unchanged', async () => {
  const navigate = vi.fn();
  await act(async () => { root!.render(<Header activePage="home" onNavigate={navigate} />); await flush(); });
  for (const [type, target] of [['friend_request', 'groups'], ['bill_shared', 'workspace']] as const) {
    testState.notificationQueue.push(Promise.resolve({ data: [{ ...notificationRow(type), type, data: { billId: 'bill-1' } }], error: null }));
    await act(async () => { (host!.querySelector('[aria-label="notifications"]') as HTMLButtonElement).click(); await flush(); });
    const item = host!.querySelector<HTMLButtonElement>('.app-header__notification-card');
    expect(item).toBeTruthy(); await act(async () => item!.click()); expect(navigate).toHaveBeenLastCalledWith(target);
  }
});


it('focuses the notification center on open and restores focus to the bell on Escape', async () => {
  await act(async () => { root!.render(<Header activePage="home" onNavigate={vi.fn()} />); await flush(); });
  const bell = host!.querySelector<HTMLButtonElement>('[aria-label="notifications"]')!;
  await act(async () => bell.click());
  const center = host!.querySelector('#fs-notification-center')!;
  expect(document.activeElement).toBe(center);
  await act(async () => center.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(host!.querySelector('#fs-notification-center')).toBeNull();
  expect(document.activeElement).toBe(bell);
});


it('labels today and earlier notifications by the local calendar day', async () => {
  vi.setSystemTime(new Date(2026, 11, 9, 0, 5));
  await act(async () => { root!.render(<Header activePage="home" onNavigate={vi.fn()} />); await flush(); });
  testState.notificationQueue.push(Promise.resolve({ data: [
    { ...notificationRow('today'), created_at: new Date(2026, 11, 9, 0, 1).toISOString() },
    { ...notificationRow('yesterday'), created_at: new Date(2026, 11, 8, 23, 59).toISOString() },
    { ...notificationRow('older'), created_at: new Date(2026, 11, 7, 23, 59).toISOString() },
  ], error: null }));
  await act(async () => { host!.querySelector<HTMLButtonElement>('[aria-label="notifications"]')!.click(); await flush(); });

  const headings = [...host!.querySelectorAll('.app-header__notification-date-heading')];
  expect(headings.map(heading => heading.textContent)).toEqual(['Today · Dec 9', 'Previously']);
  expect(headings[0].nextElementSibling?.textContent).toContain('today');
  expect(headings[1].nextElementSibling?.textContent).toContain('yesterday');
});

it('shows the red dot only for unread notifications, even with a pending transfer', async () => {
  billState.history = [{ id: 'legacy-bill', transfer_confirmations: { 'payer>user-a:25': { payerConfirmed: true } } }];
  try {
    await act(async () => {
      root!.render(<Header activePage="home" onNavigate={vi.fn()} />);
      await flush();
    });
    const badge = () => host!.querySelector('[data-notification-unread-badge]');
    expect(badge()).toBeNull();
    await act(async () => {
      useNotificationStore.setState({
        ownerId: 'user-a',
        notifications: [{ id: 'new-transfer', type: 'transfer_reported', title: '', description: '', isRead: false, createdAt: new Date().toISOString() }],
      });
    });
    expect(badge()).not.toBeNull();
    await act(async () => useNotificationStore.getState().markAllAsRead());
    expect(badge()).toBeNull();
  } finally {
    billState.history = [];
  }
});
