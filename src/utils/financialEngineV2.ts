/** Independent D3.2B1 contract. No persistence, UI or V1 imports. */
export const CALCULATION_VERSION_V2 = 'fairshare-financial-v2.0.0' as const;
export type TaxBaseV2 = 'SUBTOTAL' | 'SUBTOTAL_PLUS_SERVICE';
export type DecimalInputV2 = string | number;
export interface ItemV2 {
  id: string;
  price: DecimalInputV2;
  quantity: DecimalInputV2;
  assignedMemberIds: readonly string[];
}
export interface ExpenseV2 {
  id: string;
  items: readonly ItemV2[];
  payerId: string;
  participantIds?: readonly string[];
  servicePercent: DecimalInputV2;
  taxPercent: DecimalInputV2;
  taxBase?: TaxBaseV2;
}
export interface FinancialInputV2 {
  calculationVersion: typeof CALCULATION_VERSION_V2;
  currency: 'VND' | 'RUB';
  mode: 'SINGLE' | 'TIMELINE';
  splitMode: 'ITEMIZED' | 'EQUAL';
  memberIds: readonly string[];
  taxBase?: TaxBaseV2;
  single: ExpenseV2;
  expenses: readonly ExpenseV2[];
}
export interface ValidationIssueV2 { code: string; path: string; message: string }
export interface TotalsV2 {
  subtotal: bigint;
  service: bigint;
  tax: bigint;
  total: bigint;
  itemCount: number;
}
export interface MemberBreakdownV2 {
  memberId: string;
  subtotal: bigint;
  service: bigint;
  tax: bigint;
  owed: bigint;
  paid: bigint;
  netBalance: bigint;
}
export interface SettlementV2 { fromMemberId: string; toMemberId: string; amount: bigint }
export interface FinancialResultV2 {
  calculationVersion: typeof CALCULATION_VERSION_V2;
  currency: FinancialInputV2['currency'];
  minorUnitScale: 1 | 100;
  status: 'complete' | 'incomplete';
  taxPolicy: { defaultBase: TaxBaseV2; expenses: { expenseId: string; taxBase: TaxBaseV2 }[] };
  roundingPolicy: 'LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID';
  /** Null if any monetary input cannot be evaluated. All amounts are minor units. */
  totals: TotalsV2 | null;
  /** Atomic ledger: withheld on any validation issue; never present a partial debt as final. */
  memberBreakdowns: MemberBreakdownV2[] | null;
  settlements: SettlementV2[] | null;
  issues: ValidationIssueV2[];
}

interface Decimal { numerator: bigint; denominator: bigint }
// Explicit bounded decimal grammar, including canonical number exponent notation.
// Strings preserve intended decimal values; numbers use their canonical String(value).
function decimal(value: DecimalInputV2): Decimal | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  if (typeof value === 'number' && value > Number.MAX_SAFE_INTEGER) return null;
  const source = String(value);
  if (source.length > 128) return null;
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(source);
  if (!match) return null;
  const exponent = Number(match[3] ?? 0) - (match[2]?.length ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 100) return null;
  const numerator = BigInt(match[1] + (match[2] ?? ''));
  return exponent >= 0
    ? { numerator: numerator * 10n ** BigInt(exponent), denominator: 1n }
    : { numerator, denominator: 10n ** BigInt(-exponent) };
}
const roundHalfUp = (n: bigint, d: bigint) => (2n * n + d) / (2n * d);
const idOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const emptyTotals = (): TotalsV2 => ({ subtotal: 0n, service: 0n, tax: 0n, total: 0n, itemCount: 0 });
const emptyMember = (memberId: string): MemberBreakdownV2 =>
  ({ memberId, subtotal: 0n, service: 0n, tax: 0n, owed: 0n, paid: 0n, netBalance: 0n });

