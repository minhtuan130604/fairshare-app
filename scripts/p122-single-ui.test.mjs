import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { vndAmount, assertPersistedBill, assertCleanupRows, uiStep, stagingRpcName, rpcErrorCode, attachRpcDiagnostics, p122Mode, establishFriendship, verifyFriendPickerContract, assertReportedTransferUi, assertConfirmedTransferUi, syntheticUsername, assertSharingLedger, assertRevokedShareAccess, selectShareFriend, openReceivedBill, matchesShareResponse, verifyShareResponse, assertConfirmedAggregateUi } from './p122-single-ui.mjs';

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
test('dedicated sharing mode preserves the P12.2-01 run entrypoint', () => {
  assert.equal(p122Mode(['--run']), 'single');
  assert.equal(p122Mode(['--sharing']), 'sharing');
  assert.equal(p122Mode(['--sharing-deep-link']), 'sharing-deep-link');
  assert.equal(p122Mode(['--preflight']), 'preflight');
  assert.throws(() => p122Mode(['--other']));
});
test('sharing prerequisite accepts through authenticated recipient contract and verifies readbacks', async () => {
  const ownerAccount = { id: 'owner-id', email: 'owner@example.test', displayName: 'P122 A' };
  const receiver = { id: 'receiver-id', email: 'receiver@example.test', displayName: 'P122 B bca1bdc5' };
  const calls = [];
  const row = { id: 'friendship-id', user_id: ownerAccount.id, friend_id: null, friend_email: receiver.email, status: 'pending' };
  const admin = {
    from: () => ({ select: () => ({ or: async () => ({ data: [], error: null }) }) }),
  };
  const profiles = new Map();
  const accountClient = (id, role) => ({ from: table => {
    if (table === 'profiles') return { upsert: async data => { calls.push(['profile', id, data]); profiles.set(id, data); return { data: null, error: null }; }, select: () => ({ eq: (field, value) => ({ single: async () => ({ data: field === 'id' && value === id ? profiles.get(id) : null, error: null }) }) }) };
    assert.equal(table, 'friendships');
    return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: role === 'owner' ? (row.status === 'accepted' ? { ...row } : null) : { ...row }, error: null }) }) }) };
  } });
  const client = { ...accountClient(ownerAccount.id, 'owner'), rpc: async (...args) => { calls.push(['owner', ...args]); return { data: 'friendship-id', error: null }; } };
  const receiverClient = { ...accountClient(receiver.id, 'receiver'),
    rpc: async (...args) => { calls.push(['receiver', ...args]); row.friend_id = receiver.id; row.status = 'accepted'; return { data: true, error: null }; } };
  const logs = [];
  assert.deepEqual(await establishFriendship(client, receiverClient, admin, ownerAccount, receiver, (...args) => logs.push(args)), { id: 'friendship-id', created: true });
  assert.equal(profiles.get(receiver.id).display_name, receiver.displayName);
  assert.equal(profiles.get(ownerAccount.id).display_name, ownerAccount.displayName);
  assert.deepEqual(calls.find(call => call[0] === 'owner').slice(1), ['fairshare_send_friend_request', { p_email: receiver.email }]);
  assert.deepEqual(calls.find(call => call[0] === 'receiver').slice(1), ['fairshare_respond_friend_request', { p_request_id: 'friendship-id', p_status: 'accepted' }]);
  assert.equal(calls.filter(call => ['owner', 'receiver'].includes(call[0])).length, 2);
  assert.deepEqual(logs.map(call => call[0]), ['friendship-baseline-readback', 'friendship-sender-profile', 'friendship-sender-profile-readback', 'friendship-receiver-profile', 'friendship-receiver-profile-readback', 'friendship-send-request', 'friendship-pending-readback', 'friendship-accept-request', 'friendship-accepted-readback']);
  assert.equal(logs.find(call => call[0] === 'friendship-accept-request')[2].actorId, receiver.id);
  assert.equal(logs.find(call => call[0] === 'friendship-accept-request')[2].message, 'Expected boolean true');
  await assert.rejects(establishFriendship(client, receiverClient, admin, ownerAccount, ownerAccount));
});
test('payment UI action names match the component locales', () => {
  const source = fs.readFileSync(new URL('../src/components/summary/SecureDebtSettlementPanel.tsx', import.meta.url), 'utf8');
  for (const label of ['Report sent', 'Báo đã chuyển', 'Отметить перевод', '报告已转账', 'Confirm received', 'Xác nhận đã nhận', 'Подтвердить получение', '确认收款']) {
    assert.ok(source.includes(label), 'missing component label ' + label);
  }
  assert.equal(typeof assertReportedTransferUi, 'function');
  assert.equal(typeof assertConfirmedTransferUi, 'function');
});
test('pre-browser friend picker contract checks profile identity and accepted direction', async () => {
  const ownerAccount = { id: 'owner-id' };
  const receiver = { id: 'receiver-id' };
  const calls = [];
  const client = {
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ user_id: ownerAccount.id, friend_id: receiver.id, status: 'accepted' }], error: null }) }) }),
    rpc: async name => { calls.push(['owner', name]); return { data: [{ id: receiver.id, display_name: 'Actual B', username: 'actual_b' }], error: null }; },
  };
  const receiverClient = { rpc: async (...args) => { calls.push(['receiver', ...args]); return { data: null, error: null }; } };
  const logs = [];
  assert.deepEqual(await verifyFriendPickerContract(client, receiverClient, ownerAccount, receiver, 'Actual B', 'invocation', (...args) => logs.push(args)), { id: receiver.id, name: 'Actual B', username: 'actual_b' });
  assert.deepEqual(calls, [['owner', 'fairshare_get_friend_profiles']]);
  assert.equal(logs[0][1], 'PASS');
  await assert.rejects(verifyFriendPickerContract({ ...client, rpc: async () => ({ data: [], error: null }) }, receiverClient, ownerAccount, receiver, 'Actual B', 'invocation'));
});
test('pre-browser friend picker claims a username through B and verifies A readback', async () => {
  const ownerAccount = { id: 'owner-id' };
  const receiver = { id: 'receiver-id' };
  const calls = [];
  const client = {
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ user_id: ownerAccount.id, friend_id: receiver.id, status: 'accepted' }], error: null }) }) }),
    rpc: async name => { calls.push(['owner', name]); return { data: [{ id: receiver.id, display_name: 'Actual B', username: calls.length > 1 ? 'p122_invocation' : null }], error: null }; },
  };
  const receiverClient = { rpc: async (...args) => { calls.push(['receiver', ...args]); return { data: 'p122_invocation', error: null }; } };
  const identity = await verifyFriendPickerContract(client, receiverClient, ownerAccount, receiver, 'Actual B', 'invocation');
  assert.equal(identity.username, 'p122_invocation');
  assert.deepEqual(calls[1], ['receiver', 'fairshare_set_username', { p_username: 'p122_invocation' }]);
  assert.deepEqual(calls[2], ['owner', 'fairshare_get_friend_profiles']);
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

