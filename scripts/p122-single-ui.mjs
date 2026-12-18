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

export function assertPersistedBill(row, owner, title, names, receiverId) {
  const bill = row?.data;
  requireGate(row?.id && row.user_id === owner && row.title === title && bill?.id === row.id && bill.user_id === owner && bill.title === title, 'Persisted bill identity mismatch');
  requireGate(bill.mode === 'SINGLE' && bill.splitMode === 'ITEMIZED' && bill.currency === 'VND' && bill.taxPercent === 0 && bill.tipPercent === 0, 'Persisted bill mode/currency/fees mismatch');
  requireGate(bill.members?.length === 2 && bill.items?.length === 2, 'Persisted member/item count mismatch');
  const a = bill.members.find(member => member.name === names[0] && member.userId === owner);
  const b = bill.members.find(member => member.name === names[1] && (receiverId ? member.userId === receiverId : !member.userId));
  requireGate(a?.id && b?.id && a.id !== b.id && bill.paidByMemberId === a.id, 'Persisted payer/member identity mismatch');
  if (receiverId) requireGate(b.id !== receiverId && b.userId === receiverId, 'Persisted receiver Auth UUID/member ID mismatch');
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
function safeRpcDiagnostic(error) {
  return {
    httpStatus: Number.isInteger(error?.status) ? error.status : error ? null : 200,
    errorCode: rpcErrorCode(error?.code),
    message: error ? safeFriendshipMessage(error, 'Request failed') : null,
  };
}
function safeFriendshipMessage(error, fallback) {
  const message = typeof error?.message === 'string' ? error.message : fallback;
  return message.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, '[id]')
    .replace(/\beyJ[A-Za-z0-9._-]+/g, '[token]')
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[key]')
    .replace(/[\r\n\t]+/g, ' ').slice(0, 240);
}
function logFriendshipResult(log, step, actorId, result, expected, successMessage) {
  const error = result?.error;
  const status = Number.isInteger(result?.status) ? result.status : Number.isInteger(error?.status) ? error.status : error ? null : 200;
  const ok = !error && expected(result?.data);
  log('friendship-' + step, ok ? 'PASS' : 'FAIL', {
    actorId, httpStatus: status, errorCode: rpcErrorCode(error?.code),
    message: error ? safeFriendshipMessage(error, 'Request failed') : successMessage,
  });
  requireGate(ok, 'Synthetic friendship ' + step + ' failed');
  return result.data;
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

export async function openContext(browser, origin, account, logDir, tag, action, log, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, locale: 'vi-VN', serviceWorkers: 'block' });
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

