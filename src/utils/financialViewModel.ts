import type { BillSession, MemberBreakdown, SettlementTransaction } from '../types/bill';
import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { resolveFinancialBill } from './financialAdapter';
import type { FinancialResultV2, ValidationIssueV2 } from './financialEngineV2';
import { formatMinorUnits } from './financialMoney';

// Read-only consumer boundary. A calculated transfer is never payment authority.
// Legacy amounts are major-unit numbers; V2 amounts are bigint minor units.
// Keep the branches distinct so a caller cannot accidentally mix their units.
export type FinancialViewModel =
  | { kind: 'empty' }
  | { kind: 'legacy'; totals: ReturnType<typeof calculateBillTotals>;
      memberBreakdowns: MemberBreakdown[]; settlements: SettlementTransaction[] }
  | { kind: 'invalid'; issues: ValidationIssueV2[] }
  | { kind: 'v2'; currency: FinancialResultV2['currency'];
      result: FinancialResultV2 };

/** One evaluation per document. Does not mutate, persist or upgrade bills. */
export function buildFinancialViewModel(bill: BillSession | null | undefined): FinancialViewModel {
  if (bill == null) return { kind: 'empty' };
  const resolution = resolveFinancialBill(bill);
  if (resolution.kind === 'invalid') return resolution;
  if (resolution.kind === 'v2') {
    return { kind: 'v2', currency: resolution.result.currency, result: resolution.result };
  }
  const totals = calculateBillTotals(bill);
  const memberBreakdowns = calculateMemberBreakdowns(bill);
  return { kind: 'legacy', totals, memberBreakdowns, settlements: calculateSettlements(memberBreakdowns) };
}

/** Exact V2 display only; unavailable amounts must not appear as zero. */
export function formatV2ViewAmount(
  view: Extract<FinancialViewModel, { kind: 'v2' }>,
  amount: bigint | null,
  locale?: string,
): string | null {
  return amount === null ? null : formatMinorUnits(amount, view.currency, locale);
}
