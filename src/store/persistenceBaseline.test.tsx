// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baselineBill } from '../test/fixtures/financialBaseline';
import { resolveFinancialBill } from '../utils/financialAdapter';
import { deferred, type CloudReply } from '../test/fixtures/persistence';

const cloud = vi.hoisted(() => ({ configured: true, upsert: vi.fn(), bills: vi.fn(), history: vi.fn(), profile: vi.fn(), shares: vi.fn(), shareWrite: vi.fn(), shareRemove: vi.fn(), deleteOwned: vi.fn(), callbacks: [] as (() => void | Promise<void>)[] }));
vi.mock('../lib/supabase', () => ({
  get isSupabaseConfigured() { return cloud.configured; },
  supabase: {
    channel: () => {
      const channel = { on: (_type: string, _filter: unknown, callback: () => void | Promise<void>) => {
        cloud.callbacks.push(callback); return channel;
      }, subscribe: () => channel };
      return channel;
    },
    removeChannel: vi.fn(),
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      if (name === 'fairshare_list_history_light') return cloud.history();
      if (name === 'fairshare_get_shared_bill') return cloud.shares(args);
      if (name === 'fairshare_share_bill') return cloud.shareWrite(args);
      if (name === 'fairshare_remove_bill_share') return cloud.shareRemove(args);
      if (name !== 'fairshare_save_bill') {
        throw new Error(`Unexpected RPC: ${name}`);
      }
      const data = args.p_data as Record<string, unknown>;
      return cloud.upsert('bills', {
        id: args.p_bill_id,
        user_id: 'synthetic-owner',
        title: args.p_title,
        data,
        summary: args.p_summary,
        transfer_confirmations: data.transfer_confirmations ?? {},
        settled_transfers: data.settled_transfers ?? [],
        updated_at: new Date().toISOString(),
      });
    },
    from: (table: string) => {
    if (!['bills', 'profiles', 'bill_shares'].includes(table)) throw new Error(`Unexpected table ${table}`);
    return {
      upsert: (payload: unknown) => cloud.upsert(table, payload),
      delete: () => ({ eq: (field: string, id: string) => ({ eq: (ownerField: string, ownerId: string) => ({
        select: (columns: string) => cloud.deleteOwned(table, field, id, ownerField, ownerId, columns),
      }) }) }),
      select: () => ({ eq: () => ({
        eq: () => ({ maybeSingle: () => cloud.profile() }),
        order: () => cloud.bills(),
        maybeSingle: () => cloud.profile(),
        then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => cloud.shares().then(resolve, reject),
      }) }),
    };
  } },
}));
vi.mock('./useAuthStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create(() => ({ user: { id: 'synthetic-owner', user_metadata: {} } as { id: string; user_metadata: object } | null })) };
});
import { useAuthStore } from './useAuthStore';
import { applyRemoteBillUpdate, captureBillHydrationGuard, useBillStore, verifiedOwnedLegacyLedgerRevision, billSaveRevision, type BillSaveResult } from './useBillStore';
import { useProfileStore } from './useProfileStore';
import { useAutoSaveBill } from '../hooks/useAutoSaveBill';
import { HistoryPage } from '../pages/HistoryPage';
import { useRealtimeBills } from '../hooks/useRealtimeBills';

let root: Root | undefined;
let host: HTMLDivElement;
let sequence = 0;
const owner = { id: 'synthetic-owner', email: 'synthetic-owner@example.test', user_metadata: {} };
const realSave = useBillStore.getState().saveBillToCloud;
const historyReply = (owned: unknown[] = [], received: unknown[] = []) => ({ data: { owned, received }, error: null });
const profileData = (name = 'Synthetic profile') => ({ display_name: name, bank_name: 'Test bank', account_number: '000-test', account_holder: 'Test holder' });
function bill() {
  const value = baselineBill({ id: `persistence-${++sequence}` });
  useBillStore.setState({ currentBill: value });
  return value;
}
function Status() { return <output>{useAutoSaveBill().status}</output>; }
async function mountStatus() {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root!.render(<Status />));
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const status = () => host.querySelector('output')!.textContent;

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-11T09:00:00Z'));
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden in persistence baseline'); }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  cloud.configured = true;
  cloud.callbacks = [];
  cloud.upsert.mockReset().mockResolvedValue({ error: null });
  cloud.bills.mockReset().mockResolvedValue({ data: [], error: null });
  cloud.history.mockReset().mockResolvedValue({ data: { owned: [], received: [] }, error: null });
  cloud.shares.mockReset().mockResolvedValue({ data: [], error: null });
  cloud.shareWrite.mockReset().mockResolvedValue({ data: 1, error: null });
  cloud.shareRemove.mockReset().mockResolvedValue({ data: true, error: null });
  cloud.deleteOwned.mockReset().mockImplementation((_table, _field, id) => Promise.resolve({ data: [{ id }], error: null }));
  cloud.profile.mockReset().mockResolvedValue({ data: null, error: null });
  useAuthStore.setState({ user: owner as never });
  useBillStore.setState({ saveBillToCloud: realSave });

  // First invalidate and clear the previous test's active state.
  useBillStore.getState().resetSessionState();
  useProfileStore.getState().clearProfile();

  // Remove recovery records produced by the previous test.
  localStorage.clear();
  sessionStorage.clear();

  // Establish a valid persistence owner for this test.
  useBillStore.getState().activatePersistenceOwner(owner.id);
  });
afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = undefined;
    host.remove();
  }

  // Restore real browser storage before store cleanup.
  vi.restoreAllMocks();
  vi.unstubAllGlobals();

  useBillStore.getState().resetSessionState();
  useProfileStore.getState().clearProfile();

  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('D3.2B2 cloud save characterization (acknowledgement contracts and retained C2 characterizations)', () => {
  it('keeps promise pending through debounce and network; acknowledgement enables deduplication', async () => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    const value = bill();
    let settled = false;
    const saving = useBillStore.getState().saveBillToCloud().then(result => { settled = true; return result; });
    await advance(0); expect(settled).toBe(false);
    expect(cloud.upsert).not.toHaveBeenCalled();
    await advance(800);
    expect(cloud.upsert).toHaveBeenCalledWith('bills', expect.objectContaining({ id: value.id, user_id: owner.id }));
    expect(settled).toBe(false);
    pending.resolve({ error: null }); await advance(0);
    expect((await saving).status).toBe('saved');
    void useBillStore.getState().saveBillToCloud(); await advance(800);
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
  });

  it.each(['response error', 'network rejection'])('reports %s to caller and UI; same payload can retry', async failure => {
    bill(); const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    const saving = useBillStore.getState().saveBillToCloud(); await advance(800);
    if (failure === 'response error') pending.resolve({ error: { message: 'synthetic network failure' } });
    else pending.reject(new Error('synthetic offline'));
    await advance(60_000);
    expect(await saving).toMatchObject({ status: 'error', error: expect.any(String) });
    expect(useBillStore.getState()).toMatchObject({ syncError: expect.any(String), isSyncing: false });
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
    cloud.upsert.mockResolvedValue({ error: null });
    void useBillStore.getState().saveBillToCloud(); await advance(800);
    expect(cloud.upsert).toHaveBeenCalledTimes(2); // Failure does not set persisted fingerprint.
  });

  it('coalesces two saves of one bill to latest data', async () => {
    bill(); void useBillStore.getState().saveBillToCloud();
    useBillStore.getState().updateBillTitle('Newest title');
    await advance(800);
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
    expect(cloud.upsert.mock.calls[0][1].data.title).toBe('Newest title');
  });

  it('C2A: different bills have independent debounce lanes', async () => {
    const a = bill(); const first = useBillStore.getState().saveBillToCloud(a);
    const b = bill(); const second = useBillStore.getState().saveBillToCloud(b);
    await advance(800);
    expect((await first).status).toBe('saved'); expect((await second).status).toBe('saved');
    expect(cloud.upsert.mock.calls.map(call => call[1].id)).toEqual([a.id, b.id]);
  });

  it('switching bill alone still writes the captured A without replacing active B', async () => {
    const a = bill(); void useBillStore.getState().saveBillToCloud(a);
    const b = bill(); await advance(800);
    expect(cloud.upsert.mock.calls[0][1].id).toBe(a.id);
    expect(useBillStore.getState().currentBill!.id).toBe(b.id);
  });

  it('C2A: same-bill writes serialize even if the second response is ready first', async () => {
    const old = deferred<CloudReply>(); const newer = deferred<CloudReply>();
    let serverTitle = '';
    cloud.upsert.mockImplementationOnce((_table, payload) => old.promise.then(reply => { serverTitle = payload.data.title; return reply; }))
      .mockImplementationOnce((_table, payload) => newer.promise.then(reply => { serverTitle = payload.data.title; return reply; }));
    const a = bill(); void useBillStore.getState().saveBillToCloud(); await advance(800);
    useBillStore.getState().updateBillTitle('New version'); await advance(800);
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
    newer.resolve({ error: null }); await advance(0); expect(serverTitle).toBe('');
    old.resolve({ error: null }); await advance(0); expect(serverTitle).toBe('New version');
    expect(cloud.upsert.mock.calls.map(call => call[1].data.title)).toEqual([a.title, 'New version']);
    expect(useBillStore.getState().currentBill!.title).toBe('New version');
  });

  it('logout cleanup cancels a queued save', async () => {
    bill(); const saving = useBillStore.getState().saveBillToCloud();
    useBillStore.getState().resetSessionState(); useAuthStore.setState({ user: null });
    await advance(800); expect(cloud.upsert).not.toHaveBeenCalled();
    expect((await saving).status).toBe('cancelled');
  });

  it('logout cleanup cannot cancel a request already sent as the old owner', async () => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    bill(); void useBillStore.getState().saveBillToCloud(); await advance(800);
    useBillStore.getState().resetSessionState(); useAuthStore.setState({ user: { ...owner, id: 'synthetic-next' } as never });
    pending.resolve({ error: null }); await advance(0);
    expect(cloud.upsert.mock.calls[0][1].user_id).toBe(owner.id);
    expect(useBillStore.getState().currentBill).toBeNull();
  });

  it('history updates locally but its promise waits for acknowledgement', async () => {
    const a = bill(); let settled = false;
    const historySave = useBillStore.getState().saveBillToHistory().then(() => { settled = true; });
    expect(useBillStore.getState().history[0]).toEqual(a);
    expect(JSON.parse(localStorage.getItem('fairshare-storage')!).state.history[0].id).toBe(a.id);
    expect(settled).toBe(false);
    expect(cloud.upsert).not.toHaveBeenCalled();
    await advance(800); await historySave; expect(settled).toBe(true);
  });

  it('C2A: unresolved write returns unknown outcome without releasing its lock', async () => {
    cloud.upsert.mockReturnValue(deferred<CloudReply>().promise); bill();
    const saving = useBillStore.getState().saveBillToCloud(); await advance(120_000);
    expect(await saving).toMatchObject({ status: 'error', error: expect.stringContaining('unknown') });
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
    expect(useBillStore.getState().syncError).toContain('unknown');
  });

  it('C2 retained: skips shared bills and a timeline with only expenses and one root member', async () => {
    const a = bill();
    void useBillStore.getState().saveBillToCloud({ ...a, isSharedBill: true });
    const timeline = { ...a, mode: 'TIMELINE' as const, items: [], members: a.members.slice(0, 1), expenses: [{ id: 'expense', title: 'Trip', time: '12:00', payerId: 'a', participantIds: ['a'], taxPercent: 0, tipPercent: 0, items: a.items }] };
    const saving = useBillStore.getState().saveBillToCloud(timeline);
    await advance(1000);
    expect(await saving).toMatchObject({ status: 'saved' });
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
  });
  it('C2A: late hydrate preserves active edits and history', async () => {
    const a = bill(); const response = deferred<CloudReply>(); cloud.history.mockReturnValue(response.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    useBillStore.getState().updateBillTitle('Local edit');
    response.resolve(historyReply([{ id: a.id, user_id: owner.id, data: a }])); await fetching;
    expect(useBillStore.getState().currentBill!.title).toBe('Local edit');
    expect(useBillStore.getState().history[0].title).toBe('Local edit');
    expect(useBillStore.getState().historyFetchState).toBe('error');
    expect(useBillStore.getState().syncError).toContain('local data retained');
  });

  it('C2A: causal revision guards do not expire after four seconds', async () => {
    const a = bill(); const response = deferred<CloudReply>(); cloud.history.mockReturnValue(response.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    useBillStore.getState().updateBillTitle('Local edit'); await advance(4801);
    response.resolve(historyReply([{ id: a.id, user_id: owner.id, data: a }])); await fetching;
    expect(useBillStore.getState().currentBill!.title).toBe('Local edit');
  });

  it('C2A: late old-account fetch cannot repopulate history', async () => {
    const a = bill(); const response = deferred<CloudReply>(); cloud.history.mockReturnValue(response.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    useBillStore.getState().resetSessionState(); useAuthStore.setState({ user: null });
    response.resolve(historyReply([{ id: a.id, user_id: owner.id, data: a }])); await fetching;
    expect(useBillStore.getState().history).toEqual([]);
  });
});

describe('D3.2B2 real autosave hook + real bill store', () => {
  it.each(['success', 'response error', 'rejection'])('hook pending → %s when save promise actually tracks completion', async outcome => {
    const pending = deferred<BillSaveResult>();
    useBillStore.setState({ saveBillToCloud: vi.fn(() => pending.promise) });
    bill(); await mountStatus();
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Edited' } })));
    await advance(1000); expect(status()).toBe('queued');
    await act(async () => {
      if (outcome === 'rejection') pending.reject(new Error('offline'));
      else {
        pending.resolve(outcome === 'response error' ? { status: 'error', error: 'offline' } : { status: 'saved' });
      }
    });
    expect(status()).toBe(outcome === 'success' ? 'saved' : 'error');
  });

  it.each(['logout', 'bill switch', 'account switch'])('stale hook completion stays idle after %s', async transition => {
    const pending = deferred<BillSaveResult>(); useBillStore.setState({ saveBillToCloud: vi.fn(() => pending.promise) });
    bill(); await mountStatus();
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Edited' } })));
    await advance(1000); expect(status()).toBe('queued');
    await act(async () => {
      if (transition === 'logout') { useAuthStore.setState({ user: null }); useBillStore.getState().resetSessionState(); }
      else if (transition === 'account switch') useAuthStore.setState({ user: { ...owner, id: 'next-owner' } as never });
      else useBillStore.setState({ currentBill: baselineBill({ id: `persistence-${++sequence}` }) });
    });
    expect(status()).toBe('idle');
    await act(async () => pending.resolve({ status: 'saved' })); expect(status()).toBe('idle');
    // This harness keeps the hook mounted; actual App also calls the hook above its auth early return.
  });

  it('stays queued then saving, and displays the response error', async () => {
    bill(); await mountStatus(); expect(status()).toBe('idle');
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Edited' } })));
    expect(status()).toBe('unsaved');
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    await advance(1000); expect(status()).toBe('queued'); expect(cloud.upsert).not.toHaveBeenCalled();
    await advance(800); expect(cloud.upsert).toHaveBeenCalledTimes(1);
    pending.resolve({ error: { message: 'offline' } }); await advance(0);
    expect(status()).toBe('error'); expect(useBillStore.getState().syncError).toBe('offline');
    await advance(1800); expect(status()).toBe('error');
  });

  it('bill switch retains hook-only edits in the store queue and establishes a fresh UI baseline', async () => {
    bill(); await mountStatus();
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'A unsaved' } })));
    expect(status()).toBe('unsaved');
    const b = baselineBill({ id: `persistence-${++sequence}` });
    await act(async () => useBillStore.setState({ currentBill: b }));
    await advance(2000); expect(status()).toBe('idle'); expect(cloud.upsert.mock.calls[0][1].data.title).toBe('A unsaved');
  });

  // Former B2 expected failures are ordinary C1 regression tests.
  it('KNOWN B2-01: pending save must stay saving until cloud acknowledgement', async () => {
    bill(); await mountStatus(); cloud.upsert.mockReturnValue(deferred<CloudReply>().promise);
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Edit' } })));
    await advance(1800);
    expect(status()).toBe('saving');
  });

  it('KNOWN B2-02: failed cloud save must report error, never saved', async () => {
    bill(); await mountStatus(); cloud.upsert.mockResolvedValue({ error: { message: 'offline' } });
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Edit' } })));
    await advance(1800);
    expect(status()).toBe('error');
  });
});

