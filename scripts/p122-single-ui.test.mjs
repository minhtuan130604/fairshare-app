import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { vndAmount, assertPersistedBill, assertCleanupRows, uiStep, stagingRpcName, rpcErrorCode, attachRpcDiagnostics } from './p122-single-ui.mjs';

const owner = 'owner';
const title = 'P122 unique';
const names = ['P122 A', 'P122 B'];
const fixture = () => ({
  id: 'bill-id', user_id: owner, title, legacy_save_revision_token: 'revision',
  summary: { total: 100000, currency: 'VND', memberCount: 2 },
  data: { id: 'bill-id', user_id: owner, title, mode: 'SINGLE', currency: 'VND', splitMode: 'ITEMIZED',
    taxPercent: 0, tipPercent: 0, paidByMemberId: 'a',
    members: [{ name: names[0], id: 'a', userId: owner }, { name: names[1], id: 'b' }],
    items: [{ name: 'Coffee', quantity: 2, price: 30000, assignedMemberIds: ['a', 'b'] },
      { name: 'Toast', quantity: 1, price: 40000, assignedMemberIds: ['b', 'a'] }] },
});
test('whole VND parser accepts locale output without conflating different currency or quantity', () => {
  for (const locale of ['vi-VN', 'en-US', 'ru-RU', 'zh-CN']) {
    const display = new Intl.NumberFormat(locale, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(100000);
    assert.equal(vndAmount(display), 100000);
  }
  assert.equal(vndAmount('50.000 ₫'), 50000);
  for (const value of ['50.000 ₽', '100000', 'VND 100,00', '-50.000 ₫', '2 × 30.000 ₫', '50.000 ₫ 10']) assert.throws(() => vndAmount(value));
});
test('full persisted SINGLE itemized fixture passes', () => {
  assert.equal(assertPersistedBill(fixture(), owner, title, names), 'bill-id');
});
test('wrong identity, mode, amount, payer, fee, or allocation cannot pass', () => {
  for (const change of [
    row => { row.user_id = 'other'; }, row => { row.data.mode = 'TIMELINE'; },
    row => { row.data.currency = 'RUB'; }, row => { row.data.paidByMemberId = 'b'; },
    row => { row.data.taxPercent = 10; }, row => { row.data.items[0].quantity = 1; },
    row => { row.data.items[1].assignedMemberIds = ['a', 'a']; },
    row => { row.data.members[1].userId = 'other'; }, row => { row.summary.total = 90000; },
  ]) {
    const row = fixture(); change(row);
    assert.throws(() => assertPersistedBill(row, owner, title, names));
  }
});
test('cleanup accepts only invocation-owned rows with exact IDs and CAS revision', () => {
  assert.deepEqual(assertCleanupRows([], owner), []);
  assert.equal(assertCleanupRows([fixture()], owner).length, 1);
  assert.throws(() => assertCleanupRows([{ ...fixture(), user_id: 'other' }], owner));
  assert.throws(() => assertCleanupRows([{ ...fixture(), id: '' }], owner));
  assert.throws(() => assertCleanupRows([{ ...fixture(), legacy_save_revision_token: null }], owner));
});

test('the actual browser staging guard rejects production, CAS off and any V2 flag on', async () => {
  const { assertBrowserStaging } = await import('./r72-browser-acceptance.mjs');
  const env = {
    VITE_SUPABASE_URL: 'https://cjdxcsmhswjywlxgzcwv.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    VITE_LEGACY_CAS_R22: 'true',
    VITE_FINANCIAL_SAVE_V2: 'false',
    VITE_FINANCIAL_EDIT_V2: 'false',
    VITE_FINANCIAL_AUTOSAVE_V2: 'false',
    VITE_FINANCIAL_PAYMENT_V2_PREVIEW: 'false',
    VITE_FINANCIAL_PAYMENT_V2_ACTIONS: 'false',
  };
  assert.doesNotThrow(() => assertBrowserStaging(env));
  assert.throws(() => assertBrowserStaging({ ...env, VITE_SUPABASE_URL: 'https://rywxyndbvsruvmzyvqsj.supabase.co' }));
  assert.throws(() => assertBrowserStaging({ ...env, VITE_LEGACY_CAS_R22: 'false' }));
  assert.throws(() => assertBrowserStaging({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_test' }));
  for (const flag of Object.keys(env).filter(key => key.includes('_V2'))) {
    assert.throws(() => assertBrowserStaging({ ...env, [flag]: 'true' }));
  }
});

test('UI steps record an exact fixed label and preserve failures without logging raw messages', async () => {
  const calls = [];
  const log = (...args) => calls.push(args);
  assert.equal(await uiStep(log, 'create:fill-title', async () => 42), 42);
  const failure = new Error('private input value');
  failure.name = 'TimeoutError';
  await assert.rejects(uiStep(log, 'create:open-members-desktop', async () => { throw failure; }), error => error === failure);
  assert.deepEqual(calls, [
    ['ui-step', 'START', { step: 'create:fill-title' }],
    ['ui-step', 'PASS', { step: 'create:fill-title' }],
    ['ui-step', 'START', { step: 'create:open-members-desktop' }],
    ['ui-step', 'FAIL', { step: 'create:open-members-desktop', reason: 'TimeoutError' }],
  ]);
});

test('RPC trace records only approved staging RPC names and valid protocol codes', () => {
  const base = 'https://cjdxcsmhswjywlxgzcwv.supabase.co';
  assert.equal(stagingRpcName(base + '/rest/v1/rpc/fairshare_get_payment_ledger?token=private'), 'fairshare_get_payment_ledger');
  for (const raw of ['https://other.supabase.co/rest/v1/rpc/test', base + '/storage/v1/object/secret', base + '/rest/v1/rpc/test/extra', base + '/rest/v1/rpc/%20', 'invalid']) assert.equal(stagingRpcName(raw), null);
  for (const code of ['42501', 'P0001', 'PGRST116']) assert.equal(rpcErrorCode(code), code);
  assert.equal(rpcErrorCode('secret key or arbitrary text'), null);
});
test('RPC failure keeps the step at request time, rather than response time, and omits secrets', async () => {
  const page = new EventEmitter();
  const calls = [];
  const trace = attachRpcDiagnostics(page, 'create-ui', (...args) => calls.push(JSON.stringify(args)));
  const url = 'https://cjdxcsmhswjywlxgzcwv.supabase.co/rest/v1/rpc/fairshare_get_payment_ledger?private=SECRET';
  const request = { url: () => url };
  trace.stepLog('ui-step', 'START', { step: 'create:add-item:Coffee' });
  page.emit('request', request);
  trace.stepLog('ui-step', 'START', { step: 'create:cloud-save' });
  page.emit('response', { url: () => url, request: () => request, status: () => 403, json: async () => ({ code: '42501', message: 'SECRET', details: 'SECRET' }) });
  await trace.finish();
  assert.deepEqual(trace.failures, [{ context: 'create-ui', step: 'create:add-item:Coffee', rpc: 'fairshare_get_payment_ledger', status: 403, code: '42501' }]);
  assert.ok(calls.some(entry => entry.includes('rpc-error-code')));
  assert.ok(calls.every(entry => !entry.includes('SECRET')));
});
