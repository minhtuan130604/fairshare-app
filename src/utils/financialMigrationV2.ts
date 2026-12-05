import type { BillSession, MemberBreakdown } from '../types/bill';
import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { projectFinancialBill } from './financialAdapter';
import { CALCULATION_VERSION_V2, calculateFinancialV2, type FinancialInputV2, type FinancialResultV2, type TaxBaseV2 } from './financialEngineV2';
import { assertStrictFinancialTransport, prepareFinancialTransport } from './financialTransport';
import { PAYMENT_MAJOR_LIMIT, serializeFinancialResult } from './financialMoney';

type Document = Record<string, unknown>;

/** Facts must come from the same reviewed snapshot, never from defaults or UI claims.
 * This is a local preview contract, NOT database authorization or a migration token. */
export interface MigrationReviewV2 {
  taxBase: TaxBaseV2;
  hasConfirmations: boolean;
  hasSettledTransfers: boolean;
  hasPaymentReports: boolean;
  hasSharedAccess: boolean;
  hasPublicLinks: boolean;
}

export type MigrationPreviewV2 =
  | { kind: 'keep-legacy'; code: string; path: string }
  | { kind: 'parity'; candidate: Document; financial: ReturnType<typeof serializeFinancialResult> };

class Rejection extends Error {
  readonly code: string;
  readonly path: string;

  constructor(code: string, path: string) {
    super(code);
    this.code = code;
    this.path = path;
  }
}
function requireCondition(condition: unknown, code: string, path: string): asserts condition {
  if (!condition) throw new Rejection(code, path);
}
function object(value: unknown, path: string): Document {
  requireCondition(value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype, 'INVALID_SHAPE', path);
  return value as Document;
}
function list(value: unknown, path: string): unknown[] {
  requireCondition(Array.isArray(value), 'INVALID_SHAPE', path);
  return value;
}
function id(value: unknown, path: string): string {
  requireCondition(typeof value === 'string' && value.trim().length > 0 &&
    ![...value].some(char => char.length === 1 && /[\uD800-\uDFFF]/.test(char)) &&
    new TextEncoder().encode(value).length <= 112, 'INVALID_ID', path);
  return value;
}
function uniqueIds(values: unknown[], path: string): string[] {
  const ids = values.map((value, index) => id(value, `${path}[${index}]`));
  requireCondition(new Set(ids).size === ids.length, 'DUPLICATE_ID', path);
  return ids;
}
function noHistory(bill: Document, review: MigrationReviewV2): void {
  for (const key of ['hasConfirmations', 'hasSettledTransfers', 'hasPaymentReports', 'hasSharedAccess', 'hasPublicLinks'] as const) {
    requireCondition(review?.[key] === false, 'HISTORY_OR_UNKNOWN', key);
  }
  if (bill.transfer_confirmations !== undefined) {
    requireCondition(Object.keys(object(bill.transfer_confirmations, 'transfer_confirmations')).length === 0,
      'HISTORY_OR_UNKNOWN', 'transfer_confirmations');
  }
  if (bill.settled_transfers !== undefined) {
    requireCondition(list(bill.settled_transfers, 'settled_transfers').length === 0, 'HISTORY_OR_UNKNOWN', 'settled_transfers');
  }
  requireCondition((bill.isSharedBill === undefined || bill.isSharedBill === false) &&
    bill.shareId === undefined && bill.sharedBy === undefined, 'HISTORY_OR_UNKNOWN', 'sharing');
}

/** Exact rational representation of a legacy number's canonical decimal spelling.
 * Legacy numeric strings are intentionally rejected: V1 consumers coerce them differently. */
