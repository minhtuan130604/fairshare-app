// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { baselineBill } from '../test/fixtures/financialBaseline';
import { deferred, type CloudReply } from '../test/fixtures/persistence';

const cloud = vi.hoisted(() => ({
  upsert: vi.fn(), signOut: vi.fn(), friendProfiles: vi.fn(),
  authChange: undefined as undefined | ((event: AuthChangeEvent, session: Session | null) => void),
}));
vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: (callback: typeof cloud.authChange) => { cloud.authChange = callback; },
      signOut: () => cloud.signOut(),
    },
    from: (table: string) => {
      if (table === 'profiles') return { select: () => cloud.friendProfiles() };
      if (table !== 'bills') throw new Error(`Unexpected table: ${table}`);
      return { upsert: cloud.upsert };
    },
  },
}));
vi.mock('./useNotificationStore', () => ({ useNotificationStore: { setState: vi.fn() } }));
import { useAuthStore } from './useAuthStore';
import { useBillStore } from './useBillStore';
import { useProfileStore } from './useProfileStore';
import { getCachedFriendProfiles } from '../lib/socialCache';

const user: User = { id: 'synthetic-auth-owner', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-11-11T09:00:00Z' };
beforeEach(async () => {
  await Promise.resolve(); // Let the mocked startup getSession finish first.
  vi.useFakeTimers(); vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden in auth baseline'); }));
  cloud.upsert.mockResolvedValue({ error: null });
  cloud.signOut.mockResolvedValue({ error: null });
  cloud.friendProfiles.mockReset().mockResolvedValue({ data: [], error: null });
  useBillStore.getState().resetSessionState(); useProfileStore.getState().clearProfile();
  useAuthStore.setState({ user, session: null, isLoading: false, error: null });
  useBillStore.setState({ currentBill: baselineBill({ id: `auth-${expect.getState().currentTestName}` }) });
});
afterEach(() => {
  useBillStore.getState().resetSessionState(); useProfileStore.getState().clearProfile();
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear();
});

it('real signOut cancels queued saves immediately while auth response is pending', async () => {
  const auth = deferred<CloudReply>(); const write = deferred<CloudReply>();
  cloud.signOut.mockReturnValue(auth.promise); cloud.upsert.mockReturnValue(write.promise);
  void useBillStore.getState().saveBillToCloud();
  const loggingOut = useAuthStore.getState().signOut();
  expect(useAuthStore.getState().isLoading).toBe(true); expect(useAuthStore.getState().user).toBeNull();
  await vi.advanceTimersByTimeAsync(800); expect(cloud.upsert).not.toHaveBeenCalled();
  auth.resolve({ error: null }); await loggingOut;
  expect(useAuthStore.getState().user).toBeNull(); expect(useBillStore.getState().currentBill).toBeNull();
  write.resolve({ error: null }); await vi.advanceTimersByTimeAsync(0);
  expect(useBillStore.getState().currentBill).toBeNull();
});

it('real signOut failure keeps local session invalid and reports provider failure', async () => {
  cloud.signOut.mockResolvedValue({ error: { message: 'synthetic signout failed' } });
  void useBillStore.getState().saveBillToCloud(); await useAuthStore.getState().signOut();
  expect(useAuthStore.getState()).toMatchObject({ user: null, error: 'synthetic signout failed', isLoading: false });
  await vi.advanceTimersByTimeAsync(800); expect(cloud.upsert).not.toHaveBeenCalled();
});

it('real SIGNED_OUT handler clears queued bill write and profile cache', async () => {
  useProfileStore.setState({ profile: { id: user.id, display_name: 'Test', bank_name: '', account_number: '', account_holder: '' } });
  void useBillStore.getState().saveBillToCloud(); cloud.authChange!('SIGNED_OUT', null);
  await vi.advanceTimersByTimeAsync(800);
  expect(cloud.upsert).not.toHaveBeenCalled(); expect(useAuthStore.getState().user).toBeNull();
  expect(useProfileStore.getState().profile).toBeNull(); expect(useBillStore.getState().history).toEqual([]);
});

it('late social cache response from owner A cannot populate owner B cache', async () => {
  const old = deferred<{ data: { id: string }[]; error: null }>();
  cloud.friendProfiles.mockReturnValueOnce(old.promise).mockResolvedValue({ data: [{ id: 'B' }], error: null });
  const first = getCachedFriendProfiles();
  useAuthStore.setState({ user: { ...user, id: 'B' } });
  expect(await getCachedFriendProfiles()).toEqual([{ id: 'B' }]);
  old.resolve({ data: [{ id: user.id }], error: null });
  expect(await first).toEqual([]);
  expect(await getCachedFriendProfiles()).toEqual([{ id: 'B' }]);
});