test('real UUID produces a valid 24-character username and verifies unchanged name after claim', async () => {
  const invocation = 'bca1bdc5-bf3f-43de-bd69-ba7c3f7dae21';
  const username = syntheticUsername(invocation);
  assert.equal(username, 'p122_bca1bdc5bf3f43debd6');
  assert.equal(username.length, 24);
  const a = { id: 'a' }, b = { id: 'b' };
  const expectedName = 'P122 B ' + invocation.slice(0, 8);
  let claimed = false;
  let wrongName = false;
  const ownerClient = {
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ user_id: a.id, friend_id: b.id, status: 'accepted' }] }) }) }),
    rpc: async () => ({ data: [{ id: b.id, display_name: claimed && wrongName ? 'P122 B' : expectedName, username: claimed ? username : null }] }),
  };
  const receiverClient = { rpc: async (method, args) => {
    assert.equal(method, 'fairshare_set_username');
    assert.equal(args.p_username, username);
    claimed = true;
    return { data: username };
  } };
  assert.deepEqual(await verifyFriendPickerContract(ownerClient, receiverClient, a, b, expectedName, invocation), { id: b.id, name: expectedName, username });
  claimed = false; wrongName = true;
  await assert.rejects(verifyFriendPickerContract(ownerClient, receiverClient, a, b, expectedName, invocation), /claim\/readback/);
});

