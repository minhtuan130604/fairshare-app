// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { baselineBill } from '../test/fixtures/financialBaseline';
import { deferred, type CloudReply } from '../test/fixtures/persistence';

const cloud = vi.hoisted(() => ({
  upsert: vi.fn(), signOut: vi.fn(), signUp: vi.fn(), releaseSignupGuide: vi.fn(), friendProfiles: vi.fn(),
  profile: vi.fn(), history: vi.fn(), fetchNotifications: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null as Session | null }, error: null })),
  authChange: undefined as undefined | ((event: AuthChangeEvent, session: Session | null) => void),
}));
vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: () => cloud.getSession(),
      onAuthStateChange: (callback: typeof cloud.authChange) => { cloud.authChange = callback; },
      signOut: (options?: unknown) => cloud.signOut(options),
      signUp: (credentials: unknown) => cloud.signUp(credentials),
    },
    rpc: (name: string, args?: Record<string, unknown>) => {
      if (name === 'fairshare_release_signup_guide_session') return cloud.releaseSignupGuide();
      if (name === 'fairshare_list_history_light') return cloud.history();
      if (name === 'fairshare_save_bill') return cloud.upsert(args);
      if (name === 'fairshare_get_friend_profiles') return cloud.friendProfiles();
      throw new Error(`Unexpected RPC: ${name}`);
    },
    from: (table: string) => {
      if (table === 'profiles') return {
        select: () => ({
          eq: () => ({ maybeSingle: () => cloud.profile() }),
        }),
      };
      if (table !== 'bills') throw new Error(`Unexpected table: ${table}`);
      return { upsert: cloud.upsert };
    },
  },
}));
vi.mock('./useNotificationStore', () => ({
  useNotificationStore: {
    setState: vi.fn(),
    getState: () => ({ fetchNotifications: cloud.fetchNotifications }),
  },
}));
import { useAuthStore } from './useAuthStore';
import { captureBillSession, useBillStore } from './useBillStore';
import { useProfileStore } from './useProfileStore';
import { getCachedFriendProfiles } from '../lib/socialCache';

const user: User = { id: 'synthetic-auth-owner', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-11-11T09:00:00Z' };
beforeEach(async () => {
  await Promise.resolve();
  vi.useFakeTimers(); vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden in auth baseline'); }));
  cloud.upsert.mockReset().mockResolvedValue({ error: null });
  cloud.signOut.mockReset().mockResolvedValue({ error: null });
  cloud.signUp.mockReset();
  cloud.releaseSignupGuide.mockReset().mockResolvedValue({ data: true, error: null });
  cloud.friendProfiles.mockReset().mockResolvedValue({ data: [], error: null });
  cloud.profile.mockReset().mockResolvedValue({ data: null, error: null });
  cloud.history.mockReset().mockResolvedValue({ data: { owned: [], received: [] }, error: null });
  cloud.fetchNotifications.mockReset().mockResolvedValue(undefined);
  useBillStore.getState().resetSessionState();
  useProfileStore.getState().clearProfile();
  localStorage.clear(); sessionStorage.clear();
  useAuthStore.setState({ user, session: null, isLoading: false, error: null });
  useBillStore.getState().activatePersistenceOwner(user.id);
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
  useBillStore.setState({ currentBill: baselineBill({
    id: `auth-${expect.getState().currentTestName}`,
    user_id: user.id,
  }) });
});

afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  // Resolve any pending test recovery with real storage before discarding
  // synthetic fixture records. Production never clears storage this way.
  useBillStore.getState().resetSessionState();
  useBillStore.getState().activatePersistenceOwner(useAuthStore.getState().user?.id);
  useBillStore.getState().resetSessionState();
  useProfileStore.getState().clearProfile();
  vi.clearAllTimers(); vi.useRealTimers();
  localStorage.clear(); sessionStorage.clear();
});

it('real signOut cancels queued saves immediately while auth response is pending', async () => {
  const auth = deferred<CloudReply>(); const write = deferred<CloudReply>();
  cloud.signOut.mockReturnValue(auth.promise); cloud.upsert.mockReturnValue(write.promise);
  const saving = useBillStore.getState().saveBillToCloud();
  const generation = captureBillSession();
  const loggingOut = useAuthStore.getState().signOut();
  expect(captureBillSession()).toBe(generation + 1);
  expect((await saving).status).toBe('cancelled');
  expect(useAuthStore.getState().isLoading).toBe(true); expect(useAuthStore.getState().user).toBeNull();
  await vi.advanceTimersByTimeAsync(800); expect(cloud.upsert).not.toHaveBeenCalled();
  auth.resolve({ error: null }); await loggingOut;
  cloud.authChange!('SIGNED_OUT', null);
  expect(captureBillSession()).toBe(generation + 1);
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
  expect(await getCachedFriendProfiles()).toEqual([{ id: 'B', display_name: null, username: null, avatar_url: null }]);
  old.resolve({ data: [{ id: user.id }], error: null });
  expect(await first).toEqual([]);
  expect(await getCachedFriendProfiles()).toEqual([{ id: 'B', display_name: null, username: null, avatar_url: null }]);
});

