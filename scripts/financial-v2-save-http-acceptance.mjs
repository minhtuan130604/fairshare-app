import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const ORIGIN = 'https://cjdxcsmhswjywlxgzcwv.supabase.co';
export const VERSION = 'fairshare-financial-v2.0.0';
const SAVE = 'fairshare_save_financial_bill_v2';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ROLES = ['owner', 'receiver', 'outsider'];
const CASES = [['VND','SINGLE'], ['VND','TIMELINE'], ['RUB','SINGLE'], ['RUB','TIMELINE']];
const REQUESTS = ['create','editA','editB','stale','outsider','malformed','legacySave','legacyDelete','anon','closed'];
const SENTINEL = 'FS_PRIVATE_SENTINEL';
const CLOSED = ['42501','PGRST202'];
const FLAGS = ['VITE_FINANCIAL_SAVE_V2','VITE_FINANCIAL_EDIT_V2','VITE_FINANCIAL_AUTOSAVE_V2',
  'VITE_FINANCIAL_PAYMENT_V2_PREVIEW','VITE_FINANCIAL_PAYMENT_V2_ACTIONS','VITE_PAYMENT_V2_PREVIEW',
  'VITE_PAYMENT_V2_ACTIONS','VITE_LEGACY_CAS_R22'];
class GateFailure extends Error {}
function check(ok, label) { if (!ok) throw new GateFailure(label); }
function same(a,b,label) { check(isDeepStrictEqual(a,b),label); }
function row(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function email(runId, role) { return `fs-v2-http-${runId}-${role}@example.test`; }
function billId(runId,currency,mode) { return `fs-v2-http-${runId}-${currency.toLowerCase()}-${mode.toLowerCase()}`; }

// Plan is generated before any HTTP request. No passwords, keys or tokens are persisted.
export function makePlan(runId = randomUUID()) {
  check(UUID.test(runId), 'Invalid run ID');
  return { origin: ORIGIN, version: VERSION, runId,
    accounts: Object.fromEntries(ROLES.map(r => [r,{email:email(runId,r),id:null}])),
    bills: CASES.map(([currency,mode]) => ({id:billId(runId,currency,mode),currency,mode,
      requests:Object.fromEntries(REQUESTS.map(k=>[k,randomUUID()]))})),
    legacy: {id:`fs-v2-http-${runId}-legacy`,requestId:randomUUID()} };
}

export function validatePlan(p, requireAccounts = true) {
  check(row(p) && p.origin===ORIGIN && p.version===VERSION && UUID.test(p.runId), 'Plan target or version mismatch');
  check(row(p.accounts) && Object.keys(p.accounts).sort().join(',')===ROLES.slice().sort().join(','), 'Plan account roles mismatch');
  const ids = ROLES.map(r=> {
    const a=p.accounts[r];
    check(row(a) && a.email===email(p.runId,r), 'Plan synthetic email mismatch');
    check(requireAccounts ? UUID.test(a.id) : a.id===null || UUID.test(a.id), 'Plan account ID mismatch');
    return a.id;
  });
  if(requireAccounts) check(new Set(ids).size===3, 'Accounts must be distinct');
  check(Array.isArray(p.bills) && p.bills.length===CASES.length, 'Plan bill count mismatch');
  const requests=[];
  CASES.forEach(([currency,mode],i)=>{
    const b=p.bills[i];
    check(row(b) && b.currency===currency && b.mode===mode && b.id===billId(p.runId,currency,mode), 'Plan bill identity mismatch');
    check(row(b.requests) && Object.keys(b.requests).sort().join(',')===REQUESTS.slice().sort().join(','), 'Request set mismatch');
    requests.push(...Object.values(b.requests));
  });
  check(p.legacy?.id===`fs-v2-http-${p.runId}-legacy`,'Legacy fixture identity mismatch');
  requests.push(p.legacy.requestId);
  check(requests.every(x=>typeof x==='string' && UUID.test(x)) && new Set(requests).size===requests.length,'Request IDs invalid or repeated');
  return p;
}

export function assertLiveEnvironment(env) {
  check(env.FS_V2_HTTP_APPROVAL==='RUN_ISOLATED_STAGING_SAVE_ONLY','Explicit live acceptance approval missing');
  check(env.FS_V2_HTTP_PHASE_B==='REVIEWED_GRANT_AND_CLEANUP_READY','Reviewed Phase B grant/cleanup required');
  check(env.FS_V2_HTTP_URL===ORIGIN,'Staging target mismatch');
  check(FLAGS.every(k=>env[k]===undefined || env[k]==='false'),'Financial flags must be off during HTTP acceptance');
  const key=env.FS_V2_HTTP_ANON_KEY;
  check(typeof key==='string' && key.length>0,'Missing public key');
  if (key.startsWith('sb_publishable_')) check(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key),'Invalid publishable key');
  else {
    let claim;
    try { const parts=key.split('.'); check(parts.length===3,'Invalid JWT shape'); claim=JSON.parse(Buffer.from(parts[1],'base64url').toString()); }
    catch { throw new Error('Public key must be staging anon or publishable'); }
    check(claim.role==='anon' && claim.ref==='cjdxcsmhswjywlxgzcwv','Wrong public JWT role or project');
  }
  for(const role of ROLES) check(typeof env[`FS_V2_HTTP_${role.toUpperCase()}_PASSWORD`]==='string' && env[`FS_V2_HTTP_${role.toUpperCase()}_PASSWORD`].length>0,'Missing synthetic account password');
  return key;
}

