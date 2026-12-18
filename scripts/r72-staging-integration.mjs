import fs from 'node:fs';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import os from 'node:os';
import path from 'node:path';

const EXPECTED_REF = 'cjdxcsmhswjywlxgzcwv';
const EXPECTED_HOST = `${EXPECTED_REF}.supabase.co`;
const ENV_FILE = '.env.financial-staging.local';
const V2_FLAGS = [
  'VITE_FINANCIAL_SAVE_V2',
  'VITE_FINANCIAL_EDIT_V2',
  'VITE_FINANCIAL_AUTOSAVE_V2',
  'VITE_FINANCIAL_PAYMENT_V2_PREVIEW',
  'VITE_FINANCIAL_PAYMENT_V2_ACTIONS',
];

function readLocalEnv(path) {
  const values = {};
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=]+)\s*=\s*(.*)\s*$/);
    if (match) values[match[1].trim()] = match[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return values;
}

function assertStaging(env) {
  const url = new URL(env.VITE_SUPABASE_URL ?? '');
  if (url.protocol !== 'https:' || url.hostname !== EXPECTED_HOST || url.port || url.pathname !== '/') {
    throw new Error('Staging project guard failed');
  }
  if (env.VITE_LEGACY_CAS_R22 !== 'true' || V2_FLAGS.some(flag => env[flag] !== 'false')) {
    throw new Error('CAS/V2 staging configuration guard failed');
  }
  if (!env.VITE_SUPABASE_PUBLISHABLE_KEY && !env.VITE_SUPABASE_ANON_KEY) {
    throw new Error('Staging public API key is missing');
  }
  return { url: url.origin, key: env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY };
}

function hiddenPrompt(question) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    const output = process.stdout;
    output.write(question);
    if (!input.isTTY) return reject(new Error('Credential prompt requires a local TTY'));
    input.setRawMode(true);
    input.resume();
    let value = '';
    const onData = chunk => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          output.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          reject(new Error('Credential prompt cancelled'));
          return;
        }
        if (char === '\b' || char === '\x7f') value = value.slice(0, -1);
        else value += char;
      }
    };
    input.on('data', onData);
  });
}

async function visiblePrompt(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, answer => { rl.close(); resolve(answer.trim()); }));
}

async function credentials(label) {
  const email = process.env[`FAIRSHARE_R72_EMAIL_${label}`] || await visiblePrompt(`Account ${label} email: `);
  const password = process.env[`FAIRSHARE_R72_PASSWORD_${label}`] || await hiddenPrompt(`Account ${label} password: `);
  if (!email || !password) throw new Error(`Account ${label} credentials are required`);
  return { email, password };
}

function client(url, key) {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

function scrubErrorValue(value) {
  return String(value || '').replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer <redacted>').replace(/(access[_ -]?token|service[_ -]?role[_ -]?key|anon[_ -]?key|api[_ -]?key|password)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2<redacted>').replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '<redacted-token>');
}

function check(error, label) {
  if (error) {
    const code = error.code || error.sqlState || 'unknown';
    const message = scrubErrorValue(error.message || 'unknown error');
    const details = error.details ? ' details=' + scrubErrorValue(error.details) : '';
    const hint = error.hint ? ' hint=' + scrubErrorValue(error.hint) : '';
    throw new Error(label + ' failed (' + code + '): ' + message + details + hint);
  }
}

function phaseLogger() {
  const directory = process.env.FAIRSHARE_R72_LOG_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-r72-'));
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'phases.jsonl');
  const write = event => fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n');
  return { directory, start: name => write({ phase: name, status: 'START' }), finish: (name, status, detail = '') => { write({ phase: name, status, detail }); console.log(status + ' ' + name + (detail ? ': ' + detail : '')); } };
}

async function runPhase(log, name, operation) {
  log.start(name);
  try { const result = await operation(); log.finish(name, 'PASS'); return result; }
  catch (error) { log.finish(name, 'FAIL', error instanceof Error ? error.message : 'phase failed'); return undefined; }
}

async function signIn(supabase, account, label) {
  const result = await supabase.auth.signInWithPassword(account);
  check(result.error, `Authentication ${label}`);
  if (!result.data.user?.id || !result.data.session) throw new Error(`Authentication ${label} returned no session`);
  return result.data.user.id;
}

