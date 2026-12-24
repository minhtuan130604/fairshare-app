// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newFinancialDraft } from '../lib/financialCreateV2';
import { financialSaveRecovery, parseVersionedSaveBaseline } from '../lib/financialSaveRecovery';

const mock = vi.hoisted(() => ({
  owner: '10000000-0000-4000-8000-000000000001',
  rpc: vi.fn(),
}));
vi.mock('./useAuthStore', () => ({ useAuthStore: { getState: () => ({ user: { id: mock.owner, user_metadata: {} } }) } }));
vi.mock('./useProfileStore', () => ({ useProfileStore: { getState: () => ({ profile: null }) } }));
vi.mock('../lib/supabase', () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: { user: { id: mock.owner } } }, error: null }) },
  rpc: mock.rpc,
} }));

let store: typeof import('./useBillStore').useBillStore;
const token = '10000000-0000-4000-8000-000000000002';
const lock = { request: async (_key: string, _options: unknown, task: (value: object) => Promise<unknown>) => task({}) };
async function setup(enabled = true, actions = false) {
  vi.resetModules();
  vi.stubEnv('VITE_FINANCIAL_SAVE_V2', String(enabled));
  vi.stubEnv('VITE_FINANCIAL_EDIT_V2', 'false');
  vi.stubEnv('VITE_FINANCIAL_PAYMENT_V2_PREVIEW', String(actions));
  vi.stubEnv('VITE_FINANCIAL_PAYMENT_V2_ACTIONS', String(actions));
  vi.stubEnv('VITE_FINANCIAL_AUTOSAVE_V2', 'false');
  vi.stubEnv('VITE_LEGACY_CAS_R22', 'false');
  store = (await import('./useBillStore')).useBillStore;
  store.getState().activatePersistenceOwner(mock.owner);
  store.getState().initializeNewBill('SINGLE');
  const bill = store.getState().currentBill!;
  const draft = newFinancialDraft(mock.owner, 'Owner', 'SINGLE', 'RUB');
  draft.title = 'New';
  Object.assign(draft.expenses[0].items[0], { name: 'Meal', price: '1.25' });
  return { bill, draft };
}
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear(); sessionStorage.clear();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: lock });
  mock.rpc.mockReset();
});
afterEach(() => {
  store?.getState().resetSessionState();
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllEnvs();
  localStorage.clear(); sessionStorage.clear();
});
describe('V2 creation store integration', () => {
  it('disabled Save gate cannot create V2 or call an RPC', async () => {
    const { bill, draft } = await setup(false);
    expect(await store.getState().createVersionedBill(bill, draft)).toBeNull();
    expect(store.getState().currentBill).toBe(bill);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it('does not accept linked accounts with actions closed', async () => {
    const { bill, draft } = await setup();
    draft.members.push({ id: token, accountId: token, name: 'Friend' });
    expect(await store.getState().createVersionedBill(bill, draft)).toBeNull();
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it('rejects a linked account absent from the authenticated directory', async () => {
    const { bill, draft } = await setup(true, true);
    draft.members.push({ id: token, accountId: token, name: 'Friend' });
    mock.rpc.mockResolvedValueOnce({ data: [], error: null });
    expect(await store.getState().createVersionedBill(bill, draft)).toBeNull();
    expect(mock.rpc.mock.calls.map(call => call[0])).toEqual(['fairshare_get_friend_profiles']);
    expect(store.getState().currentBill).toBe(bill);
  });
  it('keeps a rejected V2 draft across refresh and reload without recording its amount', async () => {
    const { bill, draft } = await setup();
    mock.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    const creation = store.getState().createVersionedBill(bill, draft);
    await vi.advanceTimersByTimeAsync(800);
    expect((await creation)?.status).toBe('rejected');
    const local = store.getState().currentBill!;
    expect(store.getState().recordedHistory).toEqual([]);
    const recorded = { ...local, id: 'cloud-v2', title: 'Recorded' };
    const response = { data: { owned: [{ id: recorded.id, user_id: mock.owner, data: recorded, secure_confirmed_transfer_keys: null, secure_payment_status: 'UNKNOWN', financial_payment_status_v2: 'PAID' }], received: [] }, error: null };
    mock.rpc.mockResolvedValueOnce(response);
    expect(await store.getState().fetchUserBills(true)).toBe(true);
    expect(store.getState().history.map(b => b.id)).toEqual([local.id, recorded.id]);
    expect(store.getState().historySecurePayments[recorded.id]).toEqual({ bill: store.getState().recordedHistory?.[0], keys: null, status: 'UNKNOWN', financialV2Status: 'PAID' });
    expect(store.getState().historySecurePayments[local.id]).toBeUndefined();
    expect(store.getState().recordedHistory?.map(b => b.id)).toEqual([recorded.id]);
    expect(store.getState().readVersionedSaveRecovery(local.id)?.status).toBe('rejected');
    store.getState().resetSessionState();
    store.getState().activatePersistenceOwner(mock.owner);
    expect(store.getState().recordedHistory).toEqual([]);
    mock.rpc.mockResolvedValueOnce(response);
    expect(await store.getState().fetchUserBills(true)).toBe(true);
    expect(store.getState().recordedHistory?.map(b => b.id)).toEqual([recorded.id]);
    expect(store.getState().history.some(b => b.id === local.id)).toBe(true);
    expect(store.getState().readVersionedSaveRecovery(local.id)?.status).toBe('rejected');
  });
  it('writes and publishes the exact request before RPC, preserves unknown on reload and retries same request', async () => {
    const { bill, draft } = await setup();
    mock.rpc.mockRejectedValueOnce(new Error('response lost'));
    const first = store.getState().createVersionedBill(bill, draft);
    await vi.advanceTimersByTimeAsync(0);
    const created = store.getState().currentBill!;
    expect(created.id).not.toBe(bill.id);
    const recovery = financialSaveRecovery.read(mock.owner, created.id)!;
    expect(recovery.status).toBe('pending');
    expect(mock.rpc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(800);
    expect((await first)?.status).toBe('unknown');
    const original = mock.rpc.mock.calls[0];
    expect(original[0]).toBe('fairshare_save_financial_bill_v2');
    expect(original[1]).toMatchObject({ p_bill_id: created.id, p_expected_save_revision: null, p_request_id: recovery.request.requestId });
    store.getState().resetSessionState();
    store.getState().activatePersistenceOwner(mock.owner);
    expect(store.getState().readVersionedSaveRecovery(created.id)?.request).toEqual(recovery.request);
    expect(store.getState().currentBill?.id).toBe(created.id);
    expect(mock.rpc).toHaveBeenCalledTimes(1);
    mock.rpc.mockResolvedValueOnce({ error: null, data: { billId: created.id, ownerId: mock.owner,
      requestId: recovery.request.requestId, calculationVersion: created.calculationVersion,
      saveRevisionToken: token, revisionToken: token, revisionNumber: '1', data: recovery.request.payload,
      summary: { title: 'New', currency: 'RUB', total: 1.25, memberCount: 1 } } });
    const retry = store.getState().retryVersionedBillSave(created.id, recovery.request.requestId);
    await vi.advanceTimersByTimeAsync(800);
    expect((await retry)?.status).toBe('saved');
    expect(mock.rpc.mock.calls[1]).toEqual(original);
    expect(store.getState().readVersionedSaveRecovery(created.id)?.status).toBe('saved');
    expect(store.getState().verifiedVersionedPayment).toBeNull();
    expect(store.getState().recordedHistory).toEqual([]);
    store.setState({ readVersionedSaveBaseline: async () => parseVersionedSaveBaseline({
      id: created.id, user_id: mock.owner, title: recovery.request.title,
      data: recovery.request.payload, save_revision_token: token,
    }, mock.owner, created.id) });
    expect(await store.getState().reconcileVersionedSave(created.id, recovery.request.requestId)).toBe(true);
    expect(store.getState().recordedHistory?.map(b => b.id)).toEqual([created.id]);
    expect(store.getState().readVersionedSaveRecovery(created.id)).toBeNull();
    expect(store.getState().verifiedVersionedPayment).toEqual({
      status: 'saved', ownerId: mock.owner, billId: created.id,
      revision: JSON.stringify(store.getState().currentBill),
    });
    store.setState({ readVersionedSaveBaseline: async () => null });
    expect(await store.getState().verifyVersionedBill(created.id)).toBe(false);
    expect(store.getState().verifiedVersionedPayment).toBeNull();
    store.getState().resetSessionState();
    expect(store.getState().verifiedVersionedPayment).toBeNull();
  });
});