export function fixture(b,owner,edited=false) {
  const taxed=b.currency==='VND';
  const price=taxed?(edited?'200':'100'):(edited?'2.35':'1.25');
  const title=edited?'Fixture edited':'Fixture original';
  const items=[{id:'i',name:'Item',price,quantity:'1',assignedMemberIds:['b'],secret:SENTINEL}];
  const charges={taxBase:taxed?'SUBTOTAL_PLUS_SERVICE':'SUBTOTAL',tipPercent:taxed?'10':'0',taxPercent:taxed?'20':'0'};
  const data={id:b.id,title,date:'2026-12-20',mode:b.mode,currency:b.currency,splitMode:'ITEMIZED',
    calculationVersion:VERSION,...charges,paidByMemberId:'a',
    members:[{id:'a',name:'Owner',userId:owner,account_number:SENTINEL},{id:'b',name:'Guest',phone_number:SENTINEL}],
    items,secret:SENTINEL};
  if(b.mode==='TIMELINE') data.expenses=[{id:'e',payerId:'a',participantIds:['a','b'],...charges,items}];
  return {data,title,total:taxed?(edited?264:132):(edited?2.35:1.25),price};
}
function activeItems(d) { return d.mode==='TIMELINE'?d.expenses?.[0]?.items:d.items; }
export function assertFinancialData(data, f, label='Financial document') {
  check(row(data) && data.id===f.data.id && data.calculationVersion===VERSION && data.currency===f.data.currency && data.mode===f.data.mode,label+' identity mismatch');
  const actual=data.mode==='TIMELINE'?data.expenses?.[0]:data;
  const expected=f.data.mode==='TIMELINE'?f.data.expenses[0]:f.data;
  for(const k of ['taxBase','tipPercent','taxPercent']) same(actual?.[k],expected[k],label+' decimal or tax mode changed');
  const items=activeItems(data);
  check(Array.isArray(items) && items.length===1,label+' item count mismatch');
  same(items[0].price,f.price,label+' price lost exact string');
  same(items[0].quantity,'1',label+' quantity lost exact string');
  same(items[0].assignedMemberIds,['b'],label+' assignment mismatch');
}
export function saveArgs(f,requestId,token=null) {
  return {p_bill_id:f.data.id,p_title:f.title,p_data:f.data,p_expected_save_revision:token,p_request_id:requestId};
}
export function assertAck(ack,args,owner,f) {
  check(row(ack) && ack.billId===args.p_bill_id && ack.ownerId===owner && ack.requestId===args.p_request_id &&
    ack.calculationVersion===VERSION && UUID.test(ack.saveRevisionToken) && UUID.test(ack.revisionToken) &&
    typeof ack.revisionNumber==='string' && /^[1-9][0-9]*$/.test(ack.revisionNumber),'Invalid save acknowledgement');
  check(ack.data?.user_id===owner && ack.data?.title===args.p_title,'Saved document owner or title mismatch');
  assertFinancialData(ack.data,f);
  check(ack.summary?.title===args.p_title && ack.summary.currency===f.data.currency && ack.summary.total===f.total &&
    ack.summary.memberCount===2,'Exact expected summary mismatch');
  return ack;
}
function success(r,label) { check(r?.ok===true,label+' failed'); return r.data; }
function denied(r,codes,label) { check(r?.ok===false && r.status!==429 && codes.includes(r.code),label+' not rejected with expected code'); }
async function concurrent(a,b) {
  const outcomes=await Promise.allSettled([a,b]);
  check(outcomes.every(x=>x.status==='fulfilled'),'Concurrent transport uncertain; cleanup required');
  return outcomes.map(x=>x.value);
}
function unchanged(r,ack,label) {
  const rows=success(r,label);
  check(Array.isArray(rows)&&rows.length===1,label+' expected exactly one row');
  const b=rows[0];
  check(b.id===ack.billId && b.user_id===ack.ownerId && b.save_revision_token===ack.saveRevisionToken,label+' revision mismatch');
  same(b.data,ack.data,label+' document changed');
  same(b.summary,ack.summary,label+' summary changed');
}
function privateFree(data) { check(!JSON.stringify(data).includes(SENTINEL),'Private sentinel leaked'); }
function history(r) { const h=success(r,'History'); check(Array.isArray(h?.owned)&&Array.isArray(h?.received),'History contract mismatch'); return h; }
function rpc(port,name,args={}) { return port.request('POST','/rest/v1/rpc/'+name,args); }
function bill(port,id,method='GET',body) {
  const q=new URLSearchParams({id:'eq.'+id,select:'id,user_id,title,data,summary,save_revision_token,legacy_save_revision_token'});
  return port.request(method,'/rest/v1/bills?'+q,body);
}

