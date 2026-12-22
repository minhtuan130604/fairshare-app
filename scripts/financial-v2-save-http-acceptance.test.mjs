import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ORIGIN, VERSION, makePlan, validatePlan, assertLiveEnvironment, fixture, saveArgs,
  assertAck, assertFinancialData, curlFetch, makeHttpPort, runAcceptance } from './financial-v2-save-http-acceptance.mjs';

function plan() { const p=makePlan(); for(const a of Object.values(p.accounts)) a.id=randomUUID(); return p; }
function env() {return {FS_V2_HTTP_URL:ORIGIN,FS_V2_HTTP_APPROVAL:'RUN_ISOLATED_STAGING_SAVE_ONLY',
  FS_V2_HTTP_PHASE_B:'REVIEWED_GRANT_AND_CLEANUP_READY',FS_V2_HTTP_ANON_KEY:'sb_publishable_fake',
  FS_V2_HTTP_OWNER_PASSWORD:'fake',FS_V2_HTTP_RECEIVER_PASSWORD:'fake',FS_V2_HTTP_OUTSIDER_PASSWORD:'fake'};}
test('offline plan is exact, unique and secret-free',()=>{
  const p=makePlan();validatePlan(p,false);
  assert.throws(()=>validatePlan(p),/account ID/);
  assert.equal(p.bills.length,4);
  assert.equal(new Set(p.bills.flatMap(b=>Object.values(b.requests))).size,40);
  assert.doesNotMatch(JSON.stringify(p),/password|access_token|service_role/);
  const a=plan();a.accounts.receiver.id=a.accounts.owner.id;
  assert.throws(()=>validatePlan(a),/distinct/);
});
test('manifest rejects arbitrary bill, email and duplicate request substitutions',()=>{
  for(const mutate of [p=>p.bills[0].id='existing-bill',p=>p.accounts.owner.email='real@example.com',
    p=>p.bills[1].requests.create=p.bills[0].requests.create,p=>p.legacy.id='real',p=>p.origin='https://evil.example']) {
    const p=plan();mutate(p);assert.throws(()=>validatePlan(p));
  }
});
test('live mode requires exact approval, reviewed cleanup and isolated target',()=>{
  assert.equal(assertLiveEnvironment(env()),'sb_publishable_fake');
  for(const changes of [{FS_V2_HTTP_APPROVAL:undefined},{FS_V2_HTTP_PHASE_B:undefined},
    {FS_V2_HTTP_URL:'https://rywxyndbvsruvmzyvqsj.supabase.co'},{FS_V2_HTTP_URL:ORIGIN+'/rest/v1'},
    {VITE_FINANCIAL_SAVE_V2:'true'},{VITE_LEGACY_CAS_R22:'true'},{FS_V2_HTTP_ANON_KEY:'sb_secret_test'},
    {FS_V2_HTTP_OUTSIDER_PASSWORD:''}]) assert.throws(()=>assertLiveEnvironment({...env(),...changes}));
  const jwt=payload=>'a.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.b';
  assert.doesNotThrow(()=>assertLiveEnvironment({...env(),FS_V2_HTTP_ANON_KEY:jwt({role:'anon',ref:'cjdxcsmhswjywlxgzcwv'})}));
  assert.throws(()=>assertLiveEnvironment({...env(),FS_V2_HTTP_ANON_KEY:jwt({role:'service_role',ref:'cjdxcsmhswjywlxgzcwv'})}));
});
test('CLI --plan does not require credentials, refuses overwrite; execute invalid approval fails first',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fs-v2-http-test-'));
  try {
    const script=fileURLToPath(new URL('./financial-v2-save-http-acceptance.mjs',import.meta.url));
    const file=join(dir,'plan.json');
    const run=(mode)=>spawnSync(process.execPath,[script,mode,file],{encoding:'utf8',env:{}});
    assert.equal(run('--plan').status,0);
    validatePlan(JSON.parse(readFileSync(file,'utf8')),false);
    assert.notEqual(run('--plan').status,0);
    assert.notEqual(run('--execute').status,0);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
test('fixtures match exact VND subtotal-plus-service and RUB decimals in both modes',()=>{
  const p=plan();
  for(const b of p.bills) {
    const f=fixture(b,p.accounts.owner.id);
    assert.equal(f.total,b.currency==='VND'?132:1.25);
    assert.equal(f.price,b.currency==='VND'?'100':'1.25');
    assertFinancialData(f.data,f);
  }
});
function ack(f,args,owner) {return {billId:f.data.id,ownerId:owner,requestId:args.p_request_id,calculationVersion:VERSION,
  saveRevisionToken:randomUUID(),revisionToken:randomUUID(),revisionNumber:'1',
  data:{...f.data,user_id:owner,title:args.p_title},summary:{title:args.p_title,currency:f.data.currency,total:f.total,memberCount:2}};}
test('acknowledgement refuses wrong identity, numeric decimal drift, incorrect formula or missing revision',()=>{
  const p=plan(), f=fixture(p.bills[0],p.accounts.owner.id), args=saveArgs(f,p.bills[0].requests.create);
  const a=ack(f,args,p.accounts.owner.id); assertAck(a,args,p.accounts.owner.id,f);
  for(const mutate of [x=>x.ownerId=randomUUID(),x=>x.requestId=randomUUID(),x=>x.summary.total=130,
    x=>x.data.items[0].price=100,x=>x.revisionNumber=1,x=>x.saveRevisionToken=null]) {
    const bad=structuredClone(a);mutate(bad);assert.throws(()=>assertAck(bad,args,p.accounts.owner.id,f));
  }
});
test('HTTP port pins origin, rejects redirects and suppresses raw error body',async()=>{
  let called=0;
  const port=makeHttpPort('fake','jwt',async(url,options)=>{
    called++;
    assert.equal(url,ORIGIN+'/rest/v1/rpc/fairshare_list_history_light');
    assert.equal(options.redirect,'error');
    return new Response(JSON.stringify({code:'42501',message:'SECRET'}),{status:403});
  });
  const result=await port.request('POST','/rest/v1/rpc/fairshare_list_history_light',{});
  assert.deepEqual(result,{ok:false,status:403,data:null,code:'42501'});
  await assert.rejects(port.request('GET','//evil.example'),/Unapproved/);
  assert.equal(called,1);
});
test('HTTP non-JSON and network error stop without echoing credentials',async()=>{
  const p=makeHttpPort('fake',null,async()=>{throw new Error('SECRET');});
  await assert.rejects(p.request('POST','/rest/v1/rpc/test',{}),/transport uncertain/);
  const bad=makeHttpPort('fake',null,async()=>new Response('not json',{status:429}));
  await assert.rejects(bad.request('POST','/rest/v1/rpc/test',{}),/non-JSON/);
});

// Offline fake subprocess: captures curl arguments and stdin, and can delay each
// response independently. No Supabase connection or real credentials are used.
function fakeCurl({reply='{}\n200',exit=0,delay=0}={}) {
  const calls=[];
  let active=0,peak=0;
  const start=(executable,args,options)=>{
    const child=new EventEmitter();
    child.stdout=new PassThrough();
    child.kill=()=>{};
    const call={executable,args,options,input:''};calls.push(call);
    active++;peak=Math.max(peak,active);
    child.stdin=new Writable({write(chunk,_encoding,done){call.input+=chunk.toString();done();}});
    child.stdin.on('finish',()=>setTimeout(()=>{
      child.stdout.end(reply);active--;child.emit('close',exit);
    },delay));
    return child;
  };
  return {start,calls,peak:()=>peak};
}
const curlOptions={method:'POST',headers:{apikey:'sb_publishable_FAKE',Authorization:'Bearer FAKE_TOKEN'},body:JSON.stringify({password:'FAKE_PASSWORD'})};
test('curl transport pins HTTPS, does not expose credentials in argv and uses no retries or redirects',async()=>{
  const fake=fakeCurl();
  const result=await curlFetch(ORIGIN+'/auth/v1/token?grant_type=password',curlOptions,fake.start);
  assert.equal(result.status,200);assert.equal(await result.text(),'{}');
  const [{args,input,options}]=fake.calls;
  assert.equal(args[0],'-q');assert.ok(args.includes('--http1.1'));assert.ok(args.includes('--no-location'));
  assert.equal(args[args.indexOf('--retry')+1],'0');
  assert.equal(args[args.indexOf('--proto')+1],'=https');
  assert.equal(args[args.indexOf('--config')+1],'-');
  assert.doesNotMatch(JSON.stringify(args),/FAKE/);
  assert.match(input,/FAKE_PASSWORD/);assert.match(input,/FAKE_TOKEN/);
  assert.equal(options.stdio[2],'ignore');
  assert.equal(Object.keys(options.env).some(k=>k.toUpperCase().startsWith('FS_V2_HTTP_')),false);
  await assert.rejects(curlFetch('https://evil.example',curlOptions,fake.start),/Unapproved curl target/);
  await assert.rejects(curlFetch(ORIGIN,{...curlOptions,headers:{apikey:'fake\r\nInjected: yes'}},fake.start),/Invalid HTTP header/);
  assert.equal(fake.calls.length,1);
});
test('two curl requests overlap rather than serializing the CAS race',async()=>{
  const fake=fakeCurl({delay:15});
  const call=()=>curlFetch(ORIGIN+'/rest/v1/rpc/fairshare_save_financial_bill_v2',curlOptions,fake.start);
  await Promise.all([call(),call()]);
  assert.equal(fake.peak(),2);assert.equal(fake.calls.length,2);
});
test('curl timeout, redirects and invalid status fail closed without leaking response',async()=>{
  for(const [opts,pattern] of [[{reply:'SECRET\n000',exit:28},/curl exit 28/],
    [{reply:'SECRET\n302'},/redirect rejected/],[{reply:'SECRET\n000'},/Invalid HTTP status/]]) {
    const fake=fakeCurl(opts);
    await assert.rejects(curlFetch(ORIGIN,curlOptions,fake.start),error=>pattern.test(error.message)&&!error.message.includes('SECRET'));
  }
  const fake=fakeCurl({reply:'\n204'});
  const result=await curlFetch(ORIGIN,curlOptions,fake.start);
  assert.equal(result.status,204);assert.equal(await result.text(),'');
});
test('curl port diagnostics disclose only operation, HTTP status and allowlisted SQLSTATE',async()=>{
  const fake=fakeCurl({reply:'{"code":"42501","message":"SECRET"}\n403'}), logs=[];
  const port=makeHttpPort('FAKE_KEY','FAKE_TOKEN',(url,options)=>curlFetch(url,options,fake.start),x=>logs.push(x));
  assert.deepEqual(await port.request('POST','/rest/v1/rpc/test',{password:'FAKE_PASSWORD'}),{ok:false,status:403,data:null,code:'42501'});
  assert.deepEqual(logs,['REQUEST POST /rest/v1/rpc/test','HTTP POST /rest/v1/rpc/test STATUS=403','HTTP_ERROR_CODE=42501']);
  await assert.rejects(port.request('DELETE','/auth/v1/user'),/Unapproved/);
  assert.equal(fake.calls.length,1);
});

// A deliberately local fake exercises the whole orchestration, not PostgreSQL or Supabase.
function mockPorts(p,{fault}={}) {
  const rows=new Map(), receipts=new Map(), shares=new Map();
  const owner=p.accounts.owner.id;
  const ok=data=>({ok:true,data}), err=code=>({ok:false,code});
  const project=d=>{
    const clean=JSON.parse(JSON.stringify(d,(k,v)=>['secret','account_number','phone_number'].includes(k)?undefined:v));
    delete clean.user_id; return clean;
  };
  const make=role=>({async request(method,path,args) {
    if(path.startsWith('/rest/v1/bills?')){
      const id=new URLSearchParams(path.split('?')[1]).get('id').slice(3);
      if(method==='PATCH')return err('42501');
      if(method==='DELETE')return ok([]);
      return ok(role==='owner'&&rows.has(id)?[structuredClone(rows.get(id))]:[]);
    }
    const name=path.split('/').at(-1);
    if(name==='fairshare_list_history_light')return ok({
      owned:role==='owner'?[...rows.values()].map(b=>({id:b.id,data:{...project(b.data),__historyProjection:true},secure_payment_status:'UNKNOWN',secure_confirmed_transfer_keys:null})):[],
      received:role==='receiver'?[...shares.values()]:[]});
    if(name==='fairshare_save_financial_bill_v2'){
      if(role==='anon'||!args.p_request_id||role==='outsider')return err('42501');
      if(args.p_data.calculationVersion!==VERSION)return err('22023');
      if(receipts.has(args.p_request_id)){
        const old=receipts.get(args.p_request_id);
        return isSame(old.args,args)?ok(structuredClone(old.ack)):err('22023');
      }
      const b=p.bills.find(x=>x.id===args.p_bill_id), prev=rows.get(b.id);
      if(prev&&prev.save_revision_token!==args.p_expected_save_revision)return err('40001');
      const f=fixture(b,owner,!!prev), a=ack(f,args,owner);
      if(fault==='bad-total') a.summary.total=0;
      rows.set(b.id,{id:b.id,user_id:owner,data:a.data,summary:a.summary,save_revision_token:a.saveRevisionToken,legacy_save_revision_token:null});
      receipts.set(args.p_request_id,{args:structuredClone(args),ack:structuredClone(a)});
      return ok(a);
    }
    if(name==='fairshare_share_bill'){
      if(shares.has(args.p_bill_id))return ok(0);
      const b=rows.get(args.p_bill_id);shares.set(b.id,{id:randomUUID(),bill:{id:b.id,data:project(b.data)}});return ok(1);
    }
    if(name==='fairshare_get_shared_bill'){
      if(role!=='receiver')return ok(null);
      return ok(shares.get(args.p_bill_id)||[...shares.values()].find(s=>s.id===args.p_bill_id)||null);
    }
    if(name==='fairshare_save_bill'){
      if(args.p_bill_id!==p.legacy.id)return err(args.p_data.calculationVersion?'22023':'42501');
      rows.set(args.p_bill_id,{id:args.p_bill_id,user_id:owner,data:args.p_data,summary:args.p_summary});return ok(null);
    }
    if(name==='fairshare_mutate_legacy_bill_r22')return err('22023');
    if(name==='fairshare_get_financial_payment_ledger_v2'&&fault==='rate-limit')return err('429');
    return err('42501');
  }});
  return Object.fromEntries(['owner','receiver','outsider','anon'].map(r=>[r,make(r)]));
}
function isSame(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
test('all four fixtures traverse full offline orchestration and V1 coexistence',async()=>{
  const p=plan(), labels=[];
  const r=await runAcceptance(p,mockPorts(p),x=>labels.push(x));
  assert.equal(r.passed,25);assert.equal(r.cleanupRequired,true);
  assert.equal(labels.filter(x=>x==='HISTORY_SHARING').length,4);
});
test('orchestration fails on wrong summary and rate limit instead of treating them as PASS',async()=>{
  for(const [fault,pattern] of [['bad-total',/summary mismatch/],['rate-limit',/not rejected/]]) {
    const p=plan();await assert.rejects(runAcceptance(p,mockPorts(p,{fault})),pattern);
  }
});
test('nonempty fixture account history stops before mutation',async()=>{
  const p=plan();let writes=0;
  const port={request:async(method,path)=>{
    if(!path.endsWith('fairshare_list_history_light'))writes++;
    return {ok:true,data:{owned:[{id:'existing'}],received:[]}};
  }};
  await assert.rejects(runAcceptance(p,{owner:port,receiver:port,outsider:port,anon:port}),/not clean/);
  assert.equal(writes,0);
});