function decimal(value: unknown, path: string): [bigint, bigint] {
  requireCondition(typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER && !Object.is(value, -0), 'INVALID_LEGACY_NUMBER', path);
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  requireCondition(match, 'INVALID_LEGACY_NUMBER', path);
  const exp = Number(match[3] ?? 0) - (match[2]?.length ?? 0);
  requireCondition(Math.abs(exp) <= 100, 'INVALID_LEGACY_NUMBER', path);
  const digits = BigInt(match[1] + (match[2] ?? ''));
  return exp >= 0 ? [digits * 10n ** BigInt(exp), 1n] : [digits, 10n ** BigInt(-exp)];
}
function exact(numerator: bigint, denominator: bigint, path: string): bigint {
  requireCondition(denominator > 0n && numerator % denominator === 0n, 'FRACTIONAL_MINOR_UNIT', path);
  return numerator / denominator;
}
function compareMoney(actual: number, expected: bigint, scale: number, path: string): void {
  requireCondition(expected >= -PAYMENT_MAJOR_LIMIT * BigInt(scale) && expected <= PAYMENT_MAJOR_LIMIT * BigInt(scale), 'PAYMENT_RANGE', path);
  const target = Number(expected) / scale;
  // Only binary arithmetic noise is allowed. Exact rational checks happen before this comparison;
  // never round a V1 liability to the nearest minor unit to manufacture parity.
  const tolerance = Math.min(1e-6 / scale, Number.EPSILON * 8 * Math.max(1, Math.abs(target), Math.abs(actual)));
  requireCondition(Number.isFinite(actual) && Math.abs(actual - target) <= tolerance, 'MONETARY_MISMATCH', path);
}

/** Reject any V1 line/share/rate allocation that would require real minor-unit rounding,
 * even where several fractional errors cancel in the aggregate. */
function checkExactExpense(expense: Document, scale: bigint, path: string, taxBase: TaxBaseV2): void {
  const items = list(expense.items, `${path}.items`);
  let subtotal = 0n;
  const shares = new Map<string, bigint>();
  uniqueIds(items.map((entry, index) => object(entry, `${path}.items[${index}]`).id), `${path}.items`);
  items.forEach((entry, index) => {
    const at = `${path}.items[${index}]`;
    const item = object(entry, at);
    const [p, pd] = decimal(item.price, `${at}.price`);
    const [q, qd] = decimal(item.quantity, `${at}.quantity`);
    const line = exact(p * q * scale, pd * qd, `${at}.line`);
    const assigned = uniqueIds(list(item.assignedMemberIds, `${at}.assignedMemberIds`), `${at}.assignedMemberIds`);
    requireCondition(assigned.length > 0, 'UNASSIGNED_ITEM', at);
    const share = exact(line, BigInt(assigned.length), `${at}.share`);
    subtotal += line;
    for (const memberId of assigned) shares.set(memberId, (shares.get(memberId) ?? 0n) + share);
  });
  const [service, sd] = decimal(expense.tipPercent, `${path}.tipPercent`);
  const [tax, td] = decimal(expense.taxPercent, `${path}.taxPercent`);
  const fee = exact(subtotal * service, sd * 100n, `${path}.service`);
  const vat = exact(subtotal * tax, td * 100n, `${path}.tax`);
  // The actual V1 utility always taxes subtotal. A compounded policy that changes
  // the raw amount is not parity, even if V2 rounding would hide the difference.
  requireCondition(taxBase === 'SUBTOTAL' || fee * tax === 0n, 'MONETARY_MISMATCH', `${path}.tax`);
  if (subtotal > 0n) for (const share of shares.values()) {
    exact(fee * share, subtotal, `${path}.member.service`);
    exact(vat * share, subtotal, `${path}.member.tax`);
  }
}

/** V1's strict 0.01 loop can fail to advance at exactly its tolerance.
 * Bound an identical control-flow check BEFORE calling the existing V1 calculator.
 * No settlement approximation, no changes to legacy engine. */
function checkLegacySettlementTerminates(rows: MemberBreakdown[]): void {
  const tolerance = 0.01;
  const balances = rows.map(row => ({ balance: row.netBalance }));
  const creditors = balances.filter(row => row.balance > tolerance).sort((a, b) => b.balance - a.balance);
  const debtors = balances.filter(row => row.balance < -tolerance).sort((a, b) => a.balance - b.balance);
  let i = 0, j = 0;
  while (i < creditors.length && j < debtors.length) {
    const creditor = creditors[i], debtor = debtors[j];
    const amount = Math.min(creditor.balance, Math.abs(debtor.balance));
    if (amount > tolerance) { creditor.balance -= amount; debtor.balance += amount; }
    const previous = i + j;
    if (Math.abs(creditor.balance) < tolerance) i++;
    if (Math.abs(debtor.balance) < tolerance) j++;
    requireCondition(i + j > previous, 'LEGACY_SETTLEMENT_STALL', 'settlements');
  }
}