/** Hamilton allocation. Inputs are nonnegative integers with unique stable IDs. */
function allocate(amount: bigint, weights: { id: string; weight: bigint }[]): Map<string, bigint> {
  const denominator = weights.reduce((sum, row) => sum + row.weight, 0n);
  if (denominator === 0n) return new Map(weights.map(row => [row.id, 0n]));
  const rows = weights.map(row => ({ id: row.id, amount: amount * row.weight / denominator,
    remainder: amount * row.weight % denominator }));
  rows.sort((a, b) => a.remainder === b.remainder ? idOrder(a.id, b.id) : a.remainder > b.remainder ? -1 : 1);
  const remainder = amount - rows.reduce((sum, row) => sum + row.amount, 0n);
  for (let index = 0; BigInt(index) < remainder; index++) rows[index].amount++;
  return new Map(rows.map(row => [row.id, row.amount]));
}

/** Deterministic greedy netting; handles one minor unit, does not promise minimal transfer count. */
function settle(rows: MemberBreakdownV2[]): SettlementV2[] {
  const balances = rows.map(row => ({ id: row.memberId, balance: row.netBalance }));
  const creditors = balances.filter(row => row.balance > 0n);
  const debtors = balances.filter(row => row.balance < 0n);
  const transfers: SettlementV2[] = [];
  let c = 0;
  let d = 0;
  while (c < creditors.length && d < debtors.length) {
    const credit = creditors[c];
    const debt = debtors[d];
    const amount = credit.balance < -debt.balance ? credit.balance : -debt.balance;
    transfers.push({ fromMemberId: debt.id, toMemberId: credit.id, amount });
    credit.balance -= amount;
    debt.balance += amount;
    if (credit.balance === 0n) c++;
    if (debt.balance === 0n) d++;
  }
  return transfers;
}

