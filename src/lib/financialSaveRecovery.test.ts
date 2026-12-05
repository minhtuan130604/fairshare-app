import { describe, expect, it, vi } from 'vitest';
import { createFinancialSaveClient, createFinancialSaveRequest, type FinancialSaveOutcome, type FinancialSaveRequest } from './financialSaveClient';
import { createFinancialSaveRecovery, matchesRecoveredDocument, matchesVersionedBaseline, parseVersionedSaveBaseline } from './financialSaveRecovery';

const owner = '10000000-0000-4000-8000-000000000001';
const token = '10000000-0000-4000-8000-000000000002';
const requestId = '10000000-0000-4000-8000-000000000003';
const document = { id:'bill', title:'Test', user_id:owner, calculationVersion:'fairshare-financial-v2.0.0', mode:'SINGLE', currency:'RUB', splitMode:'ITEMIZED', taxBase:'SUBTOTAL', paidByMemberId:'a', taxPercent:'0', tipPercent:'0', members:[{id:'a',name:'A',userId:owner},{id:'b',name:'B'}], items:[{id:'i',name:'Item',price:'1.25',quantity:'1',assignedMemberIds:['b']}] };
const row = { id:document.id, user_id:owner, title:document.title, data:document, save_revision_token:token };
const request = createFinancialSaveRequest(owner, document, token, requestId);
const newer = createFinancialSaveRequest(owner, {...document,title:'New'}, token, token);
const valid = () => true;
const unknown = async (r: FinancialSaveRequest): Promise<FinancialSaveOutcome> => ({status:'unknown',request:r});
function setup() {
  const map = new Map<string,string>();
  const storage = { getItem:(key:string)=>map.get(key)??null, setItem:(key:string,value:string)=>{map.set(key,value);}, removeItem:(key:string)=>{map.delete(key);} };
  const held = new Set<string>();
  const lock = async <T>(key:string, task:()=>Promise<T>):Promise<T|undefined> => {
    if (held.has(key)) return undefined;
    held.add(key);try{return await task();}finally{held.delete(key);}
  };
  const make = () => createFinancialSaveRecovery(storage,lock);
  return {map,storage,make,outbox:make()};
}
function savedClient() {
  const ack = { billId:'bill',ownerId:owner,requestId,calculationVersion:document.calculationVersion,saveRevisionToken:token,revisionToken:token,revisionNumber:'1',data:document,summary:{title:'Test',currency:'RUB',total:1.25,memberCount:2} };
  return createFinancialSaveClient({enabled:true,accountId:async()=>owner,sessionEpoch:()=>0,write:async()=>({data:ack,error:null})});
}
describe('authoritative save baseline',()=>{
  it('captures an exact immutable document and its distinct CAS token',()=>{
    const result=parseVersionedSaveBaseline(row,owner,'bill');
    expect(result.saveRevisionToken).toBe(token);expect(result.snapshot.payload).toEqual(document);expect(Object.isFrozen(result.snapshot.payload.items)).toBe(true);
  });
  it('rejects mismatched owner, bill, title and missing token',()=>{
    for(const bad of [{...row,user_id:token},{...row,id:'other'},{...row,title:'Other'},{...row,save_revision_token:null}]) expect(()=>parseVersionedSaveBaseline(bad,owner,'bill')).toThrow();
  });
  it('rejects legacy and unsafe decimal payloads',()=>{
    expect(()=>parseVersionedSaveBaseline({...row,data:{...document,calculationVersion:undefined}},owner,'bill')).toThrow();
    expect(()=>parseVersionedSaveBaseline({...row,data:{...document,items:[{...document.items[0],price:1.25}]}},owner,'bill')).toThrow();
  });
});
describe('durable versioned save recovery',()=>{
  it('writes and verifies exact request before dispatch',async()=>{
    const {outbox}=setup();const dispatch=vi.fn(async(r:FinancialSaveRequest)=>{expect(outbox.read(owner,'bill')?.request).toEqual(r);return unknown(r);});
    expect((await outbox.save(request,valid,dispatch)).status).toBe('unknown');expect(dispatch).toHaveBeenCalledOnce();expect(outbox.read(owner,'bill')?.status).toBe('pending');
  });
  it('recovers across instances and refuses a different request until reconciliation',async()=>{
    const {outbox,make}=setup();await outbox.save(request,valid,unknown);const recovered=make();const dispatch=vi.fn(savedClient().save);
    expect((await recovered.save(newer,valid,dispatch)).status).toBe('busy');expect(dispatch).not.toHaveBeenCalled();
    expect((await recovered.save(recovered.read(owner,'bill')!.request,valid,dispatch)).status).toBe('saved');expect(dispatch).toHaveBeenCalledWith(request);
    expect(recovered.read(owner,'bill')?.status).toBe('saved');expect(await recovered.clear(owner,'bill',requestId,valid)).toBe(true);expect(recovered.read(owner,'bill')).toBeNull();
  });
  it('does not send if storage write fails or cannot be verified',async()=>{
    for(const write of [()=>{throw new Error('quota');},()=>{}]) {const {outbox,storage}=setup();storage.setItem=write;const dispatch=vi.fn(unknown);expect((await outbox.save(request,valid,dispatch)).status).toBe('unknown');expect(dispatch).not.toHaveBeenCalled();}
  });
  it('fails closed on corrupted or cross-account records',async()=>{
    const {outbox,map}=setup();await outbox.save(request,valid,unknown);const key=[...map.keys()][0];map.set(key,'{broken');const dispatch=vi.fn(unknown);
    expect((await outbox.save(request,valid,dispatch)).status).toBe('unknown');expect(dispatch).not.toHaveBeenCalled();expect(outbox.read(token,'bill')).toBeNull();
    map.set(key,JSON.stringify({status:'pending',request:{...request,ownerId:token}}));expect(()=>outbox.read(owner,'bill')).toThrow();
  });
  it('keeps pending requests after cancellation and refuses to clear them',async()=>{
    const {outbox}=setup();let current=true;
    expect((await outbox.save(request,()=>current,async r=>{current=false;return unknown(r);})).status).toBe('cancelled');
    expect(outbox.read(owner,'bill')?.status).toBe('pending');expect(await outbox.clear(owner,'bill',requestId,valid)).toBe(false);
  });
  it('preserves conflicts for explicit review and never rebases',async()=>{
    const {outbox}=setup();const dispatch=vi.fn(async(r:FinancialSaveRequest):Promise<FinancialSaveOutcome>=>({status:'conflict',request:r}));
    expect((await outbox.save(request,valid,dispatch)).status).toBe('conflict');expect((await outbox.save(request,valid,dispatch)).status).toBe('conflict');expect(dispatch).toHaveBeenCalledOnce();
    expect(await outbox.clear(owner,'bill',token,valid)).toBe(false);expect(await outbox.clear(owner,'bill',requestId,valid)).toBe(true);
  });
  it('serializes competing tabs and refuses the second dispatch',async()=>{
    const {outbox,make}=setup();let finish!:()=>void;const gate=new Promise<void>(resolve=>{finish=resolve;});const dispatch=vi.fn(async(r:FinancialSaveRequest)=>{await gate;return unknown(r);});
    const first=outbox.save(request,valid,dispatch);expect((await make().save(newer,valid,dispatch)).status).toBe('busy');finish();await first;expect(dispatch).toHaveBeenCalledOnce();
  });
  it('retains the request when terminal-state persistence fails',async()=>{
    const {outbox,storage}=setup();const original=storage.setItem;let writes=0;storage.setItem=(key,value)=>{if(++writes>1)throw new Error('quota');original(key,value);};
    expect((await outbox.save(request,valid,savedClient().save)).status).toBe('unknown');expect(outbox.read(owner,'bill')?.status).toBe('pending');
  });
  it('rejects writes without a cross-tab lock',async()=>{
    const {storage,map}=setup();const outbox=createFinancialSaveRecovery(storage,async()=>undefined);const dispatch=vi.fn(unknown);
    expect((await outbox.save(request,valid,dispatch)).status).toBe('busy');expect(dispatch).not.toHaveBeenCalled();expect(map.size).toBe(0);
  });
  it('never downgrades a recorded successful commit after replay is rejected',async()=>{
    const {outbox}=setup();await outbox.save(request,valid,savedClient().save);
    const result=await outbox.save(request,valid,async r=>({status:'rejected',request:r}));expect(result.status).toBe('rejected');expect(outbox.read(owner,'bill')?.status).toBe('saved');
  });
});