function compareLedger(legacy: BillSession, v2: FinancialResultV2, path: string, transfers: boolean): void {
  requireCondition(v2.status === 'complete' && v2.totals && v2.memberBreakdowns && v2.settlements,
    'V2_INCOMPLETE', path);
  const scale = v2.minorUnitScale;
  const totals = calculateBillTotals(legacy);
  compareMoney(totals.subtotal, v2.totals.subtotal, scale, `${path}.subtotal`);
  compareMoney(totals.tip, v2.totals.service, scale, `${path}.service`);
  compareMoney(totals.tax, v2.totals.tax, scale, `${path}.tax`);
  compareMoney(totals.total, v2.totals.total, scale, `${path}.total`);
  requireCondition(totals.itemCount === v2.totals.itemCount, 'COUNT_MISMATCH', `${path}.itemCount`);
  const rows = calculateMemberBreakdowns(legacy);
  const byId = new Map(rows.map(row => [row.memberId, row]));
  requireCondition(rows.length === byId.size && byId.size === v2.memberBreakdowns.length, 'MEMBER_MISMATCH', path);
  for (const [index, member] of v2.memberBreakdowns.entries()) {
    const old = byId.get(member.memberId);
    const at = `${path}.members[${index}]`;
    requireCondition(old, 'MEMBER_MISMATCH', at);
    compareMoney(old.subtotal, member.subtotal, scale, `${at}.subtotal`);
    compareMoney(old.tipAmount, member.service, scale, `${at}.service`);
    compareMoney(old.taxAmount, member.tax, scale, `${at}.tax`);
    compareMoney(old.totalOwed, member.owed, scale, `${at}.owed`);
    compareMoney(old.totalPaidUpfront, member.paid, scale, `${at}.paid`);
    compareMoney(old.netBalance, member.netBalance, scale, `${at}.net`);
  }
  if (!transfers) return;
  checkLegacySettlementTerminates(rows);
  const oldTransfers = calculateSettlements(rows);
  const key = (row: { fromMemberId: string; toMemberId: string }) => JSON.stringify([row.fromMemberId, row.toMemberId]);
  const byPair = new Map(oldTransfers.map(row => [key(row), row.amount]));
  requireCondition(oldTransfers.length === byPair.size && byPair.size === v2.settlements.length, 'TRANSFER_MISMATCH', `${path}.settlements`);
  for (const [index, transfer] of v2.settlements.entries()) {
    const old = byPair.get(key(transfer));
    requireCondition(old !== undefined, 'TRANSFER_MISMATCH', `${path}.settlements[${index}]`);
    compareMoney(old, transfer.amount, scale, `${path}.settlements[${index}].amount`);
  }
}

/** Local dry run only. Input must be a plain, parsed JSON bill and reviewed external facts.
 * A parity result is not permission to save, an acknowledgement, or proof of historical UI parity.
 * No writes, no automatic policy/mode/currency inference, no confirmation reuse. */