describe('D3.2B2 profile and payment settings', () => {
  it('writes local profile first, but its promise waits for the mocked cloud response', async () => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    let settled = false; const saving = useProfileStore.getState().saveProfile(profileData()).then(result => { settled = true; return result; });
    expect(useProfileStore.getState().isLoading).toBe(true);
    expect(JSON.parse(localStorage.getItem('fairshare_local_profile')!).account_number).toBe('000-test');
    await advance(0); expect(settled).toBe(false);
    pending.resolve({ error: null }); expect(await saving).toBe(true);
  });

  it('returns false on Supabase response error and rejected request', async () => {
    cloud.upsert.mockResolvedValueOnce({ error: { message: 'denied' } });
    expect(await useProfileStore.getState().saveProfile(profileData('Response error'))).toBe(false);
    expect(useProfileStore.getState().error).toBe('denied');
    cloud.upsert.mockRejectedValueOnce(new Error('offline'));
    expect(await useProfileStore.getState().saveProfile(profileData('Rejected request'))).toBe(false);
    expect(useProfileStore.getState().error).toBe('offline');
    expect(useProfileStore.getState().profile!.display_name).toBe('Rejected request');
  });

  it('identical local profile retries after cloud response failure', async () => {
    cloud.upsert.mockResolvedValue({ error: { message: 'denied' } });
    expect(await useProfileStore.getState().saveProfile(profileData())).toBe(false);
    cloud.upsert.mockResolvedValue({ error: null });
    expect(await useProfileStore.getState().saveProfile(profileData())).toBe(true);
    expect(useProfileStore.getState().saveMode).toBe('cloud');
    expect(cloud.upsert).toHaveBeenCalledTimes(2);
  });

  it('C2A: late profile hydrate preserves the newer local save', async () => {
    const pending = deferred<CloudReply>(); cloud.profile.mockReturnValue(pending.promise);
    const fetching = useProfileStore.getState().fetchProfile();
    await useProfileStore.getState().saveProfile(profileData('New local version'));
    pending.resolve({ data: { id: owner.id, ...profileData('Old cloud version') }, error: null }); await fetching;
    expect(useProfileStore.getState().profile!.display_name).toBe('New local version');
  });

  it('C2A: late profile hydrate cannot restore the logged-out owner', async () => {
    const pending = deferred<CloudReply>(); cloud.profile.mockReturnValue(pending.promise);
    const fetching = useProfileStore.getState().fetchProfile();
    await useProfileStore.getState().saveProfile(profileData('New draft saved'));
    useProfileStore.getState().clearProfile(); useAuthStore.setState({ user: null });
    pending.resolve({ data: { id: owner.id, ...profileData('Stale cloud') }, error: null }); await fetching;
    expect(useProfileStore.getState().profile).toBeNull();
    expect(localStorage.getItem('fairshare_local_profile')).toBeNull();
  });

  it('KNOWN B2-03: profile cloud response error must not report success', async () => {
    cloud.upsert.mockResolvedValue({ error: { message: 'denied' } });
    expect(await useProfileStore.getState().saveProfile(profileData())).toBe(false);
  });
});

// C1 completion guards; C2 server ordering and hydration cases above remain executable.
describe('D3.2C1 lifecycle and local mode', () => {
  it.each(['success', 'error'])('bill A %s cannot update active bill B status', async outcome => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    const a = bill(); const saving = useBillStore.getState().saveBillToCloud(a);
    await advance(800); const b = bill();
    pending.resolve({ error: outcome === 'error' ? { message: 'A denied' } : null });
    await advance(0); expect((await saving).status).toBe(outcome === 'error' ? 'error' : 'saved');
    expect(useBillStore.getState().currentBill!.id).toBe(b.id);
    expect(useBillStore.getState().syncError).toBeNull();
    expect(useBillStore.getState().cloudSave?.status).not.toBe('saved');
  });
  it('reset settles an in-flight caller and late response cannot restore status', async () => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    bill(); const saving = useBillStore.getState().saveBillToCloud(); await advance(800);
    useBillStore.getState().resetSessionState();
    expect((await saving).status).toBe('cancelled');
    useAuthStore.setState({ user: { ...owner, id: 'next-owner' } as never });
    pending.resolve({ error: { message: 'old error' } }); await advance(0);
    expect(useBillStore.getState()).toMatchObject({ cloudSave: null, syncError: null });
  });
  it('newer revision ignores a late older failure', async () => {
    const old = deferred<CloudReply>(); const latest = deferred<CloudReply>();
    cloud.upsert.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    bill(); const saving = useBillStore.getState().saveBillToCloud(); await advance(800);
    useBillStore.getState().updateBillTitle('New revision'); await advance(800);
    latest.resolve({ error: null }); await advance(0);
    old.resolve({ error: { message: 'old failure' } }); await advance(0);
    expect((await saving).status).toBe('error');
    expect(useBillStore.getState()).toMatchObject({ syncError: null, cloudSave: { status: 'saved' } });
  });
  it.each(['signed out', 'unconfigured'])('profile %s succeeds locally without cloud', async mode => {
    if (mode === 'signed out') useAuthStore.setState({ user: null });
    else cloud.configured = false;
    cloud.upsert.mockRejectedValue(new Error('must not connect'));
    expect(await useProfileStore.getState().saveProfile(profileData())).toBe(true);
    expect(useProfileStore.getState()).toMatchObject({ saveMode: 'local', isLoading: false, error: null });
    expect(cloud.upsert).not.toHaveBeenCalled();
  });
  it.each(['success', 'error', 'rejection'])('stale profile %s cannot report success or change next owner state', async outcome => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    const saving = useProfileStore.getState().saveProfile(profileData());
    useProfileStore.getState().clearProfile(); useAuthStore.setState({ user: { ...owner, id: 'next-owner' } as never });
    useProfileStore.setState({ profile: { id: 'next-owner', ...profileData('Next profile') } });
    if (outcome === 'rejection') pending.reject(new Error('old failure'));
    else pending.resolve({ error: outcome === 'error' ? { message: 'old failure' } : null });
    expect(await saving).toBe(false);
    expect(useProfileStore.getState()).toMatchObject({ error: null, saveMode: null, profile: { id: 'next-owner' } });
  });
  it('same-owner newer profile save suppresses the older success', async () => {
    const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValueOnce(pending.promise);
    const first = useProfileStore.getState().saveProfile(profileData('First'));
    expect(await useProfileStore.getState().saveProfile(profileData('Latest'))).toBe(true);
    pending.resolve({ error: null }); expect(await first).toBe(false);
    expect(useProfileStore.getState().profile!.display_name).toBe('Latest');
  });
  it('successful real hook shows saved only after acknowledgement', async () => {
    bill(); await mountStatus(); const pending = deferred<CloudReply>(); cloud.upsert.mockReturnValue(pending.promise);
    await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Edited' } })));
    await advance(1000); expect(status()).toBe('queued');
    await advance(800); expect(status()).toBe('saving');
    pending.resolve({ error: null }); await advance(0); expect(status()).toBe('saved');
    await advance(1800); expect(status()).toBe('idle');
  });
});


it('C1 failed hook revision remains dirty and can retry identical data', async () => {
  bill(); await mountStatus(); cloud.upsert.mockResolvedValueOnce({ error: { message: 'denied' } });
  await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill!, title: 'Retry payload' } })));
  await advance(1800); expect(status()).toBe('error');
  await act(async () => useBillStore.setState(state => ({ currentBill: { ...state.currentBill! } })));
  await advance(1800); expect(status()).toBe('saved');
  expect(cloud.upsert).toHaveBeenCalledTimes(2);
});


it.each(['signed out', 'unconfigured'])('C1 local profile storage failure reports failure in %s mode', async mode => {
  if (mode === 'signed out') useAuthStore.setState({ user: null });
  else cloud.configured = false;
  const prior = { id: 'local-owner', ...profileData('Previous') };
  useProfileStore.setState({ profile: prior });
  const storage = localStorage;
  vi.stubGlobal('localStorage', {
    getItem: storage.getItem.bind(storage), removeItem: storage.removeItem.bind(storage), clear: storage.clear.bind(storage),
    setItem: () => { throw new Error('synthetic quota'); },
  });
  expect(await useProfileStore.getState().saveProfile(profileData('Retain draft'))).toBe(false);
  expect(useProfileStore.getState()).toMatchObject({ error: 'synthetic quota', isLoading: false, saveMode: null, profile: prior });
  expect(cloud.upsert).not.toHaveBeenCalled();
});

it('C1 owner change before timer dispatch returns cancelled without sending', async () => {
  bill(); const saving = useBillStore.getState().saveBillToCloud();
  useAuthStore.setState({ user: { ...owner, id: 'different-owner' } as never });
  await advance(800); expect((await saving).status).toBe('cancelled');
  expect(cloud.upsert).not.toHaveBeenCalled();
});


