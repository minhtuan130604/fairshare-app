import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { assertBrowserStaging, diagnostics, login, navigateScreen, openLogin, screenshot, withStagingPreview } from './r72-browser-acceptance.mjs';

const ORIGIN = 'https://cjdxcsmhswjywlxgzcwv.supabase.co';
const TIMEOUT = 30000;
const ITEMS = [{ name: 'Coffee', quantity: 2, price: 30000 }, { name: 'Toast', quantity: 1, price: 40000 }];
const TOTAL = 100000;
const SHARE = 50000;
class GateError extends Error {}
function requireGate(condition, message) { if (!condition) throw new GateError(message); }

export function vndAmount(text) {
  const match = String(text).trim().match(/^(?:(?:₫|VND|VNĐ)\s*)?([0-9]{1,3}(?:[.,\s\u00a0\u202f][0-9]{3})+|[0-9]+)\s*(?:₫|VND|VNĐ)?$/i);
  requireGate(match && /₫|VND|VNĐ/i.test(text), 'Expected a whole VND amount');
  return Number(match[1].replace(/\D/g, ''));
}

export function assertPersistedBill(row, owner, title, names) {
  const bill = row?.data;
  requireGate(row?.id && row.user_id === owner && row.title === title && bill?.id === row.id && bill.user_id === owner && bill.title === title, 'Persisted bill identity mismatch');
  requireGate(bill.mode === 'SINGLE' && bill.splitMode === 'ITEMIZED' && bill.currency === 'VND' && bill.taxPercent === 0 && bill.tipPercent === 0, 'Persisted bill mode/currency/fees mismatch');
  requireGate(bill.members?.length === 2 && bill.items?.length === 2, 'Persisted member/item count mismatch');
  const a = bill.members.find(member => member.name === names[0] && member.userId === owner);
  const b = bill.members.find(member => member.name === names[1] && !member.userId);
  requireGate(a?.id && b?.id && a.id !== b.id && bill.paidByMemberId === a.id, 'Persisted payer/member identity mismatch');
  for (const expected of ITEMS) {
    const item = bill.items.find(value => value.name === expected.name);
    requireGate(item?.quantity === expected.quantity && item.price === expected.price &&
      item.assignedMemberIds?.length === 2 && item.assignedMemberIds.includes(a.id) && item.assignedMemberIds.includes(b.id), 'Persisted item or assignment mismatch: ' + expected.name);
  }
  requireGate(row.summary?.total === TOTAL && row.summary?.currency === 'VND' && row.summary?.memberCount === 2, 'Persisted summary mismatch');
  return row.id;
}

export function assertCleanupRows(rows, owner) {
  requireGate(Array.isArray(rows) && rows.every(row => row.id && row.user_id === owner && row.legacy_save_revision_token), 'Cleanup ownership/revision guard failed');
  return rows;
}

function safeError(error) {
  // GateError messages are assembled only from fixed text, not API payloads.
  return error instanceof GateError ? error.message : (error?.name || 'Error');
}
export async function uiStep(log, label, action) {
  log('ui-step', 'START', { step: label });
  try {
    const result = await action();
    log('ui-step', 'PASS', { step: label });
    return result;
  } catch (error) {
    log('ui-step', 'FAIL', { step: label, reason: safeError(error) });
    throw error;
  }
}
function logger(directory) {
  return (phase, status, extra = {}) => {
    const entry = { at: new Date().toISOString(), phase, status, ...extra };
    fs.appendFileSync(path.join(directory, 'p122.jsonl'), JSON.stringify(entry) + '\n');
    console.log(JSON.stringify(entry));
  };
}
async function skipGuide(page) {
  const guide = page.locator('dialog.pip-guide__dialog:visible');
  if (await guide.waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false)) {
    await guide.getByRole('button', { name: /^(Bỏ qua|Skip|Пропустить|跳过)$/ }).click();
    await guide.waitFor({ state: 'hidden' });
  }
}
// Only a fixed protocol path on the approved staging origin can be logged.
// No query, auth header, request JSON, or server error message is emitted.
export function stagingRpcName(raw) {
  try {
    const url = new URL(raw);
    return url.origin === ORIGIN
      ? url.pathname.match(/^\/rest\/v1\/rpc\/([a-zA-Z_][a-zA-Z0-9_]{0,62})$/)?.[1] || null
      : null;
  } catch { return null; }
}

