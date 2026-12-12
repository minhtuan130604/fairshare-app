import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLegacyMutationClient, createLegacyBrowserMutationClient, bindLegacyDraft, prepareNewLegacySave } from '../src/lib/legacyMutationClient.ts';
const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const token = '10000000-0000-4000-8000-000000000003';
const next = '10000000-0000-4000-8000-000000000004';
const op = '10000000-0000-4000-8000-000000000005';
const op2 = '10000000-0000-4000-8000-000000000006';
const bill = { id: 'legacy-bill', title: 'Lunch', user_id: owner, currency: 'RUB', members: [{ id: 'a' }], items: [{ id: 'i', price: 100 }] };
const summary = { title: 'Lunch', currency: 'RUB', total: 100, memberCount: 1 };
const row = { id: bill.id, user_id: owner, title: bill.title, data: bill, summary, legacy_save_revision_token: token };
const savedRow = { ...row, legacy_save_revision_token: next };
const request = (draft = bill, baseline = row, id = op) => baseline === null
  ? prepareNewLegacySave(owner,bill.id,id,draft,summary)
  : bindLegacyDraft(owner,bill.id,baseline,bill).prepare(id,{action:'save',draft,summary});
function fixture() {
  const data = new Map(), calls = [], locks = new Set();
  let session = { owner, epoch: 0 };
  const port = {
    enabled: true, session: () => session,
    storage: { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) },
    lock: async (k, task) => { if (locks.has(k)) return undefined; locks.add(k); try { return await task(); } finally { locks.delete(k); } },
    rpc: async (name, args) => { calls.push({ name, args }); return { error: null, data: { status: args.p_action === 'save' ? 'saved' : 'deleted', billId: args.p_bill_id, requestId: args.p_request, ownerId: owner, ...(args.p_action === 'save' ? { saveRevisionToken: next } : {}) } }; },
  };
  return { port, data, calls, client: createLegacyMutationClient(port), switchSession: value => { session = value; } };
}
test('legacy CAS captures detached canonical snapshot and original revision', async () => {
  const f = fixture(), draft = structuredClone(bill), r = request(draft);
  draft.items[0].price = 500;
  assert.equal(await f.client.submit(r), 'acknowledged');
  assert.equal(f.calls[0].name, 'fairshare_mutate_legacy_bill_r22');
  assert.deepEqual(f.calls[0].args, { p_action:'save',p_bill_id:bill.id,p_expected:token,p_request:op,p_title:bill.title,p_data:bill,p_summary:summary });
});
test('new bill uses create-only and delete requires existing revision', async () => {
  const f = fixture(); assert.equal(await f.client.submit(request(bill,null)), 'acknowledged');
  assert.equal(f.calls[0].args.p_expected,null);
  assert.throws(() => bindLegacyDraft(owner,bill.id,null,bill));
});
test('projection, shared, foreign owner, V2, invalid revision and nonfinite values rejected', () => {
  for (const draft of [{...bill,__historyProjection:true},{...bill,isSharedBill:true},{...bill,user_id:other},{...bill,calculationVersion:null},{...bill,items:[{price:Infinity}]}]) assert.throws(() => request(draft));
  for (const baseline of [{...row,user_id:other},{...row,legacy_save_revision_token:null},{...row,data:{...bill,__historyProjection:true}}]) assert.throws(() => request(bill,baseline));
});
test('disabled or mismatched account cannot dispatch', async () => {
  const f=fixture(); f.port.enabled=false; assert.equal(await f.client.submit(request()),'rejected');
  f.port.enabled=true; f.switchSession({owner:other,epoch:1}); assert.equal(await f.client.submit(request()),'cancelled'); assert.equal(f.calls.length,0);
});
test('storage failure fails closed before dispatch', async () => {
  const f=fixture(); f.port.storage.setItem=()=>{throw new Error('quota')}; assert.equal(await f.client.submit(request()),'unknown'); assert.equal(f.calls.length,0);
});
test('uncertain response is persisted and retry after reload sends exact body', async () => {
  const f=fixture(), original=f.port.rpc; let first;
  f.port.rpc=async (_name,args)=>{first=structuredClone(args);throw new Error('offline')};
  assert.equal(await f.client.submit(request()),'unknown'); assert.equal(f.client.inspect(bill.id).status,'pending');
  const reloaded=createLegacyMutationClient(f.port);
  assert.equal(await reloaded.submit(request({...bill,items:[]},row,op2)),'busy');
  f.port.rpc=original; assert.equal(await reloaded.retry(bill.id),'acknowledged'); assert.deepEqual(f.calls[0].args,first);
});
test('CAS conflict retains draft, blocks rebase and retry', async () => {
  const f=fixture(); let writes=0; f.port.rpc=async()=>{writes++;return {data:null,error:{code:'40001'}}};
  assert.equal(await f.client.submit(request()),'conflict'); assert.equal(await f.client.retry(bill.id),'conflict');
  assert.equal(await f.client.submit(request(bill,savedRow,op2)),'busy'); assert.equal(writes,1);
  assert.equal(await f.client.reconcileSave(bill.id,savedRow,bill),false);
});
test('permission/validation errors are terminal; other errors are unknown', async () => {
  for(const code of ['42501','22023','PGRST202','57014']) {
    const f=fixture(); f.port.rpc=async()=>({data:null,error:{code}});
    assert.equal(await f.client.submit(request()),['42501','22023'].includes(code)?'rejected':'unknown');
  }
});
test('wrong acknowledgement cannot clear pending entry', async () => {
  const f=fixture(); f.port.rpc=async()=>({error:null,data:{status:'saved',billId:bill.id,ownerId:other,requestId:op,saveRevisionToken:next}});
  assert.equal(await f.client.submit(request()),'unknown'); assert.equal(f.client.inspect(bill.id).status,'pending');
});
test('physical lane and cooperating tabs remain locked while transport is pending', async () => {
  const f=fixture(), original=f.port.rpc; let release; const wait=new Promise(resolve=>{release=resolve});
  f.port.rpc=async (...args)=>{await wait;return original(...args)};
  const pending=f.client.submit(request()); const second=createLegacyMutationClient(f.port);
  assert.equal(await f.client.retry(bill.id),'busy'); assert.equal(await second.retry(bill.id),'busy');
  release(); assert.equal(await pending,'acknowledged'); assert.equal(f.calls.length,1);
});
test('A-B-A session change ignores acknowledgement and preserves request', async () => {
  const f=fixture(), original=f.port.rpc;
  f.port.rpc=async (...args)=>{f.switchSession({owner:other,epoch:1});f.switchSession({owner,epoch:2});return original(...args)};
  assert.equal(await f.client.submit(request()),'cancelled'); assert.equal(f.client.inspect(bill.id).status,'pending');
});
test('historical receipt does not resend or clear unless fresh row and draft match', async () => {
  const f=fixture(); await f.client.submit(request()); assert.equal(await f.client.retry(bill.id),'acknowledged'); assert.equal(f.calls.length,1);
  assert.equal(await f.client.reconcileSave(bill.id,row,bill),false);
  assert.equal(await f.client.reconcileSave(bill.id,savedRow,{...bill,items:[]}),false);
  assert.equal(await f.client.reconcileSave(bill.id,{...savedRow,data:{...bill,items:[]}},bill),false);
  assert.equal(await f.client.reconcileSave(bill.id,{...savedRow,summary:{...summary,total:500}},bill),false);
  assert.equal(await f.client.reconcileSave(bill.id,{...savedRow,data:{...bill,settled_transfers:['server-managed']}},bill),true);
  assert.equal(f.client.inspect(bill.id),null);
});
test('delete sends exact CAS with null payload; historical delete receipt retained', async () => {
  const f=fixture(), r=bindLegacyDraft(owner,bill.id,row,bill).prepare(op,{action:'delete'});
  assert.equal(await f.client.submit(r),'acknowledged');
  assert.deepEqual(f.calls[0].args,{p_action:'delete',p_bill_id:bill.id,p_expected:token,p_request:op,p_title:null,p_data:null,p_summary:null});
  assert.equal(await f.client.reconcileSave(bill.id,null,bill),false); assert.equal(f.client.inspect(bill.id).ack.status,'deleted');
});
test('corrupt persisted request and unavailable cross-tab lock cannot dispatch', async () => {
  const f=fixture(); f.port.lock=async()=>undefined; assert.equal(await f.client.submit(request()),'busy');
  assert.equal(f.calls.length,0); assert.equal(f.data.size,0);
  const g=fixture(); g.port.rpc=async()=>{throw new Error('offline')}; await g.client.submit(request());
  const key=[...g.data.keys()][0]; g.data.set(key,'{}'); assert.equal(await g.client.retry(bill.id),'unknown');
});