describe('D3.2C2A queue and hydrate regressions', () => {
  it('three queued revisions coalesce; every superseded caller settles', async () => {
    const a = bill();
    const first = useBillStore.getState().saveBillToCloud(a);
    const second = useBillStore.getState().saveBillToCloud({ ...a, title: 'v2' });
    const third = useBillStore.getState().saveBillToCloud({ ...a, title: 'v3' });
    expect((await first).status).toBe('superseded');
    expect((await second).status).toBe('superseded');
    await advance(800); expect((await third).status).toBe('saved');
    expect(cloud.upsert).toHaveBeenCalledTimes(1);
    expect(cloud.upsert.mock.calls[0][1].data.title).toBe('v3');
  });

  it('captures an immutable nested payload', async () => {
    const a = bill(); const price = a.items[0].price;
    const saving = useBillStore.getState().saveBillToCloud(a);
    a.items[0].price = 7;
    await advance(800); expect((await saving).status).toBe('saved');
    expect(cloud.upsert.mock.calls[0][1].data.items[0].price).toBe(price);
  });

  it('does not dedupe an old acknowledged payload while a newer write is in flight', async () => {
    const a = bill(); const initial = useBillStore.getState().saveBillToCloud(a);
    await advance(800); await initial;
    const network = deferred<CloudReply>(); cloud.upsert.mockReturnValueOnce(network.promise);
    const newer = useBillStore.getState().saveBillToCloud({ ...a, title: 'v2' }); await advance(800);
    const revert = useBillStore.getState().saveBillToCloud(a); await advance(800);
    expect(cloud.upsert).toHaveBeenCalledTimes(2);
    network.resolve({ error: null }); await advance(0);
    expect((await newer).status).toBe('saved'); expect((await revert).status).toBe('saved');
    expect(cloud.upsert.mock.calls.map(call => call[1].data.title)).toEqual([a.title, 'v2', a.title]);
  });

  it('timeout settles queued and in-flight callers; retry waits for the physical lock', async () => {
    const a = bill(); const network = deferred<CloudReply>(); cloud.upsert.mockReturnValueOnce(network.promise);
    const first = useBillStore.getState().saveBillToCloud(a); await advance(800);
    const second = useBillStore.getState().saveBillToCloud({ ...a, title: 'v2' });
    await advance(30_000);
    expect((await first).status).toBe('error'); expect((await second).status).toBe('error');
    const retry = useBillStore.getState().saveBillToCloud({ ...a, title: 'v2' });
    await advance(800); expect(cloud.upsert).toHaveBeenCalledTimes(1);
    network.resolve({ error: null }); await advance(0);
    expect((await retry).status).toBe('saved'); expect(cloud.upsert).toHaveBeenCalledTimes(2);
  });

  it('reset settles all callers and a same-owner new session cannot bypass an old physical lock', async () => {
  const a = bill();

  const network = deferred<CloudReply>();

  cloud.upsert.mockReturnValueOnce(network.promise);

  const first = useBillStore.getState().saveBillToCloud(a);

  await advance(800);

  const second = useBillStore.getState().saveBillToCloud({
    ...a,
    title: 'v2',
  });

  useBillStore.getState().resetSessionState();

  expect((await first).status).toBe('cancelled');
  expect((await second).status).toBe('cancelled');

  expect(
    useBillStore.getState().persistenceHydration
  ).toBe('pending');

  // Saving before establishing the new session is forbidden.
  expect(
    (
      await useBillStore.getState().saveBillToCloud({
        ...a,
        title: 'Blocked before activation',
      })
    ).status
  ).toBe('skipped');

  // Establish a verified new session for the same owner.
  useBillStore.getState().activatePersistenceOwner(owner.id);

  expect(
    useBillStore.getState().persistenceHydration
  ).toBe('ready');

  expect(
    useBillStore.getState().persistenceOwner
  ).toEqual({
    kind: 'account',
    id: owner.id,
  });

  const third = useBillStore.getState().saveBillToCloud({
    ...a,
    title: 'v3',
  });

  await advance(800);

  expect(cloud.upsert).toHaveBeenCalledTimes(1);

  network.resolve({ error: null });

  await advance(0);

  expect((await third).status).toBe('saved');

  expect(cloud.upsert).toHaveBeenCalledTimes(2);

  expect(
    cloud.upsert.mock.calls[1][1].data.title
  ).toBe('v3');
});

  it('History button flushes every pending bill and fetches only after acknowledgement', async () => {
    const a = bill(); void useBillStore.getState().saveBillToCloud(a);
    const b = bill(); void useBillStore.getState().saveBillToCloud(b);
    const network = deferred<CloudReply>(); cloud.upsert.mockReturnValue(network.promise);

    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root!.render(<HistoryPage onBack={() => {}} onOpenBill={() => {}} />));
    const button = host.querySelector('button[title]') as HTMLButtonElement;
    await act(async () => button.click());
    expect(cloud.upsert).toHaveBeenCalledTimes(2); expect(cloud.history).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
    await act(async () => network.resolve({ error: null }));
    expect(cloud.history).toHaveBeenCalledTimes(1); expect(button.disabled).toBe(false);
  });

  it.each(['failure', 'timeout'])('manual sync %s retains local history and never fetches stale cloud', async outcome => {
    bill(); useBillStore.getState().updateBillTitle('Dirty local');
    if (outcome === 'timeout') cloud.upsert.mockReturnValue(deferred<CloudReply>().promise);
    else cloud.upsert.mockResolvedValue({ error: { message: 'denied' } });
    const syncing = useBillStore.getState().syncHistory();
    await advance(30_000); expect(await syncing).toBe(false);
    expect(cloud.history).not.toHaveBeenCalled();
    expect(useBillStore.getState().history[0].title).toBe('Dirty local');
  });

  it('a refresh begun after a failed save retains dirty rows even when absent from cloud', async () => {
    bill(); cloud.upsert.mockResolvedValue({ error: { message: 'offline' } });
    useBillStore.getState().updateBillTitle('Keep this'); await advance(800);
    await useBillStore.getState().fetchUserBills(true);
    expect(useBillStore.getState().history[0].title).toBe('Keep this');
    expect(useBillStore.getState().syncError).toContain('local');
  });

  it('verifies a complete owned cloud read after a fresh session without writing the bill', async () => {
    const saved = baselineBill({ id: 'owned-reload', user_id: owner.id });
    cloud.history.mockResolvedValueOnce(historyReply([{ id: saved.id, user_id: owner.id,
      data: { ...saved, __historyProjection: true }, secure_confirmed_transfer_keys: ['b>a:60000'] }]));
    await useBillStore.getState().fetchUserBills(true);
    expect(verifiedOwnedLegacyLedgerRevision(owner.id, saved.id)).toBeUndefined();
    const projection = useBillStore.getState().history[0];
    expect(useBillStore.getState().historySecurePayments[saved.id]).toEqual({ bill: projection, keys: ['b>a:60000'] });
    expect(projection.settled_transfers).toEqual([]);
    cloud.profile.mockResolvedValueOnce({ data: { id: saved.id, user_id: owner.id, data: saved }, error: null });
    await useBillStore.getState().loadBillFromHistory(saved.id);
    const loaded = useBillStore.getState().currentBill!;
    expect(verifiedOwnedLegacyLedgerRevision(owner.id, saved.id)).toBe(billSaveRevision(loaded));
    expect(loaded).not.toHaveProperty('secure_confirmed_transfer_keys');
    expect(cloud.upsert).not.toHaveBeenCalled();
  });

  it('load A cannot replace cached B selected while A is pending', async () => {
    const network = deferred<CloudReply>(); cloud.profile.mockReturnValue(network.promise);
    const a = baselineBill({ id: 'load-a' }); const b = baselineBill({ id: 'load-b' });
    useBillStore.setState({ history: [b] });
    const loading = useBillStore.getState().loadBillFromHistory(a.id);
    await useBillStore.getState().loadBillFromHistory(b.id);
    network.resolve({ data: { id: a.id, user_id: owner.id, data: a }, error: null }); await loading;
    expect(useBillStore.getState().currentBill!.id).toBe(b.id);
    expect(verifiedOwnedLegacyLedgerRevision(owner.id, a.id)).toBeUndefined();
  });

  it('newest forced fetch wins and an older finally cannot unlock a newer fetch', async () => {
    const old = deferred<CloudReply>(); const latest = deferred<CloudReply>();
    cloud.history.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const first = useBillStore.getState().fetchUserBills(true);
    const second = useBillStore.getState().fetchUserBills(true);
    expect(await second).toBe(false);
    old.resolve(historyReply()); await first;
    const latestFetch = useBillStore.getState().fetchUserBills(true);
    expect(cloud.history).toHaveBeenCalledTimes(2);
    const a = baselineBill({ id: 'latest-fetch' });
    latest.resolve(historyReply([{ id: a.id, data: a }])); await latestFetch;
    expect(useBillStore.getState().history[0].id).toBe(a.id);
  });

  it('A logout B login rejects late bill/profile responses and preserves B cooldown ownership', async () => {
    const oldBills = deferred<CloudReply>(); const oldProfile = deferred<CloudReply>();
    cloud.history.mockReturnValueOnce(oldBills.promise); cloud.profile.mockReturnValueOnce(oldProfile.promise);
    const first = useBillStore.getState().fetchUserBills(true);
    const profile = useProfileStore.getState().fetchProfile();
    useBillStore.getState().resetSessionState(); useProfileStore.getState().clearProfile();
    useAuthStore.setState({ user: { ...owner, id: 'B' } as never });
    cloud.profile.mockResolvedValue({ data: { id: 'B', ...profileData('B name') }, error: null });
    await useProfileStore.getState().fetchProfile();
    await useBillStore.getState().fetchUserBills(true);
    oldBills.resolve(historyReply([{ id: 'A bill', data: baselineBill() }]));
    oldProfile.resolve({ data: { id: owner.id, ...profileData('A name') }, error: null });
    await Promise.all([first, profile]);
    expect(useBillStore.getState().history).toEqual([]);
    expect(useProfileStore.getState().profile?.display_name).toBe('B name');
  });

  it('profile reset settles pending save and fetch without waiting for network', async () => {
    cloud.profile.mockReturnValue(deferred<CloudReply>().promise);
    cloud.upsert.mockReturnValue(deferred<CloudReply>().promise);
    const fetching = useProfileStore.getState().fetchProfile();
    const saving = useProfileStore.getState().saveProfile(profileData('Retain'));
    useProfileStore.getState().clearProfile();
    expect(await saving).toBe(false); await fetching;
    expect(JSON.parse(localStorage.getItem('fairshare_profile_recovery:' + owner.id)!).display_name).toBe('Retain');
  });

  it('profile hydrate cannot replace groups edited during the request', async () => {
    const network = deferred<CloudReply>(); cloud.profile.mockReturnValue(network.promise);
    const fetching = useProfileStore.getState().fetchProfile();
    bill(); useBillStore.getState().saveCurrentMembersAsGroup('Local group');
    network.resolve({ data: { id: owner.id, ...profileData(), member_groups: [] }, error: null }); await fetching;
    expect(useBillStore.getState().savedGroups[0].name).toBe('Local group');
  });

  it('subscription guards reject old callbacks after local edit, navigation, and reset', () => {
    bill(); const editGuard = captureBillHydrationGuard();
    useBillStore.getState().updateBillTitle('Local'); expect(editGuard()).toBe(false);
    const navigationGuard = captureBillHydrationGuard(); bill(); expect(navigationGuard()).toBe(false);
    const sessionGuard = captureBillHydrationGuard(); useBillStore.getState().resetSessionState();
    expect(sessionGuard()).toBe(false);
  });
});


