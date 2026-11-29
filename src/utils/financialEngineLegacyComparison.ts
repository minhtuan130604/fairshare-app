import type { BillSession } from '../types/bill';
import { calculateBillTotals, calculateMemberBreakdowns } from './calculations';
import {
  CALCULATION_VERSION_V2, calculateFinancialV2,
  type ExpenseV2, type FinancialInputV2, type TaxBaseV2,
} from './financialEngineV2';

export interface LegacyComparisonOptions {
  /** Explicit hypothetical choices, never inferred from summaries or currency. */
  mode: 'SINGLE' | 'TIMELINE';
  taxBase: TaxBaseV2;
}

/** Read-only projection for synthetic/offline review. Never a conversion or persistence API.
 * V1 is evaluated against the original payload; V2 is explicitly hypothetical.
 * Decimal strings accepted by V2 are preserved rather than coerced through Number.
 */
export function compareLegacyFinancials(bill: BillSession, options: LegacyComparisonOptions) {
  if (!options || !['SINGLE', 'TIMELINE'].includes(options.mode)
    || !['SUBTOTAL', 'SUBTOTAL_PLUS_SERVICE'].includes(options.taxBase)) {
    throw new TypeError('Legacy comparison requires explicit mode and taxBase assumptions.');
  }
  const single: ExpenseV2 = {
    id: 'single', payerId: bill.paidByMemberId, items: bill.items,
    servicePercent: bill.tipPercent, taxPercent: bill.taxPercent,
  };
  // Repeated declarations across the two member catalogs refer to the same identity.
  // Duplicates inside either catalog remain duplicates so V2 can reject them.
  const rootIds = bill.members.map(member => member.id);
  const rootSet = new Set(rootIds);
  const timelineIds = (bill.timelineMembers ?? []).map(member => member.id);
  const repeatedTimelineIds = timelineIds.filter((id, index) => timelineIds.indexOf(id) !== index);
  const input: FinancialInputV2 = {
    calculationVersion: CALCULATION_VERSION_V2,
    currency: bill.currency, mode: options.mode, taxBase: options.taxBase,
    splitMode: bill.splitMode,
    memberIds: [...rootIds, ...timelineIds.filter(id => !rootSet.has(id)),
      ...repeatedTimelineIds.filter(id => rootSet.has(id))],
    single,
    expenses: (bill.expenses ?? []).map(expense => ({
      id: expense.id, payerId: expense.payerId, participantIds: expense.participantIds,
      items: expense.items, servicePercent: expense.tipPercent, taxPercent: expense.taxPercent,
    })),
  };
  const breakdowns = calculateMemberBreakdowns(bill);
  return {
    purpose: 'LEGACY_READ_ONLY_HYPOTHETICAL_COMPARISON' as const,
    sourceMode: bill.mode ?? null,
    assumptions: { ...options },
    v1: { totals: calculateBillTotals(bill), memberBreakdowns: breakdowns },
    v2: calculateFinancialV2(input),
  };
}
