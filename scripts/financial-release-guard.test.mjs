import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertFinancialReleaseEnvironment as guard, FINANCIAL_FLAGS } from './financial-release-guard.mjs';
const isolated = 'http://127.0.0.1:54421';
const production = 'https://rywxyndbvsruvmzyvqsj.supabase.co';
const save = 'VITE_FINANCIAL_SAVE_V2';
const edit = 'VITE_FINANCIAL_EDIT_V2';
const auto = 'VITE_FINANCIAL_AUTOSAVE_V2';
const preview = 'VITE_FINANCIAL_PAYMENT_V2_PREVIEW';
const actions = 'VITE_FINANCIAL_PAYMENT_V2_ACTIONS';
const staging = (env = {}, overrides = {}) => ({ mode: 'financial-staging', env: { VITE_SUPABASE_URL: isolated, ...env }, stagingOrigin: isolated, ...overrides });
test('default production and guest builds stay available', () => guard({ mode: 'production', env: {} }));
test('legacy payment flags remain independent', () => guard({ mode: 'production', env: { VITE_PAYMENT_V2_PREVIEW: 'true', VITE_PAYMENT_V2_ACTIONS: 'true' } }));
for (const flag of FINANCIAL_FLAGS) {
  test(`${flag}: production blocked`, () => assert.throws(() => guard({ mode: 'production', env: { [flag]: 'true' } }), /explicit/));
  test(`${flag}: malformed value blocked`, () => assert.throws(() => guard({ mode: 'production', env: { [flag]: 'TRUE' } }), /Invalid boolean/));
  test(`${flag}: explicit false accepted`, () => guard({ mode: 'production', env: { [flag]: 'false' } }));
}
test('production Vercel cannot use staging mode', () => assert.throws(() => guard(staging({ [save]: 'true' }, { deployment: 'production' })), /non-production/));
test('unknown deployment fails closed', () => assert.throws(() => guard(staging({ [save]: 'true' }, { deployment: 'other' })), /Unknown deployment/));
test('explicit loopback save permitted', () => guard(staging({ [save]: 'true' })));
test('all flags allowed only on approved staging target', () => guard(staging(Object.fromEntries(FINANCIAL_FLAGS.map(f => [f, 'true'])), { deployment: 'preview' })));
test('different port rejected', () => assert.throws(() => guard(staging({ [save]: 'true', VITE_SUPABASE_URL: 'http://127.0.0.1:54422' })), /isolated/));
test('missing approval rejected', () => assert.throws(() => guard(staging({ [save]: 'true' }, { stagingOrigin: undefined })), /isolated/));
test('production target rejected even if approved', () => assert.throws(() => guard(staging({ [save]: 'true', VITE_SUPABASE_URL: production }, { stagingOrigin: production })), /isolated/));
for (const url of ['https://custom.example.com', 'http://abcdefghijklmnopqrst.supabase.co', isolated + '/rest/v1', isolated + '?secret=1', 'http://user:pass@127.0.0.1:54421', 'http://localhost.evil.example']) {
  test(`invalid origin case ${url.includes('secret') ? 'query' : url.includes('pass') ? 'credentials' : url}`, () => assert.throws(() => guard(staging({ [save]: 'true', VITE_SUPABASE_URL: url }, { stagingOrigin: url })), /isolated/));
}
test('approved hosted staging permitted', () => { const url = 'https://abcdefghijklmnopqrst.supabase.co'; guard(staging({ [preview]: 'true', VITE_SUPABASE_URL: url }, { stagingOrigin: url })); });
test('edit needs save', () => assert.throws(() => guard(staging({ [edit]: 'true' })), /edit requires save/));
test('autosave needs edit', () => assert.throws(() => guard(staging({ [auto]: 'true', [save]: 'true' })), /autosave requires edit/));
test('actions need preview', () => assert.throws(() => guard(staging({ [actions]: 'true' })), /actions require preview/));

test('legacy CAS defaults off; rejects malformed flag', () => {
  guard({ mode: 'production', env: { VITE_LEGACY_CAS_R22: 'false' } });
  assert.throws(() => guard({ mode: 'production', env: { VITE_LEGACY_CAS_R22: 'TRUE' } }), /Invalid boolean/);
});
test('legacy CAS cannot be enabled on production or unapproved origin', () => {
  const env = { VITE_LEGACY_CAS_R22: 'true' };
  assert.throws(() => guard({ mode: 'production', env }), /isolated staging/);
  assert.throws(() => guard(staging(env, { deployment: 'production' })), /isolated staging/);
  assert.throws(() => guard(staging(env, { stagingOrigin: undefined })), /isolated staging/);
  assert.throws(() => guard(staging({ ...env, VITE_SUPABASE_URL: production }, { stagingOrigin: production })), /isolated staging/);
});
test('legacy CAS staging opt-in excludes all V2 flags', () => {
  const env = { VITE_LEGACY_CAS_R22: 'true' };
  guard(staging(env));
  guard(staging(env, { deployment: 'preview' }));
  assert.throws(() => guard(staging({ ...env, [save]: 'true' })), /V2 flags off/);
});