const persistedBill = baselineBill({
  id: 'persisted-account-a', title: 'Account A private bill', user_id: 'account-a',
});
const guestBill = baselineBill({
  id: 'persisted-guest', title: 'Guest bill', user_id: undefined,
});
const accountUser = (id: string): User => ({ ...user, id });
const sessionFor = (id: string): Session => ({ user: accountUser(id) } as Session);
const activateAccount = (id: string) => {
  useAuthStore.setState({ user: accountUser(id) });
  useBillStore.getState().activatePersistenceOwner(id);
};

const persistedStorage = (
  owner: unknown, bill = persistedBill, theme: 'light' | 'dark' = 'dark',
) => {
  localStorage.setItem('fairshare-storage', JSON.stringify({
    state: {
      persistenceOwner: owner,
      currentBill: bill,
      workspaceDrafts: { SINGLE: bill },
      history: [bill],
      savedGroups: [],
      theme,
    },
    version: 0,
  }));
};

const expectEmptyWorkspace = () => {
  expect(useBillStore.getState().currentBill).toBeNull();
  expect(useBillStore.getState().workspaceDrafts).toEqual({});
  expect(useBillStore.getState().history).toEqual([]);
};
const recoveryRecords = (id: string) => JSON.parse(
  localStorage.getItem('fairshare_bill_recovery:' + id) || '[]',
);

it('INITIAL_SESSION isolates A before B hydration and token refresh does not reset twice', async () => {
  const history = deferred<CloudReply>();
  cloud.history.mockReturnValue(history.promise);
  persistedStorage({ kind: 'account', id: 'account-a' });
  const generation = captureBillSession();

  cloud.authChange!('INITIAL_SESSION', sessionFor('account-b'));
  expect(captureBillSession()).toBe(generation + 1);
  expect(useAuthStore.getState().user?.id).toBe('account-b');
  expect(useBillStore.getState().persistenceOwner).toEqual({ kind: 'account', id: 'account-b' });
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
  expectEmptyWorkspace();
  expect(cloud.history).toHaveBeenCalledTimes(1);
  expect(recoveryRecords('account-a')).toEqual(expect.arrayContaining([
    expect.objectContaining({ currentBill: expect.objectContaining({ id: persistedBill.id }) }),
  ]));
  expect(await useBillStore.getState().saveBillToCloud(persistedBill)).toMatchObject({ status: 'skipped' });
  expect(cloud.upsert).not.toHaveBeenCalled();

  cloud.authChange!('TOKEN_REFRESHED', sessionFor('account-b'));
  expect(captureBillSession()).toBe(generation + 1);
  history.resolve({ data: { owned: [], received: [] }, error: null });
  await vi.advanceTimersByTimeAsync(0);
  expectEmptyWorkspace();
});

it('same-account persisted state is recoverable while ownerless legacy state stays isolated', () => {
  const accountBBill = baselineBill({
    id: 'persisted-account-b', title: 'Account B private bill', user_id: 'account-b',
  });
  persistedStorage({ kind: 'account', id: 'account-b' }, accountBBill);
  activateAccount('account-b');
  expect(useBillStore.getState().currentBill?.id).toBe(accountBBill.id);
  expect(useBillStore.getState().history[0]?.id).toBe(accountBBill.id);

  // A different account must not adopt a legacy record with no envelope owner.
  persistedStorage(undefined);
  activateAccount('account-c');
  expectEmptyWorkspace();
  expect(localStorage.getItem('fairshare_bill_recovery:legacy')).toContain(persistedBill.id);
});

it('contradictory bill ownership is rejected and retained inside recovery', () => {
  const contradictory = baselineBill({
    id: 'contradictory', title: 'Foreign bill', user_id: 'account-a',
  });
  persistedStorage({ kind: 'account', id: 'account-b' }, contradictory);
  activateAccount('account-b');
  expectEmptyWorkspace();
  expect(localStorage.getItem('fairshare_bill_recovery:account-b')).toContain(contradictory.id);
});

