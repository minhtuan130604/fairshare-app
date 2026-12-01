import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ user: { id: 'user-a', email: 'a@example.test' } as { id: string; email: string } | null }));
const cloud = vi.hoisted(() => ({ terminal: vi.fn() }));

vi.mock('../lib/supabase', () => ({
  supabase: { from: (table: string) => {
    const query: any = {};
    for (const method of ['select', 'eq', 'or', 'in', 'order', 'limit', 'not']) query[method] = vi.fn(() => query);
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => cloud.terminal(table).then(resolve, reject);
    return query;
  } },
}));
vi.mock('./useAuthStore', () => ({ useAuthStore: { getState: () => ({ user: auth.user }) } }));
vi.mock('./saveQueue', () => ({ bounded: (request: PromiseLike<unknown>, timeoutMs = 5) => Promise.race([
  Promise.resolve(request), new Promise((_, reject) => setTimeout(() => reject(new Error('bounded timeout')), timeoutMs)),
]) }));

import { useNotificationStore } from './useNotificationStore';

const rows = (table: string) => {
  if (table === 'friendships') return { data: [], error: null };
  if (table === 'bill_shares') return { data: [], error: null };
  if (table === 'support_messages') return { data: [], error: null };
  return { data: [], error: null };
};

beforeEach(() => {
  vi.useFakeTimers();
  auth.user = { id: 'user-a', email: 'a@example.test' };
  cloud.terminal.mockImplementation((table: string) => Promise.resolve(rows(table)));
  useNotificationStore.setState({ notifications: [], isLoading: false, error: null });
});
afterEach(() => { vi.useRealTimers(); });

describe('P3.0B.1-B notification read reliability', () => {
  it('preserves existing notifications and exposes a retryable error on partial failure', async () => {
    const existing = { id: 'system:existing', type: 'system_announcement' as const, title: 'Existing', description: '', createdAt: new Date().toISOString(), isRead: false };
    await useNotificationStore.getState().fetchNotifications(true);
    useNotificationStore.setState({ notifications: [existing] });
    cloud.terminal.mockImplementation((table: string) => table === 'notifications'
      ? Promise.reject(new Error('system unavailable'))
      : Promise.resolve(rows(table)));

    await useNotificationStore.getState().fetchNotifications(true);

    expect(useNotificationStore.getState().notifications).toEqual([existing]);
    expect(useNotificationStore.getState().isLoading).toBe(false);
    expect(useNotificationStore.getState().error).toContain('system unavailable');
  });

  it('ends loading when a notification read times out', async () => {
    cloud.terminal.mockImplementation(() => new Promise(() => undefined));
    const pending = useNotificationStore.getState().fetchNotifications(true);
    await vi.advanceTimersByTimeAsync(6);
    await pending;
    expect(useNotificationStore.getState().isLoading).toBe(false);
    expect(useNotificationStore.getState().error).toContain('bounded timeout');
  });

  it('ignores a stale response after the authenticated user changes', async () => {
    let resolve!: (value: unknown) => void;
    cloud.terminal.mockImplementation(() => new Promise((res) => { resolve = res; }));
    const pending = useNotificationStore.getState().fetchNotifications(true);
    await Promise.resolve();
    auth.user = { id: 'user-b', email: 'b@example.test' };
    resolve(rows('friendships'));
    await pending;
    expect(useNotificationStore.getState().notifications).toEqual([]);
  });
});