test('hydration rejects stale initial draft and keeps original token even if row object changes', async () => {
  assert.throws(()=>bindLegacyDraft(owner,bill.id,savedRow,{...bill,items:[]}));
  const mutable=structuredClone(row), binding=bindLegacyDraft(owner,bill.id,mutable,bill);
  mutable.legacy_save_revision_token=next; mutable.data.items[0].price=500;
  const f=fixture(); await f.client.submit(binding.prepare(op,{action:'save',draft:bill,summary}));
  assert.equal(f.calls[0].args.p_expected,token);
});
test('explicit dismissal requires exact rejected operation and never discards pending or saved receipt', async () => {
  const f=fixture(); f.port.rpc=async()=>({data:null,error:{code:'40001'}}); await f.client.submit(request());
  assert.equal(await f.client.dismissRejected(bill.id,op,false),false);
  assert.equal(await f.client.dismissRejected(bill.id,op2,true),false);
  assert.equal(await f.client.dismissRejected(bill.id,op,true),true); assert.equal(f.client.inspect(bill.id),null);
  const g=fixture(); g.port.rpc=async()=>{throw new Error('offline')}; await g.client.submit(request());
  assert.equal(await g.client.dismissRejected(bill.id,op,true),false);
  const h=fixture(); await h.client.submit(request()); assert.equal(await h.client.dismissRejected(bill.id,op,true),false);
});
test('browser adapter fails closed without Web Locks',async()=>{
  const f=fixture(); const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{value:{},configurable:true});
  try { const client=createLegacyBrowserMutationClient(f.port); assert.equal(await client.submit(request()),'busy'); assert.equal(f.calls.length,0); }
  finally { if(original) Object.defineProperty(globalThis,'navigator',original); else delete globalThis.navigator; }
});