it('guest persistence is restored only for guest ownership and never becomes account state', () => {
  persistedStorage({ kind: 'guest' }, guestBill);
  useAuthStore.setState({ user: null });
  useBillStore.getState().activatePersistenceOwner();
  expect(useBillStore.getState().currentBill?.id).toBe(guestBill.id);

  activateAccount('account-b');
  expectEmptyWorkspace();
  expect(localStorage.getItem('fairshare_bill_recovery:legacy')).toContain(guestBill.id);

  useAuthStore.setState({ user: null });
  useBillStore.getState().activatePersistenceOwner();
  expect(useBillStore.getState().currentBill?.id).toBe(guestBill.id);
});

it('foreign profile cache is never active during B hydration and is retained for A recovery', async () => {
  const foreignProfile = {
    id: 'account-a', display_name: 'A private profile',
    bank_name: '', account_number: '', account_holder: '',
  };
  localStorage.setItem('fairshare_local_profile', JSON.stringify(foreignProfile));
  useProfileStore.setState({ profile: null, isLoading: false });
  activateAccount('account-b');
  const hydration = useProfileStore.getState().fetchProfile();
  expect(useProfileStore.getState().profile).toBeNull();
  await hydration;
  expect(useProfileStore.getState().profile?.id).not.toBe('account-a');
  expect(localStorage.getItem('fairshare_profile_recovery:account-a')).toContain('A private profile');
  activateAccount('account-a');
  await useProfileStore.getState().fetchProfile();
  expect(useProfileStore.getState().profile).toMatchObject(foreignProfile);
});

it('failed recovery preservation settles and keeps ownership gate closed to saves until verified retry', async () => {
  const accountBBill = baselineBill({
    id: 'quota-account-b', title: 'Account B valid bill', user_id: 'account-b',
  });
  persistedStorage({ kind: 'account', id: 'account-a' });
  const storage = localStorage;
  const original = storage.getItem('fairshare-storage');
  expect(original).not.toBeNull();

  const failedWrite = vi.fn((_key: string, _value: string) => {
    throw new DOMException('Synthetic recovery quota failure', 'QuotaExceededError');
  });
  vi.stubGlobal('localStorage', {
    getItem: storage.getItem.bind(storage),
    removeItem: storage.removeItem.bind(storage),
    clear: storage.clear.bind(storage),
    setItem: failedWrite,
  });
  try {
    activateAccount('account-b');
    expect(failedWrite.mock.calls.some(([key]) =>
      key.startsWith('fairshare_bill_recovery:')
    )).toBe(true);
    expect(useBillStore.getState().persistenceHydration).toBe('quarantined');
    expectEmptyWorkspace();
    expect(await useBillStore.getState().saveBillToCloud(persistedBill)).toMatchObject({ status: 'skipped' });
    expect(await useBillStore.getState().saveBillToCloud(accountBBill)).toMatchObject({ status: 'skipped' });
    expect(await useBillStore.getState().createFreshBill()).toMatchObject({ status: 'error' });
    expect(cloud.upsert).not.toHaveBeenCalled();
    expect(storage.getItem('fairshare-storage')).toBe(original);
  } finally {
    vi.unstubAllGlobals();
  }

  // Retry the same owner without a session reset, after storage recovers.
  const generation = captureBillSession();
  useBillStore.getState().activatePersistenceOwner('account-b');
  expect(captureBillSession()).toBe(generation);
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
  expectEmptyWorkspace();
  expect(recoveryRecords('account-a')).toEqual(expect.arrayContaining([
    expect.objectContaining({ currentBill: expect.objectContaining({ id: persistedBill.id }) }),
  ]));
  expect(JSON.parse(storage.getItem('fairshare-storage')!).state.persistenceOwner)
    .toEqual({ kind: 'account', id: 'account-b' });

  const saving = useBillStore.getState().saveBillToCloud(accountBBill);
  await vi.advanceTimersByTimeAsync(800);
  expect(await saving).toMatchObject({ status: 'saved' });
  expect(cloud.upsert).toHaveBeenCalledTimes(1);
  expect(cloud.upsert).toHaveBeenCalledWith(expect.objectContaining({
    p_bill_id: accountBBill.id,
    p_data: expect.objectContaining({ user_id: 'account-b' }),
  }));
});

it('repeated reset preserves the deferred snapshot and deduplicates recovery', () => {
  persistedStorage({ kind: 'account', id: 'account-a' });
  activateAccount('account-a');
  const original = localStorage.getItem('fairshare-storage');

  useBillStore.getState().resetSessionState('account-a');
  useBillStore.getState().resetSessionState('account-a');
  expect(localStorage.getItem('fairshare-storage')).toBe(original);
  activateAccount('account-b');

  const records = recoveryRecords('account-a');
  expect(records).toHaveLength(1);
  expect(records[0].currentBill.id).toBe(persistedBill.id);
  expect(localStorage.getItem('fairshare-storage')).not.toBe(original);
  expectEmptyWorkspace();
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
});