it('actual realtime callbacks ignore old subscriptions after cleanup and account change', async () => {
  function Realtime() { useRealtimeBills(); return null; }
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root!.render(<Realtime />));
  const callbacks = [...cloud.callbacks];
  await act(async () => {
    useBillStore.getState().resetSessionState();
    useAuthStore.setState({ user: { ...owner, id: 'B' } as never });
  });
  for (const callback of callbacks) await callback();
  expect(cloud.bills).not.toHaveBeenCalled();
  await act(async () => root!.unmount()); root = undefined; host.remove();
  for (const callback of cloud.callbacks) await callback();
  expect(cloud.bills).not.toHaveBeenCalled();
});

it('background error for A remains visible after switching to B and returning to A', async () => {
  const a = bill(); const network = deferred<CloudReply>(); cloud.upsert.mockReturnValueOnce(network.promise);
  const saving = useBillStore.getState().saveBillToCloud(a); await advance(800);
  bill(); network.resolve({ error: { message: 'A failed' } }); await saving;
  await useBillStore.getState().loadBillFromHistory(a.id); await mountStatus();
  expect(status()).toBe('error');
  expect(useBillStore.getState().cloudSaves[owner.id + ':' + a.id].error).toBe('A failed');
});

it('profile network timeout returns false, retains values, and blocks stale hydrate', async () => {
  cloud.upsert.mockReturnValue(deferred<CloudReply>().promise);
  const saving = useProfileStore.getState().saveProfile(profileData('Keep timeout values'));
  await advance(30_000); expect(await saving).toBe(false);
  expect(useProfileStore.getState()).toMatchObject({ isLoading: false, saveMode: null });
  cloud.profile.mockResolvedValue({ data: { id: owner.id, ...profileData('Old cloud') }, error: null });
  await useProfileStore.getState().fetchProfile();
  expect(useProfileStore.getState().profile?.display_name).toBe('Keep timeout values');
});

describe('P3.0B.1-A profile read reliability', () => {
  it('preserves the existing profile and exposes a cloud read error', async () => {
    const existing = { id: owner.id, ...profileData('Existing local profile') };
    useProfileStore.setState({ profile: existing });
    cloud.profile.mockResolvedValue({ data: null, error: { message: 'profile read denied' } });

    await useProfileStore.getState().fetchProfile();

    expect(useProfileStore.getState()).toMatchObject({
      profile: existing,
      error: 'profile read denied',
      isLoading: false,
    });
  });

  it('creates the normal default profile when the cloud profile is genuinely missing', async () => {
    cloud.profile.mockResolvedValue({ data: null, error: null });

    await useProfileStore.getState().fetchProfile();

    expect(useProfileStore.getState()).toMatchObject({
      profile: {
        id: owner.id,
        display_name: 'synthetic-owner',
        bank_name: '',
        account_number: '',
        account_holder: '',
      },
      error: null,
      isLoading: false,
    });
  });
});

it('treats a missing profile row as an empty groups profile during group hydration', async () => {
  cloud.profile.mockResolvedValue({ data: null, error: null });

  await useBillStore.getState().fetchUserGroups();

  expect(useBillStore.getState().savedGroups).toEqual([]);
  expect(useBillStore.getState().syncError).toBeNull();
  expect(console.error).not.toHaveBeenCalled();
});

it('load timeout returns without changing the active bill', async () => {
  const a = bill(); cloud.profile.mockReturnValue(deferred<CloudReply>().promise);
  const loading = useBillStore.getState().loadBillFromHistory('unresolved-load');
  await advance(30_000); await loading;
  expect(useBillStore.getState().currentBill!.id).toBe(a.id);
  expect(useBillStore.getState().syncError).toContain('unknown');
});

it('fetch started during a write cannot apply stale rows even if acknowledgement clears dirty before fetch resolves', async () => {
  const a = bill(); const write = deferred<CloudReply>(); const read = deferred<CloudReply>();
  cloud.upsert.mockReturnValue(write.promise); cloud.history.mockReturnValue(read.promise);
  useBillStore.getState().updateBillTitle('Acknowledged new title'); await advance(800);
  const fetching = useBillStore.getState().fetchUserBills(true);
  write.resolve({ error: null }); await advance(0);
  read.resolve(historyReply([{ id: a.id, data: a }])); await fetching;
  expect(useBillStore.getState().currentBill!.title).toBe('Acknowledged new title');
  expect(useBillStore.getState().history[0].title).toBe('Acknowledged new title');
});

it('profile fetch begun during a save cannot revert that save after its acknowledgement', async () => {
  const write = deferred<CloudReply>(); const read = deferred<CloudReply>();
  cloud.upsert.mockReturnValue(write.promise); cloud.profile.mockReturnValue(read.promise);
  const saving = useProfileStore.getState().saveProfile(profileData('New acknowledged profile'));
  const fetching = useProfileStore.getState().fetchProfile();
  write.resolve({ error: null }); expect(await saving).toBe(true);
  read.resolve({ data: { id: owner.id, ...profileData('Old read') }, error: null }); await fetching;
  expect(useProfileStore.getState().profile?.display_name).toBe('New acknowledged profile');
});