export async function addItem(page, item, names) {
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
export async function assertBillUi(page, title, names, _receiverId, { checkOutstandingBalance = true } = {}) {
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
  if (checkOutstandingBalance) {
    const summary = workspace.locator('.single-bill-settlement-total');
    requireGate(await summary.getAttribute('data-direction') === 'receive' &&
      vndAmount(await summary.locator('strong').innerText()) === SHARE, 'UI owner net balance mismatch');
  }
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

async function assertPaymentStatusCard(transfer, names, expectedStatus) {
  requireGate(await transfer.count() === 1, 'Secure transfer count mismatch');
  await transfer.getByText(expectedStatus).waitFor({ state: 'visible', timeout: TIMEOUT });
  requireGate((await transfer.locator(':scope > div:first-child > div > p').innerText()).trim() === names[1] &&
    (await transfer.locator(':scope > div:first-child > div > span').innerText()).trim() === names[0] &&
    vndAmount(await transfer.locator(':scope > div:nth-child(2) > strong').innerText()) === SHARE, 'Secure transfer direction/amount/status mismatch');
}

export async function assertReportedTransferUi(settlement, names) {
  const action = settlement.getByRole('button', { name: /^(Xác nhận đã nhận|Confirm received|Подтвердить получение|确认收款)$/ });
  await action.waitFor({ state: 'visible', timeout: TIMEOUT });
  const transfer = settlement.locator('section > div.space-y-3 > article');
  await assertPaymentStatusCard(transfer, names, /^(Reported|Đã báo chuyển|Отмечено|已报告)$/);
}

export async function assertConfirmedTransferUi(settlement, names) {
  const status = settlement.locator('section > div.space-y-3 > article');
  await status.getByText(/^(Confirmed|Đã xác nhận|Подтверждено|已确认)$/).waitFor({ state: 'visible', timeout: TIMEOUT });
  await assertPaymentStatusCard(status, names, /^(Confirmed|Đã xác nhận|Подтверждено|已确认)$/);
  const confirm = settlement.getByRole('button', { name: /^(Xác nhận đã nhận|Confirm received|Подтвердить получение|确认收款)$/ });
  requireGate(await confirm.count() === 0, 'Owner confirmation action remains available after confirmation');
}

export async function assertLedgerTransfer(locator, { amount, from, to, transferSelector = '.settlement-neo-transfer' }) {
  const transfers = locator.locator(transferSelector);
  requireGate(await transfers.count() === 1, 'UI transfer count mismatch');
  const text = await transfers.first().innerText();
  requireGate(text.includes(from) && text.includes(to), 'UI transfer member identity mismatch');
  requireGate(vndAmount(text.match(/(?:₫|VND|VNĐ)?\s*[0-9][0-9.,\s\u00a0\u202f]*\s*(?:₫|VND|VNĐ)/i)?.[0] || '') === amount, 'UI transfer amount mismatch');
}

function friendSuggestion(manager, guest, username) {
  return manager.locator('button').filter({ has: manager.page().getByText(guest, { exact: true }) })
    .filter({ hasText: /Account|Tài khoản|Аккаунт|账号/ })
    .filter({ has: manager.page().getByText('@' + username, { exact: true }) });
}

export async function selectFriendSuggestion(manager, guest, username) {
  const candidate = friendSuggestion(manager, guest, username);
  await candidate.waitFor({ state: 'visible', timeout: TIMEOUT });
  requireGate(await candidate.count() === 1, 'Exact accepted-friend suggestion missing or ambiguous');
  await candidate.click();
}

export async function waitForFriendSuggestion(manager, guest, username, log) {
  const candidate = friendSuggestion(manager, guest, username);
  const observe = async status => log('create:search-friend-candidates', status, {
    queryLabel: 'verified display name', candidateCount: await candidate.count(),
    visibleLocatorCount: (await candidate.evaluateAll(elements => elements.map(element => Boolean(element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden')))).filter(Boolean).length,
  });
  await observe('OBSERVED');
  try { await candidate.waitFor({ state: 'visible', timeout: TIMEOUT }); }
  catch (error) { await observe('FAIL'); throw error; }
  await observe('PASS');
}

// Accepted friend rows deliberately render name + account label, not @username.
// The unique synthetic name is verified against B's UUID before opening the UI;
// the server readback after clicking independently verifies the recipient UUID.
export async function selectShareFriend(picker, name) {
  await picker.locator('.fs-recipient-search input').fill(name);
  const target = picker.locator('.fs-recipient-person').filter({
    has: picker.page().locator('.fs-recipient-person-name').filter({ hasText: name }),
  }).filter({ has: picker.page().getByText(/^(Account|Tài khoản|Аккаунт|账号)$/, { exact: true }) });
  await target.waitFor({ state: 'visible', timeout: TIMEOUT });
  requireGate(await target.count() === 1, 'Exact verified share friend missing or ambiguous');
  const renderedName = await target.locator('.fs-recipient-person-name').evaluate(element =>
    [...element.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('').trim());
  requireGate(renderedName === name, 'Share friend display name mismatch');
  requireGate(await target.getAttribute('aria-pressed') === 'false', 'Share picker must start unselected');
  await target.click();
  requireGate(await target.getAttribute('aria-pressed') === 'true' &&
    await picker.locator('.fs-recipient-person[aria-pressed="true"]').count() === 1, 'Share recipient selection mismatch');
}

export async function assertMemberAccountLink(members, page, guest, receiverId) {
  const member = members.filter({ has: page.getByText(guest, { exact: true }) });
  await member.waitFor({ state: 'visible', timeout: TIMEOUT });
  requireGate(await members.count() === 2, 'Two bill participants required');
  const status = member.getByText(/^(Account assigned|Tài khoản được chỉ định|Аккаунт указан|已指定账号)$/);
  requireGate(await status.count() === 1 && Boolean(receiverId), 'Receiver member is not linked to the expected account');
}

async function createBillViaUi(page, title, guest, names, capture, log, persistedReadback, receiverId, receiverUsername) {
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
  await step(receiverId ? 'search-friend' : 'add-guest', async () => {
    requireGate(await members.count() === 1, 'Fresh SINGLE bill must start with one owner');
    names.push((await members.locator('.member-manager-name').innerText()).trim(), guest);
    requireGate(names[0] && names[0] !== guest, 'Owner name mismatch');
    requireGate(await members.locator('.member-manager-row-payer').count() === 1, 'Owner is not default payer');
    await manager.locator('#member-add-input').fill(guest);
    if (receiverId) await waitForFriendSuggestion(manager, guest, receiverUsername, log);
    if (!receiverId) {
      await manager.locator('.member-mobile-add-form button[type="submit"]').click();
      await members.filter({ has: page.getByText(guest, { exact: true }) }).waitFor({ state: 'visible' });
      requireGate(await members.count() === 2, 'Two bill participants required');
    }
  });
  if (receiverId) {
    await step('select-friend-suggestion', () => selectFriendSuggestion(manager, guest, receiverUsername));
    await step('member-readback', async () => {
      await members.filter({ has: page.getByText(guest, { exact: true }) }).waitFor({ state: 'visible', timeout: TIMEOUT });
      requireGate(await members.count() === 2, 'Two bill participants required');
    });
    await step('verify-member-identity', () => assertMemberAccountLink(members, page, guest, receiverId));
  }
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
async function waitForCloud(client, owner, title, names, receiverId) {
  const deadline = Date.now() + TIMEOUT;
  let lastMismatch = 'Bill not found';
  while (Date.now() < deadline) {
    const rows = (await listOwned(client, owner)).filter(row => row.title === title);
    requireGate(rows.length <= 1, 'Duplicate persisted bill');
    if (rows.length === 1) {
      try {
        const id = assertPersistedBill(rows[0], owner, title, names, receiverId);
        requireGate(rows[0].legacy_save_revision_token, 'CAS revision pending');
        return id;
      } catch (error) {
        if (!(error instanceof GateError)) throw error;
        lastMismatch = safeError(error);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 750));
  }
  throw new GateError('Cloud did not persist the complete expected bill within timeout: ' + lastMismatch);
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

export async function establishFriendship(client, receiverClient, admin, owner, receiver, log = () => {}) {
  requireGate(owner.id && receiver.id && owner.id !== receiver.id, 'Two distinct authenticated accounts required');
  const baseline = await admin.from('friendships').select('id,user_id,friend_id,friend_email,status').or(`and(user_id.eq.${owner.id},friend_id.eq.${receiver.id}),and(user_id.eq.${receiver.id},friend_id.eq.${owner.id})`);
  logFriendshipResult(log, 'baseline-readback', 'service_role', baseline, rows => Array.isArray(rows), 'Existing pair state read');
  const accepted = baseline.data?.find(row => row.status === 'accepted');
  if (accepted) return { id: accepted.id, created: false };
  requireGate(!(baseline.data || []).length, 'Synthetic accounts have a pre-existing non-accepted relationship');
  for (const [accountClient, account, label] of [[client, owner, 'sender-profile'], [receiverClient, receiver, 'receiver-profile']]) {
    requireGate(typeof account.displayName === 'string' && account.displayName.trim() === account.displayName && account.displayName.length > 0, 'Synthetic display name required');
    const profile = await accountClient.from('profiles').upsert({ id: account.id, display_name: account.displayName });
    logFriendshipResult(log, label, account.id, profile, () => true, 'Authenticated profile upsert completed');
    const ownProfile = await accountClient.from('profiles').select('id,display_name,username').eq('id', account.id).single();
    logFriendshipResult(log, label + '-readback', account.id, ownProfile,
      value => value?.id === account.id && value.display_name === account.displayName, 'Exact synthetic profile identity verified');
  }
  const request = await client.rpc('fairshare_send_friend_request', { p_email: receiver.email });
  const requestId = logFriendshipResult(log, 'send-request', owner.id, request, value => typeof value === 'string' && value.length > 0, 'Expected friendship UUID');
  const pending = await receiverClient.from('friendships').select('id,user_id,friend_id,friend_email,status').eq('id', requestId).maybeSingle();
  logFriendshipResult(log, 'pending-readback', receiver.id, pending, row => row?.id === requestId && row.user_id === owner.id && row.friend_id === null && row.friend_email?.toLowerCase() === receiver.email.toLowerCase() && row.status === 'pending', 'Sender/recipient direction and pending state verified');
  const decision = await receiverClient.rpc('fairshare_respond_friend_request', { p_request_id: requestId, p_status: 'accepted' });
  logFriendshipResult(log, 'accept-request', receiver.id, decision, value => value === true, 'Expected boolean true');
  const acceptedReadback = await client.from('friendships').select('id,user_id,friend_id,friend_email,status').eq('id', requestId).maybeSingle();
  logFriendshipResult(log, 'accepted-readback', owner.id, acceptedReadback, row => row?.id === requestId && row.user_id === owner.id && row.friend_id === receiver.id && row.status === 'accepted', 'Accepted state and participant direction verified');
  return { id: requestId, created: true };
}

export function syntheticUsername(invocation) {
  // 5-character prefix + at most 19 characters = the 24-character contract.
  const username = 'p122_' + invocation.replace(/-/g, '').toLowerCase().slice(0, 19);
  requireGate(/^[a-z][a-z0-9_]{2,23}$/.test(username), 'Invalid synthetic username');
  return username;
}

export async function verifyFriendPickerContract(client, receiverClient, owner, receiver, expectedName, invocation, log = () => {}) {
  const label = 'pre-browser:friend-profile-contract';
  const [friendships, profiles] = await Promise.all([
    client.from('friendships').select('id,user_id,friend_id,status').eq('status', 'accepted'),
    client.rpc('fairshare_get_friend_profiles'),
  ]);
  const directedFriendship = friendships.data?.find(row =>
    row.status === 'accepted' && ((row.user_id === owner.id && row.friend_id === receiver.id) ||
      (row.friend_id === owner.id && row.user_id === receiver.id)));
  const profile = Array.isArray(profiles.data) ? profiles.data.find(row => row?.id === receiver.id) : null;
  const profilePass = !profiles.error && profile?.id === receiver.id && profile.display_name === expectedName;
  const friendshipPass = !friendships.error && Boolean(directedFriendship);
  log(label, profilePass && friendshipPass ? 'PASS' : 'FAIL', {
    actorId: owner.id, profileRpc: safeRpcDiagnostic(profiles.error), friendshipQuery: safeRpcDiagnostic(friendships.error),
    profileFound: Boolean(profile), displayNameMatches: profile?.display_name === expectedName,
    usernamePresent: Boolean(profile?.username?.trim()), acceptedDirectionMatches: friendshipPass,
  });
  requireGate(profilePass, 'Authenticated friend profile contract failed');
  requireGate(friendshipPass, 'Authenticated accepted friendship query failed');
  let verifiedProfile = profile;
  if (!verifiedProfile.username?.trim()) {
    const username = syntheticUsername(invocation);
    const claimed = await receiverClient.rpc('fairshare_set_username', { p_username: username });
    const readback = await client.rpc('fairshare_get_friend_profiles');
    verifiedProfile = Array.isArray(readback.data) ? readback.data.find(row => row?.id === receiver.id) : null;
    const claimPass = !claimed.error && claimed.data === username && !readback.error && verifiedProfile?.username === username && verifiedProfile?.id === receiver.id && verifiedProfile.display_name === expectedName;
    log('pre-browser:claim-username', claimPass ? 'PASS' : 'FAIL', {
      actorId: receiver.id, setUsername: safeRpcDiagnostic(claimed.error), profileReadback: safeRpcDiagnostic(readback.error),
      usernameClaimed: !claimed.error, usernameReadbackMatches: verifiedProfile?.username === username,
    });
    requireGate(claimPass, 'Authenticated synthetic username claim/readback failed');
  }
  requireGate(/^[a-z][a-z0-9_]{2,23}$/.test(verifiedProfile.username), 'Invalid verified friend username');
  return { id: verifiedProfile.id, name: verifiedProfile.display_name, username: verifiedProfile.username };
}

export async function revokeDirectShare(client, shareId) {
  const result = await client.rpc('fairshare_remove_bill_share', { p_share_id: shareId });
  requireGate(!result.error && result.data === true, 'Direct share revocation failed');
}

// Direct-account shares are delivered to the receiver's History. Use the same
// visible received-entry click as a real user, after authenticated bootstrap.
// A workspace shell alone is not evidence that the remote document has loaded.
export async function openReceivedBill(page, title, log = () => {}) {
  await uiStep(log, 'received:history', () => navigateScreen(page, 'history', 'desktop'));
  const entry = page.locator('.fs-history__entry-open')
    .filter({ has: page.getByText(title, { exact: true }) });
  await uiStep(log, 'received:verify-entry', async () => {
    await entry.waitFor({ state: 'visible', timeout: TIMEOUT });
    requireGate(await entry.count() === 1, 'Expected one exact received History entry');
    requireGate(await entry.locator('.fs-history__entry-icon.is-received').count() === 1,
      'History entry is not a received bill');
    requireGate(vndAmount(await entry.locator('.fs-history__entry-value strong').innerText()) === TOTAL,
      'Received History total mismatch');
  });
  await uiStep(log, 'received:open-entry', () => entry.click());
  await uiStep(log, 'received:wait-exact-readonly-bill', () => assertReceivedDocument(page, title));
}

async function assertReceivedDocument(page, title) {
  await page.waitForFunction(expected => {
    const field = document.querySelector('.single-bill-screen #single-bill-title');
    const notice = document.querySelector('.single-bill-screen .single-bill-viewer-notice');
    return Boolean(field && field.value === expected && field.disabled && field.getClientRects().length &&
      notice && notice.getClientRects().length);
  }, title, { timeout: TIMEOUT });
  const workspace = page.locator('.single-bill-screen');
  const field = workspace.locator('#single-bill-title');
  requireGate(await field.inputValue() === title && await field.isDisabled(), 'Receiver bill identity/read-only mismatch');
  await workspace.locator('.single-bill-viewer-notice').waitFor({ state: 'visible', timeout: TIMEOUT });
  requireGate(vndAmount(await workspace.locator('.single-bill-total').innerText()) === TOTAL,
    'Received bill total mismatch');
}

export function matchesShareResponse(response, shareId, billId) {
  if (stagingRpcName(response.url()) !== 'fairshare_get_shared_bill' || response.request().method() !== 'POST') return false;
  try {
    const id = response.request().postDataJSON()?.p_bill_id;
    return id === shareId || id === billId;
  } catch { return false; }
}

export function verifyShareResponse(body, { shareId, billId, ownerId, revoked }) {
  if (revoked) requireGate(body === null, 'Revoked deep link returned a document');
  else requireGate(body?.id === shareId && body.bill?.id === billId && body.bill.user_id === ownerId, 'Deep-link RPC identity mismatch');
}

export async function openReceivedDeepLink(page, origin, identity) {
  const { shareId, billId, title, revoked } = identity;
  const url = new URL('/', origin);
  url.searchParams.set('share', shareId);
  const [response, navigation] = await Promise.all([
    page.waitForResponse(item => matchesShareResponse(item, shareId, billId), { timeout: TIMEOUT }),
    page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: TIMEOUT }),
  ]);
  requireGate(navigation?.ok() && response.ok(), 'Shared deep-link HTTP request failed');
  verifyShareResponse(await response.json(), identity);
  if (!revoked) {
    await assertReceivedDocument(page, title);
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('share'), undefined, { timeout: TIMEOUT });
  } else {
    // Let the response handler and React hydration settle before checking that
    // the rejected link is still available for an explicit reload/retry.
    await page.locator('.single-bill-screen').waitFor({ state: 'visible', timeout: TIMEOUT });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    requireGate(new URL(page.url()).searchParams.get('share') === shareId, 'Revoked link lost its retry parameter');
    const field = page.locator('.single-bill-screen #single-bill-title');
    requireGate(await field.count() === 0 || await field.inputValue() !== title, 'Revoked link rendered the shared bill');
    requireGate(await page.locator('.single-bill-viewer-notice').count() === 0, 'Revoked link retained a shared document');
  }
}

export async function assertConfirmedAggregateUi(page) {
  const summary = page.locator('.single-bill-settlement-total');
  const direction = await summary.getAttribute('data-direction');
  const ledgerState = await summary.getAttribute('data-ledger-state');
  const amount = vndAmount(await summary.locator('strong').innerText());
  requireGate(direction === 'neutral' && ledgerState === 'verified' && amount === 0,
    'Confirmed aggregate UI mismatch: ' + JSON.stringify({
      direction: ['neutral', 'receive', 'pay'].includes(direction) ? direction : 'unknown',
      ledgerState: ['verified', 'estimated', 'local'].includes(ledgerState) ? ledgerState : 'unknown',
      amount,
    }));
}


export async function assertOwnerShareAccess(ownerClient, receiverClient, billId, ownerId, receiverId, shareId) {
  const [direct, ownerRead, receiverRead, shared] = await Promise.all([
    receiverClient.from('bill_shares').select('id,bill_id,sender_id,receiver_id').eq('id', shareId).single(),
    ownerClient.from('bills').select('id,user_id').eq('id', billId).eq('user_id', ownerId).single(),
    receiverClient.from('bills').select('id').eq('id', billId),
    receiverClient.rpc('fairshare_get_shared_bill', { p_bill_id: billId }),
  ]);
  requireGate(!direct.error && direct.data?.id === shareId && direct.data.bill_id === billId && direct.data.sender_id === ownerId && direct.data.receiver_id === receiverId, 'Direct share identity mismatch');
  requireGate(!ownerRead.error && ownerRead.data?.id === billId, 'Owner bill access mismatch');
  requireGate(!receiverRead.error && Array.isArray(receiverRead.data) && receiverRead.data.length === 0, 'Receiver crossed owner bill boundary');
  requireGate(!shared.error && shared.data?.id === shareId && shared.data?.bill?.id === billId && shared.data.bill.user_id === ownerId, 'Receiver share RPC access mismatch');
  return { direct: direct.data, shared: shared.data };
}

export function assertSharingLedger(result, identity, status, actor, key) {
  const rows = result?.data;
  requireGate(!result?.error && Array.isArray(rows) && rows.length === 1, 'Expected exactly one secure transfer');
  const transfer = rows[0];
  requireGate(typeof transfer?.key === 'string' && transfer.key.length > 0 && (!key || transfer.key === key) &&
    transfer.payerUserId === identity.payerUserId && transfer.receiverUserId === identity.receiverUserId &&
    transfer.fromMemberId === identity.fromMemberId && transfer.toMemberId === identity.toMemberId &&
    Number(transfer.amount) === SHARE && transfer.status === status, 'Secure transfer identity/amount/status mismatch');
  requireGate(actor === 'owner' || actor === 'receiver', 'Invalid ledger actor');
  requireGate(actor === 'owner' ? transfer.canReport === false : transfer.canConfirm === false, 'Secure transfer crossed actor boundary');
  if (status !== 'confirmed') {
    requireGate(transfer.canReport === (actor === 'receiver') && transfer.canConfirm === (actor === 'owner'), 'Secure transfer actor permission mismatch');
  }
  return transfer;
}

export async function assertRevokedShareAccess(ownerClient, receiverClient, billId, ownerId, shareId) {
  requireGate(ownerClient !== receiverClient, 'Separate receiver session required');
  const [revokedRead, receiverRows, ownerRead] = await Promise.all([
    receiverClient.rpc('fairshare_get_shared_bill', { p_bill_id: billId }),
    receiverClient.from('bill_shares').select('id').eq('id', shareId),
    ownerClient.from('bills').select('id,user_id').eq('id', billId).single(),
  ]);
  requireGate(!revokedRead.error && revokedRead.data === null &&
    !receiverRows.error && Array.isArray(receiverRows.data) && receiverRows.data.length === 0, 'Receiver retained revoked bill access');
  requireGate(!ownerRead.error && ownerRead.data?.id === billId && ownerRead.data.user_id === ownerId, 'Owner bill missing after revocation');
}

export function p122Mode(args) {
  requireGate(args.length === 1 && ['--preflight', '--run', '--sharing', '--sharing-deep-link'].includes(args[0]), 'Choose --preflight, --run, --sharing or --sharing-deep-link');
  return args[0] === '--sharing-deep-link' ? 'sharing-deep-link' : args[0] === '--sharing' ? 'sharing' : args[0] === '--run' ? 'single' : 'preflight';
}

async function main() {
  const mode = p122Mode(process.argv.slice(2));
  const deepLink = mode === 'sharing-deep-link';
  const sharing = mode === 'sharing' || deepLink;
  const checkpoint = deepLink ? 'final-shared-deep-link' : sharing ? 'P12.2-03' : 'P12.2-01';
  const { loadEnv } = await import('vite');
  const env = loadEnv('financial-staging', process.cwd(), 'VITE_');
  assertBrowserStaging(env);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-p122-single-ui-'));
  console.log(checkpoint + ' logs: ' + directory);
  const log = logger(directory);
  if (mode === 'preflight') {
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
  const accounts = (sharing ? ['A', 'B'] : ['A']).map(label => ({ label, invocation, email: 'p122-' + label.toLowerCase() + '-' + invocation + '@example.test', password: randomUUID() + 'aA1!', id: null }));
  const account = accounts[0];
  const title = 'P122 SINGLE ' + invocation;
  const guest = 'P122 B ' + invocation.slice(0, 8);
  for (const candidate of accounts) candidate.displayName = candidate.label === 'B' ? guest : 'P122 A';
  const names = [];
  let receiverIdentity = null;
  let receiverClient;
  const cleanBaselines = new Map();
  const createdAccounts = [];
  let success = false;
  let cleanup = false;
  let friendship;
  let shareId;
  let ownedBillId;
  let friendshipCleanup = true;
  let shareCleanup = true;
  let receiverCleanup = false;
  const capture = (name, page) => screenshot(page, path.join(directory, name + '.png'));
  try {
    for (const candidate of accounts) {
        log('account', 'START', { invocation, label: candidate.label, email: candidate.email });
        const result = await admin.auth.admin.createUser({ email: candidate.email, password: candidate.password, email_confirm: true, user_metadata: { display_name: candidate.displayName, p122_invocation: invocation } });
        candidate.id = result.data?.user?.id;
        if (candidate.id) createdAccounts.push(candidate);
        if (candidate.id) log('account', 'CREATED', { invocation, label: candidate.label, userId: candidate.id });
        requireGate(!result.error && candidate.id && result.data.user.email === candidate.email, 'Synthetic Auth creation failed');
        const empty = (await listOwned(admin, candidate.id)).length === 0;
        cleanBaselines.set(candidate.id, empty);
        requireGate(empty, 'Synthetic account not empty; refusing mutation');
    }
    const signIn = await client.auth.signInWithPassword({ email: account.email, password: account.password });
    requireGate(!signIn.error && signIn.data.user?.id === account.id, 'Owner API session failed');
    if (sharing) {
        receiverClient = createClient(ORIGIN, env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY, opts);
        const receiverSession = await receiverClient.auth.signInWithPassword({ email: accounts[1].email, password: accounts[1].password });
        logFriendshipResult(log, 'receiver-authentication', accounts[1].id, receiverSession, session => session?.user?.id === accounts[1].id, 'Receiver password session verified');
        friendship = await establishFriendship(client, receiverClient, admin, accounts[0], accounts[1], log);
        receiverIdentity = await verifyFriendPickerContract(client, receiverClient, accounts[0], accounts[1], guest, invocation, log);
        accounts[1].username = receiverIdentity.username;
    }
    await withStagingPreview(directory, async (browser, origin) => {
      let id;
      const createClean = await openContext(browser, origin, account, directory, 'create-ui', async (page, stepLog) => {
        await createBillViaUi(page, title, guest, names, capture, stepLog, async () => {
          id = await waitForCloud(client, account.id, title, names, sharing ? accounts[1].id : undefined);
          ownedBillId = id;
          log('bill-saved', 'PASS', { billId: id, userId: account.id });
        }, sharing ? accounts[1].id : undefined, sharing ? receiverIdentity.username : undefined);
      }, log);
      requireGate(await waitForCloud(client, account.id, title, names, sharing ? accounts[1].id : undefined) === id, 'Bill identity changed after archiving');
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
      requireGate(await waitForCloud(client, account.id, title, names, sharing ? accounts[1].id : undefined) === id, 'Bill identity changed after reload');
      log('journey-readback', 'PASS', { billId: id, createClean, reopenClean });
      if (!sharing) { success = createClean && reopenClean; return; }
      const ownerShareClean = await openContext(browser, origin, accounts[0], directory, 'owner-share-ui', async (page, stepLog) => {
        await uiStep(stepLog, 'share:open-bill', async () => {
          await page.setViewportSize({ width: 390, height: 844 });
          await navigateScreen(page, 'history', 'mobile');
          const history = page.locator('.fs-history__entry-open').filter({ has: page.getByText(title, { exact: true }) });
          await history.waitFor({ state: 'visible' }); await history.click(); await page.locator('.single-bill-screen').waitFor({ state: 'visible' }); await skipGuide(page);
        });
        await uiStep(stepLog, 'share:open-picker', async () => {
          const shareButton = page.locator('.app-header__mobile-share:visible');
          requireGate(await shareButton.count() === 1, 'Visible mobile share control missing');
          await shareButton.click();
          const picker = page.locator('.fs-recipient-picker'); await picker.waitFor({ state: 'visible' });
          await selectShareFriend(picker, receiverIdentity.name);
          await picker.getByRole('button', { name: /^(Gửi hóa đơn|Send bill|Отправить счёт|发送账单)$/ }).click();
          await picker.getByRole('status').filter({ hasText: /shared with|đã gửi hóa đơn|счёт отправлен|已向选定账号发送账单/i }).waitFor({ state: 'visible' });
          const share = await client.from('bill_shares').select('id,bill_id,sender_id,receiver_id').eq('bill_id', id).eq('sender_id', accounts[0].id).eq('receiver_id', accounts[1].id).single();
          requireGate(!share.error && share.data?.id, 'Direct share acknowledgement/readback mismatch'); shareId = share.data.id;
          const access = await assertOwnerShareAccess(client, receiverClient, id, accounts[0].id, accounts[1].id, shareId);
          log('share-access', 'PASS', { billId: id, shareId, ownerId: accounts[0].id, receiverId: accounts[1].id, receiverReturnedOwnerRows: 0, rpcShareId: access.shared.id });
        });
        await uiStep(stepLog, 'share:restore-desktop', async () => {
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.waitForFunction(() => window.innerWidth === 1440);
        });
      }, log);
      const receiver = accounts[1];
      const saved = (await listOwned(client, account.id)).find(row => row.id === id);
      assertPersistedBill(saved, account.id, title, names, receiver.id);
      const localPayer = saved.data.members.find(member => member.userId === receiver.id).id;
      const localRecipient = saved.data.members.find(member => member.userId === account.id).id;
      const paymentIdentity = { payerUserId: receiver.id, receiverUserId: account.id, fromMemberId: localPayer, toMemberId: localRecipient };
      const initialReceiverLedger = await receiverClient.rpc('fairshare_get_payment_ledger', { p_bill_id: id });
      const initialTransfer = assertSharingLedger(initialReceiverLedger, paymentIdentity, 'pending', 'receiver');
      const transferKey = initialTransfer.key;
      const linkIdentity = { shareId, billId: id, title, ownerId: account.id, revoked: false };
      let aggregateClean = true;
      const verifyAggregate = async (page, actor) => {
        if (!deepLink) return;
        try { await assertConfirmedAggregateUi(page); log('confirmed-aggregate-ui', 'PASS', { actor }); }
        catch (error) { aggregateClean = false; log('confirmed-aggregate-ui', 'FAIL', { actor, reason: safeError(error) }); }
      };
      const receiverClean = await openContext(browser, origin, receiver, directory, 'receiver-share-ui', async (page, stepLog) => {
        await uiStep(stepLog, 'receiver:open-shared-bill', async () => {
          if (deepLink) await openReceivedDeepLink(page, origin, linkIdentity);
          else await openReceivedBill(page, title, stepLog);
          await assertTransferUi(page, names);
        });
        await uiStep(stepLog, 'receiver:report-payment', async () => {
          const report = page.locator('.single-bill-settlement').getByRole('button', { name: /^(Báo đã chuyển|Report sent|Отметить перевод|报告已转账)$/ });
          await report.waitFor({ state: 'visible' }); await report.click();
          const transfer = page.locator('.single-bill-settlement').locator('section > div.space-y-3 > article');
          await transfer.getByText(/^(Reported|Đã báo chuyển|Отмечено|已报告)$/).waitFor({ state: 'visible' });
          requireGate(await transfer.getByRole('button', { name: /^(Báo đã chuyển|Report sent|Отметить перевод|报告已转账)$/ }).count() === 0, 'Payment report action remains available');
        });
      }, log);
      const receiverAccess = await receiverClient.rpc('fairshare_get_shared_bill', { p_bill_id: id });
      requireGate(!receiverAccess.error && receiverAccess.data?.id === shareId && receiverAccess.data.bill?.id === id && receiverAccess.data.bill.user_id === account.id, 'Receiver authenticated share read mismatch');
      const ledger = await receiverClient.rpc('fairshare_get_payment_ledger', { p_bill_id: id });
      assertSharingLedger(ledger, paymentIdentity, 'reported', 'receiver', transferKey);
      log('payment-report-readback', 'PASS', { billId: id, actorId: receiver.id, status: 'reported' });
      const ownerLedger = await client.rpc('fairshare_get_payment_ledger', { p_bill_id: id });
      assertSharingLedger(ownerLedger, paymentIdentity, 'reported', 'owner', transferKey);
      const ownerReloadClean = await openContext(browser, origin, account, directory, 'owner-payment-reload-ui', async (page, stepLog) => {
        await uiStep(stepLog, 'payment:reload-owner-confirmation', async () => {
          await navigateScreen(page, 'history', 'desktop');
          const history = page.locator('.fs-history__entry-open').filter({ has: page.getByText(title, { exact: true }) });
          await history.waitFor({ state: 'visible' }); await history.click(); await page.locator('.single-bill-screen').waitFor({ state: 'visible' }); await skipGuide(page);
          await assertReportedTransferUi(page.locator('.single-bill-settlement'), names);
          const confirm = page.locator('.single-bill-settlement').getByRole('button', { name: /^(Xác nhận đã nhận|Confirm received|Подтвердить получение|确认收款)$/ });
          await confirm.waitFor({ state: 'visible' }); await confirm.click();
          await assertConfirmedTransferUi(page.locator('.single-bill-settlement'), names);
          log('payment-confirmation-ui', 'PASS', { billId: id, actorId: account.id });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await navigateScreen(page, 'history', 'desktop');
          const restored = page.locator('.fs-history__entry-open').filter({ has: page.getByText(title, { exact: true }) });
          await restored.waitFor({ state: 'visible' }); await restored.click();
          await page.locator('.single-bill-screen').waitFor({ state: 'visible' });
          // Preview balance uses legacy document metadata; secure ledger is authoritative.
          // Keep the full bill arithmetic/assignment checks and require confirmed ledger.
          await assertBillUi(page, title, names, undefined, { checkOutstandingBalance: false });
          await assertConfirmedTransferUi(page.locator('.single-bill-settlement'), names);
          await verifyAggregate(page, 'owner');
        });
      }, log);
      const confirmedRead = await client.rpc('fairshare_get_payment_ledger', { p_bill_id: id });
      assertSharingLedger(confirmedRead, paymentIdentity, 'confirmed', 'owner', transferKey);
      const confirmedReceiverRead = await receiverClient.rpc('fairshare_get_payment_ledger', { p_bill_id: id });
      assertSharingLedger(confirmedReceiverRead, paymentIdentity, 'confirmed', 'receiver', transferKey);
      log('payment-confirmation-readback', 'PASS', { billId: id, status: 'confirmed', actorId: account.id });
      const receiverReloadClean = await openContext(browser, origin, receiver, directory, 'receiver-payment-reload-ui', async (page, stepLog) => {
        await uiStep(stepLog, 'receiver:reload-confirmed', async () => {
          if (deepLink) await openReceivedDeepLink(page, origin, linkIdentity);
          else await openReceivedBill(page, title, stepLog);
          await assertTransferUi(page, names);
          await assertConfirmedTransferUi(page.locator('.single-bill-settlement'), names);
          await verifyAggregate(page, 'receiver');
        });
      }, log);
      await revokeDirectShare(client, shareId);
      await assertRevokedShareAccess(client, receiverClient, id, account.id, shareId);
      log('share-revocation', 'PASS', { billId: id, shareId, receiverAccess: null });
      let revokedLinkClean = true;
      if (deepLink) {
        revokedLinkClean = await openContext(browser, origin, receiver, directory, 'revoked-deep-link-ui', async (page, stepLog) => {
          await uiStep(stepLog, 'revoked:open-link', () => openReceivedDeepLink(page, origin, { ...linkIdentity, revoked: true }));
          await uiStep(stepLog, 'revoked:retry-link', () => openReceivedDeepLink(page, origin, { ...linkIdentity, revoked: true }));
        }, log);
      }
      success = createClean && reopenClean && ownerShareClean && receiverClean && ownerReloadClean && receiverReloadClean && revokedLinkClean && aggregateClean;
    });
  } catch (error) { log('journey', 'FAIL', { reason: safeError(error) }); }
  finally {
    if (sharing && ownedBillId && accounts[1]?.id) {
      try {
        const rows = await client.from('bill_shares').select('id,bill_id,sender_id,receiver_id').eq('bill_id', ownedBillId).eq('sender_id', account.id).eq('receiver_id', accounts[1].id);
        requireGate(!rows.error && Array.isArray(rows.data) && rows.data.every(row => row.id && row.bill_id === ownedBillId && row.sender_id === account.id && row.receiver_id === accounts[1].id), 'Share cleanup scope mismatch');
        for (const row of rows.data) await revokeDirectShare(client, row.id);
        const after = await receiverClient.rpc('fairshare_get_shared_bill', { p_bill_id: ownedBillId });
        requireGate(!after.error && after.data === null, 'Residual shared bill access');
        log('cleanup-share', 'PASS', { billId: ownedBillId });
      } catch (error) { shareCleanup = false; log('cleanup-share', 'INCOMPLETE', { reason: safeError(error) }); }
    }
    if (accounts[0].id && accounts[1]?.id && friendship?.created) {
      try {
        const ownerSession = await client.auth.signInWithPassword({ email: accounts[0].email, password: accounts[0].password });
        requireGate(!ownerSession.error && ownerSession.data.user?.id === accounts[0].id, 'Owner cleanup session failed');
        const removed = await client.rpc('fairshare_remove_friendship', { p_friendship_id: friendship.id });
        requireGate(!removed.error && removed.data === true, 'Synthetic friendship cleanup failed');
        log('cleanup-friendship', 'PASS', { friendshipId: friendship.id });
      } catch (error) { friendshipCleanup = false; log('cleanup-friendship', 'INCOMPLETE', { reason: safeError(error) }); }
    }
    for (const candidate of createdAccounts) {
      const actorClient = candidate === account ? client : receiverClient;
      const clean = cleanBaselines.get(candidate.id) ? await cleanupFixture(admin, actorClient, candidate, log) : false;
      if (candidate === account) cleanup = clean;
      else receiverCleanup = clean;
    }
    if (!account.id) log('cleanup', 'NOT-RUN', { userId: null });
    if (sharing && !accounts[1]?.id) log('cleanup-receiver', 'NOT-RUN', { userId: null });
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    if (receiverClient) await receiverClient.auth.signOut({ scope: 'local' }).catch(() => {});
  }
  const cleanupPassed = sharing ? cleanup && receiverCleanup && friendshipCleanup && shareCleanup : cleanup;
  log(checkpoint, success && cleanupPassed ? 'PASS' : 'INCOMPLETE', { journey: success, cleanup, ...(sharing ? { receiverCleanup, friendshipCleanup, shareCleanup } : {}), providerCalls: 0 });
  if (!success || !cleanupPassed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error((process.argv[2] === '--sharing-deep-link' ? 'final-shared-deep-link' : process.argv[2] === '--sharing' ? 'P12.2-03' : 'P12.2-01') + ' BLOCKED: ' + safeError(error)); process.exitCode = 1; });
}