/** New bills only. Legacy callers must use the explicit read-only comparison adapter. */
export function calculateFinancialV2(input: FinancialInputV2): FinancialResultV2 {
  const issues: ValidationIssueV2[] = [];
  const issue = (code: string, path: string, message: string) => issues.push({ code, path, message });
  const validId = (id: string) => typeof id === 'string' && id.trim().length > 0;
  const checkIds = (ids: readonly string[], path: string, known?: Set<string>) => {
    const seen = new Set<string>();
    ids.forEach((id, index) => {
      if (!validId(id)) issue('INVALID_ID', `${path}[${index}]`, 'ID must be a nonempty string.');
      else if (seen.has(id)) issue('DUPLICATE_ID', `${path}[${index}]`, `Duplicate ID: ${id}`);
      else if (known && !known.has(id)) issue('UNKNOWN_MEMBER', `${path}[${index}]`, `Member is not declared: ${id}`);
      seen.add(id);
    });
  };
  if (input.calculationVersion !== CALCULATION_VERSION_V2) issue('VERSION_REQUIRED', 'calculationVersion', 'Explicit supported calculation version required.');
  if (input.currency !== 'VND' && input.currency !== 'RUB') issue('INVALID_CURRENCY', 'currency', 'Only VND and RUB are supported.');
  if (input.mode !== 'SINGLE' && input.mode !== 'TIMELINE') issue('MODE_REQUIRED', 'mode', 'An explicit mode is required; no legacy inference.');
  if (input.splitMode !== 'ITEMIZED') issue('UNSUPPORTED_SPLIT_MODE', 'splitMode', 'EQUAL requires a separate specification; assignments are not rewritten.');
  const base = input.taxBase === undefined ? 'SUBTOTAL' : input.taxBase;
  const validBase = (value: string) => value === 'SUBTOTAL' || value === 'SUBTOTAL_PLUS_SERVICE';
  if (!validBase(base)) issue('INVALID_TAX_BASE', 'taxBase', 'Unknown VAT policy.');
  checkIds(input.memberIds, 'memberIds');
  const known = new Set(input.memberIds);
  const members = [...known].filter(validId).sort(idOrder).map(emptyMember);
  const scale = input.currency === 'RUB' ? 100 : 1;
  const expenses = input.mode === 'TIMELINE' ? input.expenses : input.mode === 'SINGLE' ? [input.single] : [];
  checkIds(expenses.map(expense => expense.id), 'expenses');
  const totals = emptyTotals();
  let monetaryValid = validBase(base) && (input.currency === 'VND' || input.currency === 'RUB') && (input.mode === 'SINGLE' || input.mode === 'TIMELINE');
  const taxPolicies: FinancialResultV2['taxPolicy']['expenses'] = [];
  expenses.forEach((expense, expenseIndex) => {
    const path = input.mode === 'SINGLE' ? 'single' : `expenses[${expenseIndex}]`;
    const taxBase = expense.taxBase === undefined ? base : expense.taxBase;
    taxPolicies.push({ expenseId: expense.id, taxBase });
    if (!validBase(taxBase)) {
      issue('INVALID_TAX_BASE', `${path}.taxBase`, 'Unknown VAT policy.');
      monetaryValid = false;
    }
    const readDecimal = (value: DecimalInputV2, field: string) => {
      const parsed = decimal(value);
      if (!parsed) {
        issue('INVALID_DECIMAL', field, 'Expected a finite nonnegative decimal (128 characters, exponent/scale up to 100); numbers above MAX_SAFE_INTEGER require strings.');
        monetaryValid = false;
      }
      return parsed;
    };
    const serviceRate = readDecimal(expense.servicePercent, `${path}.servicePercent`);
    const taxRate = readDecimal(expense.taxPercent, `${path}.taxPercent`);
    if (!validId(expense.payerId) || !known.has(expense.payerId)) issue('INVALID_PAYER', `${path}.payerId`, 'Exactly one declared payer is required.');
    if (expense.participantIds) checkIds(expense.participantIds, `${path}.participantIds`, known);
    checkIds(expense.items.map(item => item.id), `${path}.items`);
    const local = new Map(members.map(member => [member.memberId, emptyMember(member.memberId)]));
    let subtotal = 0n;
    for (const [index, item] of expense.items.entries()) {
      const itemPath = `${path}.items[${index}]`;
      const price = readDecimal(item.price, `${itemPath}.price`);
      const quantity = readDecimal(item.quantity, `${itemPath}.quantity`);
      const line = price && quantity
        ? roundHalfUp(price.numerator * quantity.numerator * BigInt(scale), price.denominator * quantity.denominator) : 0n;
      subtotal += line;
      const before = issues.length;
      checkIds(item.assignedMemberIds, `${itemPath}.assignedMemberIds`, known);
      if (!item.assignedMemberIds.length) issue('UNASSIGNED_ITEM', `${itemPath}.assignedMemberIds`, 'Assign the item explicitly; participant fallback is disabled in both modes.');
      if (issues.length === before) {
        const shares = allocate(line, item.assignedMemberIds.map(id => ({ id, weight: 1n })));
        for (const [id, amount] of shares) local.get(id)!.subtotal += amount;
      }
    }
    const service = serviceRate ? roundHalfUp(subtotal * serviceRate.numerator, 100n * serviceRate.denominator) : 0n;
    const taxable = subtotal + (taxBase === 'SUBTOTAL_PLUS_SERVICE' ? service : 0n);
    const tax = taxRate ? roundHalfUp(taxable * taxRate.numerator, 100n * taxRate.denominator) : 0n;
    const total = subtotal + service + tax;
    totals.subtotal += subtotal;
    totals.service += service;
    totals.tax += tax;
    totals.total += total;
    totals.itemCount += expense.items.length;
    const weights = [...local.values()].map(row => ({ id: row.memberId, weight: row.subtotal }));
    const fees = allocate(service, weights);
    const taxes = allocate(tax, weights);
    for (const member of members) {
      const row = local.get(member.memberId)!;
      member.subtotal += row.subtotal;
      member.service += fees.get(member.memberId) ?? 0n;
      member.tax += taxes.get(member.memberId) ?? 0n;
      if (member.memberId === expense.payerId) member.paid += total;
    }
  });
  for (const member of members) {
    member.owed = member.subtotal + member.service + member.tax;
    member.netBalance = member.paid - member.owed;
  }
  const complete = issues.length === 0;
  return {
    calculationVersion: CALCULATION_VERSION_V2, currency: input.currency, minorUnitScale: scale,
    status: complete ? 'complete' : 'incomplete',
    roundingPolicy: 'LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID',
    taxPolicy: { defaultBase: base, expenses: taxPolicies },
    totals: monetaryValid ? totals : null,
    memberBreakdowns: complete ? members : null, settlements: complete ? settle(members) : null, issues,
  };
}