describe('P4 secure received bill reads', () => {
  it('revalidates cached shared bills through the secure RPC and closes revoked access', async () => {
    const shared = { ...baselineBill({ id: 'received-bill', user_id: 'other-owner' }), isSharedBill: true, shareId: 'share-id' };
    useBillStore.setState({ sharedBills: [shared], currentBill: shared });
    cloud.shares.mockResolvedValueOnce({ data: null, error: null });
    await useBillStore.getState().loadBillFromHistory(shared.id);
    expect(cloud.shares).toHaveBeenCalledWith({ p_bill_id: 'share-id' });
    expect(cloud.profile).not.toHaveBeenCalled();
    expect(useBillStore.getState().currentBill).toBeNull();
    expect(useBillStore.getState().sharedBills).toEqual([]);
  });
  it('does not fall back to direct reads when history RPC is unavailable', async () => {
    cloud.history.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(false);
    expect(cloud.bills).not.toHaveBeenCalled();
    expect(cloud.shares).not.toHaveBeenCalled();
  });
  it('cannot reopen a received bill from a read predating authoritative share removal', async () => {
    const shared = { ...baselineBill({ id: 'remote-revoked', user_id: 'other-owner' }), isSharedBill: true, shareId: 'old-share' };
    useBillStore.setState({ sharedBills: [shared], currentBill: shared });
    const response = deferred<CloudReply>(); cloud.shares.mockReturnValueOnce(response.promise);
    const loading = useBillStore.getState().loadBillFromHistory(shared.id);
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    response.resolve({ data: { id: shared.shareId, bill: { id: shared.id, user_id: shared.user_id, data: shared } }, error: null });
    await loading;
    expect(useBillStore.getState().sharedBills).toEqual([]);
    expect(useBillStore.getState().currentBill).toBeNull();
    expect(useBillStore.getState().syncError).toBeNull();
  });
  it('clears active received bill when authoritative history no longer lists it', async () => {
    const shared = { ...baselineBill({ id: 'revoked-bill', user_id: 'other-owner' }), isSharedBill: true, shareId: 'share-id' };
    useBillStore.setState({ sharedBills: [shared], currentBill: shared });
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    expect(useBillStore.getState().currentBill).toBeNull();
    expect(useBillStore.getState().sharedBills).toEqual([]);
  });
});


describe('P4 stable member identity', () => {
  it('updates only explicit owner identity without changing financial references', () => {
    const base = baselineBill({ id: 'stable-member', user_id: owner.id });
    const guest = { id: 'guest', name: 'Owner', email: owner.email, avatarColor: 'bg-blue-500', avatar_url: 'same-avatar' };
    const self = { id: 'stable-self', userId: owner.id, name: 'Old name', avatarColor: 'bg-blue-500' };
    const items = [{ id: 'i', name: 'Item', price: 10, quantity: 1, assignedMemberIds: [guest.id, self.id] }];
    const expenses = [{ id: 'e', title: 'Stage', time: '12:00', payerId: self.id, participantIds: [guest.id, self.id], items, taxPercent: 0, tipPercent: 0 }];
    const original = { ...base, members: [guest, self], timelineMembers: [guest, self], items, expenses, paidByMemberId: self.id };
    useProfileStore.setState({ profile: { id: owner.id, ...profileData('Owner'), avatar_url: 'same-avatar' } });
    useBillStore.setState({ currentBill: original });
    useBillStore.getState().syncProfileToMember();
    const result = useBillStore.getState().currentBill!;
    expect(result.members[0]).toEqual(guest);
    expect(result.members[1]).toMatchObject({ id: self.id, userId: owner.id, name: 'Owner' });
    expect(result.timelineMembers?.[1].id).toBe(self.id);
    expect(result.items).toBe(items);
    expect(result.expenses).toBe(expenses);
    expect(result.paidByMemberId).toBe(self.id);
  });

  it('does not adopt a same-name guest or add a new participant to an existing bill', () => {
    const guest = { id: 'guest-only', name: 'Owner', avatarColor: 'bg-blue-500' };
    const original = { ...baselineBill({ id: 'guest-only-bill', user_id: owner.id }), members: [guest] };
    useProfileStore.setState({ profile: { id: owner.id, ...profileData('Owner') } });
    useBillStore.setState({ currentBill: original });
    useBillStore.getState().ensureCurrentUserMember();
    expect(useBillStore.getState().currentBill).toBe(original);
  });

  it('does not synchronize a received bill or rekey a member through updateMember', () => {
    const original = baselineBill({ id: 'stable-update', user_id: owner.id });
    useBillStore.setState({ currentBill: original });
    useBillStore.getState().updateMember(original.members[0].id, { id: 'replacement' });
    expect(useBillStore.getState().currentBill).toBe(original);
    const shared = { ...original, user_id: 'other-owner', isSharedBill: true };
    useBillStore.setState({ currentBill: shared });
    useBillStore.getState().syncProfileToMember();
    useBillStore.getState().ensureCurrentUserMember();
    expect(useBillStore.getState().currentBill).toBe(shared);
  });

  it('does not synchronize ambiguous duplicate account claims', () => {
    const original = { ...baselineBill({ id: 'ambiguous-self', user_id: owner.id }), members: [
      { id: 'first', userId: owner.id, name: 'First', avatarColor: 'bg-blue-500' },
      { id: 'second', userId: owner.id, name: 'Second', avatarColor: 'bg-blue-500' },
    ] };
    useProfileStore.setState({ profile: { id: owner.id, ...profileData('New name') } });
    useBillStore.setState({ currentBill: original });
    useBillStore.getState().syncProfileToMember();
    expect(useBillStore.getState().currentBill).toBe(original);
  });
});

describe('P4 History R2 startup reliability', () => {
  it('retries startup with cached owned history after blank workspace initialization', async () => {
    const cached = { ...baselineBill({ id: 'cached' }), __historyProjection: true };
    useBillStore.setState({ history: [cached], historyFetchState: 'idle' });
    const first = deferred<CloudReply>(); const second = deferred<CloudReply>();
    cloud.history.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    sessionStorage.setItem('fairshare_last_bills_fetch_time:' + owner.id, String(Date.now()));
    const fetching = useBillStore.getState().fetchUserBills();
    useBillStore.getState().initializeNewBill();
    first.resolve(historyReply()); await advance(0);
    expect(cloud.history).toHaveBeenCalledTimes(2);
    second.resolve(historyReply([{ id: 'cached', data: cached }]));
    expect(await fetching).toBe(true);
    expect(useBillStore.getState().syncError).toBeNull();
    expect(useBillStore.getState().history.map(bill => bill.id)).toEqual(['cached']);
  });
  it('discards a cold read invalidated by empty workspace initialization and retries once', async () => {
    const first = deferred<CloudReply>(); const second = deferred<CloudReply>();
    cloud.history.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    useBillStore.getState().initializeNewBill();
    const blank = useBillStore.getState().currentBill;
    first.resolve(historyReply([{ id: 'stale', data: baselineBill({ id: 'stale' }) }]));
    await advance(0);
    expect(cloud.history).toHaveBeenCalledTimes(2);
    expect(useBillStore.getState().history).toEqual([]);
    expect(useBillStore.getState().historyFetchState).toBe('loading');
    expect(useBillStore.getState().syncError).toBeNull();
    second.resolve(historyReply([{ id: 'fresh', data: baselineBill({ id: 'fresh' }) }]));
    expect(await fetching).toBe(true);
    expect(useBillStore.getState().history.map(bill => bill.id)).toEqual(['fresh']);
    expect(useBillStore.getState().currentBill).toBe(blank);
    expect(useBillStore.getState().historyFetchState).toBe('success');
    expect(cloud.upsert).not.toHaveBeenCalled();
  });

  it('stops after the single retry if another causal conflict occurs', async () => {
    const first = deferred<CloudReply>(); const second = deferred<CloudReply>();
    cloud.history.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    useBillStore.getState().initializeNewBill();
    first.resolve(historyReply()); await advance(0);
    useBillStore.getState().initializeNewBill();
    const latest = useBillStore.getState().currentBill;
    second.resolve(historyReply([{ id: 'stale', data: baselineBill({ id: 'stale' }) }]));
    expect(await fetching).toBe(false);
    expect(cloud.history).toHaveBeenCalledTimes(2);
    expect(useBillStore.getState().currentBill).toBe(latest);
    expect(useBillStore.getState().history).toEqual([]);
    expect(useBillStore.getState().historyFetchState).toBe('error');
  });

  it('rejects a cold retry response after a session reset', async () => {
    const first = deferred<CloudReply>(); const second = deferred<CloudReply>();
    cloud.history.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    useBillStore.getState().initializeNewBill();
    first.resolve(historyReply()); await advance(0);
    expect(cloud.history).toHaveBeenCalledTimes(2);
    useBillStore.getState().resetSessionState(); useAuthStore.setState({ user: null });
    second.resolve(historyReply([{ id: 'old-account', data: baselineBill({ id: 'old-account' }) }]));
    expect(await fetching).toBe(false);
    expect(useBillStore.getState().history).toEqual([]);
    expect(useBillStore.getState().historyFetchState).toBe('idle');
  });

  it('does not invalidate a pending history read for unchanged profile data', async () => {
    const read = deferred<CloudReply>(); cloud.history.mockReturnValueOnce(read.promise);
    const previous = useBillStore.getState();
    const fetching = previous.fetchUserBills(true);
    useBillStore.getState().syncProfileToMember();
    expect(useBillStore.getState().history).toBe(previous.history);
    expect(useBillStore.getState().savedGroups).toBe(previous.savedGroups);
    expect(useBillStore.getState().workspaceDrafts).toBe(previous.workspaceDrafts);
    read.resolve(historyReply([{ id: 'fresh', data: baselineBill({ id: 'fresh' }) }]));
    expect(await fetching).toBe(true);
    expect(cloud.history).toHaveBeenCalledTimes(1);
    expect(useBillStore.getState().syncError).toBeNull();
  });

  it('shows a single alert when the history read fails with an empty list', async () => {
    useBillStore.setState({ historyFetchState: 'error', syncError: 'Cloud refresh conflicted with local changes; local data retained.' });
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root!.render(<HistoryPage onBack={() => {}} onOpenBill={() => {}} />));
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(host.textContent).not.toContain('Cloud refresh conflicted with local changes; local data retained.');
  });
});