test('secure ledger binds both Auth IDs, local member IDs, transfer key, roles and status', () => {
  const identity = { payerUserId: 'b-auth', receiverUserId: 'a-auth', fromMemberId: 'b-local', toMemberId: 'a-local' };
  const row = { ...identity, key: 'transfer-key', amount: 50000, status: 'reported', canReport: false, canConfirm: true };
  const check = value => assertSharingLedger({ data: [value] }, identity, 'reported', 'owner', row.key);
  assert.equal(check(row), row);
  for (const [field, value] of Object.entries({ payerUserId: 'a-auth', receiverUserId: 'b-auth', fromMemberId: 'b-auth', toMemberId: 'b-local', amount: 49999, key: 'wrong', status: 'pending', canReport: true, canConfirm: false })) {
    assert.throws(() => check({ ...row, [field]: value }), undefined, field);
  }
  assert.throws(() => assertSharingLedger({ data: [row, row] }, identity, 'reported', 'owner'));
  assert.doesNotThrow(() => assertSharingLedger({ data: [{ ...row, canReport: true, canConfirm: false }] }, identity, 'reported', 'receiver', row.key));
  assert.throws(() => assertSharingLedger({ data: [{ ...row, status: 'confirmed' }] }, identity, 'confirmed', 'receiver', row.key));
});

test('revocation reads as B, checks absent share row and still verifies A owns the bill', async () => {
  const calls = [];
  let residual = null;
  const a = { from: table => ({ select: () => ({ eq: () => ({ single: async () => { calls.push(['a', table]); return { data: { id: 'bill', user_id: 'a' } }; } }) }) }) };
  const b = {
    rpc: async (rpc, args) => { calls.push(['b', rpc, args]); return { data: residual }; },
    from: table => ({ select: () => ({ eq: async () => { calls.push(['b', table]); return { data: [] }; } }) }),
  };
  await assertRevokedShareAccess(a, b, 'bill', 'a', 'share');
  assert.deepEqual(calls, [['b', 'fairshare_get_shared_bill', { p_bill_id: 'bill' }], ['b', 'bill_shares'], ['a', 'bills']]);
  residual = { id: 'share' };
  await assert.rejects(assertRevokedShareAccess(a, b, 'bill', 'a', 'share'), /retained/);
  await assert.rejects(assertRevokedShareAccess(a, a, 'bill', 'a', 'share'), /Separate/);
});

test('share picker selects exact accepted-friend card by display name, without requiring username', async () => {
  const name = 'P122 B bca1bdc5';
  let selected = false;
  let renderedName = name;
  const target = {
    filter: () => target, waitFor: async () => {}, count: async () => 1,
    locator: () => ({ evaluate: async () => renderedName }),
    getAttribute: async () => String(selected), click: async () => { selected = true; },
  };
  const root = { locator: selector => { assert.equal(selector, '.fs-recipient-person-name'); return { filter: ({ hasText }) => { assert.equal(hasText, name); return {}; } }; }, getByText: (regex) => { assert.ok(regex.test('Tài khoản')); return {}; } };
  const picker = { page: () => root, locator: selector => {
    if (selector === '.fs-recipient-search input') return { fill: async text => assert.equal(text, name) };
    if (selector === '.fs-recipient-person') return target;
    assert.equal(selector, '.fs-recipient-person[aria-pressed="true"]');
    return { count: async () => Number(selected) };
  } };
  await selectShareFriend(picker, name);
  assert.equal(selected, true);
  selected = false; renderedName = 'P122 B wrong';
  await assert.rejects(selectShareFriend(picker, name), /display name mismatch/);
  assert.equal(selected, false);
});