export function rpcErrorCode(value) {
  return typeof value === 'string' && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(value) ? value : null;
}
export function attachRpcDiagnostics(page, tag, log) {
  let step = tag + ':setup';
  const starts = new WeakMap();
  const failures = [];
  const reads = [];
  let sealed = false;
  page.on('request', request => {
    if (stagingRpcName(request.url())) starts.set(request, step);
  });
  page.on('response', response => {
    const rpc = stagingRpcName(response.url());
    if (sealed || !rpc || response.status() < 400) return;
    const failure = { context: tag, step: starts.get(response.request()) || step,
      rpc, status: response.status() };
    failures.push(failure);
    log('rpc-error', 'FAIL', failure);
    // SQLSTATE/PGRST code only; arbitrary response text is never persisted.
    reads.push(Promise.resolve().then(() => response.json()).then(body => {
      if (!sealed) {
        const code = rpcErrorCode(body?.code);
        if (code) {
          failure.code = code;
          log('rpc-error-code', 'INFO', failure);
        }
      }
    }).catch(() => {}));
  });
  return {
    failures,
    stepLog(phase, status, extra) {
      if (phase === 'ui-step' && status === 'START') step = extra.step;
      log(phase, status, extra);
    },
    async finish() {
      let timer;
      try {
        await Promise.race([Promise.allSettled(reads), new Promise(resolve => { timer = setTimeout(resolve, 1500); })]);
      } finally {
        clearTimeout(timer);
        sealed = true;
      }
    },
  };
}

export async function openContext(browser, origin, account, logDir, tag, action, log) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN', serviceWorkers: 'block' });
  let blocked = false;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    // No other backend and no Edge/provider/payment calls in this journey.
    if (url.origin === origin || (url.origin === ORIGIN && !url.pathname.startsWith('/functions/v1/'))) return route.continue();
    if (!url.hostname.endsWith('.supabase.co') && ['font', 'stylesheet', 'image'].includes(route.request().resourceType())) {
      // External decorative assets are not required for this test; do not make a request.
      return route.fulfill({ status: 200, contentType: route.request().resourceType() === 'stylesheet' ? 'text/css' : 'application/octet-stream', body: '' });
    }
    blocked = true;
    return route.abort();
  });
  const page = await context.newPage();
  const details = diagnostics(page);
  const rpcTrace = attachRpcDiagnostics(page, tag, log);
  const { stepLog } = rpcTrace;
  try {
    await uiStep(stepLog, tag + ':landing', () => page.goto(origin, { waitUntil: 'domcontentloaded', timeout: TIMEOUT }));
    await uiStep(stepLog, tag + ':login', async () => {
      requireGate(await login(page, account.email, account.password) === account.id, 'Browser identity mismatch');
    });
    await action(page, stepLog);
    await rpcTrace.finish();
    const relevantFailures = details.networkFailures.filter(item => item.endpoint.startsWith(ORIGIN) && item.reason !== 'net::ERR_ABORTED');
    // Do not continue if a forbidden destination was attempted or the page crashed.
    requireGate(!blocked && !details.pageErrors, 'Browser safety/runtime gate failed');
    const clean = !details.consoleErrors && !details.httpErrors.length && !relevantFailures.length && !rpcTrace.failures.length;
    if (!clean) await screenshot(page, path.join(logDir, tag + '-failure.png')).catch(() => {});
    log(tag, clean ? 'PASS' : 'FAIL', { ...(clean ? {} : { reason: 'Browser runtime/network diagnostics not clean' }), ...details, rpcErrors: rpcTrace.failures });
    // The full journey remains FAIL. A completed UI path can still be reopened
    // in a fresh context to collect independent readback evidence.
    return clean;
  } catch (error) {
    await rpcTrace.finish();
    await screenshot(page, path.join(logDir, tag + '-failure.png')).catch(() => {});
    log(tag, 'FAIL', { reason: safeError(error), blocked, ...details, rpcErrors: rpcTrace.failures });
    throw error;
  } finally { await context.close(); }
}