// A fresh asynchronous curl process per request preserves concurrent RPC tests.
// Keys and request bodies travel through stdin, never argv or diagnostic output.
export async function curlFetch(url, options, start=spawn) {
  const target=new URL(url);
  check(target.origin===ORIGIN && !target.username && !target.password && !target.hash,'Unapproved curl target');
  check(['GET','POST','PATCH','DELETE'].includes(options.method),'Unapproved HTTP method');
  const config=[`url = ${JSON.stringify(url)}`,`request = ${JSON.stringify(options.method)}`];
  for(const [name,value] of Object.entries(options.headers||{})) {
    check(/^[A-Za-z0-9-]+$/.test(name) && !/[\r\n\0]/.test(value),'Invalid HTTP header');
    config.push(`header = ${JSON.stringify(name+': '+value)}`);
  }
  if(options.body!==undefined) config.push(`data-binary = ${JSON.stringify(options.body)}`);
  const executable=process.platform==='win32'?'curl.exe':'curl';
  const args=['-q','--config','-','--http1.1','--globoff','--silent','--show-error','--proto','=https',
    '--no-location','--max-redirs','0','--retry','0','--connect-timeout','15','--max-time','40','--write-out','\n%{http_code}'];
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!name.toUpperCase().startsWith('FS_V2_HTTP_')));
  return new Promise((resolve,reject)=>{
    const child=start(executable,args,{windowsHide:true,stdio:['pipe','pipe','ignore'],env,signal:options.signal});
    let chunks=[],size=0,finished=false;
    function fail(message) { if(finished)return; finished=true; reject(new GateFailure(message)); }
    child.on('error',()=>fail('curl process failed'));
    child.stdin.on('error',()=>{ /* close/error reports the outcome; never echo stdin */ });
    child.stdout.on('data',chunk=>{
      if(finished)return;
      size+=chunk.length;
      if(size>2*1024*1024){fail('curl response exceeds limit');child.kill();return;}
      chunks.push(chunk);
    });
    child.on('close',code=>{
      if(finished)return;
      if(code!==0){fail('curl exit '+(Number.isInteger(code)?code:'signal'));return;}
      const output=Buffer.concat(chunks).toString('utf8');chunks=[];
      const separator=output.lastIndexOf('\n');
      const statusText=output.slice(separator+1).trim();
      if(separator<0 || !/^[2-5][0-9]{2}$/.test(statusText)){fail('Invalid HTTP status from curl');return;}
      const status=Number(statusText);
      if(status>=300&&status<400){fail('HTTP redirect rejected');return;}
      finished=true;
      resolve({status,ok:status>=200&&status<300,text:async()=>output.slice(0,separator)});
    });
    child.stdin.end(config.join('\n')+'\n');
  });
}

