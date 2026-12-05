import {
  CALCULATION_VERSION_V2,
  calculateFinancialV2,
  type DecimalInputV2,
  type ExpenseV2,
  type FinancialInputV2,
  type FinancialResultV2,
  type ItemV2,
  type TaxBaseV2,
  type ValidationIssueV2,
} from './financialEngineV2';

/**
 * Preparation-only boundary. No persistence, feature flags or payment authority.
 * Unversioned bills remain on the existing V1 paths; never upgrade them here.
 * Keep V2 amounts in bigint minor units until a checked consumer boundary exists.
 */
export type FinancialResolution =
  | { kind: 'legacy' }
  | { kind: 'invalid'; issues: ValidationIssueV2[] }
  | { kind: 'v2'; result: FinancialResultV2 };

type Document = Record<string, unknown>;

class ProjectionError extends Error {
  readonly issue: ValidationIssueV2;

  constructor(issue: ValidationIssueV2) {
    super(issue.message);
    this.issue = issue;
  }
}

function reject(code: string, path: string, message: string): never {
  throw new ProjectionError({ code, path, message });
}

function record(value: unknown, path: string): Document {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    reject('INVALID_SHAPE', path, 'Expected an object.');
  }
  return value as Document;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) reject('INVALID_SHAPE', path, 'Expected an array.');
  return value;
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string') reject('INVALID_SHAPE', path, 'Expected a string.');
  return value;
}

function decimal(value: unknown, path: string): DecimalInputV2 {
  if (typeof value !== 'string' && typeof value !== 'number') {
    reject('INVALID_DECIMAL', path, 'Expected an explicit decimal string or number.');
  }
  // The engine validates the decimal grammar, precision and nonnegativity.
  return value;
}

function taxBase(value: unknown, path: string): TaxBaseV2 {
  if (value !== 'SUBTOTAL' && value !== 'SUBTOTAL_PLUS_SERVICE') {
    reject('INVALID_TAX_BASE', path, 'An explicit supported VAT policy is required.');
  }
  return value;
}

function ids(value: unknown, path: string): string[] {
  return array(value, path).map((id, i) => text(id, `${path}[${i}]`));
}

function memberIds(bill: Document): string[] {
  const catalog = (value: unknown, path: string) => array(value, path).map((entry, i) => {
    const member = record(entry, `${path}[${i}]`);
    return text(member.id, `${path}[${i}].id`);
  });
  const root = catalog(bill.members, 'members');
  const timeline = bill.timelineMembers === undefined
    ? [] : catalog(bill.timelineMembers, 'timelineMembers');
  const rootSet = new Set(root);
  const seenTimeline = new Set<string>();
  const result = [...root];
  for (const id of timeline) {
    // One stable member can occur in both catalogs. Do not hide duplicates
    // within either catalog, synthesize orphans, or infer account identities.
    if (!rootSet.has(id) || seenTimeline.has(id)) result.push(id);
    seenTimeline.add(id);
  }
  return result;
}

function items(value: unknown, path: string): ItemV2[] {
  return array(value, path).map((entry, i) => {
    const at = `${path}[${i}]`;
    const item = record(entry, at);
    return {
      id: text(item.id, `${at}.id`),
      price: decimal(item.price, `${at}.price`),
      quantity: decimal(item.quantity, `${at}.quantity`),
      assignedMemberIds: ids(item.assignedMemberIds, `${at}.assignedMemberIds`),
    };
  });
}

function timelineExpense(value: unknown, index: number): ExpenseV2 {
  const at = `expenses[${index}]`;
  const expense = record(value, at);
  return {
    id: text(expense.id, `${at}.id`),
    payerId: text(expense.payerId, `${at}.payerId`),
    participantIds: ids(expense.participantIds, `${at}.participantIds`),
    items: items(expense.items, `${at}.items`),
    servicePercent: decimal(expense.tipPercent, `${at}.tipPercent`),
    taxPercent: decimal(expense.taxPercent, `${at}.taxPercent`),
    ...(expense.taxBase === undefined ? {} : { taxBase: taxBase(expense.taxBase, `${at}.taxBase`) }),
  };
}

export type FinancialProjection =
  | Extract<FinancialResolution, { kind: 'legacy' | 'invalid' }>
  | { kind: 'v2'; input: FinancialInputV2 };

/** Shared projection for calculation and exact payment snapshot comparison. */
export function projectFinancialBill(value: unknown): FinancialProjection {
  let input: FinancialInputV2;
  try {
    const bill = record(value, 'bill');
    if (bill.calculationVersion === undefined) return { kind: 'legacy' };
    if (bill.calculationVersion !== CALCULATION_VERSION_V2) {
      reject('UNSUPPORTED_VERSION', 'calculationVersion', 'Unsupported financial calculation version.');
    }
    const mode = bill.mode;
    if (mode !== 'SINGLE' && mode !== 'TIMELINE') {
      reject('MODE_REQUIRED', 'mode', 'An explicit bill mode is required.');
    }
    const currency = bill.currency;
    if (currency !== 'VND' && currency !== 'RUB') {
      reject('INVALID_CURRENCY', 'currency', 'Only VND and RUB are supported.');
    }
    const splitMode = bill.splitMode;
    if (splitMode !== 'ITEMIZED' && splitMode !== 'EQUAL') {
      reject('UNSUPPORTED_SPLIT_MODE', 'splitMode', 'Unknown split mode.');
    }
    const base = taxBase(bill.taxBase, 'taxBase');
    // Never infer TIMELINE from inactive expenses or reuse root items as a fallback.
    const single: ExpenseV2 = mode === 'SINGLE' ? {
      id: 'single', payerId: text(bill.paidByMemberId, 'paidByMemberId'),
      items: items(bill.items, 'items'),
      servicePercent: decimal(bill.tipPercent, 'tipPercent'),
      taxPercent: decimal(bill.taxPercent, 'taxPercent'),
    } : { id: 'single', payerId: '', items: [], servicePercent: 0, taxPercent: 0 };
    input = {
      calculationVersion: CALCULATION_VERSION_V2,
      mode, currency, splitMode, taxBase: base, memberIds: memberIds(bill), single,
      expenses: mode === 'TIMELINE' ? array(bill.expenses, 'expenses').map(timelineExpense) : [],
    };
  } catch (error) {
    if (error instanceof ProjectionError) return { kind: 'invalid', issues: [error.issue] };
    throw error;
  }
  return { kind: 'v2', input };
}

/** Resolve only the declared mode/version. Malformed V2 data must never fall back to V1. */
export function resolveFinancialBill(value: unknown): FinancialResolution {
  const projected = projectFinancialBill(value);
  if (projected.kind !== 'v2') return projected;
  // Do not swallow engine defects or convert an incomplete ledger into an empty one.
  return { kind: 'v2', result: calculateFinancialV2(projected.input) };
}
