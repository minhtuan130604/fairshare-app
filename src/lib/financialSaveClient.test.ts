import { describe, expect, it, vi } from 'vitest';
import { createFinancialSaveClient, createFinancialSaveRequest, type FinancialSaveTransport } from './financialSaveClient';
const owner = '10000000-0000-4000-8000-000000000001';
const token = '10000000-0000-4000-8000-000000000002';
const requestId = '10000000-0000-4000-8000-000000000003';
const document = { id:'bill', title:'Test', user_id:owner, calculationVersion:'fairshare-financial-v2.0.0', mode:'SINGLE', currency:'RUB', splitMode:'ITEMIZED', taxBase:'SUBTOTAL', paidByMemberId:'a', taxPercent:'0', tipPercent:'0', members:[{id:'a',name:'A',userId:owner},{id:'b',name:'B'}], items:[{id:'i',name:'Item',price:'1.25',quantity:'1',assignedMemberIds:['b']}] };
function setup() {
  const request = createFinancialSaveRequest(owner, document, null, requestId);
  const ack = { billId:'bill',ownerId:owner,requestId,calculationVersion:document.calculationVersion,saveRevisionToken:token,revisionToken:token,revisionNumber:'1',data:document,summary:{title:'Test',currency:'RUB',total:1.25,memberCount:2} };
  const transport: FinancialSaveTransport = { enabled:true, accountId:async()=>owner, sessionEpoch:()=>0, write:vi.fn(async()=>({data:ack,error:null})) };
  return {request,ack,transport,client:createFinancialSaveClient(transport)};
}
describe('versioned save contract',()=>{
  it('captures detached strict data and sends explicit CAS and idempotency arguments',async()=>{const {request,transport,client}=setup(); expect(Object.isFrozen(request.payload.items)).toBe(true); expect((await client.save(request)).status).toBe('saved'); expect(transport.write).toHaveBeenCalledWith({p_bill_id:'bill',p_title:'Test',p_data:request.payload,p_expected_save_revision:null,p_request_id:requestId});});
  it('blocks disabled transport',async()=>{const {request,transport,client}=setup();transport.enabled=false;expect((await client.save(request)).status).toBe('rejected');expect(transport.write).not.toHaveBeenCalled();});
  it('rejects wrong owner',()=>{expect(()=>createFinancialSaveRequest(token,document,null,requestId)).toThrow();});
  it('rejects stale session before write',async()=>{const {request,transport,client}=setup();transport.accountId=async()=>token;expect((await client.save(request)).status).toBe('cancelled');expect(transport.write).not.toHaveBeenCalled();});
  it('reports CAS conflict without rebasing',async()=>{const {request,transport,client}=setup();transport.write=async()=>({data:null,error:{code:'40001'}});expect((await client.save(request)).status).toBe('conflict');});
  it('keeps exact request after a lost response and blocks newer drafts',async()=>{const {request,transport,client,ack}=setup();transport.write=async()=>{throw new Error('offline');};expect((await client.save(request)).status).toBe('unknown');const newer=createFinancialSaveRequest(owner,{...document,title:'New'},token,token);expect((await client.save(newer)).status).toBe('busy');transport.write=async()=>({data:ack,error:null});expect((await client.save(request)).status).toBe('saved');});
  it('rejects a mismatched acknowledgement as unknown outcome',async()=>{const {request,transport,client,ack}=setup();transport.write=async()=>({data:{...ack,requestId:token},error:null});expect((await client.save(request)).status).toBe('unknown');});
  it('blocks simultaneous writes in the same lane',async()=>{const {request,client}=setup();const first=client.save(request);expect((await client.save(request)).status).toBe('busy');expect((await first).status).toBe('saved');});
  it('ignores response after session changes',async()=>{const {request,transport,client,ack}=setup();let epoch=0;transport.sessionEpoch=()=>epoch;transport.write=async()=>{epoch++;return {data:ack,error:null};};expect((await client.save(request)).status).toBe('cancelled');});
});