describe('P6.6 R2 fresh document reconciliation', () => {
  const saved = { status: 'saved' as const, request };
  const baseline = parseVersionedSaveBaseline(row, owner, 'bill');
  it('ignores JSON object key order, including nested objects', () => {
    const reordered = { ...document, items: [{ assignedMemberIds: ['b'], quantity: '1', price: '1.25', name: 'Item', id: 'i' }] };
    const reversed = Object.fromEntries(Object.entries(reordered).reverse());
    expect(matchesRecoveredDocument(saved, parseVersionedSaveBaseline({ ...row, data: reversed }, owner, 'bill'), document)).toBe(true);
  });
  it('accepts only the known SQL233-managed top-level changes', () => {
    const normalized = { ...document, transfer_confirmations: { previous: { payerConfirmed: true } }, settled_transfers: ['previous'] };
    const current = { ...document, isSharedBill: false, shareId: undefined, save_revision_token: token };
    expect(matchesRecoveredDocument(saved, parseVersionedSaveBaseline({ ...row, data: normalized }, owner, 'bill'), current)).toBe(true);
    expect(matchesVersionedBaseline(baseline, { ...current, unexpectedMetadata: 'changed' })).toBe(false);
  });
  it('never clears pending, conflict or rejected requests even if the data matches', () => {
    for (const status of ['pending', 'conflict', 'rejected'] as const) {
      expect(matchesRecoveredDocument({ status, request }, baseline, document)).toBe(false);
    }
  });
  it('withholds reconciliation if current cloud content or local edits differ', () => {
    const changed = { ...document, items: [{ ...document.items[0], price: '1.26' }] };
    const fresh = parseVersionedSaveBaseline({ ...row, data: changed }, owner, 'bill');
    expect(matchesRecoveredDocument(saved, fresh, document)).toBe(false);
    expect(matchesRecoveredDocument(saved, baseline, changed)).toBe(false);
    // Even matching local and remote is insufficient if they differ from the request.
    expect(matchesRecoveredDocument(saved, fresh, changed)).toBe(false);
    expect(matchesVersionedBaseline(fresh, changed)).toBe(true);
  });
  it('does not ignore changes to presentation metadata or array order', () => {
    expect(matchesVersionedBaseline(baseline, { ...document, members: [...document.members].reverse() })).toBe(false);
    expect(matchesVersionedBaseline(baseline, { ...document, items: [{ ...document.items[0], name: 'Changed' }] })).toBe(false);
    expect(matchesVersionedBaseline(baseline, { ...document, title: 'Changed' })).toBe(false);
  });
  it('fails closed for read-only projections, unknown versions and wrong identities', () => {
    for (const invalid of [{ ...document, isSharedBill: true }, { ...document, __historyProjection: true },
      { ...document, calculationVersion: 'future' }, { ...document, user_id: token }, { ...document, id: 'other' }]) {
      expect(matchesRecoveredDocument(saved, baseline, invalid)).toBe(false);
    }
    expect(matchesRecoveredDocument(saved, { ...baseline, ownerId: token }, document)).toBe(false);
  });
  it('rechecks the verified saved request under the cross-tab cleanup lock', async () => {
    const { outbox, map } = setup();
    await outbox.save(request, valid, savedClient().save);
    const observed = outbox.read(owner, 'bill')!;
    const key = [...map.keys()][0];
    const replacement = createFinancialSaveRequest(owner, { ...document, title: 'Different' }, token, requestId);
    map.set(key, JSON.stringify({ status: 'saved', request: replacement }));
    expect(await outbox.clear(owner, 'bill', requestId, valid, observed)).toBe(false);
    expect(outbox.read(owner, 'bill')?.request.title).toBe('Different');
    map.set(key, JSON.stringify(observed));
    expect(await outbox.clear(owner, 'bill', requestId, valid, observed)).toBe(true);
  });
  it('accepts the owner injected by SQL233 only for the original request', () => {
    const { user_id: _owner, ...unownedDraft } = document;
    const original = createFinancialSaveRequest(owner, unownedDraft, null, requestId);
    expect(matchesRecoveredDocument({ status: 'saved', request: original }, baseline, document)).toBe(true);
    expect(matchesRecoveredDocument({ status: 'saved', request: original }, baseline, unownedDraft)).toBe(false);
  });
});

