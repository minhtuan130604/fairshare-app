import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authAdminDiagnostic, formatAuthAdminFailure, provisionSyntheticAccount, createAdminClient } from './r72-account-provisioning.mjs';

const clientReturning = result => ({ auth: { admin: { createUser: async () => result } } });

test('uses SDK success contract and records id immediately', async () => {
  const created = []; const logs = []; let request;
  const client = { auth: { admin: { createUser: async value => { request = value; return { data: { user: { id: 'user-success' } }, error: null }; } } } };
  const account = await provisionSyntheticAccount({ client, email: 'synthetic@example.test', password: 'secret-value', label: 'A', invocationId: 'inv-success', syntheticIdentifier: 'synthetic-A', onCreated: account => created.push(account), log: line => logs.push(line) });
  assert.equal(account.id, 'user-success'); assert.equal(created[0].id, 'user-success'); assert.match(logs[0], /inv-success/); assert.match(logs[0], /synthetic-A/); assert.doesNotMatch(logs.join('\\n'), /secret-value/);
  assert.equal(request.email, 'synthetic@example.test'); assert.equal(request.email_confirm, true); assert.equal(request.user_metadata.invocationId, 'inv-success');
});

test('reports SDK HTTP status, code, message and response structure without credentials', async () => {
  const result = { data: { user: null }, error: { status: 422, code: 'email_exists', message: 'A synthetic account already exists', secret: 'do-not-print' } };
  const diagnostic = authAdminDiagnostic(result); assert.equal(diagnostic.status, 422); assert.equal(diagnostic.errorCode, 'email_exists'); assert.equal(diagnostic.errorMessage, 'A synthetic account already exists'); assert.deepEqual(diagnostic.responseStructure.result, ['data', 'error']);
  await assert.rejects(() => provisionSyntheticAccount({ client: clientReturning(result), email: 'x@example.test', password: 'hidden', label: 'A', onCreated: () => {} }), error => { assert.match(error.message, /status=422/); assert.match(error.message, /code=email_exists/); assert.doesNotMatch(error.message, /hidden|do-not-print/); return true; });
});

test('rejects malformed success response and leaves no unknown id to clean up', async () => {
  const created = []; await assert.rejects(() => provisionSyntheticAccount({ client: clientReturning({ data: {}, error: null }), email: 'x@example.test', password: 'hidden', label: 'A', onCreated: account => created.push(account) }), /malformed response/); assert.equal(created.length, 0);
});

test('records partial user id so caller cleanup can remove it after SDK error', async () => {
  const created = []; const result = { data: { user: { id: 'partial-user' } }, error: { status: 500, code: 'unexpected_failure', message: 'response indicated failure' } }; await assert.rejects(() => provisionSyntheticAccount({ client: clientReturning(result), email: 'x@example.test', password: 'hidden', label: 'A', onCreated: account => created.push(account) }), /status=500/); assert.deepEqual(created.map(account => account.id), ['partial-user']);
});

test('accepts staging sb_secret keys as SDK client credentials', () => { const client = createAdminClient('https://example.supabase.co', 'sb_secret_staging-value'); assert.equal(typeof client.auth.admin.createUser, 'function'); });
test('formats missing error fields safely', () => { assert.match(formatAuthAdminFailure({ data: null, error: {} }, 'create'), /status=unknown, code=unknown/); });