describe('D3.2C2B owned deletion and read acknowledgement', () => {
  function seedOwned() {
    const value = baselineBill({ id: `owned-delete-${++sequence}`, user_id: owner.id });
    applyRemoteBillUpdate(() => ({ currentBill: value, history: [value], workspaceDrafts: { SINGLE: value } }));
    return value;
  }
  function beginDelete(value = seedOwned()) {
    const reply = deferred<CloudReply>();
    cloud.deleteOwned.mockReturnValueOnce(reply.promise);
    const removing = useBillStore.getState().deleteBillFromHistory(value.id);
    const acknowledge = () => reply.resolve({ data: [{ id: value.id }], error: null });
    return { value, removing, acknowledge };
  }
  it('rejects explicit saves of a lossy History projection at the write boundary', async () => {
    const projected = { ...seedOwned(), __historyProjection: true };
    applyRemoteBillUpdate(() => ({ currentBill: projected, history: [projected] }));
    expect((await useBillStore.getState().saveBillToCloud(projected)).status).toBe('error');
    expect((await useBillStore.getState().saveBillToHistory()).status).toBe('error');
    await advance(800);
    expect(cloud.upsert).not.toHaveBeenCalled();
  });
  it('does not acknowledge manual sync when a concurrent History read skips its refresh', async () => {
    const read = deferred<CloudReply>(); cloud.history.mockReturnValueOnce(read.promise);
    const pending = useBillStore.getState().fetchUserBills(true);
    expect(await useBillStore.getState().syncHistory()).toBe(false);
    read.resolve(historyReply()); expect(await pending).toBe(true);
  });
  it.each([{ data: null, error: { message: 'denied' } }, { data: [], error: null }, { data: [{ id: 'wrong-id' }], error: null }])('retains the local bill when deletion lacks an exact acknowledgement (%j)', async response => {
    const value = seedOwned(); cloud.deleteOwned.mockResolvedValueOnce(response);
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(false);
    expect(useBillStore.getState().history).toEqual([value]);
    expect(useBillStore.getState().currentBill).toBe(value);
  });
  it('waits for owner-scoped delete acknowledgement and retires only the deleted workspace', async () => {
    const value = seedOwned(); const other = baselineBill({ id: 'keep-other-draft', mode: 'TIMELINE', user_id: owner.id });
    applyRemoteBillUpdate(state => ({ workspaceDrafts: { ...state.workspaceDrafts, TIMELINE: other } }));
    const { removing, acknowledge } = beginDelete(value);
    expect(cloud.deleteOwned).toHaveBeenCalledWith('bills', 'id', value.id, 'user_id', owner.id, 'id');
    expect(useBillStore.getState().history).toContain(value);
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(false);
    expect((await useBillStore.getState().saveBillToCloud(value)).status).toBe('error');
    acknowledge(); expect(await removing).toBe(true);
    const state = useBillStore.getState();
    expect(state.history).toEqual([]); expect(state.currentBill?.id).not.toBe(value.id);
    expect(state.workspaceDrafts.SINGLE).toBe(state.currentBill);
    expect(state.workspaceDrafts.TIMELINE).toBe(other);
    expect((await state.saveBillToCloud(value)).status).toBe('error');
    expect(cloud.upsert).not.toHaveBeenCalled();
  });
  it('refuses deletion while an earlier local write is queued', async () => {
    const value = seedOwned(); const saving = useBillStore.getState().saveBillToCloud(value);
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(false);
    expect(cloud.deleteOwned).not.toHaveBeenCalled();
    await advance(800); expect((await saving).status).toBe('saved');
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(true);
  });
  it('keeps the physical delete lock after timeout and reconciles a late ack', async () => {
    const { value, removing, acknowledge } = beginDelete();
    await advance(30_000); expect(await removing).toBe(false);
    expect(useBillStore.getState().history).toContain(value);
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(false);
    expect(cloud.deleteOwned).toHaveBeenCalledTimes(1);
    acknowledge(); await advance(0);
    expect(useBillStore.getState().history).toEqual([]);
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(true);
  });
  it('retains new edits made while deletion is outstanding until explicit retry', async () => {
    const { value, removing, acknowledge } = beginDelete();
    useBillStore.getState().updateBillTitle('New local edit');
    acknowledge(); expect(await removing).toBe(false);
    expect(useBillStore.getState().currentBill?.title).toBe('New local edit');
    expect(useBillStore.getState().history[0]?.title).toBe('New local edit');
    expect(cloud.upsert).not.toHaveBeenCalled();
    cloud.deleteOwned.mockResolvedValueOnce({ data: [], error: null });
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(true);
  });
  it('does not reintroduce a deleted row from a History request started before its acknowledgement', async () => {
    const value = seedOwned(); const read = deferred<CloudReply>(); cloud.history.mockReturnValueOnce(read.promise);
    const fetching = useBillStore.getState().fetchUserBills(true);
    expect(await useBillStore.getState().deleteBillFromHistory(value.id)).toBe(true);
    read.resolve(historyReply([{ id: value.id, user_id: owner.id, data: value }]));
    expect(await fetching).toBe(false); expect(useBillStore.getState().history).toEqual([]);
  });
  it('preserves a pending deletion when a concurrent cloud list omits the row', async () => {
    const { value, removing, acknowledge } = beginDelete();
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    expect(useBillStore.getState().history).toContain(value);
    acknowledge(); expect(await removing).toBe(true);
  });
  it('cannot apply a previous-account delete completion to a new session', async () => {
    const { removing, acknowledge } = beginDelete();
    useBillStore.getState().resetSessionState();
    useAuthStore.setState({ user: { id: 'different-delete-owner', user_metadata: {} } as never });
    useBillStore.getState().activatePersistenceOwner('different-delete-owner');
    const other = baselineBill({ id: 'new-session-bill', user_id: 'different-delete-owner' });
    applyRemoteBillUpdate(() => ({ currentBill: other, history: [other] }));
    acknowledge(); expect(await removing).toBe(false);
    expect(useBillStore.getState().history).toEqual([other]);
  });
});

