import { describe, expect, it } from 'vitest';
import { createFinancialPaymentClient, type FinancialPaymentTransport } from './financialPaymentClient';
import type { FinancialPaymentContext } from './financialPaymentV2';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
const payer = '00000000-0000-4000-8000-000000000001';
const receiver = '00000000-0000-4000-8000-000000000002';
const revision = '00000000-0000-4000-8000-000000000003';
const key = 'v2:RUB:62:61:125';
const context: FinancialPaymentContext = { billId: 'bill', actorId: payer, isOwner: true, financialInput: {
  calculationVersion: CALCULATION_VERSION_V2, currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', memberIds: ['a','b'],
  single: { id: 'single', payerId: 'a', servicePercent: '0', taxPercent: '0', items: [{ id: 'i', price: '1.25', quantity: '1', assignedMemberIds: ['b'] }] }, expenses: []
} };
function fixture() { return { billId: 'bill', title: 'Bill', calculationVersion: CALCULATION_VERSION_V2, revisionToken: revision, revisionNumber: 1, currency: 'RUB', minorUnitScale: 100, consentRequired: false, historicalReviewRequired: false, financialInput: structuredClone(context.financialInput), members: [{id:'a',name:'A'},{id:'b',name:'B'}], transfers: [{key,fromMemberId:'b',toMemberId:'a',amountMinor:'125',amountDecimal:'1.25',payerUserId:payer,receiverUserId:receiver,status:'pending',source:'none',locked:false,lockReason:null,historicalReviewRequired:false,payerIdentityVerified:false,receiverIdentityVerified:true,authorizationReady:true,canReport:true,canConfirm:false,canCancelReport:false,canUndoConfirmation:false}] }; }