async function addItem(page, item, names) {
  await page.locator('[data-pip-guide="single-add"]:visible').click();
  const form = page.locator('.item-sheet-form:visible');
  await form.locator('input[id$="-name"]').fill(item.name);
  await form.locator('input[id$="-quantity"]').fill(String(item.quantity));
  await form.locator('input[id$="-price"]').fill(String(item.price));
  const chips = form.locator('.item-member-chip');
  requireGate(await chips.count() === 2, 'Item editor did not show two members');
  for (const name of names) {
    const chip = chips.filter({ has: page.getByText(name, { exact: true }) });
    requireGate(await chip.count() === 1, 'Item member identity mismatch');
    if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();
  }
  requireGate(await form.locator('.item-member-chip[aria-pressed="true"]').count() === 2, 'Both item participants must be selected');
  await form.locator('button[type="submit"]').click();
  await form.waitFor({ state: 'hidden' });
  await page.locator('.assignment-name-text').filter({ hasText: new RegExp('^' + item.name + '$') }).waitFor({ state: 'visible' });
}
async function assertBillUi(page, title, names) {
  const workspace = page.locator('.single-bill-screen');
  await workspace.waitFor({ state: 'visible' });
  requireGate(await workspace.locator('#single-bill-title').inputValue() === title, 'UI bill title mismatch');
  requireGate(await workspace.locator('.single-bill-mode button').first().getAttribute('aria-pressed') === 'true', 'UI SINGLE mode not selected');
  requireGate(vndAmount(await workspace.locator('.single-bill-total').innerText()) === TOTAL, 'UI total mismatch');
  requireGate((await workspace.locator('.single-bill-summary-meta-row .single-bill-meta').innerText()).split(' · ')[0] === names[0], 'UI payer mismatch');
  const toggle = workspace.locator('.single-bill-items-toggle');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  const rows = workspace.locator('.assignment-item');
  requireGate(await rows.count() === 2, 'UI item count mismatch');
  for (const expected of ITEMS) {
    const row = rows.filter({ has: page.getByText(expected.name, { exact: true }) });
    requireGate(await row.count() === 1, 'UI missing/duplicate item');
    const summary = row.locator('.assignment-summary');
    if (await summary.getAttribute('aria-expanded') === 'false') await summary.click();
    const expression = (await row.locator('.assignment-breakdown').innerText()).split(/\s*[×=]\s*/);
    requireGate(expression.length === 3 && Number(expression[0]) === expected.quantity && vndAmount(expression[1]) === expected.price && vndAmount(expression[2]) === expected.price * expected.quantity, 'UI item arithmetic mismatch');
    const selected = row.locator('.assignment-chip[aria-pressed="true"] > span');
    requireGate(await selected.count() === 2, 'UI item assignment count mismatch');
    const selectedNames = await selected.allTextContents();
    requireGate(names.every(name => selectedNames.includes(name)), 'UI item assignment name mismatch');
    await summary.click();
  }
  const breakdown = workspace.locator('.single-bill-member-breakdown');
  if (await breakdown.getAttribute('open') === null) await breakdown.locator('summary').click();
  const amounts = breakdown.locator(':scope > div');
  requireGate(await amounts.count() === 2, 'UI breakdown count mismatch');
  for (const name of names) {
    const row = amounts.filter({ has: page.getByText(name, { exact: true }) });
    requireGate(await row.count() === 1 && vndAmount(await row.locator('b').innerText()) === SHARE, 'UI per-person amount mismatch');
  }
  const summary = workspace.locator('.single-bill-settlement-total');
  requireGate(await summary.getAttribute('data-direction') === 'receive' &&
    vndAmount(await summary.locator('strong').innerText()) === SHARE, 'UI owner net balance mismatch');
}