describe('P4 atomic sharing', () => {
  const shareId = '10000000-0000-4000-8000-000000000001';
  const receiver = '20000000-0000-4000-8000-000000000002';
  const received = () => ({ ...baselineBill({ id: 'received-p4', user_id: 'other-owner' }), isSharedBill: true, shareId });
  it('uses the save queue before atomic sharing and treats zero inserts as success', async () => {
    const value = bill();
    cloud.shareWrite.mockResolvedValueOnce({ data: 0, error: null });
    const saving = useBillStore.getState().shareBillWithFriends(value.id, [receiver, receiver]);
    expect(cloud.shareWrite).not.toHaveBeenCalled();
    await advance(800);
    expect(await saving).toBe(true);
    expect(cloud.shareWrite).toHaveBeenCalledTimes(1);
    expect(cloud.shareWrite).toHaveBeenCalledWith({ p_bill_id: value.id, p_receiver_ids: [receiver] });
  });
  it('rejects stale bill IDs and received bills without a share mutation', async () => {
    bill();
    expect(await useBillStore.getState().shareBillWithFriends('wrong-id', [receiver])).toBe(false);
    const shared = received(); useBillStore.setState({ currentBill: shared, sharedBills: [shared] });
    expect(await useBillStore.getState().shareBillWithFriends(shared.id, [receiver])).toBe(false);
    expect(cloud.shareWrite).not.toHaveBeenCalled();
  });
  it('does not send a share after the active bill changes during the save', async () => {
    const value = bill(); const write = deferred<CloudReply>(); cloud.upsert.mockReturnValueOnce(write.promise);
    const saving = useBillStore.getState().shareBillWithFriends(value.id, [receiver]);
    await advance(800); bill(); write.resolve({ error: null });
    expect(await saving).toBe(false); expect(cloud.shareWrite).not.toHaveBeenCalled();
  });
  it('preserves the received bill until removal is acknowledged and closes its active view', async () => {
    const shared = received(); useBillStore.setState({ currentBill: shared, sharedBills: [shared] });
    const reply = deferred<CloudReply>(); cloud.shareRemove.mockReturnValueOnce(reply.promise);
    const removing = useBillStore.getState().deleteSharedBill(shared.id);
    expect(useBillStore.getState().sharedBills).toEqual([shared]);
    reply.resolve({ data: true, error: null }); expect(await removing).toBe(true);
    expect(cloud.shareRemove).toHaveBeenCalledTimes(1);
    expect(cloud.shareRemove).toHaveBeenCalledWith({ p_share_id: shareId });
    expect(useBillStore.getState().sharedBills).toEqual([]);
    expect(useBillStore.getState().currentBill).toBeNull();
  });
  it('retains the received bill after RPC failure', async () => {
    const shared = received(); useBillStore.setState({ currentBill: shared, sharedBills: [shared] });
    cloud.shareRemove.mockResolvedValueOnce({ data: null, error: { code: 'network' } });
    expect(await useBillStore.getState().deleteSharedBill(shareId)).toBe(false);
    expect(useBillStore.getState().sharedBills).toEqual([shared]);
    expect(useBillStore.getState().currentBill).toBe(shared);
  });
  it('does not let a late received-bill read restore removed access', async () => {
    const shared = received(); useBillStore.setState({ currentBill: shared, sharedBills: [shared] });
    const read = deferred<CloudReply>(); cloud.shares.mockReturnValueOnce(read.promise);
    const loading = useBillStore.getState().loadBillFromHistory(shared.id);
    expect(await useBillStore.getState().deleteSharedBill(shareId)).toBe(true);
    read.resolve({ data: { id: shareId, bill: { id: shared.id, user_id: shared.user_id, data: shared } }, error: null });
    await loading;
    expect(useBillStore.getState().sharedBills).toEqual([]);
    expect(useBillStore.getState().currentBill).toBeNull();
  });
});

 it('rejects legacy writes for a versioned document without changing its financial metadata', async () => {
   const value = { ...baselineBill({ user_id: owner.id }), calculationVersion: 'fairshare-financial-v2.0.0', taxBase: 'SUBTOTAL' as const };
   useBillStore.setState({ currentBill: value, history: [value] });
   const store = useBillStore.getState();
   store.updateBillTitle('changed'); store.updateTax(20); store.updateTip(10);
   store.updateCurrency('RUB'); store.setBillMode('TIMELINE'); store.clearAllItems();
   store.addExpense(); store.addMember('New');
   expect(useBillStore.getState().currentBill).toEqual(value);
   expect((await store.saveBillToCloud(value)).status).toBe('error');
   await advance(1500);
   expect(cloud.upsert).not.toHaveBeenCalled();
 });

 it('never sends versioned documents through legacy autosave or the legacy save RPC', async () => {
   const value = { ...bill(), calculationVersion: 'fairshare-financial-v2.0.0', taxBase: 'SUBTOTAL' as const };
   const save = vi.fn(realSave);
   useBillStore.setState({ currentBill: value, saveBillToCloud: save });
   await mountStatus();
   await act(async () => useBillStore.setState({ currentBill: { ...value, title: 'Read-only refresh' } }));
   await advance(2000);
   expect(status()).toBe('idle');
   expect(save).not.toHaveBeenCalled();
   expect((await realSave(value)).status).toBe('error');
   expect(cloud.upsert).not.toHaveBeenCalled();
 });


describe('P6.5 received versioned financial projections', () => {
  const shareId = '30000000-0000-4000-8000-000000000003';
  const billId = 'received-v2';
  const senderId = '20000000-0000-4000-8000-000000000002';
  const item = { id: 'item', name: 'Test', price: '0.02', quantity: '1', assignedMemberIds: ['a', 'b'] };
  const raw = (mode: 'SINGLE' | 'TIMELINE' = 'SINGLE') => ({
    calculationVersion: 'fairshare-financial-v2.0.0', currency: 'RUB', mode,
    splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL_PLUS_SERVICE',
    members: [{ id: 'a', name: 'Owner', userId: senderId }, { id: 'b', name: 'Receiver', userId: owner.id }],
    ...(mode === 'SINGLE' ? { items: [item], paidByMemberId: 'a', tipPercent: '0', taxPercent: '0', expenses: [] } : {
      items: [], expenses: [{ id: 'e', payerId: 'a', participantIds: ['a', 'b'],
        taxBase: 'SUBTOTAL', tipPercent: '0', taxPercent: '0', items: [item] }],
    }),
  });
  const response = (data: Record<string, unknown>) => ({ id: shareId, sender: { display_name: 'Owner' },
    bill: { id: billId, user_id: senderId, title: 'Shared receipt', created_at: '2026-11-11T09:00:00Z', data,
      transfer_confirmations: { stale: { payerConfirmed: true, receiverConfirmed: true } }, settled_transfers: ['stale'] } });
  const expectExact = (bill: unknown) => {
    const financial = resolveFinancialBill(bill);
    expect(financial.kind).toBe('v2');
    if (financial.kind !== 'v2') throw new Error('Expected V2 result');
    expect(financial.result.status).toBe('complete');
    expect(financial.result.totals?.total).toBe(2n);
    expect(financial.result.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: 1n }]);
  };
  it.each(['SINGLE', 'TIMELINE'] as const)('preserves %s exact amounts in History and secure detail reads', async mode => {
    const received = response(raw(mode));
    cloud.history.mockResolvedValueOnce(historyReply([], [received]));
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    const listed = useBillStore.getState().sharedBills[0];
    expect(listed).toMatchObject({ id: billId, user_id: senderId, isSharedBill: true, shareId, mode,
      title: 'Shared receipt', date: received.bill.created_at, transfer_confirmations: {}, settled_transfers: [] });
    expectExact(listed);
    cloud.shares.mockResolvedValueOnce({ data: received, error: null });
    await useBillStore.getState().loadBillFromHistory(shareId);
    const loaded = useBillStore.getState().currentBill;
    expect(loaded).toMatchObject({ id: billId, user_id: senderId, isSharedBill: true, shareId, mode,
      title: 'Shared receipt', date: received.bill.created_at, transfer_confirmations: {}, settled_transfers: [] });
    expectExact(loaded);
    useBillStore.getState().updateTax(15);
    expect(useBillStore.getState().currentBill).toEqual(loaded);
    expect((await useBillStore.getState().saveBillToCloud()).status).toBe('skipped');
    expect(await useBillStore.getState().shareBillWithFriends(billId, [senderId])).toBe(false);
    expect(cloud.upsert).not.toHaveBeenCalled();
    expect(cloud.shareWrite).not.toHaveBeenCalled();
  });
  it.each([
    { ...raw(), calculationVersion: 'future' },
    { ...raw(), calculationVersion: null },
    { ...raw(), items: [{ ...item, price: 0.02 }] },
  ])('withholds invalid received transport without legacy fallback', async data => {
    const received = response(data);
    cloud.history.mockResolvedValueOnce(historyReply([], [received]));
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    expect(resolveFinancialBill(useBillStore.getState().sharedBills[0]).kind).toBe('invalid');
    cloud.shares.mockResolvedValueOnce({ data: received, error: null });
    await useBillStore.getState().loadBillFromHistory(shareId);
    expect(resolveFinancialBill(useBillStore.getState().currentBill).kind).toBe('invalid');
    expect(useBillStore.getState().currentBill?.calculationVersion).toBe(data.calculationVersion);
    expect(cloud.upsert).not.toHaveBeenCalled();
  });
  it('clears received V2 access on revocation', async () => {
    const received = response(raw());
    cloud.history.mockResolvedValueOnce(historyReply([], [received]));
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    cloud.shares.mockResolvedValueOnce({ data: received, error: null });
    await useBillStore.getState().loadBillFromHistory(billId);
    expectExact(useBillStore.getState().currentBill);
    cloud.shares.mockResolvedValueOnce({ data: null, error: null });
    await useBillStore.getState().loadBillFromHistory(billId);
    expect(useBillStore.getState().currentBill).toBeNull();
    expect(useBillStore.getState().sharedBills).toEqual([]);
  });
});