describe('P6.6 R3 write-ahead edit staging', () => {
  it('publishes the local edit only after the durable request is verified', async () => {
    const { outbox } = setup();
    const stages: string[] = [];
    const outcome = await outbox.save(request, valid, async r => {
      stages.push('dispatch'); return unknown(r);
    }, r => {
      expect(outbox.read(owner, 'bill')?.request).toEqual(r);
      stages.push('stage');
    });
    expect(outcome.status).toBe('unknown'); expect(stages).toEqual(['stage','dispatch']);
  });
  it('never stages or dispatches when durable storage fails', async () => {
    const { outbox, storage } = setup(); storage.setItem = () => { throw new Error('quota'); };
    const stage = vi.fn(); const dispatch = vi.fn(unknown);
    expect((await outbox.save(request, valid, dispatch, stage)).status).toBe('unknown');
    expect(stage).not.toHaveBeenCalled(); expect(dispatch).not.toHaveBeenCalled();
  });
  it('retains the write-ahead record if staging throws', async () => {
    const { outbox } = setup(); const dispatch = vi.fn(unknown);
    expect((await outbox.save(request, valid, dispatch, () => { throw new Error('local failure'); })).status).toBe('unknown');
    expect(dispatch).not.toHaveBeenCalled(); expect(outbox.read(owner, 'bill')?.request).toEqual(request);
  });
  it('does not stage on a retry or a competing request', async () => {
    const { outbox } = setup(); const stage = vi.fn();
    await outbox.save(request, valid, unknown, stage);
    await outbox.save(request, valid, unknown, stage);
    await outbox.save(newer, valid, unknown, stage);
    expect(stage).toHaveBeenCalledOnce();
  });
});
