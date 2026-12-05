import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveQueue, PERSISTENCE_TIMEOUT_MS } from './saveQueue';
import { enqueueFinancialSave } from './financialSaveQueue';
import { createFinancialSaveRequest, createFinancialSaveClient, type FinancialSaveTransport } from '../lib/financialSaveClient';

const owner = '10000000-0000-4000-8000-000000000001';
const token = '10000000-0000-4000-8000-000000000002';
const id = '10000000-0000-4000-8000-000000000003';
const document = { id:'bill', title:'Test', user_id:owner, calculationVersion:'fairshare-financial-v2.0.0', mode:'SINGLE', currency:'RUB', splitMode:'ITEMIZED', taxBase:'SUBTOTAL', paidByMemberId:'a', taxPercent:'0', tipPercent:'0', members:[{id:'a',name:'A',userId:owner},{id:'b',name:'B'}], items:[{id:'i',name:'Item',price:'1.25',quantity:'1',assignedMemberIds:['b']}] };
function setup() {
  const request = createFinancialSaveRequest(owner, document, null, id);
  const ack = { billId:'bill',ownerId:owner,requestId:id,calculationVersion:document.calculationVersion,saveRevisionToken:token,revisionToken:token,revisionNumber:'1',data:document,summary:{title:'Test',currency:'RUB',total:1.25,memberCount:2} };
  const transport: FinancialSaveTransport = { enabled:true, accountId:async()=>owner, sessionEpoch:()=>0, write:vi.fn(async()=>({data:ack,error:null})) };
  const client = createFinancialSaveClient(transport);
  return { request, ack, transport, client, queue:new SaveQueue() };
}
beforeEach(()=>vi.useFakeTimers());
afterEach(()=>vi.useRealTimers());
describe('Financial V2 shared save lane',()=>{
  it('returns a validated acknowledgement after queue dispatch',async()=>{
    const {queue,client,request}=setup();
    const result=enqueueFinancialSave(queue,client,request,()=>true);
    queue.flush();
    expect(await result).toMatchObject({status:'saved',acknowledgement:{requestId:id,saveRevisionToken:token}});
  });
  it('rejects concurrent requests instead of coalescing or rebasing',async()=>{
    const {queue,client,request,transport}=setup();
    const first=enqueueFinancialSave(queue,client,request,()=>true);
    expect(await enqueueFinancialSave(queue,client,request,()=>true)).toEqual({status:'busy',request});
    queue.flush(); expect((await first).status).toBe('saved'); expect(transport.write).toHaveBeenCalledTimes(1);
  });
  it('preserves a CAS conflict',async()=>{
    const {queue,client,request,transport}=setup();
    transport.write=async()=>({data:null,error:{code:'40001'}});
    const result=enqueueFinancialSave(queue,client,request,()=>true); queue.flush();
    expect(await result).toEqual({status:'conflict',request});
  });
  it('retains the physical lane after timeout and allows exact retry only after settlement',async()=>{
    const {queue,client,request,transport,ack}=setup();
    let release!: (value:{data:unknown;error:null})=>void;
    transport.write=()=>new Promise(resolve=>{release=resolve;});
    const result=enqueueFinancialSave(queue,client,request,()=>true); queue.flush();
    await vi.advanceTimersByTimeAsync(PERSISTENCE_TIMEOUT_MS);
    expect(await result).toEqual({status:'unknown',request});
    expect(await enqueueFinancialSave(queue,client,request,()=>true)).toEqual({status:'busy',request});
    release({data:ack,error:null}); await vi.advanceTimersByTimeAsync(0);
    transport.write=async()=>({data:ack,error:null});
    const retry=enqueueFinancialSave(queue,client,request,()=>true); queue.flush();
    expect((await retry).status).toBe('saved');
  });
  it('does not dispatch after session cancellation',async()=>{
    const {queue,client,request,transport}=setup(); let valid=true;
    const result=enqueueFinancialSave(queue,client,request,()=>valid);
    valid=false; queue.flush(); expect(await result).toEqual({status:'cancelled',request}); expect(transport.write).not.toHaveBeenCalled();
  });
});