async function ensureProfile(supabase, userId, label) {
  const result = await supabase.from('profiles').upsert({
    id: userId,
    display_name: `R7.2 synthetic ${label}`,
    bank_name: '',
    account_number: '',
    account_holder: '',
    phone_number: '',
    russia_bank: '',
    russia_account_holder: '',
    custom_qr_url: '',
    russia_qr_url: '',
    avatar_url: '',
  }, { onConflict: 'id' }).select('id').single();
  check(result.error, `${label} profile initialization`);
  if (result.data?.id !== userId) throw new Error(`${label} profile initialization returned wrong id`);
}

async function mutate(supabase, args, label) {
  const result = await supabase.rpc('fairshare_mutate_legacy_bill_r22', args);
  check(result.error, label);
  if (!result.data || typeof result.data !== 'object') throw new Error(`${label} returned no acknowledgement`);
  return result.data;
}

async function expectRpcError(supabase, args, code, label) {
  const result = await supabase.rpc('fairshare_mutate_legacy_bill_r22', args);
  if (!result.error || result.error.code !== code) throw new Error(label + ' expected ' + code);
}

async function createBill(supabase, ownerId, id, data) {
  const request = randomUUID();
  return mutate(supabase, { p_action: 'save', p_bill_id: id, p_expected: null, p_request: request, p_title: data.title, p_data: { ...data, id, user_id: ownerId }, p_summary: {} }, 'create ' + id);
}

async function deleteBillIfPresent(supabase, ownerId, id) {
  if (!id) return;
  const row = await supabase.from('bills').select('legacy_save_revision_token').eq('id', id).eq('user_id', ownerId).maybeSingle();
  if (!row.error && row.data?.legacy_save_revision_token) {
    await mutate(supabase, { p_action: 'delete', p_bill_id: id, p_expected: row.data.legacy_save_revision_token, p_request: randomUUID(), p_title: null, p_data: null, p_summary: null }, 'cleanup ' + id);
  }
}

