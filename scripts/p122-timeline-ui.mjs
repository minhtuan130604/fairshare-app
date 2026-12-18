import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { assertBrowserStaging, navigateScreen, withStagingPreview } from './r72-browser-acceptance.mjs';
import { cleanupFixture, listOwned, openContext, uiStep, vndAmount } from './p122-single-ui.mjs';

const ORIGIN = 'https://cjdxcsmhswjywlxgzcwv.supabase.co';
const TIMEOUT = 30000;
class GateError extends Error {}
const gate = (condition, message) => { if (!condition) throw new GateError(message); };
const safeError = error => error instanceof GateError ? error.message : error?.name || 'Error';
function logger(directory) { return (phase, status, extra = {}) => { const entry = { at: new Date().toISOString(), phase, status, ...extra }; fs.appendFileSync(path.join(directory, 'p122-timeline.jsonl'), JSON.stringify(entry) + '\n'); console.log(JSON.stringify(entry)); }; }
async function skipGuide(page) {
  const guide = page.locator('dialog.pip-guide__dialog:visible');
  if (await guide.count() && await guide.getByRole('button', { name: /^(Bỏ qua|Skip|Пропустить|跳过)$/ }).count()) {
    await guide.getByRole('button', { name: /^(Bỏ qua|Skip|Пропустить|跳过)$/ }).click();
    await guide.waitFor({ state: 'hidden', timeout: TIMEOUT });
  }
}