test('delete cleanup requires exact acknowledged operation, successful absent read and local removal', async()=>{
  const f=fixture(), r=bindLegacyDraft(owner,bill.id,row,bill).prepare(op,{action:'delete'});
  await f.client.submit(r);
  assert.equal(await f.client.reconcileDelete(bill.id,op,undefined,false),false);
  assert.equal(await f.client.reconcileDelete(bill.id,op,row,false),false);
  assert.equal(await f.client.reconcileDelete(bill.id,op,null,true),false);
  assert.equal(await f.client.reconcileDelete(bill.id,op2,null,false),false);
  assert.equal(await f.client.reconcileDelete(bill.id,op,null,false),true);
  assert.equal(f.client.inspect(bill.id),null);
});

// Workspace bridge: exercise the exact production-independent module used by
// Zustand. The port is mocked; PostgreSQL concurrency has its own rehearsal.
const { createLegacyMutationWorkspace, mergeIndependentLegacyAdditions } = await import('../src/lib/legacyMutationWorkspace.ts');
function workspaceFixture() {
  const f = fixture();
  let cloud = structuredClone(row), writes = 0;
  let operation = 0;
  const id = () => `10000000-0000-4000-8000-${String(++operation + 100).padStart(12,'0')}`;
  f.port.rpc = async (name, args) => {
    f.calls.push({name,args:structuredClone(args)});
    if (cloud?.legacy_save_revision_token !== args.p_expected && !(cloud === null && args.p_expected === null)) {
      return {data:null,error:{code:'40001'}};
    }
    writes++;
    const ack = { ownerId: owner, billId: args.p_bill_id, requestId: args.p_request };
    if (args.p_action === 'delete') {
      cloud = null;
      return { data: {...ack,status:'deleted'},error:null };
    }
    const revision = id();
    cloud = { ...row, title: args.p_title, data: structuredClone(args.p_data), summary: args.p_summary, legacy_save_revision_token: revision };
    return { data: {...ack,status:'saved',saveRevisionToken:revision},error:null };
  };
  const read = async () => structuredClone(cloud);
  const bridge = createLegacyMutationWorkspace(f.client,read,id);
  return {...f,bridge,read,id,cloud:()=>cloud,setCloud:value=>{cloud=value},writes:()=>writes};
}
const changedBill = {...bill, items:[{id:'i',price:120}]};
const changedSummary = {...summary,total:120};
const validWorkspace = () => true;
test('workspace requires hydrated baseline or explicit new local identity', async()=>{
  const f=workspaceFixture();
  assert.ok((await f.bridge.save(owner,bill,summary,validWorkspace)).error);
  assert.equal(f.calls.length,0);
  assert.equal(await f.bridge.remove(owner,bill.id,validWorkspace),null);
  f.setCloud(null); f.bridge.markNew(owner,bill.id);
  assert.equal((await f.bridge.save(owner,bill,summary,validWorkspace)).error,null);
  assert.equal(f.calls[0].args.p_expected,null);
});
test('workspace advances only through exact readback of own acknowledged save',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row);
  assert.equal((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace)).error,null);
  const after=f.cloud().legacy_save_revision_token;
  assert.equal(f.calls[0].args.p_expected,token);
  assert.equal(f.client.inspect(bill.id),null);
  assert.equal((await f.bridge.save(owner,bill,summary,validWorkspace)).error,null);
  assert.equal(f.calls[1].args.p_expected,after);
});
test('workspace refuses stale baseline without refreshing expected token',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row); f.setCloud(savedRow);
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace)).error);
  assert.equal(f.calls[0].args.p_expected,token);
  assert.equal(f.writes(),0);
  assert.equal(f.client.inspect(bill.id).status,'conflict');
  assert.ok((await f.bridge.save(owner,bill,summary,validWorkspace,true)).error);
  assert.equal(f.calls.length,1);
});
test('workspace pending write after reload requires explicit retry of retained request even with newer edits',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row);
  const rpc=f.port.rpc; let first;
  f.port.rpc=async (_name,args)=>{first=structuredClone(args);throw Error('offline')};
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace)).error);
  f.port.rpc=rpc;
  const reloaded=createLegacyMutationWorkspace(createLegacyMutationClient(f.port),f.read,f.id);
  assert.ok((await reloaded.save(owner,bill,summary,validWorkspace)).error);
  assert.equal(f.calls.length,0);
  const result=await reloaded.save(owner,bill,summary,validWorkspace,true);
  assert.match(result.error.message,/newer local changes retained/);
  assert.deepEqual(f.calls[0].args,first);
  assert.equal(f.client.inspect(bill.id),null);
  assert.deepEqual(f.cloud().data,changedBill);
  const verifiedToken=f.cloud().legacy_save_revision_token;
  assert.equal((await reloaded.save(owner,bill,summary,validWorkspace,true)).error,null);
  assert.equal(f.calls[1].args.p_expected,verifiedToken);
  assert.notEqual(f.calls[1].args.p_request,first.p_request);
  assert.deepEqual(f.cloud().data,bill);
});
test('workspace retry of offline request with later local edits detects remote winner without rebasing',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row);
  const rpc=f.port.rpc; let original;
  f.port.rpc=async (_name,args)=>{original=structuredClone(args);throw Error('offline')};
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace)).error);
  f.port.rpc=rpc; f.setCloud(savedRow);
  const newer={...changedBill,title:'My later draft'};
  const result=await f.bridge.save(owner,newer,{...changedSummary,title:newer.title},validWorkspace,true);
  assert.match(result.error.message,/revision conflict/);
  assert.deepEqual(f.calls[0].args,original);
  assert.deepEqual(f.cloud(),savedRow);
  assert.equal(f.client.inspect(bill.id).status,'conflict');
  assert.ok((await f.bridge.save(owner,newer,{...changedSummary,title:newer.title},validWorkspace,true)).error);
  assert.equal(f.calls.length,1);
});
test('workspace retry never changes a pending delete into a save',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row);
  const rpc=f.port.rpc;
  f.port.rpc=async()=>{throw Error('offline')};
  assert.equal(await f.bridge.remove(owner,bill.id,validWorkspace),null);
  f.port.rpc=rpc;
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace,true)).error);
  assert.equal(f.calls.length,0);
  assert.equal(JSON.parse(f.client.inspect(bill.id).request.body).p_action,'delete');
});
test('workspace historical ack cannot adopt concurrent cloud revision',async()=>{
  const f=workspaceFixture(); const rpc=f.port.rpc;
  f.port.rpc=async (...args)=>{const response=await rpc(...args);f.setCloud({...f.cloud(),legacy_save_revision_token:next});return response};
  f.bridge.bind(owner,row);
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace)).error);
  assert.equal(f.client.inspect(bill.id).status,'acknowledged');
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace,true)).error);
  assert.equal(f.calls.length,1);
});
test('workspace delete uses original token and only clears after local removal',async()=>{
  const f=workspaceFixture();f.bridge.bind(owner,row);
  const operation=await f.bridge.remove(owner,bill.id,validWorkspace);
  assert.ok(operation);assert.equal(f.calls[0].args.p_expected,token);
  assert.equal(f.cloud(),null);assert.equal(f.client.inspect(bill.id).status,'acknowledged');
  assert.equal(await f.bridge.finishDelete(owner,bill.id,operation,true),false);
  assert.equal(await f.bridge.finishDelete(owner,bill.id,operation,false),true);
  assert.equal(f.bridge.bound(owner,bill.id),false);
});
test('workspace clears baseline on account reset, rejects stale delete',async()=>{
  const f=workspaceFixture();f.bridge.bind(owner,row);f.bridge.clear();
  assert.ok((await f.bridge.save(owner,bill,summary,validWorkspace)).error);
  f.bridge.bind(owner,row);f.setCloud(savedRow);
  assert.equal(await f.bridge.remove(owner,bill.id,validWorkspace),null);
  assert.equal(f.writes(),0);
});
test('workspace cancellation during readback retains exact acknowledgement',async()=>{
  const f=workspaceFixture();let current=true;
  const bridge=createLegacyMutationWorkspace(f.client,async()=>{current=false;return f.cloud()},f.id);
  bridge.bind(owner,row);
  assert.ok((await bridge.save(owner,changedBill,changedSummary,()=>current)).error);
  assert.equal(f.client.inspect(bill.id).status,'acknowledged');
});
test('workspace records only the verified cloud snapshot after recovering an older request',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row);
  const rpc=f.port.rpc; const recorded=[];
  f.port.rpc=async()=>{throw Error('offline')};
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace,false,value=>recorded.push(value))).error);
  assert.equal(recorded.length,0);
  f.port.rpc=rpc;
  const result=await f.bridge.save(owner,bill,summary,validWorkspace,true,value=>recorded.push(value));
  assert.match(result.error.message,/newer local changes retained/);
  assert.equal(recorded.length,1);
  assert.deepEqual(recorded[0].data,changedBill);
  assert.deepEqual(recorded[0].summary,changedSummary);
});
test('workspace never records a conflicted or historically acknowledged draft as a new cloud value',async()=>{
  const f=workspaceFixture(); f.bridge.bind(owner,row); f.setCloud(savedRow);
  const recorded=[];
  assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace,false,value=>recorded.push(value))).error);
  assert.equal(recorded.length,0);
  const g=workspaceFixture();g.bridge.bind(owner,row);const rpc=g.port.rpc;
  g.port.rpc=async(...args)=>{const response=await rpc(...args);g.setCloud({...g.cloud(),legacy_save_revision_token:next});return response};
  assert.ok((await g.bridge.save(owner,changedBill,changedSummary,validWorkspace,false,value=>recorded.push(value))).error);
  assert.equal(recorded.length,0);
});