export async function assertTransferUi(page, names, refresh = false) {
  // Authenticated SINGLE uses SecureDebtSettlementPanel, not the offline
  // .settlement-neo-transfer cards. Verify the actual server ledger rendering.
  const settlement = page.locator('.single-bill-settlement');
  if (refresh) {
    await settlement.getByRole('button', { name: /^(Làm mới|Refresh|Обновить|刷新)$/ }).click();
  }
  const transfers = settlement.locator('section > div.space-y-3 > article');
  const expectedAmount = transfers.locator(':scope > div:nth-child(2) > strong');
  await expectedAmount.filter({ hasText: /50[.,\s\u00a0\u202f]?000/ }).waitFor({ state: 'visible', timeout: TIMEOUT });
  requireGate(await transfers.count() === 1, 'UI transfer count mismatch');
  requireGate((await transfers.locator(':scope > div:first-child > div > p').innerText()).trim() === names[1] &&
    (await transfers.locator(':scope > div:first-child > div > span').innerText()).trim() === names[0] &&
    vndAmount(await expectedAmount.innerText()) === SHARE, 'UI transfer direction/amount mismatch');
  requireGate(await settlement.getByRole('alert').count() === 0, 'Payment ledger UI error');

}

export async function assertLedgerTransfer(locator, { amount, from, to, transferSelector = '.settlement-neo-transfer' }) {
  const transfers = locator.locator(transferSelector);
  requireGate(await transfers.count() === 1, 'UI transfer count mismatch');
  const text = await transfers.first().innerText();
  requireGate(text.includes(from) && text.includes(to), 'UI transfer member identity mismatch');
  requireGate(vndAmount(text.match(/(?:₫|VND|VNĐ)?\s*[0-9][0-9.,\s\u00a0\u202f]*\s*(?:₫|VND|VNĐ)/i)?.[0] || '') === amount, 'UI transfer amount mismatch');
}

async function createBillViaUi(page, title, guest, names, capture, log, persistedReadback) {
  const step = (label, action) => uiStep(log, 'create:' + label, action);
  await step('open-single', async () => {
    await page.locator('.neo-home-v2-action:not(.neo-home-v2-action--primary):visible').click();
    await page.locator('.single-bill-screen').waitFor({ state: 'visible' });
    await skipGuide(page);
  });
  await step('fill-title', () => page.locator('#single-bill-title').fill(title));
  // The hero guide target is intentionally hidden at >=1440px. The
  // desktop participant card has a separate real, visible member button.
  await step('open-members-desktop', () => page.locator('.single-bill-participants button.single-bill-link:visible').click());
  const manager = page.locator('.member-manager-desktop:visible');
  await step('member-dialog-ready', () => manager.waitFor({ state: 'visible' }));
  const members = manager.locator('.member-manager-item');
  await step('add-guest', async () => {
    requireGate(await members.count() === 1, 'Fresh SINGLE bill must start with one owner');
    names.push((await members.locator('.member-manager-name').innerText()).trim(), guest);
    requireGate(names[0] && names[0] !== guest, 'Owner name mismatch');
    requireGate(await members.locator('.member-manager-row-payer').count() === 1, 'Owner is not default payer');
    await manager.locator('#member-add-input').fill(guest);
    await manager.locator('.member-mobile-add-form button[type="submit"]').click();
    await members.filter({ has: page.getByText(guest, { exact: true }) }).waitFor({ state: 'visible' });
    requireGate(await members.count() === 2, 'Two bill participants required');
  });
  await step('close-members', async () => {
    await page.getByRole('dialog').filter({ has: manager }).getByRole('button', { name: /^(Đóng|Close|Закрыть|关闭)$/ }).click();
    await manager.waitFor({ state: 'hidden' });
  });
  for (const item of ITEMS) await step('add-item:' + item.name, () => addItem(page, item, names));
  await step('assert-financial-ui', () => assertBillUi(page, title, names));
  await step('cloud-save', persistedReadback);
  await step('assert-secure-ledger', () => assertTransferUi(page, names, true));
  await capture('single-created', page);
  log('ui-financial', 'PASS', { total: TOTAL, perPerson: SHARE, transfer: SHARE, direction: 'B-to-A', items: ITEMS, members: names });
  // New bill archives the current snapshot and flushes the outgoing cloud save.
  await step('archive-and-open-history', async () => {
    await page.locator('.single-bill-new').click();
    await page.waitForFunction(() => document.querySelector('#single-bill-title')?.value === '');
    await navigateScreen(page, 'history', 'desktop');
    const history = page.locator('.fs-history__entry-open').filter({ has: page.getByText(title, { exact: true }) });
    await history.waitFor({ state: 'visible' });
    requireGate(vndAmount(await history.locator('.fs-history__entry-value strong').innerText()) === TOTAL, 'History total mismatch');
    await capture('single-history', page);
  });
}