it('restores both persisted theme values during guarded hydration', () => {
  const accountBBill = baselineBill({
    id: 'persisted-theme-account-b', title: 'Account B theme test', user_id: 'account-b',
  });
  for (const theme of ['light', 'dark'] as const) {
    persistedStorage({ kind: 'account', id: 'account-b' }, accountBBill, theme);
    useBillStore.getState().resetSessionState();
    activateAccount('account-b');
    expect(useBillStore.getState().theme).toBe(theme);
    expect(useBillStore.getState().persistenceHydration).toBe('ready');
  }
});
it('A to B to A restores only the verified original account snapshot', () => {
  persistedStorage({ kind: 'account', id: 'account-a' });
  activateAccount('account-a');
  expect(useBillStore.getState().currentBill?.id).toBe(persistedBill.id);
  activateAccount('account-b');
  expectEmptyWorkspace();
  useBillStore.getState().initializeNewBill();
  const b = useBillStore.getState().currentBill;
  expect(b?.user_id).toBe('account-b');
  expect(JSON.parse(localStorage.getItem('fairshare-storage')!).state.currentBill.user_id)
    .toBe('account-b');

  activateAccount('account-a');
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
  expect(useBillStore.getState().currentBill?.id).toBe(persistedBill.id);
  expect(useBillStore.getState().workspaceDrafts.SINGLE?.id).toBe(persistedBill.id);
  expect(useBillStore.getState().history.map(bill => bill.id)).toEqual([persistedBill.id]);
  expect(recoveryRecords('account-b').some((record: { currentBill?: { id?: string } }) =>
    record.currentBill?.id === b?.id
  )).toBe(true);
});

it('malformed financial storage remains intact and can be retried after storage is repaired', () => {
  const malformed = '{invalid-json';
  localStorage.setItem('fairshare-storage', malformed);
  activateAccount('account-b');
  expect(useBillStore.getState().persistenceHydration).toBe('quarantined');
  expectEmptyWorkspace();
  expect(localStorage.getItem('fairshare-storage')).toBe(malformed);

  // Test-only repair of synthetic corrupt storage; production must not erase it.
  persistedStorage({ kind: 'account', id: 'account-a' });
  useBillStore.getState().activatePersistenceOwner('account-b');
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
  expectEmptyWorkspace();
  expect(localStorage.getItem('fairshare_bill_recovery:account-a')).toContain(persistedBill.id);
});

it('retains the complete recovery when the durable history cache keeps only five entries', () => {
  persistedStorage({ kind: 'account', id: 'account-a' });
  const raw = JSON.parse(localStorage.getItem('fairshare-storage')!);
  raw.state.history = Array.from({ length: 7 }, (_, index) => baselineBill({
    id: 'recovery-history-' + index,
    title: 'Recovery history ' + index,
    user_id: 'account-a',
  }));
  localStorage.setItem('fairshare-storage', JSON.stringify(raw));

  activateAccount('account-a');
  expect(useBillStore.getState().persistenceHydration).toBe('ready');
  expect(useBillStore.getState().history).toHaveLength(7);
  expect(JSON.parse(localStorage.getItem('fairshare-storage')!).state.history).toHaveLength(5);
  expect(recoveryRecords('account-a')).toEqual(expect.arrayContaining([
    expect.objectContaining({ history: raw.state.history }),
  ]));
});