const action = { key, revisionToken: revision, amountMinor: 125n, action: 'report' as const };
const ack = { key, revisionToken: revision, amountMinor: '125', calculationVersion: CALCULATION_VERSION_V2, status: 'reported', changed: true };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}
function setup(flags: Partial<Pick<FinancialPaymentTransport, 'previewEnabled' | 'actionsEnabled'>> = {}) {
  const state = { account: payer as string | null, epoch: 0, context: structuredClone(context) as FinancialPaymentContext | null, reads: 0, writes: 0 };
  const transport: FinancialPaymentTransport = {
    previewEnabled: true, actionsEnabled: true, ...flags,
    getAccountId: async () => state.account,
    getSessionEpoch: () => state.epoch,
    read: async () => { state.reads++; return fixture(); },
    write: async args => { state.writes++; expect(args).toEqual({ p_bill_id: 'bill', p_transfer_key: key, p_action: 'report', p_revision_token: revision }); return ack; },
  };
  return { state, transport, client: createFinancialPaymentClient(transport), current: () => state.context };
}
describe('Financial V2 secure client', () => {
  it('disabled preview does not call either RPC', async () => {
    const { state, client, current } = setup({previewEnabled:false});
    await expect(client.read(current)).rejects.toThrow('unavailable');
    await expect(client.write(current,action)).rejects.toThrow('unavailable');
    expect([state.reads,state.writes]).toEqual([0,0]);
  });
  it('preview-only blocks mutation', async () => {
    const { state, client, current } = setup({actionsEnabled:false});
    expect((await client.read(current)).transfers[0].amountMinor).toBe(125n);
    await expect(client.write(current,action)).rejects.toThrow('unavailable');
    expect([state.reads,state.writes]).toEqual([1,0]);
  });
  it('validates a fresh exact ledger then sends revision-bound arguments', async () => {
    const { state, client, current } = setup();
    expect((await client.write(current,action)).amountMinor).toBe(125n);
    expect([state.reads,state.writes]).toEqual([1,1]);
  });
  it('rejects dirty or missing context', async () => {
    const { state, client, current } = setup(); state.context=null;
    await expect(client.read(current)).rejects.toThrow('refresh required');
    await expect(client.write(current,action)).rejects.toThrow('refresh required');
    expect([state.reads,state.writes]).toEqual([0,0]);
  });
  it('rejects session mismatch before transport', async () => {
    const { state, client, current } = setup(); state.account=receiver;
    await expect(client.read(current)).rejects.toThrow('does not match');
    expect(state.reads).toBe(0);
  });
  it('does not send writes for a stale displayed token or amount', async () => {
    const { state, client, current } = setup();
    await expect(client.write(current,{...action,revisionToken:payer})).rejects.toThrow('refresh required');
    await expect(client.write(current,{...action,amountMinor:135n})).rejects.toThrow('refresh required');
    expect(state.writes).toBe(0);
  });
  it('rejects wrong role or action without mutation', async () => {
    const { state, client, current } = setup();
    await expect(client.write(current,{...action,action:'confirm'})).rejects.toThrow('not allowed');
    expect(state.writes).toBe(0);
  });
  it('rejects invalid RPC contract without legacy fallback', async () => {
    const { state, transport, client, current } = setup();
    transport.read=async()=>({ ...fixture(), calculationVersion:'legacy' });
    await expect(client.write(current,action)).rejects.toThrow('Invalid Financial V2 payment contract');
    expect(state.writes).toBe(0);
  });
  it('rejects response after context changes during read', async () => {
    const { state, transport, client, current } = setup();
    const started=deferred<void>(), flight=deferred<unknown>();
    transport.read=()=>{started.resolve();return flight.promise;};
    const result=client.read(current); await started.promise;
    state.context=null; flight.resolve(fixture());
    await expect(result).rejects.toThrow('refresh required');
  });
  it('rejects old read after invalidation even if a newer read succeeds', async () => {
    const { transport, client, current } = setup();
    const started=deferred<void>(), flight=deferred<unknown>();
    transport.read=()=>{started.resolve();return flight.promise;};
    const result=client.read(current); await started.promise; client.invalidate('bill');
    transport.read=async()=>fixture();
    expect((await client.read(current)).revisionToken).toBe(revision);
    flight.resolve(fixture()); await expect(result).rejects.toThrow('refresh required');
  });
  it('rejects an older response after a newer read without explicit invalidation', async () => {
    const { transport, client, current } = setup();
    const started=deferred<void>(), flight=deferred<unknown>();
    transport.read=()=>{started.resolve();return flight.promise;};
    const old=client.read(current); await started.promise;
    transport.read=async()=>fixture();
    expect((await client.read(current)).revisionToken).toBe(revision);
    flight.resolve(fixture()); await expect(old).rejects.toThrow('refresh required');
  });
  it('rejects same-account logout/login epoch changes before write', async () => {
    const { state, transport, client, current } = setup();
    transport.read=async()=>{state.epoch++;return fixture();};
    await expect(client.write(current,action)).rejects.toThrow('refresh required');
    expect(state.writes).toBe(0);
  });
  it('keeps bill-wide write lock across session changes until transport settles', async () => {
    const { state, transport, client, current } = setup();
    const started=deferred<void>(), flight=deferred<unknown>();
    transport.write=()=>{state.writes++;started.resolve();return flight.promise;};
    const first=client.write(current,action); await started.promise; state.epoch++;
    await expect(client.write(current,action)).rejects.toThrow('already in progress');
    await expect(client.read(current)).rejects.toThrow('already in progress');
    flight.resolve(ack); await expect(first).rejects.toThrow('refresh required');
    transport.write=async()=>ack;
    expect((await client.write(current,action)).status).toBe('reported');
    expect(state.writes).toBe(1);
  });
  it('rejects invalid acknowledgement and releases lock without retry', async () => {
    const { state, transport, client, current } = setup();
    transport.write=async()=>{state.writes++;return {...ack,amountMinor:'135'};};
    await expect(client.write(current,action)).rejects.toThrow('Invalid Financial V2 payment contract');
    expect(state.writes).toBe(1);
    expect((await client.read(current)).revisionToken).toBe(revision);
  });
  it('never retries uncertain write failures', async () => {
    const { state, transport, client, current } = setup();
    transport.write=async()=>{state.writes++;throw new Error('network timeout');};
    await expect(client.write(current,action)).rejects.toThrow('network timeout');
    expect(state.writes).toBe(1);
  });
  it('invalidates an in-flight read when a write begins', async () => {
    const { transport, client, current } = setup();
    const started=deferred<void>(), flight=deferred<unknown>();
    transport.read=()=>{started.resolve();return flight.promise;};
    const old=client.read(current); await started.promise;
    transport.read=async()=>fixture(); await client.write(current,action);
    flight.resolve(fixture()); await expect(old).rejects.toThrow('refresh required');
  });
});
