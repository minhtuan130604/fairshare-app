import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PERSISTENCE_TIMEOUT_MS } from '../store/saveQueue';

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const rpc = vi.fn();
const getSession = vi.fn();
const onAuthStateChange = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc, auth: { getSession, onAuthStateChange } } }));

const row = (status = 'pending') => ({
  key: 'transfer-1', fromMemberId: 'payer', toMemberId: 'receiver', amount: 10,
  payerUserId: 'account-a', receiverUserId: 'account-b', status,
  canReport: true, canConfirm: false,
});

describe('secure payment lifecycle', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PAYMENT_V2_PREVIEW', 'false');
    vi.stubEnv('VITE_PAYMENT_V2_ACTIONS', 'false');
    rpc.mockReset();
    onAuthStateChange.mockReset();
    getSession.mockReset();
    getSession.mockResolvedValue({ data: { session: { user: { id: 'account-a' } } }, error: null });
  });

  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetModules(); });

  it('deduplicates same-session ledger requests with the existing RPC contract', async () => {
    const flight = deferred<{ key: string }[]>();
    rpc.mockReturnValueOnce(flight.promise.then(data => ({ data, error: null })));
    const { readSecureLedger } = await import('./securePayments');
    const first = readSecureLedger('bill-1', 'account-a');
    const second = readSecureLedger('bill-1', 'account-a');
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    flight.resolve([row()]);
    await expect(first).resolves.toHaveLength(1);
    await expect(second).resolves.toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith('fairshare_get_payment_ledger', {
      p_bill_id: 'bill-1',
    });
  });

  it('seeds only the matching fresh cloud document and never extends the original cache TTL', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_FINANCIAL_SAVE_V2', 'false');
    vi.stubEnv('VITE_LEGACY_CAS_R22', 'false');
    const revision = 'a'.repeat(32);
    rpc.mockResolvedValue({ data: [{ ...row('confirmed'), financialRevision: revision }], error: null });
    const { prefetchHistoryLedger } = await import('./securePayments');
    const { bindOpeningHistoryLedger, getOpeningHistoryLedger, clearHistoryLedgers } = await import('./historyLedgerPrefetch');
    const bill = { id: 'bill-1' } as import('../types/bill').BillSession;
    await prefetchHistoryLedger(bill.id, 'account-a');
    bindOpeningHistoryLedger(bill, 'account-a', 'b'.repeat(32));
    expect(getOpeningHistoryLedger(bill, 'account-a')).toBeNull();
    bindOpeningHistoryLedger(bill, 'account-a', revision);
    expect(getOpeningHistoryLedger(bill, 'account-a')).toMatchObject([{ status: 'confirmed' }]);
    expect(getOpeningHistoryLedger({ ...bill }, 'account-a')).toBeNull();
    expect(getOpeningHistoryLedger(bill, 'account-b')).toBeNull();
    await vi.advanceTimersByTimeAsync(4900);
    await prefetchHistoryLedger(bill.id, 'account-a');
    expect(rpc).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(101);
    expect(getOpeningHistoryLedger(bill, 'account-a')).toBeNull();
    await prefetchHistoryLedger(bill.id, 'account-a');
    bindOpeningHistoryLedger(bill, 'account-a', revision);
    clearHistoryLedgers();
    expect(getOpeningHistoryLedger(bill, 'account-a')).toBeNull();
  });

  it('expires a stalled legacy read so refresh can fetch a fresh ledger', async () => {
    vi.useFakeTimers();
    const stalled = deferred<unknown[]>();
    rpc.mockReturnValueOnce(stalled.promise.then(data => ({ data, error: null })));
    const { readSecureLedger, PAYMENT_LEDGER_TIMEOUT } = await import('./securePayments');
    const outcome = expect(readSecureLedger('bill-1', 'account-a')).rejects.toBe(PAYMENT_LEDGER_TIMEOUT);
    await vi.advanceTimersByTimeAsync(PERSISTENCE_TIMEOUT_MS);
    await outcome;
    rpc.mockResolvedValueOnce({ data: [row('confirmed')], error: null });
    await expect(readSecureLedger('bill-1', 'account-a')).resolves.toMatchObject([{ status: 'confirmed' }]);
    stalled.resolve([row('pending')]);
    await vi.advanceTimersByTimeAsync(0);
    await expect(readSecureLedger('bill-1', 'account-a')).resolves.toMatchObject([{ status: 'confirmed' }]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not send a payment after a stalled preflight session check expires', async () => {
    vi.useFakeTimers();
    const session = deferred<{ data: { session: { user: { id: string } } }; error: null }>();
    getSession.mockReturnValueOnce(session.promise);
    const { writeSecurePayment } = await import('./securePayments');
    const outcome = expect(writeSecurePayment('bill-1', 'transfer-1', 'report', 'account-a'))
      .rejects.toThrow('Payment session check timed out');
    await vi.advanceTimersByTimeAsync(PERSISTENCE_TIMEOUT_MS);
    await outcome;
    session.resolve({ data: { session: { user: { id: 'account-a' } } }, error: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated or mismatched identity', async () => {
    const { readSecureLedger } = await import('./securePayments');
    await expect(readSecureLedger('bill-1')).rejects.toThrow('Authenticated account is required');
    getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'account-b' } } }, error: null });
    await expect(readSecureLedger('bill-1', 'account-a')).rejects.toThrow('does not match');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('does not repopulate cache after invalidation or let an old flight remove a new one', async () => {
    const first = deferred<unknown[]>();
    const second = deferred<unknown[]>();
    rpc.mockReturnValueOnce(first.promise.then(data => ({ data, error: null })));
    const { invalidateSecureLedger, readSecureLedger } = await import('./securePayments');
    const oldRequest = readSecureLedger('bill-1', 'account-a');
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    invalidateSecureLedger('bill-1');
    rpc.mockReturnValueOnce(second.promise.then(data => ({ data, error: null })));
    const newRequest = readSecureLedger('bill-1', 'account-a');
    first.resolve([row('reported')]);
    await expect(oldRequest).rejects.toThrow('invalidated');
    second.resolve([row('confirmed')]);
    await expect(newRequest).resolves.toMatchObject([{ status: 'confirmed' }]);
    const cached = await readSecureLedger('bill-1', 'account-a');
    expect(cached[0].status).toBe('confirmed');
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('isolates logout and login with the same account identity', async () => {
    const first = deferred<unknown[]>();
    rpc.mockReturnValueOnce(first.promise.then(data => ({ data, error: null })));
    const { readSecureLedger } = await import('./securePayments');
    const request = readSecureLedger('bill-1', 'account-a');
    first.resolve([row()]);
    await request;
    const callback = onAuthStateChange.mock.calls[0][0];
    callback('SIGNED_OUT', null);
    callback('SIGNED_IN', { user: { id: 'account-a' } });
    rpc.mockReturnValueOnce(Promise.resolve({ data: [row('confirmed')], error: null }));
    await expect(readSecureLedger('bill-1', 'account-a')).resolves.toMatchObject([{ status: 'confirmed' }]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('serializes duplicate mutations and invalidates only after RPC acknowledgement', async () => {
    vi.useFakeTimers();
    const mutation = deferred<unknown>();
    rpc.mockReturnValueOnce(mutation.promise.then(data => ({ data, error: null })));
    const { writeSecurePayment } = await import('./securePayments');
    const first = writeSecurePayment('bill-1', 'transfer-1', 'confirm', 'account-a');
    await vi.advanceTimersByTimeAsync(PERSISTENCE_TIMEOUT_MS + 1);
    await expect(writeSecurePayment('bill-1', 'transfer-1', 'undo_confirmation', 'account-a')).rejects.toThrow('already in progress');
    expect(rpc).toHaveBeenCalledTimes(1);
    mutation.resolve(row('confirmed'));
    await expect(first).resolves.toBeUndefined();
  });

  it('checks identity even on a cache hit', async () => {
    rpc.mockResolvedValueOnce({ data: [row()], error: null });
    const { readSecureLedger } = await import('./securePayments');
    await readSecureLedger('bill-1', 'account-a');
    getSession.mockResolvedValue({ data: { session: { user: { id: 'account-b' } } }, error: null });
    await expect(readSecureLedger('bill-1', 'account-a')).rejects.toThrow('does not match');
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('does not retry uncertain mutation outcomes', async () => {
    rpc.mockRejectedValueOnce(new Error('network timeout'));
    const { writeSecurePayment } = await import('./securePayments');
    await expect(writeSecurePayment('bill-1', 'transfer-1', 'confirm', 'account-a')).rejects.toThrow('network timeout');
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('does not call V1 when the V2 ledger fails', async () => {
    vi.stubEnv('VITE_PAYMENT_V2_PREVIEW', 'true');
    rpc.mockResolvedValueOnce({ data: null, error: new Error('Ledger unavailable') });
    const { readSecureLedger } = await import('./securePayments');
    await expect(readSecureLedger('bill-1', 'account-a')).rejects.toThrow('Ledger unavailable');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('fairshare_get_payment_ledger_v2', { p_bill_id: 'bill-1' });
  });

  it('blocks V2 mutations in preview and when the displayed token is absent', async () => {
    vi.stubEnv('VITE_PAYMENT_V2_PREVIEW', 'true');
    const preview = await import('./securePayments');
    await expect(preview.writeSecurePayment('bill-1', 'transfer-1', 'report', 'account-a', 'revision')).rejects.toThrow('unavailable');
    vi.stubEnv('VITE_PAYMENT_V2_ACTIONS', 'true');
    vi.resetModules();
    const enabled = await import('./securePayments');
    await expect(enabled.writeSecurePayment('bill-1', 'transfer-1', 'report', 'account-a')).rejects.toThrow('unavailable');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends the displayed V2 revision and rejects a different acknowledgement', async () => {
    vi.stubEnv('VITE_PAYMENT_V2_PREVIEW', 'true');
    vi.stubEnv('VITE_PAYMENT_V2_ACTIONS', 'true');
    const { writeSecurePayment } = await import('./securePayments');
    const token = '33333333-3333-4333-8333-333333333333';
    rpc.mockResolvedValueOnce({ data: { key: 'transfer-1', status: 'reported', revisionToken: 'other' }, error: null });
    await expect(writeSecurePayment('bill-1', 'transfer-1', 'report', 'account-a', token)).rejects.toThrow('acknowledgement');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('fairshare_set_payment_status_v2', { p_bill_id: 'bill-1', p_transfer_key: 'transfer-1', p_action: 'report', p_revision_token: token });
  });

});