export function previewLegacyFinancialMigration(value: unknown, review: MigrationReviewV2): MigrationPreviewV2 {
  try {
    const bill = object(structuredClone(value), 'bill');
    requireCondition(!Object.prototype.hasOwnProperty.call(bill, 'calculationVersion'), 'NOT_UNVERSIONED', 'calculationVersion');
    requireCondition(bill.mode === 'SINGLE' || bill.mode === 'TIMELINE', 'MODE_REQUIRED', 'mode');
    requireCondition(bill.currency === 'VND' || bill.currency === 'RUB', 'INVALID_CURRENCY', 'currency');
    requireCondition(bill.splitMode === 'ITEMIZED', 'UNSUPPORTED_SPLIT_MODE', 'splitMode');
    requireCondition(review?.taxBase === 'SUBTOTAL' || review?.taxBase === 'SUBTOTAL_PLUS_SERVICE', 'TAX_POLICY_REQUIRED', 'taxBase');
    requireCondition(bill.taxBase === undefined || bill.taxBase === review.taxBase, 'TAX_POLICY_CONFLICT', 'taxBase');
    noHistory(bill, review);
    id(bill.id, 'id');
    const catalog = (value: unknown, path: string) => {
      const entries = list(value, path).map((entry, index) => object(entry, `${path}[${index}]`));
      uniqueIds(entries.map(entry => entry.id), path);
      return entries;
    };
    const root = catalog(bill.members, 'members');
    const timeline = bill.timelineMembers === undefined ? [] : catalog(bill.timelineMembers, 'timelineMembers');
    const byId = new Map(root.map(member => [member.id, member]));
    for (const member of timeline) {
      const previous = byId.get(member.id);
      requireCondition(!previous || previous.userId === member.userId, 'IDENTITY_CONFLICT', 'timelineMembers');
    }
    const accounts = new Map<string, unknown>();
    for (const member of [...root, ...timeline]) {
      if (member.userId === undefined) continue;
      requireCondition(typeof member.userId === 'string' && member.userId.trim().length > 0, 'INVALID_ACCOUNT_ID', 'members.userId');
      requireCondition(!accounts.has(member.userId) || accounts.get(member.userId) === member.id, 'IDENTITY_CONFLICT', 'members.userId');
      accounts.set(member.userId, member.id);
    }
    const scale = bill.currency === 'RUB' ? 100n : 1n;
    const expenses = bill.mode === 'SINGLE' ? [bill] : list(bill.expenses, 'expenses').map((entry, index) => object(entry, `expenses[${index}]`));
    requireCondition(expenses.length > 0, 'EMPTY_TIMELINE', 'expenses');
    if (bill.mode === 'TIMELINE') uniqueIds(expenses.map(expense => expense.id), 'expenses');
    expenses.forEach((expense, index) => {
      const at = bill.mode === 'SINGLE' ? 'single' : `expenses[${index}]`;
      if (bill.mode === 'TIMELINE') {
        id(expense.payerId, `${at}.payerId`);
        uniqueIds(list(expense.participantIds, `${at}.participantIds`), `${at}.participantIds`);
        // Do not infer a separate historical tax policy from an override.
        requireCondition(expense.taxBase === undefined || expense.taxBase === review.taxBase, 'TAX_POLICY_CONFLICT', `${at}.taxBase`);
      } else id(bill.paidByMemberId, 'paidByMemberId');
      checkExactExpense(expense, scale, at, review.taxBase);
    });
    const candidate = prepareFinancialTransport({ ...bill, calculationVersion: CALCULATION_VERSION_V2, taxBase: review.taxBase });
    assertStrictFinancialTransport(candidate);
    const projected = projectFinancialBill(candidate);
    requireCondition(projected.kind === 'v2', 'V2_PROJECTION_REJECTED', 'bill');
    const result = calculateFinancialV2(projected.input);
    const legacy = bill as unknown as BillSession;
    // Compare each expense separately, in addition to the complete ledger, so differences cannot cancel.
    if (bill.mode === 'TIMELINE') for (const [index, expense] of projected.input.expenses.entries()) {
      const one: FinancialInputV2 = { ...projected.input, expenses: [expense] };
      compareLedger({ ...legacy, expenses: [legacy.expenses![index]] }, calculateFinancialV2(one), `expenses[${index}]`, false);
    }
    compareLedger(legacy, result, 'bill', true);
    return { kind: 'parity', candidate, financial: serializeFinancialResult(result) };
  } catch (error) {
    if (error instanceof Rejection) return { kind: 'keep-legacy', code: error.code, path: error.path };
    // Unexpected defects must surface to the test/runner rather than masquerade as an ordinary mismatch.
    throw error;
  }
}