export async function listOwned(client, owner) {
  const result = await client.from('bills').select('id,user_id,title,data,summary,legacy_save_revision_token').eq('user_id', owner);
  requireGate(!result.error && Array.isArray(result.data), 'Cannot read invocation-owned bills');
  return result.data;
}
async function waitForCloud(client, owner, title, names) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    const rows = (await listOwned(client, owner)).filter(row => row.title === title);
    requireGate(rows.length <= 1, 'Duplicate persisted bill');
    if (rows.length === 1) {
      try { return assertPersistedBill(rows[0], owner, title, names); } catch (error) {
        if (!(error instanceof GateError)) throw error;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 750));
  }
  throw new GateError('Cloud did not persist the complete expected bill within timeout');
}
export async function cleanupFixture(admin, client, account, log) {
  // Account was freshly created by this invocation and preflight proved zero bills.
  // After contexts are closed, delete only explicit IDs with owner and revision proof.
  let billsClean = false;
  try {
    const rows = assertCleanupRows(await listOwned(admin, account.id), account.id);
    for (const row of rows) {
      log('cleanup-bill', 'START', { billId: row.id, userId: account.id });
      requireGate(client, 'Owner session unavailable for CAS cleanup');
      const result = await client.rpc('fairshare_mutate_legacy_bill_r22', {
        p_action: 'delete', p_bill_id: row.id, p_expected: row.legacy_save_revision_token,
        p_request: randomUUID(), p_title: null, p_data: null, p_summary: null,
      });
      requireGate(!result.error && result.data?.status === 'deleted', 'CAS cleanup failed');
      log('cleanup-bill', 'PASS', { billId: row.id });
    }
    billsClean = (await listOwned(admin, account.id)).length === 0;
  } catch (error) { log('cleanup-bills', 'INCOMPLETE', { reason: safeError(error) }); }
  const casCleanupPass = billsClean;
  let accountClean = false;
  try {
    const check = await admin.auth.admin.getUserById(account.id);
    requireGate(!check.error && check.data.user?.email === account.email && check.data.user?.user_metadata?.p122_invocation === account.invocation, 'Synthetic ownership guard failed');
    const deletion = await admin.auth.admin.deleteUser(account.id);
    requireGate(!deletion.error, 'Synthetic Auth deletion failed');
    const after = await admin.auth.admin.getUserById(account.id);
    accountClean = !after.data?.user && (after.error?.status === 404 || after.error?.code === 'user_not_found');
  } catch (error) { log('cleanup-account', 'INCOMPLETE', { reason: safeError(error) }); }
  // Check again after Auth cleanup; account deletion alone is not bill cleanup evidence.
  try { billsClean = (await listOwned(admin, account.id)).length === 0; } catch { billsClean = false; }
  log('cleanup', billsClean && accountClean && casCleanupPass ? 'PASS' : 'INCOMPLETE', { userId: account.id, billsClean, accountClean, casCleanupPass });
  return billsClean && accountClean && casCleanupPass;
}