const item = (id, price=100) => ({id, name:id, price, quantity:1, assignedMemberIds:['a']});
const mergeBase = {...bill, mode:'SINGLE', paidByMemberId:'a', items:[item('i')], taxPercent:0, tipPercent:0};
const mergeLocal = {...mergeBase, items:[...mergeBase.items,item('local',200)]};
const mergeCloud = {...mergeBase, items:[...mergeBase.items,item('cloud',300)]};
test('three-way merge proposes only independent additions in the same single-member bill',()=>{
  const result=mergeIndependentLegacyAdditions(mergeBase,mergeLocal,mergeCloud);
  assert.deepEqual(result.items.map(x=>x.id),['i','cloud','local']);
  assert.deepEqual(mergeLocal.items.map(x=>x.id),['i','local']);
  assert.equal(result.id,mergeBase.id);
});
test('merge rejects ambiguous edits, deletions, duplicate IDs, payment data and other field changes',()=>{
  for(const local of [
    {...mergeLocal,items:[item('i',999),item('local')]},
    {...mergeLocal,items:[item('local')]},
    {...mergeLocal,items:[...mergeBase.items,item('cloud')]},
    {...mergeLocal,items:[...mergeBase.items,item('local'),item('local')]},
    {...mergeLocal,transfer_confirmations:{test:{payerConfirmed:true}}},
    {...mergeLocal,settled_transfers:['test']},
    {...mergeLocal,mode:'TIMELINE'},
    {...mergeLocal,category:'other'},
    {...mergeLocal,taxPercent:10},
    {...mergeLocal,members:[{id:'a'},{id:'b'}]},
    {...mergeLocal,items:[...mergeBase.items,{...item('local'),assignedMemberIds:[]}]},
    {...mergeLocal,calculationVersion:null},
  ]) assert.equal(mergeIndependentLegacyAdditions(mergeBase,local,mergeCloud),null);
  assert.equal(mergeIndependentLegacyAdditions(mergeBase,mergeBase,mergeCloud),null);
});
test('merge baseline is bound to the exact conflicted request, unavailable after reset',async()=>{
  const f=workspaceFixture();f.bridge.bind(owner,row);
  assert.equal(f.bridge.conflictBaseline(owner,bill.id),null);
  f.setCloud(savedRow);assert.ok((await f.bridge.save(owner,changedBill,changedSummary,validWorkspace)).error);
  assert.deepEqual(f.bridge.conflictBaseline(owner,bill.id),row);
  f.bridge.bind(owner,savedRow);assert.equal(f.bridge.conflictBaseline(owner,bill.id),null);
  f.bridge.clear();assert.equal(f.bridge.conflictBaseline(owner,bill.id),null);
});