async function main() {
  const env = readLocalEnv(ENV_FILE);
  const { url, key } = assertStaging(env);
  const log = phaseLogger();
  console.log('R7.2 phase log directory: ' + log.directory);
  console.log(`R7.2 staging integration target verified: ${EXPECTED_REF}`);
  const accountA = await credentials('A');
  const accountB = await credentials('B');
  const a = client(url, key);
  const b = client(url, key);
  let billId;
  let shareId;
  let revision;
  let ownerId;
  let failures = 0;
  const extraBills = [];
  const phase = async (name, operation) => {
    log.start(name);
    try { await operation(); log.finish(name, 'PASS'); }
    catch (error) { failures += 1; log.finish(name, 'FAIL', error instanceof Error ? error.message : 'phase failed'); }
  };
  try {
    ownerId = await signIn(a, accountA, 'A');
    const receiverId = await signIn(b, accountB, 'B');
    if (ownerId === receiverId) throw new Error('Session isolation failed: accounts resolve to the same user');
    await runPhase(log, 'auth-session-profile', async () => {
      await ensureProfile(a, ownerId, 'owner');
      await ensureProfile(b, receiverId, 'receiver');
    });

    billId = `r72-${randomUUID()}`;
    const requestId = randomUUID();
    const data = { id: billId, user_id: ownerId, title: 'R7.2 synthetic bill', members: [], items: [] };
    const createArgs = { p_action: 'save', p_bill_id: billId, p_expected: null, p_request: requestId, p_title: data.title, p_data: data, p_summary: {} };
    const created = await mutate(a, createArgs, 'Bill create');
    revision = created.saveRevisionToken;
    if (created.billId !== billId || typeof revision !== 'string') throw new Error('Bill create acknowledgement invalid');
    const replayed = await mutate(a, createArgs, 'Bill idempotent replay');
    if (replayed.billId !== billId) throw new Error('Bill idempotent replay acknowledgement invalid');
    const updatedData = { ...data, title: 'R7.2 synthetic bill updated' };
    const updated = await mutate(a, { p_action: 'save', p_bill_id: billId, p_expected: revision, p_request: randomUUID(), p_title: updatedData.title, p_data: updatedData, p_summary: {} }, 'Bill update');
    const stale = await a.rpc('fairshare_mutate_legacy_bill_r22', { p_action: 'save', p_bill_id: billId, p_expected: revision, p_request: randomUUID(), p_title: 'R7.2 stale winner', p_data: { ...data, title: 'R7.2 stale winner' }, p_summary: {} });
    if (!stale.error || stale.error.code !== '40001') throw new Error('CAS conflict was not rejected');
    const readback = await a.from('bills').select('id,title,user_id,legacy_save_revision_token').eq('id', billId).eq('user_id', ownerId).single();
    check(readback.error, 'Owner readback');
    if (readback.data.title !== updatedData.title) throw new Error('Owner readback mismatch');
    await phase('receiver-sharing', async () => {
      // The bills table is owner-scoped. A receiver must see no rows there,
      // both before and after a share. The application contract is the RPC.
      const outsiderRead = await b.from('bills').select('id').eq('id', billId);
      check(outsiderRead.error, 'Receiver boundary read');
      if (outsiderRead.data?.length) throw new Error('Receiver read crossed owner boundary');

      const shared = await a.rpc('fairshare_share_bill', { p_bill_id: billId, p_receiver_ids: [receiverId] });
      check(shared.error, 'Share authorization');
      if (shared.data !== 1) throw new Error('Share authorization acknowledgement invalid');

      const receiverShares = await b.from('bill_shares').select('id,bill_id,sender_id,receiver_id').eq('bill_id', billId).eq('receiver_id', receiverId).single();
      check(receiverShares.error, 'Receiver share read');
      // fairshare_share_bill generates the share id, so resolve it from the
      // authorized bill and receiver pair.
      const matchingShare = receiverShares.data;
      if (!matchingShare || matchingShare.sender_id !== ownerId || matchingShare.receiver_id !== receiverId) {
        throw new Error('Receiver share identity mismatch');
      }
      shareId = matchingShare.id;

      const sharedBill = await b.rpc('fairshare_get_shared_bill', { p_bill_id: billId });
      check(sharedBill.error, 'Receiver shared bill read');
      if (!sharedBill.data?.bill || sharedBill.data.bill.user_id !== ownerId || sharedBill.data.id !== shareId) {
        throw new Error('Receiver shared bill contract mismatch');
      }
      const directAfterShare = await b.from('bills').select('id').eq('id', billId);
      check(directAfterShare.error, 'Receiver direct boundary read');
      if (directAfterShare.data?.length) throw new Error('Receiver direct read crossed owner boundary');

      const nonOwnerWrite = await b.from('bill_shares').insert({ id: randomUUID(), bill_id: billId, sender_id: receiverId, receiver_id: ownerId });
      if (!nonOwnerWrite.error) throw new Error('Non-owner share write was accepted');

      const revoked = await a.rpc('fairshare_remove_bill_share', { p_share_id: shareId });
      check(revoked.error, 'Share revocation');
      if (revoked.data !== true) throw new Error('Share revocation acknowledgement invalid');
      const revokedRead = await b.rpc('fairshare_get_shared_bill', { p_bill_id: billId });
      check(revokedRead.error, 'Revoked share read');
      if (revokedRead.data !== null) throw new Error('Revoked share remains visible');
      shareId = undefined;
    });
    await phase('group-lifecycle', async () => {
      const before = await a.from('profiles').select('member_groups').eq('id', ownerId).single();
      check(before.error, 'Group baseline read');
      const baselineGroups = Array.isArray(before.data?.member_groups) ? before.data.member_groups : [];
      const group = { id: 'r72-group-' + randomUUID(), name: 'R7.2 synthetic group', createdAt: new Date().toISOString(), members: [{ id: 'member-a', name: 'Synthetic A', userId: ownerId }, { id: 'member-b', name: 'Synthetic B', userId: receiverId }] };
      const saved = await a.from('profiles').update({ member_groups: [...baselineGroups, group] }).eq('id', ownerId).select('member_groups').single();
      check(saved.error, 'Group create');
      if (!saved.data?.member_groups?.some(candidate => candidate.id === group.id)) throw new Error('Group create readback mismatch');
      const changed = { ...group, name: 'R7.2 synthetic group updated' };
      const update = await a.from('profiles').update({ member_groups: [...baselineGroups, changed] }).eq('id', ownerId).select('member_groups').single();
      check(update.error, 'Group update');
      if (update.data?.member_groups?.find(candidate => candidate.id === group.id)?.name !== changed.name) throw new Error('Group update mismatch');
      const cleared = await a.from('profiles').update({ member_groups: baselineGroups }).eq('id', ownerId).select('member_groups').single();
      check(cleared.error, 'Group delete');
      if (cleared.data?.member_groups?.some(candidate => candidate.id === group.id)) throw new Error('Group delete mismatch');
    });
    await phase('single-timeline-bills', async () => {
      for (const mode of ['SINGLE', 'TIMELINE']) {
        const id = 'r72-' + mode.toLowerCase() + '-' + randomUUID(); extraBills.push(id);
        const data = mode === 'SINGLE' ? { title: 'R7.2 SINGLE', mode, members: [], items: [] } : { title: 'R7.2 TIMELINE', mode, timelineMembers: [], expenses: [], members: [], items: [] };
        const ack = await createBill(a, ownerId, id, data);
        const read = await a.from('bills').select('data').eq('id', id).single(); check(read.error, mode + ' read');
        if (read.data?.data?.mode !== mode) throw new Error(mode + ' mode mismatch');
        if (ack.billId !== id) throw new Error(mode + ' acknowledgement mismatch');
      }
    });
    await phase('concurrent-cas-idempotency', async () => {
      const id = 'r72-concurrent-' + randomUUID(); extraBills.push(id);
      const first = await createBill(a, ownerId, id, { title: 'R7.2 concurrent', mode: 'SINGLE', members: [], items: [] });
      const current = first.saveRevisionToken;
      const [left, right] = await Promise.all(['left', 'right'].map(title => a.rpc('fairshare_mutate_legacy_bill_r22', { p_action: 'save', p_bill_id: id, p_expected: current, p_request: randomUUID(), p_title: title, p_data: { id, user_id: ownerId, title, mode: 'SINGLE', members: [], items: [] }, p_summary: {} })));
      if ((left.error ? 1 : 0) + (right.error ? 1 : 0) !== 1) throw new Error('Concurrent CAS did not produce one winner');
      const replay = await a.rpc('fairshare_mutate_legacy_bill_r22', { p_action: 'save', p_bill_id: id, p_expected: null, p_request: first.requestId || randomUUID(), p_title: 'R7.2 concurrent', p_data: { id, user_id: ownerId, title: 'R7.2 concurrent', mode: 'SINGLE', members: [], items: [] }, p_summary: {} });
      if (replay.error && replay.error.code !== '40001') throw replay.error;
    });
    await phase('settlement-payment-confirmation', async () => {
      const id = 'r72-payment-' + randomUUID(); extraBills.push(id);
      const paymentData = { title: 'R7.2 payment', mode: 'SINGLE', currency: 'VND', splitMode: 'ITEMIZED', members: [{ id: 'owner', name: 'Owner', userId: ownerId }, { id: 'receiver', name: 'Receiver', userId: receiverId }], items: [{ id: 'item', name: 'Synthetic item', price: 100, quantity: 1, assignedMemberIds: ['owner', 'receiver'] }], paidByMemberId: 'owner' };
      const ack = await createBill(a, ownerId, id, paymentData);
      const stored = await a.from('bills').select('data,user_id,legacy_save_revision_token').eq('id', id).eq('user_id', ownerId).single();
      check(stored.error, 'Payment bill prerequisite read');
      if (stored.data?.user_id !== ownerId || stored.data?.data?.currency !== 'VND' || stored.data?.data?.splitMode !== 'ITEMIZED') throw new Error('Payment bill contract mismatch');
      const paymentShare = await a.rpc('fairshare_share_bill', { p_bill_id: id, p_receiver_ids: [receiverId] });
      check(paymentShare.error, 'Payment bill receiver share');
      if (paymentShare.data !== 1) throw new Error('Payment bill receiver share acknowledgement invalid');
      const receiverAccess = await b.rpc('fairshare_get_shared_bill', { p_bill_id: id });
      check(receiverAccess.error, 'Payment receiver access');
      if (!receiverAccess.data?.bill || receiverAccess.data.bill.id !== id || receiverAccess.data.bill.user_id !== ownerId) throw new Error('Payment receiver access contract mismatch');
      const ledger = await a.rpc('fairshare_get_payment_ledger', { p_bill_id: id });
      check(ledger.error, 'Payment ledger');
      if (!Array.isArray(ledger.data) || !ledger.data.length) throw new Error('Payment ledger empty');
      const transfer = ledger.data[0];
      if (transfer.payerUserId !== receiverId || transfer.receiverUserId !== ownerId || transfer.canReport !== false || transfer.canConfirm !== true) throw new Error('Payment share identity or permission contract mismatch');
      const report = await b.rpc('fairshare_set_payment_status', { p_bill_id: id, p_transfer_key: transfer.key, p_action: 'report' });
      check(report.error, 'Payment report');
      const confirm = await a.rpc('fairshare_set_payment_status', { p_bill_id: id, p_transfer_key: transfer.key, p_action: 'confirm' });
      check(confirm.error, 'Payment confirmation');
      if (confirm.data?.status !== 'confirmed') throw new Error('Payment confirmation acknowledgement invalid');
      void ack;
    });
    await phase('notification-synchronization', async () => {
      let found = false;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const notifications = await b.from('notifications').select('id,type,data').eq('user_id', receiverId).order('created_at', { ascending: false }).limit(30);
        check(notifications.error, 'Notification read');
        found = Boolean(notifications.data?.some(row => String(row.type).includes('bill') && JSON.stringify(row.data || {}).includes(billId || '')));
        if (found) break;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!found) throw new Error('Share notification was not synchronized');
    });
    await phase('tombstone-stale-save-prevention', async () => {
      const deleteAck = await mutate(a, { p_action: 'delete', p_bill_id: billId, p_expected: updated.saveRevisionToken, p_request: randomUUID(), p_title: null, p_data: null, p_summary: null }, 'Bill deletion');
      if (deleteAck.billId !== billId || deleteAck.status !== 'deleted') throw new Error('Bill deletion acknowledgement invalid');
      const stale = await a.rpc('fairshare_mutate_legacy_bill_r22', { p_action: 'save', p_bill_id: billId, p_expected: null, p_request: randomUUID(), p_title: 'stale recreate', p_data: { ...data, title: 'stale recreate' }, p_summary: {} });
      if (!stale.error || stale.error.code !== '40001') throw new Error('Tombstone recreation was accepted');
      billId = undefined;
    });
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${error instanceof Error ? error.message : 'integration scenario'}`);
  } finally {
    if (ownerId && billId) {
      try {
        const shares = await a.from('bill_shares').select('id').eq('bill_id', billId).eq('sender_id', ownerId);
        if (shares.error) throw shares.error;
        for (const share of shares.data || []) {
          const shareCleanup = await a.rpc('fairshare_remove_bill_share', { p_share_id: share.id });
          if (shareCleanup.error || shareCleanup.data !== true) throw shareCleanup.error || new Error('share cleanup acknowledgement invalid');
        }
      } catch {
        console.log('CLEANUP_INCOMPLETE synthetic share');
      }
    } else if (shareId) {
      console.log('CLEANUP_INCOMPLETE synthetic share');
    }
    if (billId && ownerId) {
      try {
        const row = await a.from('bills').select('legacy_save_revision_token').eq('id', billId).eq('user_id', ownerId).maybeSingle();
        if (!row.error && row.data?.legacy_save_revision_token) {
          await mutate(a, { p_action: 'delete', p_bill_id: billId, p_expected: row.data.legacy_save_revision_token, p_request: randomUUID(), p_title: null, p_data: null, p_summary: null }, 'Synthetic cleanup');
        }
      } catch {
        console.log('CLEANUP_INCOMPLETE synthetic bill');
      }
    }
    for (const extraBill of extraBills) {
      try { await deleteBillIfPresent(a, ownerId, extraBill); }
      catch { console.log('CLEANUP_INCOMPLETE synthetic extra bill'); }
    }
    void shareId;
    await a.auth.signOut();
    await b.auth.signOut();
  }
  if (failures) process.exitCode = 1;
}

main().catch(error => { console.error(`R7.2 BLOCKED: ${error instanceof Error ? error.message : 'preflight failed'}`); process.exitCode = 1; });