async function main() {
  requireGate(process.argv.length === 3 && ['--preflight', '--run'].includes(process.argv[2]), 'Choose --preflight or --run');
  const { loadEnv } = await import('vite');
  const env = loadEnv('financial-staging', process.cwd(), 'VITE_');
  assertBrowserStaging(env);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-p122-single-ui-'));
  console.log('P12.2-01 logs: ' + directory);
  const log = logger(directory);
  if (process.argv[2] === '--preflight') {
    await withStagingPreview(directory, async (browser, origin) => {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      try {
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const page = await context.newPage();
        await page.goto(origin, { waitUntil: 'domcontentloaded' });
        await openLogin(page);
      } finally { await context.close(); }
    });
    log('preflight', 'PASS', { mutations: 0 });
    return;
  }
  const key = process.env.FAIRSHARE_P122_ADMIN_KEY;
  requireGate(key && (key.startsWith('sb_secret_') || key.startsWith('eyJ')), 'Staging Secret API Key required');
  if (key.startsWith('eyJ')) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    requireGate(claims.role === 'service_role' && claims.ref === 'cjdxcsmhswjywlxgzcwv', 'Staging legacy admin key guard failed');
  }
  const { createClient } = await import('@supabase/supabase-js');
  const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const admin = createClient(ORIGIN, key, opts);
  const client = createClient(ORIGIN, env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY, opts);
  const invocation = randomUUID();
  const email = 'p122-' + invocation + '@example.test';
  const password = randomUUID() + 'aA1!';
  const account = { invocation, email, password, id: null };
  const title = 'P122 SINGLE ' + invocation;
  const guest = 'P122 B ' + invocation.slice(0, 8);
  const names = [];
  let emptyBaseline = false;
  let success = false;
  let cleanup = false;
  const capture = (name, page) => screenshot(page, path.join(directory, name + '.png'));
  try {
    await withStagingPreview(directory, async (browser, origin) => {
      log('account', 'START', { invocation, email });
      const result = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: 'P122 A', p122_invocation: invocation } });
      account.id = result.data?.user?.id;
      if (account.id) log('account', 'CREATED', { invocation, userId: account.id });
      requireGate(!result.error && account.id && result.data.user.email === email, 'Synthetic Auth creation failed');
      emptyBaseline = (await listOwned(admin, account.id)).length === 0;
      requireGate(emptyBaseline, 'Synthetic account not empty; refusing mutation');
      const signIn = await client.auth.signInWithPassword({ email, password });
      requireGate(!signIn.error && signIn.data.user?.id === account.id, 'Owner API session failed');
      let id;
      const createClean = await openContext(browser, origin, account, directory, 'create-ui', async (page, stepLog) => {
        await createBillViaUi(page, title, guest, names, capture, stepLog, async () => {
          id = await waitForCloud(client, account.id, title, names);
          log('bill-saved', 'PASS', { billId: id, userId: account.id });
        });
      }, log);
      requireGate(await waitForCloud(client, account.id, title, names) === id, 'Bill identity changed after archiving');
      log('cloud-readback', 'PASS', { billId: id, userId: account.id });
      const reopenClean = await openContext(browser, origin, account, directory, 'reopen-ui', async (page, stepLog) => {
        await uiStep(stepLog, 'reopen:history', async () => {
          await navigateScreen(page, 'history', 'desktop');
          const history = page.locator('.fs-history__entry-open').filter({ has: page.getByText(title, { exact: true }) });
          await history.waitFor({ state: 'visible' });
          requireGate(vndAmount(await history.locator('.fs-history__entry-value strong').innerText()) === TOTAL, 'Fresh-context History total mismatch');
          await history.click();
          await page.locator('.single-bill-screen').waitFor({ state: 'visible' });
          await skipGuide(page);
        });
        await uiStep(stepLog, 'reopen:assert-financial-ui', () => assertBillUi(page, title, names));
        await uiStep(stepLog, 'reopen:assert-secure-ledger', () => assertTransferUi(page, names));
        await capture('single-reopened', page);
      }, log);
      requireGate(await waitForCloud(client, account.id, title, names) === id, 'Bill identity changed after reload');
      log('journey-readback', 'PASS', { billId: id, createClean, reopenClean });
      success = createClean && reopenClean;
    });
  } catch (error) { log('journey', 'FAIL', { reason: safeError(error) }); }
  finally {
    if (account.id && emptyBaseline) cleanup = await cleanupFixture(admin, client, account, log);
    else log('cleanup', account.id ? 'INCOMPLETE' : 'NOT-RUN', { userId: account.id });
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
  log('P12.2-01', success && cleanup ? 'PASS' : 'INCOMPLETE', { journey: success, cleanup, providerCalls: 0 });
  if (!success || !cleanup) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error('P12.2-01 BLOCKED: ' + safeError(error)); process.exitCode = 1; });
}