export function makeHttpPort(key,token=null,fetcher=curlFetch,diagnostic=()=>{}) {
  return {async request(method,path,body) {
    const allowed=(method==='POST' && /^\/(auth\/v1\/(token\?grant_type=password|logout\?scope=local)|rest\/v1\/rpc\/[a-z_0-9]+)$/.test(path)) ||
      (method==='GET' && path==='/auth/v1/user') ||
      (['GET','PATCH','DELETE'].includes(method) && /^\/rest\/v1\/bills\?.+$/.test(path));
    check(allowed,'Unapproved HTTP path or method');
    const operation=method+' '+path.split('?')[0];
    diagnostic('REQUEST '+operation);
    let res;
    try {res=await fetcher(ORIGIN+path,{method,redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{apikey:key,...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json',Prefer:'return=representation'},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});}
    catch(e){
      const detail=e instanceof GateFailure?' ('+e.message+')':'';
      throw new GateFailure('HTTP transport uncertain: '+operation+detail+'; stop and use exact fixture manifest for cleanup');
    }
    check(res.status<300||res.status>=400,'HTTP redirect rejected');
    diagnostic('HTTP '+operation+' STATUS='+res.status);
    let data;
    try {const raw=await res.text(); data=raw?JSON.parse(raw):null;}
    catch {throw new GateFailure('Unexpected non-JSON HTTP response: '+operation);}
    const code=!res.ok && typeof data?.code==='string' && /^[A-Z0-9]{5,8}$/.test(data.code)?data.code:null;
    if(code)diagnostic('HTTP_ERROR_CODE='+code);
    return {ok:res.ok,status:res.status,data:res.ok?data:null,code};
  }};
}
async function authenticate(key,plan,env,clients,report) {
  clients.anon=makeHttpPort(key,null,curlFetch,x=>report('anon '+x));
  for(const role of ROLES) {
    const a=plan.accounts[role];
    const log=x=>report(role+' '+x);
    const anon=makeHttpPort(key,null,curlFetch,log);
    const auth=success(await anon.request('POST','/auth/v1/token?grant_type=password',{email:a.email,password:env[`FS_V2_HTTP_${role.toUpperCase()}_PASSWORD`]}),'Synthetic sign-in: '+role);
    check(typeof auth?.access_token==='string' && auth.user?.id===a.id && auth.user?.email===a.email,'Synthetic sign-in identity mismatch');
    const port=makeHttpPort(key,auth.access_token,curlFetch,log);
    clients[role]=port;
    const user=success(await port.request('GET','/auth/v1/user'),'Authenticated identity: '+role);
    check(user?.id===a.id && user.email===a.email,'Authenticated account mismatch');
    report('AUTHENTICATED '+role);
  }
}
async function logoutFixtures(clients,report) {
  let clean=true;
  for(const role of ROLES) {
    if(!clients[role])continue;
    try {
      const result=await clients[role].request('POST','/auth/v1/logout?scope=local');
      check(result.ok && result.status===204,'Synthetic logout failed');
      report('SESSION_CLEANUP '+role+' PASS');
    } catch {clean=false;report('SESSION_CLEANUP '+role+' INCOMPLETE');}
  }
  return clean;
}
async function verifyEmptyHistories(ports) {
  for(const role of ROLES) {
    const h=history(await rpc(ports[role],'fairshare_list_history_light'));
    check(h.owned.length===0 && h.received.length===0,'Synthetic account is not clean; do not reuse fixtures');
  }
}

export async function runAcceptance(plan,ports,report=()=>{}) {
  validatePlan(plan);
  const {owner,receiver,outsider,anon}=ports;
  const actor=plan.accounts.owner.id;
  const receiverId=plan.accounts.receiver.id;
  await verifyEmptyHistories(ports);
  let passed=0;
  const pass=label=>{passed++;report(label);};
  // Every ID and request is predetermined in the persisted manifest.
  for(const b of plan.bills) {
    const f=fixture(b,actor), e=fixture(b,actor,true);
    const args=saveArgs(f,b.requests.create);
    denied(await rpc(anon,SAVE,saveArgs(f,b.requests.anon)),CLOSED,'Anonymous save');
    const four={...args}; delete four.p_request_id;
    denied(await rpc(owner,SAVE,four),CLOSED,'Four-argument save');
    denied(await rpc(owner,'fairshare_get_financial_payment_ledger_v2',{p_bill_id:b.id}),CLOSED,'Payment preview closed');
    denied(await rpc(owner,'fairshare_set_financial_payment_status_v2',{p_bill_id:b.id,p_transfer_key:'closed-test',p_action:'report',p_revision_token:b.requests.closed}),CLOSED,'Payment mutation closed');
    pass('CLOSED_ENDPOINTS');
    const malformed=structuredClone(f); malformed.data.calculationVersion='invalid';
    denied(await rpc(owner,SAVE,saveArgs(malformed,b.requests.malformed)),['22023'],'Malformed save');
    same(success(await bill(owner,b.id),'Malformed reload'),[],'Malformed save created a row');
    pass('MALFORMED');
    // Simulate lost response at caller boundary: HTTP has completed, but retry uses identical args.
    const [first,replay]=await concurrent(rpc(owner,SAVE,args),rpc(owner,SAVE,args));
    const initial=assertAck(success(first,'Create'),args,actor,f);
    same(assertAck(success(replay,'Concurrent replay'),args,actor,f),initial,'Concurrent duplicate changed acknowledgement');
    same(assertAck(success(await rpc(owner,SAVE,args),'Retry after discarded response'),args,actor,f),initial,'Lost-response replay mismatch');
    unchanged(await bill(owner,b.id),initial,'Reload create');
    pass('CREATE_REPLAY_RELOAD');
    const editA=saveArgs(e,b.requests.editA,initial.saveRevisionToken);
    const editB=saveArgs(e,b.requests.editB,initial.saveRevisionToken);
    const edits=await concurrent(rpc(owner,SAVE,editA),rpc(owner,SAVE,editB));
    check(edits.filter(x=>x.ok).length===1,'Concurrent CAS must have one winner');
    const win=edits[0].ok?0:1;
    denied(edits[1-win],['40001'],'Concurrent stale edit');
    const winningArgs=[editA,editB][win];
    const ack=assertAck(success(edits[win],'Edit winner'),winningArgs,actor,e);
    check(ack.saveRevisionToken!==initial.saveRevisionToken && ack.revisionToken!==initial.revisionToken,'Edit revisions did not change');
    denied(await rpc(owner,SAVE,saveArgs(f,b.requests.stale,initial.saveRevisionToken)),['40001'],'Stale revision');
    denied(await rpc(owner,SAVE,{...winningArgs,p_title:'Mismatch'}),['22023'],'Reused request with changed payload');
    same(success(await rpc(owner,SAVE,args),'Old acknowledgement replay'),initial,'Old replay changed');
    unchanged(await bill(owner,b.id),ack,'Reload after stale replay');
    pass('CAS_CONFLICT_REPLAY');
    denied(await rpc(outsider,SAVE,saveArgs(e,b.requests.outsider,ack.saveRevisionToken)),['42501'],'Outsider save');
    same(success(await bill(outsider,b.id),'Outsider read'),[],'Outsider raw read');
    denied(await bill(owner,b.id,'PATCH',{title:'Bypass'}),['42501'],'Direct update');
    const deleted=await bill(owner,b.id,'DELETE');
    if(deleted.ok) same(deleted.data,[],'Direct V2 delete changed rows'); else denied(deleted,['42501'],'Direct delete');
    const downgrade=structuredClone(e.data); delete downgrade.calculationVersion;
    denied(await rpc(owner,'fairshare_save_bill',{p_bill_id:b.id,p_title:'Downgrade',p_data:downgrade,p_summary:{}}),['42501'],'Legacy downgrade');
    denied(await rpc(owner,'fairshare_save_bill',{p_bill_id:b.id,p_title:'Unsafe V2',p_data:e.data,p_summary:{}}),['22023'],'Legacy V2 payload');
    const current=success(await bill(owner,b.id),'Legacy token read')[0];
    check(current?.legacy_save_revision_token===null,'V2 bill unexpectedly has a legacy revision token');
    // R22 deliberately sets the legacy token to NULL for V2. Pass a valid UUID
    // to reach the version guard (which precedes CAS comparison).
    const legacyToken=b.requests.closed;
    const legacy={p_bill_id:b.id,p_expected:legacyToken,p_request:b.requests.legacySave,p_action:'save',
      p_title:'Downgrade',p_data:{...downgrade,title:'Downgrade',user_id:actor},p_summary:{title:'Downgrade',currency:b.currency,total:e.total,memberCount:2}};
    denied(await rpc(owner,'fairshare_mutate_legacy_bill_r22',legacy),['22023'],'Legacy CAS save');
    denied(await rpc(owner,'fairshare_mutate_legacy_bill_r22',{...legacy,p_action:'delete',p_request:b.requests.legacyDelete,p_title:null,p_data:null,p_summary:null}),['22023'],'Legacy CAS delete');
    denied(await rpc(owner,'fairshare_create_public_bill_link',{p_bill_id:b.id}),['42501'],'Public link');
    unchanged(await bill(owner,b.id),ack,'Reload after denied writes');
    pass('WRITE_AUTHORIZATION');
    const h=history(await rpc(owner,'fairshare_list_history_light')).owned.find(x=>x.id===b.id);
    check(h?.data?.__historyProjection===true && h.secure_payment_status==='UNKNOWN' && h.secure_confirmed_transfer_keys===null,'Owned history status mismatch');
    assertFinancialData(h.data,e,'Owned history'); privateFree(h);
    same(success(await rpc(owner,'fairshare_share_bill',{p_bill_id:b.id,p_receiver_ids:[receiverId]}),'Share'),1,'Share count mismatch');
    same(success(await rpc(owner,'fairshare_share_bill',{p_bill_id:b.id,p_receiver_ids:[receiverId]}),'Duplicate share'),0,'Duplicate share count');
    const share=success(await rpc(receiver,'fairshare_get_shared_bill',{p_bill_id:b.id}),'Shared detail');
    check(share?.bill?.id===b.id && UUID.test(share.id),'Shared detail identity mismatch');
    assertFinancialData(share.bill.data,e,'Shared detail'); privateFree(share);
    const projected={...h.data};delete projected.__historyProjection;
    same(share.bill.data,projected,'History/received projection mismatch');
    same(success(await rpc(receiver,'fairshare_get_shared_bill',{p_bill_id:share.id}),'Shared reference'),share,'Shared reference mismatch');
    const received=history(await rpc(receiver,'fairshare_list_history_light')).received.find(x=>x.bill?.id===b.id);
    same(received?.bill?.data,share.bill.data,'Received history mismatch');
    same(success(await bill(receiver,b.id),'Recipient raw read'),[],'Recipient raw bill visible');
    for(const id of [b.id,share.id]) same(success(await rpc(outsider,'fairshare_get_shared_bill',{p_bill_id:id}),'Outsider share'),null,'Outsider share visible');
    check(!history(await rpc(outsider,'fairshare_list_history_light')).received.some(x=>x.bill?.id===b.id),'Outsider received history leaked');
    pass('HISTORY_SHARING');
  }
  // V1 coexistence: write only a dedicated synthetic legacy fixture.
  const id=plan.legacy.id, title='Legacy synthetic';
  const data={id,title,date:'2026-12-20',user_id:actor,mode:'SINGLE',currency:'VND',splitMode:'ITEMIZED',
    paidByMemberId:'a',tipPercent:0,taxPercent:0,members:[{id:'a',name:'Owner',userId:actor}],
    items:[{id:'i',name:'Item',price:125,quantity:1,assignedMemberIds:['a']}]};
  const summary={title,currency:'VND',total:125,memberCount:1};
  success(await rpc(owner,'fairshare_save_bill',{p_bill_id:id,p_title:title,p_data:data,p_summary:summary}),'Legacy fixture save');
  const rows=success(await bill(owner,id),'Legacy reload');
  check(rows.length===1 && rows[0].user_id===actor && rows[0].data.calculationVersion===undefined && rows[0].summary.total===125,'Legacy fixture changed');
  pass('LEGACY_COEXISTENCE');
  return {passed,cleanupRequired:true};
}

async function main() {
  const [mode,file]=process.argv.slice(2);
  check(file && process.argv.length===4,'Usage: --plan|--preflight|--execute <manifest.json>');
  const path=resolve(file);
  if(mode==='--plan') {
    writeFileSync(path,JSON.stringify(makePlan(),null,2)+'\n',{flag:'wx',mode:0o600});
    console.log('OFFLINE_PLAN_CREATED');
    return;
  }
  check(mode==='--execute'||mode==='--preflight','Explicit execution mode required');
  const key=assertLiveEnvironment(process.env);
  const plan=validatePlan(JSON.parse(readFileSync(path,'utf8')));
  // Preflight authenticates and reads histories only, with no Save RPC grant required.
  // Execute reserves a single attempt before any request; uncertain writes are never retried.
  if(mode==='--execute')writeFileSync(path+'.started','STARTED\n',{flag:'wx',mode:0o600});
  const ports={};
  let result, failure;
  const report=line=>console.log(line);
  try {
    await authenticate(key,plan,process.env,ports,report);
    if(mode==='--preflight')await verifyEmptyHistories(ports);
    else result=await runAcceptance(plan,ports,label=>report('PASS '+label));
  } catch(e){failure=e;}
  finally {
    const clean=await logoutFixtures(ports,report);
    if(!clean&&!failure)failure=new GateFailure('Session cleanup incomplete');
    if(mode==='--execute')report('REVOKE_AND_REVIEWED_FIXTURE_CLEANUP_REQUIRED');
  }
  if(failure)throw failure;
  if(mode==='--preflight')report('CURL_HTTP_PREFLIGHT=PASS');
  else report('HTTP_SCENARIOS_PASS='+result.passed);
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error=>{console.error('ACCEPTANCE_STOPPED: '+(error instanceof GateFailure?error.message:'unexpected local or transport failure')+'; no automatic retry or cleanup');process.exitCode=1;});
}