test('received History flow waits for exact read-only document, not the initial workspace shell', async () => {
  const calls = [];
  let received = true;
  let amount = '100.000 ₫';
  let duplicate = false;
  const fieldNode = { value: 'Placeholder', disabled: false, getClientRects: () => [1] };
  const entry = {
    filter: ({ has }) => { assert.equal(has, title); return entry; },
    count: async () => duplicate ? 2 : 1,
    waitFor: async () => {},
    click: async () => { calls.push('open-entry'); },
    locator: selector => {
      if (selector === '.fs-history__entry-icon.is-received') return { count: async () => Number(received) };
      assert.equal(selector, '.fs-history__entry-value strong');
      return { innerText: async () => amount };
    },
  };
  const workspace = { locator: selector => {
    if (selector === '#single-bill-title') return { inputValue: async () => fieldNode.value, isDisabled: async () => fieldNode.disabled };
    if (selector === '.single-bill-viewer-notice') return { waitFor: async () => {} };
    assert.equal(selector, '.single-bill-total');
    return { innerText: async () => amount };
  } };
  const page = {
    getByText: (value, options) => { assert.equal(options.exact, true); return value; },
    locator: selector => {
      if (selector === '.fs-history__entry-open') return entry;
      if (selector === '.app-sidebar:visible') return { getByRole: () => ({ click: async () => calls.push('history') }) };
      if (selector === '.fs-history') return { waitFor: async () => {} };
      assert.equal(selector, '.single-bill-screen'); return workspace;
    },
    waitForFunction: async (predicate, expected, options) => {
      assert.equal(expected, title);
      assert.equal(options.timeout, 30000);
      const oldDocument = globalThis.document;
      globalThis.document = { querySelector: selector => selector.endsWith('#single-bill-title') ? fieldNode : { getClientRects: () => [1] } };
      try {
        fieldNode.value = 'Placeholder'; fieldNode.disabled = false;
        assert.equal(predicate(expected), false);
        fieldNode.value = title;
        assert.equal(predicate(expected), false);
        fieldNode.disabled = true;
        assert.equal(predicate(expected), true);
      } finally { globalThis.document = oldDocument; }
      calls.push('hydrated-readonly');
    },
  };
  const logs = [];
  await openReceivedBill(page, title, (...args) => logs.push(args));
  assert.deepEqual(calls, ['history', 'open-entry', 'hydrated-readonly']);
  assert.ok(logs.some(([phase, status, detail]) => phase === 'ui-step' && status === 'PASS' && detail.step === 'received:wait-exact-readonly-bill'));
  received = false;
  await assert.rejects(openReceivedBill(page, title), /not a received bill/);
  received = true; duplicate = true;
  await assert.rejects(openReceivedBill(page, title), /one exact/);
  duplicate = false; amount = '99.000 ₫';
  await assert.rejects(openReceivedBill(page, title), /total mismatch/);
});

test('deep-link waits only for the exact staging share RPC and validates owner identity', () => {
  const identity = { shareId: 'share', billId: 'bill', ownerId: 'owner', revoked: false };
  const makeResponse = (id, method = 'POST', origin = 'https://cjdxcsmhswjywlxgzcwv.supabase.co') => ({
    url: () => origin + '/rest/v1/rpc/fairshare_get_shared_bill',
    request: () => ({ method: () => method, postDataJSON: () => ({ p_bill_id: id }) }),
  });
  assert.equal(matchesShareResponse(makeResponse('share'), 'share', 'bill'), true);
  assert.equal(matchesShareResponse(makeResponse('bill'), 'share', 'bill'), true);
  assert.equal(matchesShareResponse(makeResponse('different'), 'share', 'bill'), false);
  assert.equal(matchesShareResponse(makeResponse('share', 'GET'), 'share', 'bill'), false);
  assert.equal(matchesShareResponse(makeResponse('share', 'POST', 'https://wrong.supabase.co'), 'share', 'bill'), false);
  const matching = { id: 'share', bill: { id: 'bill', user_id: 'owner' } };
  assert.doesNotThrow(() => verifyShareResponse(matching, identity));
  assert.throws(() => verifyShareResponse({ ...matching, bill: { id: 'bill', user_id: 'other' } }, identity));
  assert.throws(() => verifyShareResponse({ ...matching, id: 'other' }, identity));
  assert.throws(() => verifyShareResponse(null, identity));
  assert.doesNotThrow(() => verifyShareResponse(null, { ...identity, revoked: true }));
  assert.throws(() => verifyShareResponse(matching, { ...identity, revoked: true }));
});

test('confirmed aggregate gate rejects positive outstanding, nonneutral direction, or other currency', async () => {
  let direction = 'neutral';
  let amount = '0 ₫';
  let ledgerState = 'verified';
  const page = { locator: selector => {
    assert.equal(selector, '.single-bill-settlement-total');
    return { getAttribute: async name => name === 'data-direction' ? direction : ledgerState, locator: tag => {
      assert.equal(tag, 'strong');
      return { innerText: async () => amount };
    } };
  } };
  await assertConfirmedAggregateUi(page);
  ledgerState = 'estimated';
  await assert.rejects(assertConfirmedAggregateUi(page));
  ledgerState = 'verified'; amount = '50.000 ₫';
  await assert.rejects(assertConfirmedAggregateUi(page), /50000/);
  amount = '0 ₽';
  await assert.rejects(assertConfirmedAggregateUi(page));
  amount = '0 ₫'; direction = 'receive';
  await assert.rejects(assertConfirmedAggregateUi(page));
});