// IDs come from Auth provisioning and actual UI controls, never unit fixtures.
const LEGS = [
  { title: 'A ứng tiền', payer: 'a', name: 'Món dùng chung', price: 50000, quantity: 2, tax: 10, tip: 5, assigned: ['a', 'b'], total: 115000 },
  { title: 'B ứng tiền', payer: 'b', name: 'Món của A', price: 40000, quantity: 1, tax: 0, tip: 0, assigned: ['a'], total: 40000 },
];
const validId = value => typeof value === 'string' && value.trim().length > 0;
const sorted = value => Array.isArray(value) ? [...value].sort() : value;
export function bindTimelineMembers(options, ownerId, aName, bName) {
  gate(validId(ownerId) && aName !== bName && options.length === 2, 'Expected exactly two UI member options');
  const owner = options.filter(option => option.name === aName);
  const guest = options.filter(option => option.name === bName);
  gate(owner.length === 1 && guest.length === 1 && owner[0].id === ownerId &&
    validId(guest[0].id) && guest[0].id !== ownerId, 'Runtime member identity binding failed');
  return { ownerId, guestId: guest[0].id };
}
function expectedFinancials() {
  const values = { subtotal: 0, tax: 0, tip: 0, total: 0, aOwed: 0, bOwed: 0, aPaid: 0, bPaid: 0 };
  for (const leg of LEGS) {
    const subtotal = leg.price * leg.quantity;
    const tax = subtotal * leg.tax / 100;
    const tip = subtotal * leg.tip / 100;
    const total = subtotal + tax + tip;
    values.subtotal += subtotal; values.tax += tax; values.tip += tip; values.total += total;
    values[leg.payer + 'Paid'] += total;
    for (const member of leg.assigned) values[member + 'Owed'] += total / leg.assigned.length;
  }
  return values;
}
function safeValue(value) {
  if (typeof value === 'string') return value.length > 120 ? value.slice(0, 120) + '…' : value;
  if (Array.isArray(value)) return value.slice(0, 12).map(safeValue);
  if (value && typeof value === 'object') return '[object]';
  return value ?? null;
}
function persistedMismatch(row, ownerId, title, a, b, runtime) {
  const bill = row?.data || {};
  const legs = Array.isArray(bill.expenses) ? bill.expenses : [];
  const expectedMembers = sorted([a.id, b.id]);
  const canonicalById = new Map();
  const mismatch = (field, expected, actual) => ({ field, expected: safeValue(expected), actual: safeValue(actual) });
  if (a.id !== ownerId || !validId(b.id) || b.id === a.id) return mismatch('runtime.members', 'bound distinct identities', null);
  if (!runtime || runtime.legIds?.length !== 2 || !runtime.legIds.every(validId) || new Set(runtime.legIds).size !== 2) return mismatch('runtime.legIds', 'two distinct UI expense IDs', runtime?.legIds);
  for (const source of ['members', 'timelineMembers']) {
    const seen = new Set();
    for (const member of Array.isArray(bill[source]) ? bill[source] : []) {
      if (!validId(member?.id) || seen.has(member.id)) return mismatch('data.' + source + '.identity', 'unique nonempty IDs', member?.id);
      seen.add(member.id);
      const previous = canonicalById.get(member.id);
      if (previous && (previous.name !== member.name || (previous.userId ?? null) !== (member.userId ?? null))) return mismatch('data.members.identity', 'consistent', member.id);
      canonicalById.set(member.id, member);
    }
  }
  const owner = canonicalById.get(a.id);
  const guest = canonicalById.get(b.id);
  const checks = [
    ['id', validId(row?.id), true], ['user_id', row?.user_id, ownerId], ['title', row?.title, title],
    ['data.id', bill.id, row?.id], ['data.user_id', bill.user_id, ownerId], ['data.title', bill.title, title],
    ['data.mode', bill.mode, 'TIMELINE'], ['data.currency', bill.currency, 'VND'], ['data.splitMode', bill.splitMode, 'ITEMIZED'],
    ['data.canonicalMemberIds', sorted([...canonicalById.keys()]), expectedMembers],
    ['data.owner.name', owner?.name, a.name], ['data.owner.userId', owner?.userId, ownerId],
    ['data.guest.name', guest?.name, b.name], ['data.guest.userId', guest?.userId ?? null, null],
    ['data.expenses.ids', legs.map(e => e?.id), runtime.legIds],
  ];
  if (runtime.billId) checks.push(['id.stability', row?.id, runtime.billId]);
  let subtotal = 0;
  let tax = 0;
  let tip = 0;
  const itemIds = [];
  const ids = { a: a.id, b: b.id };
  for (let index = 0; index < LEGS.length; index += 1) {
    const expected = LEGS[index];
    const leg = legs[index] || {};
    const item = leg.items?.[0] || {};
    const field = 'data.expenses[' + index + ']';
    const itemField = field + '.items[0]';
    itemIds.push(item.id);
    checks.push(
      [field + '.title', leg.title, expected.title],
      [field + '.payerId', leg.payerId, ids[expected.payer]],
      [field + '.participantIds', sorted(leg.participantIds), expectedMembers],
      [field + '.items.length', leg.items?.length, 1],
      [itemField + '.id.present', validId(item.id), true],
      [itemField + '.name', item.name, expected.name],
      [itemField + '.quantity', item.quantity, expected.quantity],
      [itemField + '.price', item.price, expected.price],
      [itemField + '.assignedMemberIds', sorted(item.assignedMemberIds), sorted(expected.assigned.map(member => ids[member]))],
      [field + '.taxPercent', leg.taxPercent, expected.tax],
      [field + '.tipPercent', leg.tipPercent, expected.tip],
    );
    const value = Number(item.price || 0) * Number(item.quantity || 0);
    subtotal += value; tax += value * Number(leg.taxPercent || 0) / 100; tip += value * Number(leg.tipPercent || 0) / 100;
  }
  checks.push(['data.itemIds.unique', new Set(itemIds).size, 2]);
  if (runtime.itemIds) checks.push(['data.itemIds.stability', itemIds, runtime.itemIds]);
  checks.push(['subtotal', subtotal, 140000], ['tax', tax, 10000], ['tip', tip, 5000], ['total', subtotal + tax + tip, 155000],
    ['summary.currency', row?.summary?.currency, 'VND'], ['summary.total', row?.summary?.total, 155000], ['summary.memberCount', row?.summary?.memberCount, 2]);
  const failed = checks.find(([, actual, expected]) => JSON.stringify(actual) !== JSON.stringify(expected));
  return failed ? mismatch(failed[0], failed[2], failed[1]) : null;
}
export function classifyTimelineReadback(row, ownerId, title, a, b, runtime) {
  const mismatch = persistedMismatch(row, ownerId, title, a, b, runtime);
  if (mismatch) return { kind: 'mismatch', ...mismatch };
  if (!row.legacy_save_revision_token) return { kind: 'revision-pending', field: 'legacy_save_revision_token', expected: 'present', actual: null };
  return { kind: 'ready', billId: row.id };
}
async function waitForCloud(client, owner, title, a, b, runtime) {
  const deadline = Date.now() + TIMEOUT; let last = { kind: 'bill-not-found' };
  while (Date.now() < deadline) {
    let rows; try { rows = (await listOwned(client, owner)).filter(row => row.title === title); }
    catch (error) { last = { kind: 'api-read-error', error: safeError(error) }; await new Promise(resolve => setTimeout(resolve, 750)); continue; }
    gate(rows.length <= 1, 'Duplicate persisted timeline');
    if (rows.length === 1) {
      last = classifyTimelineReadback(rows[0], owner, title, a, b, runtime);
      if (last.kind === 'ready') {
        // Item IDs are not exposed by the UI. Bind them only after the complete
        // persisted document satisfies all independent financial/identity checks.
        runtime.billId = last.billId;
        runtime.itemIds ??= rows[0].data.expenses.map(leg => leg.items[0].id);
        return last.billId;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 750));
  }
  throw new GateError('Timeline cloud readback timed out ' + JSON.stringify(last));
}
async function waitVisible(page, selector, label, log, directory) {
  const locator = page.locator(selector).first();
  try { await locator.waitFor({ state: 'visible', timeout: TIMEOUT }); return locator; }
  catch (error) {
    const matches = await page.locator(selector).count().catch(() => 0);
    const visibleMatchCount = await page.locator(selector).evaluateAll(elements => elements.filter(element => {
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }).length).catch(() => 0);
    log('locator-timeout', 'FAIL', { step: 'timeline', locator: label, matchCount: matches, visibleMatchCount });
    await page.screenshot({ path: path.join(directory, 'timeline-locator-timeout.png'), fullPage: true }).catch(() => {});
    throw error;
  }
}
async function timelineSubstep(page, label, action, log, directory) {
  log('ui-step', 'START', { step: label });
  try {
    const result = await action();
    log('ui-step', 'PASS', { step: label });
    return result;
  } catch (error) {
    const visibleMatchCount = await page.locator('body *').evaluateAll(elements => elements.filter(element => {
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }).length).catch(() => 0);
    log('locator-timeout', 'FAIL', { step: label, locator: label, visibleMatchCount });
    await page.screenshot({ path: path.join(directory, 'timeline-' + label.replaceAll(':', '-') + '-failure.png'), fullPage: true }).catch(() => {});
    log('ui-step', 'FAIL', { step: label, reason: safeError(error) });
    throw error;
  }
}
async function waitCard(page, index, label, log, directory) {
  const selector = '.timeline-expense-list:visible .group-bills-expense-card';
  const cards = page.locator(selector);
  await waitVisible(page, selector, label, log, directory);
  gate(await cards.count() > index, label + ' count mismatch');
  return cards.nth(index);
}
async function verifyAllocation(page, row, a, b, leg, edit) {
  const summary = row.locator('.timeline-item-summary');
  if (await summary.getAttribute('aria-expanded') !== 'true') await summary.click();
  const chips = row.locator('.timeline-item-chip');
  gate(await chips.count() === 2, 'Item participant controls mismatch');
  for (const [member, name] of [['a', a.name], ['b', b.name]]) {
    const chip = chips.filter({ has: page.getByText(name, { exact: true }) });
    gate(await chip.count() === 1, 'Item participant identity mismatch');
    const selected = String(leg.assigned.includes(member));
    if (edit && await chip.getAttribute('aria-pressed') !== selected) await chip.click();
    gate(await chip.getAttribute('aria-pressed') === selected, 'Item allocation mismatch');
  }
  gate(await row.locator('.timeline-item-chip:visible').count() === 2, 'Item participant controls not visible');
}
async function editTimelineLeg(page, index, a, b, runtime, log, directory) {
  const leg = LEGS[index];
  const title = leg.title;
  const item = leg;
  const rates = leg;
  const prefix = index === 0 ? 'first-leg' : 'second-leg';
  let card;
  await timelineSubstep(page, prefix + ':add-expense', async () => {
    const add = page.locator('[data-pip-guide="group-add-expense"]:visible').last();
    await add.waitFor({ state: 'visible', timeout: TIMEOUT }); await add.click();
  }, log, directory);
  await timelineSubstep(page, prefix + ':wait-expense-card', async () => { card = await waitCard(page, index, prefix + ':expense-card', log, directory);
    const controlId = await card.locator('.group-bills-expense-card__summary').getAttribute('aria-controls');
    const id = controlId?.match(/^group-expense-content-(.+)$/)?.[1];
    gate(validId(id) && !runtime.legIds.includes(id), 'Runtime expense identity binding failed');
    runtime.legIds[index] = id; }, log, directory);
  await timelineSubstep(page, prefix + ':expand-expense', async () => {
    if (await card.getAttribute('data-expanded') !== 'true') await card.locator('.group-bills-expense-card__summary').click();
    await card.locator('.group-bills-expense-card__details').waitFor({ state: 'visible', timeout: TIMEOUT });
  }, log, directory);
  await timelineSubstep(page, prefix + ':edit-expense-title', async () => {
    const input = card.locator('input[placeholder*="Tên chặng"], input[placeholder*="Expense title"], input[placeholder*="Название"], input[placeholder*="支出名称"]');
    await input.waitFor({ state: 'visible', timeout: TIMEOUT }); await input.fill(title); gate(await input.inputValue() === title, prefix + ' title fill mismatch');
  }, log, directory);
  await timelineSubstep(page, prefix + ':select-payer', async () => {
    const payer = card.locator('select').first(); await payer.waitFor({ state: 'visible', timeout: TIMEOUT }); const options = await payer.locator('option').evaluateAll(elements => elements.map(option => ({ id: option.value, name: option.textContent.trim() })));
    const bound = bindTimelineMembers(options, a.id, a.name, b.name);
    gate(!b.id || b.id === bound.guestId, 'Guest identity changed between expenses');
    b.id = bound.guestId;
    const payerId = leg.payer === 'a' ? a.id : b.id;
    await payer.selectOption(payerId);
    gate(await payer.inputValue() === payerId, prefix + ' payer mismatch');
  }, log, directory);
  await timelineSubstep(page, prefix + ':verify-participants', async () => {
    const count = card.locator('text=/Đã chọn:|Selected:|Выбрано:|已选/'); await count.waitFor({ state: 'visible', timeout: TIMEOUT }); gate(/2\s*\/\s*2/.test(await count.innerText()), prefix + ' participant mismatch');
  }, log, directory);
  await timelineSubstep(page, prefix + ':open-item-form', async () => { const button = card.locator('.group-bills-expense-card__add-item'); await button.waitFor({ state: 'visible', timeout: TIMEOUT }); await button.click(); await card.locator('form').last().waitFor({ state: 'visible', timeout: TIMEOUT }); }, log, directory);
  await timelineSubstep(page, prefix + ':fill-item', async () => { const form = card.locator('form').last(); await form.locator('input').nth(0).fill(item.name); await form.locator('input[type=number]').nth(0).fill(String(item.price)); await form.locator('input[type=number]').nth(1).fill(String(item.quantity)); }, log, directory);
  await timelineSubstep(page, prefix + ':submit-item', async () => { await card.locator('form').last().getByRole('button', { name: /Thêm|Add|Xác nhận|Confirm/ }).click(); }, log, directory);
  await timelineSubstep(page, prefix + ':verify-item', async () => { await card.locator('.timeline-item').filter({ hasText: item.name }).waitFor({ state: 'visible', timeout: TIMEOUT }); }, log, directory);
  await timelineSubstep(page, prefix + ':verify-allocation', async () => { const row = card.locator('.timeline-item').filter({ hasText: item.name }).first(); await verifyAllocation(page, row, a, b, leg, true); }, log, directory);
  await timelineSubstep(page, prefix + ':edit-tax-service-fee', async () => { const taxTip = card.getByText(/Thuế\/Tip chặng|Add tax & tip|Добавить налог|添加税费/i); await taxTip.click(); const ratesInputs = card.locator('input[type=number]'); await ratesInputs.nth(0).fill(String(rates.tax)); await ratesInputs.nth(1).fill(String(rates.tip)); gate(await ratesInputs.nth(0).inputValue() === String(rates.tax) && await ratesInputs.nth(1).inputValue() === String(rates.tip), prefix + ' rates mismatch'); }, log, directory);
  await timelineSubstep(page, prefix + ':verify-expense-total', async () => { const total = card.locator('.group-bills-expense-card__total'); await total.waitFor({ state: 'visible', timeout: TIMEOUT }); gate(vndAmount(await total.innerText()) === leg.total, prefix + ' expense total mismatch'); }, log, directory);
}
async function assertTimelineLedger(page, a, b, log, directory) {
  // Authenticated TIMELINE renders SecureDebtSettlementPanel, not guest cards.
  const settlement = await waitVisible(page, '.workspace-columns:visible .workspace-summary', 'timeline-secure-ledger', log, directory);
  const transfers = settlement.locator('section > div.space-y-3 > article');
  const amount = transfers.locator(':scope > div:nth-child(2) > strong');
  await amount.filter({ hasText: /17[.,\s\u00a0\u202f]?500/ }).waitFor({ state: 'visible', timeout: TIMEOUT });
  gate(await transfers.count() === 1, 'Timeline secure ledger transfer count mismatch');
  gate((await transfers.locator(':scope > div:first-child > div > p').innerText()).trim() === b.name &&
    (await transfers.locator(':scope > div:first-child > div > span').innerText()).trim() === a.name &&
    vndAmount(await amount.innerText()) === 17500, 'Timeline secure ledger direction/amount mismatch');
  gate(await settlement.getByRole('alert').count() === 0, 'Timeline secure ledger UI error');
}
async function assertReopenedTimeline(page, a, b, runtime) {
  const cards = page.locator('.timeline-expense-list:visible .group-bills-expense-card');
  gate(await cards.count() === 2, 'Reopened timeline leg count mismatch');
  for (let index = 0; index < LEGS.length; index += 1) {
    const leg = LEGS[index];
    const card = cards.nth(index);
    const summary = card.locator('.group-bills-expense-card__summary');
    gate(await summary.getAttribute('aria-controls') === 'group-expense-content-' + runtime.legIds[index], 'Reopened expense identity mismatch');
    if (await card.getAttribute('data-expanded') !== 'true') await summary.click();
    await card.locator('.group-bills-expense-card__details').waitFor({ state: 'visible' });
    gate((await card.locator('.group-bills-expense-card__title').innerText()).trim() === leg.title, 'Reopened expense title mismatch');
    gate(await card.locator('select').first().inputValue() === (leg.payer === 'a' ? a.id : b.id), 'Reopened payer mismatch');
    const items = card.locator('.timeline-item');
    gate(await items.count() === 1, 'Reopened item count mismatch');
    gate((await items.locator('.timeline-item-name').innerText()).trim() === leg.name, 'Reopened item name mismatch');
    gate(vndAmount(await items.locator('.timeline-item-total').innerText()) === leg.price * leg.quantity, 'Reopened item total mismatch');
    await verifyAllocation(page, items, a, b, leg, false);
    const rates = card.locator('input[type=number]:visible');
    if (await rates.count() === 0) await card.getByText(/Thuế\/Tip chặng|Add tax & tip|Добавить налог|添加税费/i).click();
    gate(await rates.count() === 2 && Number(await rates.nth(0).inputValue()) === leg.tax &&
      Number(await rates.nth(1).inputValue()) === leg.tip, 'Reopened VAT/service fee mismatch');
    gate(vndAmount(await card.locator('.group-bills-expense-card__total').innerText()) === leg.total, 'Reopened expense total mismatch');
  }
  gate(vndAmount(await page.locator('.group-bills-overview__amount:visible').innerText()) === 155000, 'Reopened timeline total mismatch');
}
async function assertHistoryEntry(page, title) {
  const history = page.locator('.fs-history__entry-open').filter({ has: page.getByText(title, { exact: true }) });
  await history.waitFor({ state: 'visible', timeout: TIMEOUT });
  gate(vndAmount(await history.locator('.fs-history__entry-value strong').innerText()) === 155000, 'Timeline History total mismatch');
  return history;
}
async function createTimeline(page, title, a, b, runtime, log, directory) {
  const step = (label, action) => uiStep(log, 'timeline:create:' + label, action);
  await step('open', async () => {
    await page.locator('.neo-home-v2-action:not(.neo-home-v2-action--primary):visible').click();
    await waitVisible(page, '.workspace-main', 'workspace-main', log, directory);
    await skipGuide(page);
    const mode = await waitVisible(page, '.single-bill-mode', 'single-bill-mode', log, directory);
    const timelineButton = mode.getByRole('button').nth(1);
    if (await timelineButton.getAttribute('aria-pressed') !== 'true') await timelineButton.click();
    await waitVisible(page, '.group-bills-overview', 'group-bills-overview', log, directory);
    await waitVisible(page, '.timeline-expense-list', 'timeline-expense-list', log, directory);
    gate(await timelineButton.getAttribute('aria-pressed') === 'true', 'Timeline mode was not selected');
  });
  await step('title', async () => {
    const edit = await waitVisible(page, '.group-bills-overview__edit', 'group-bills-overview__edit', log, directory);
    await edit.click();
    const input = await waitVisible(page, '.group-bills-overview__title-input', 'group-bills-overview__title-input', log, directory);
    await input.fill(title);
    gate(await input.inputValue() === title, 'Timeline title fill did not apply');
    await input.press('Enter');
    await page.locator('.group-bills-overview__title-input').waitFor({ state: 'hidden', timeout: TIMEOUT });
    gate((await page.locator('.group-bills-overview h2').textContent()).trim() === title, 'Timeline title did not update');
  });
  await step('members', async () => { const manage = page.locator('.group-bills-members-card__manage:visible'); await manage.click(); const manager = page.locator('.member-manager-desktop:visible'); await manager.waitFor(); const input = manager.locator('#member-add-input'); await input.fill(b.name); await manager.locator('.member-mobile-add-form button[type=submit]').click(); await manager.getByText(b.name, { exact: true }).waitFor(); await page.getByRole('dialog').getByRole('button', { name: /Đóng|Close/ }).click(); });
  await editTimelineLeg(page, 0, a, b, runtime, log, directory);
  await editTimelineLeg(page, 1, a, b, runtime, log, directory);
  const total = page.locator('.group-bills-overview__amount:visible');
  await total.waitFor({ state: 'visible' });
  gate(vndAmount(await total.innerText()) === 155000, 'Timeline grand total mismatch');
}
async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--run') throw new Error('Use --run');
  const { loadEnv } = await import('vite');
  const env = loadEnv('financial-staging', process.cwd(), 'VITE_');
  assertBrowserStaging(env);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-p122-timeline-ui-'));
  console.log('P12.2-02 logs: ' + dir);
  const log = logger(dir);
  const key = process.env.FAIRSHARE_P122_ADMIN_KEY;
  gate(key && (key.startsWith('sb_secret_') || key.startsWith('eyJ')), 'Staging Secret API Key required');
  if (key.startsWith('eyJ')) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    gate(claims.role === 'service_role' && claims.ref === 'cjdxcsmhswjywlxgzcwv', 'Staging legacy admin key guard failed');
  }
  const { createClient } = await import('@supabase/supabase-js');
  const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const admin = createClient(ORIGIN, key, opts);
  const client = createClient(ORIGIN, env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY, opts);
  const invocation = randomUUID();
  const account = { invocation, email: 'p122-timeline-' + invocation + '@example.test', password: randomUUID() + 'aA1!', id: null };
  const a = { id: null, name: 'P122 Timeline A ' + invocation.slice(0, 8) };
  const b = { id: null, name: 'P122 Timeline B ' + invocation.slice(0, 8) };
  const runtime = { legIds: [] };
  const title = 'P122 TIMELINE ' + invocation;
  let empty = false;
  let success = false;
  let cleanup = false;
  try {
    log('account', 'START', { invocation, email: account.email });
    const created = await admin.auth.admin.createUser({ email: account.email, password: account.password, email_confirm: true, user_metadata: { display_name: a.name, p122_invocation: invocation } });
    account.id = created.data?.user?.id;
    if (account.id) log('account', 'CREATED', { invocation, userId: account.id });
    gate(!created.error && account.id && created.data.user.email === account.email, 'Synthetic Auth creation failed');
    a.id = account.id;
    empty = (await listOwned(admin, account.id)).length === 0;
    gate(empty, 'Synthetic account not empty; refusing mutation');
    const sign = await client.auth.signInWithPassword({ email: account.email, password: account.password });
    gate(!sign.error && sign.data.user?.id === account.id, 'Owner API session failed');
    const expected = expectedFinancials();
    gate(expected.total === 155000 && expected.aPaid - expected.aOwed === 17500 &&
      expected.bOwed - expected.bPaid === 17500, 'Independent financial calculation mismatch');
    await withStagingPreview(dir, async (browser, origin) => {
      const createClean = await openContext(browser, origin, account, dir, 'timeline-create', async (page, stepLog) => {
        await createTimeline(page, title, a, b, runtime, stepLog, dir);
        log('runtime-identities', 'PASS', { ownerId: a.id, guestId: b.id, expenseIds: runtime.legIds });
        await uiStep(stepLog, 'timeline:create:cloud-save', async () => {
          await waitForCloud(client, account.id, title, a, b, runtime);
          log('cloud-readback', 'PASS', { billId: runtime.billId, expected });
        });
        await uiStep(stepLog, 'timeline:create:secure-ledger', () => assertTimelineLedger(page, a, b, stepLog, dir));
        await uiStep(stepLog, 'timeline:create:archive-history', async () => {
          await page.locator('.group-bills-overview__new:visible').click();
          await navigateScreen(page, 'history', 'desktop');
          await assertHistoryEntry(page, title);
        });
      }, log);
      await waitForCloud(client, account.id, title, a, b, runtime);
      const reopenClean = await openContext(browser, origin, account, dir, 'timeline-reopen', async (page, stepLog) => {
        await uiStep(stepLog, 'timeline:reopen:history', async () => {
          await navigateScreen(page, 'history', 'desktop');
          const history = await assertHistoryEntry(page, title);
          await history.click();
          await waitVisible(page, '.group-bills-overview', 'reopen-group-bills-overview', stepLog, dir);
          await waitVisible(page, '.timeline-expense-list', 'reopen-timeline-expense-list', stepLog, dir);
        });
        await uiStep(stepLog, 'timeline:reopen:assert-bill', () => assertReopenedTimeline(page, a, b, runtime));
        await uiStep(stepLog, 'timeline:reopen:secure-ledger', () => assertTimelineLedger(page, a, b, stepLog, dir));
      }, log);
      const id = await waitForCloud(client, account.id, title, a, b, runtime);
      log('journey-readback', 'PASS', { billId: id, expected, createClean, reopenClean });
      gate(createClean && reopenClean, 'Timeline browser diagnostics failed');
      success = true;
    });
  } catch (error) { log('journey', 'FAIL', { reason: safeError(error) }); }
  finally {
    if (account.id && empty) cleanup = await cleanupFixture(admin, client, account, log);
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
  log('P12.2-02', success && cleanup ? 'PASS' : 'INCOMPLETE', { journey: success, cleanup });
  if (!success || !cleanup) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(error => { console.error('P12.2-02 BLOCKED: ' + safeError(error)); process.exitCode = 1; });