it('cold getSession restoration never activates a foreign persisted workspace', async () => {
  const startup = deferred<{ data: { session: Session | null }; error: null }>();
  const history = deferred<CloudReply>();
  const originalCallback = cloud.authChange;
  cloud.getSession.mockReturnValueOnce(startup.promise);
  cloud.history.mockReturnValueOnce(history.promise);
  persistedStorage({ kind: 'account', id: 'account-a' });

  // Fresh module instances simulate a reload, while transport remains mocked.
  vi.resetModules();
  const { useAuthStore: coldAuth } = await import('./useAuthStore');
  const { useBillStore: coldBills, captureBillSession: coldGeneration } = await import('./useBillStore');
  const { useProfileStore: coldProfiles } = await import('./useProfileStore');
  try {
    expect(coldAuth.getState().isLoading).toBe(true);
    expect(coldBills.getState().persistenceHydration).toBe('pending');
    expect(coldBills.getState().currentBill).toBeNull();
    expect(coldBills.getState().history).toEqual([]);

    const generation = coldGeneration();
    startup.resolve({ data: { session: sessionFor('account-b') }, error: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(coldAuth.getState().user?.id).toBe('account-b');
    expect(coldAuth.getState().isLoading).toBe(false);
    expect(coldGeneration()).toBe(generation + 1);
    expect(coldBills.getState().persistenceHydration).toBe('ready');
    expect(coldBills.getState().currentBill).toBeNull();
    expect(coldBills.getState().history).toEqual([]);
    expect(coldBills.getState().workspaceDrafts).toEqual({});
    expect(cloud.history).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('fairshare_bill_recovery:account-a')).toContain(persistedBill.id);

    history.resolve({ data: { owned: [], received: [] }, error: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(coldBills.getState().currentBill).toBeNull();
    expect(coldBills.getState().history).toEqual([]);
  } finally {
    coldBills.getState().resetSessionState();
    coldProfiles.getState().clearProfile();
    cloud.authChange = originalCallback;
  }
});

it('hands off the guide before signing out the automatic registration session', async () => {
  cloud.signUp.mockResolvedValue({ data: { session: { user } }, error: null });
  const handoff = deferred<{ data: boolean; error: null }>();
  cloud.releaseSignupGuide.mockReturnValue(handoff.promise);

  const signup = useAuthStore.getState().signUpWithEmail('new@example.test', 'synthetic-password');
  await vi.advanceTimersByTimeAsync(0);
  expect(cloud.releaseSignupGuide).toHaveBeenCalledTimes(1);
  expect(cloud.signOut).not.toHaveBeenCalled();

  handoff.resolve({ data: true, error: null });
  await expect(signup).resolves.toBe(true);
  expect(cloud.signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(useAuthStore.getState().user).toBeNull();
});

it('does not attempt a guide handoff when signup has no session yet', async () => {
  cloud.signUp.mockResolvedValue({ data: { session: null }, error: null });
  await expect(useAuthStore.getState().signUpWithEmail('new@example.test', 'synthetic-password')).resolves.toBe(true);
  expect(cloud.releaseSignupGuide).not.toHaveBeenCalled();
  expect(cloud.signOut).not.toHaveBeenCalled();
});

it('quarantines an early SIGNED_IN callback until signup handoff and signout finish', async () => {
  const signup = deferred<{ data: { session: Session }; error: null }>();
  const handoff = deferred<{ data: boolean; error: null }>();
  cloud.signUp.mockReturnValue(signup.promise);
  cloud.releaseSignupGuide.mockReturnValue(handoff.promise);
  useAuthStore.setState({ user: null, session: null, error: null, isLoading: false });
  useBillStore.getState().resetSessionState();

  const pendingSignup = useAuthStore.getState().signUpWithEmail('new@example.test', 'synthetic-password');
  await vi.advanceTimersByTimeAsync(0);
  cloud.authChange!('SIGNED_IN', sessionFor('new-account'));

  expect(useAuthStore.getState()).toMatchObject({ user: null, session: null, isLoading: true });
  expect(cloud.history).not.toHaveBeenCalled();
  expect(cloud.profile).not.toHaveBeenCalled();
  expect(cloud.fetchNotifications).not.toHaveBeenCalled();

  signup.resolve({ data: { session: sessionFor('new-account') }, error: null });
  await vi.advanceTimersByTimeAsync(0);
  expect(cloud.releaseSignupGuide).toHaveBeenCalledTimes(1);
  expect(cloud.signOut).not.toHaveBeenCalled();

  handoff.resolve({ data: true, error: null });
  await expect(pendingSignup).resolves.toBe(true);
  expect(cloud.signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(useAuthStore.getState()).toMatchObject({ user: null, session: null, isLoading: false });
});

it('keeps the app signed out when signup requires email confirmation and returns no session', async () => {
  const signup = deferred<{ data: { session: null }; error: null }>();
  cloud.signUp.mockReturnValue(signup.promise);
  useAuthStore.setState({ user: null, session: null, error: null, isLoading: false });
  useBillStore.getState().resetSessionState();

  const pendingSignup = useAuthStore.getState().signUpWithEmail('confirm@example.test', 'synthetic-password');
  await vi.advanceTimersByTimeAsync(0);
  signup.resolve({ data: { session: null }, error: null });
  await expect(pendingSignup).resolves.toBe(true);

  expect(useAuthStore.getState()).toMatchObject({ user: null, session: null, isLoading: false, error: null });
  expect(cloud.releaseSignupGuide).not.toHaveBeenCalled();
  expect(cloud.signOut).not.toHaveBeenCalled();
});
