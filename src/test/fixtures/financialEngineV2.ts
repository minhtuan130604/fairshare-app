import { baselineBill, baselineExpense, baselineItem } from './financialBaseline';
import type { BillSession } from '../../types/bill';
import { CALCULATION_VERSION_V2, type FinancialInputV2 } from '../../utils/financialEngineV2';
import type { LegacyComparisonOptions } from '../../utils/financialEngineLegacyComparison';

export function engineInput(overrides: Partial<FinancialInputV2> = {}): FinancialInputV2 {
  return {
    calculationVersion: CALCULATION_VERSION_V2, currency: 'VND', mode: 'SINGLE', splitMode: 'ITEMIZED',
    memberIds: ['a', 'b', 'c'],
    single: { id: 'single', payerId: 'a', servicePercent: 10, taxPercent: 10,
      items: [{ id: 'item', price: 100000, quantity: 1, assignedMemberIds: ['a', 'b'] }] },
    expenses: [], ...overrides,
  };
}

export interface ComparisonFixture {
  name: string;
  category: 'VAT' | 'ROUNDING' | 'MISSING_DATA' | 'LEGACY_MODE' | 'BASELINE' | 'UNSPECIFIED';
  bill: BillSession;
  options: LegacyComparisonOptions;
  expectedTotal: bigint;
  expectedIssue?: string;
}
export function comparisonFixtures(): ComparisonFixture[] {
  const fixtures: ComparisonFixture[] = [];
  const add = (name: string, category: ComparisonFixture['category'], bill: BillSession,
    expectedTotal: bigint, expectedIssue?: string, options: LegacyComparisonOptions = { mode: bill.mode ?? 'SINGLE', taxBase: 'SUBTOTAL' }) =>
    fixtures.push({ name, category, bill, expectedTotal, expectedIssue, options });
  for (const mode of ['SINGLE', 'TIMELINE'] as const) {
    add(`${mode} additive`, 'BASELINE', baselineBill({ mode, expenses: [baselineExpense()] }), 120000n);
    add(`${mode} compounded`, 'VAT', baselineBill({ mode, expenses: [baselineExpense()] }), 121000n, undefined, { mode, taxBase: 'SUBTOTAL_PLUS_SERVICE' });
    add(`${mode} invalid payer`, 'MISSING_DATA', baselineBill({ mode, paidByMemberId: 'ghost', expenses: [baselineExpense({ payerId: 'ghost' })] }), 120000n, 'INVALID_PAYER');
    add(`${mode} unassigned`, 'MISSING_DATA', baselineBill({ mode,
      items: [baselineItem({ assignedMemberIds: [] })],
      expenses: [baselineExpense({ items: [baselineItem({ assignedMemberIds: [] })] })] }), 120000n, 'UNASSIGNED_ITEM');
    add(`${mode} unknown assigned`, 'MISSING_DATA', baselineBill({ mode,
      items: [baselineItem({ assignedMemberIds: ['a', 'ghost'] })],
      expenses: [baselineExpense({ items: [baselineItem({ assignedMemberIds: ['a', 'ghost'] })] })] }), 120000n, 'UNKNOWN_MEMBER');
    add(`${mode} duplicate assigned`, 'MISSING_DATA', baselineBill({ mode,
      items: [baselineItem({ assignedMemberIds: ['a', 'a'] })],
      expenses: [baselineExpense({ items: [baselineItem({ assignedMemberIds: ['a', 'a'] })] })] }), 120000n, 'DUPLICATE_ID');
    add(`${mode} inactive source`, 'BASELINE', baselineBill({ mode,
      expenses: [baselineExpense({ items: [baselineItem({ price: 10 })], taxPercent: 0, tipPercent: 0 })] }), mode === 'SINGLE' ? 120000n : 10n);
  }
  for (const currency of ['VND', 'RUB'] as const) {
    add(`${currency} fractional line`, 'ROUNDING', baselineBill({ currency,
      items: [baselineItem({ price: 101.25, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 }), currency === 'VND' ? 172n : 17162n);
    add(`${currency} thirds`, 'ROUNDING', baselineBill({ currency,
      items: [baselineItem({ price: currency === 'VND' ? 100 : 1, assignedMemberIds: ['a', 'b', 'c'] })], taxPercent: 0, tipPercent: 0 }), 100n);
  }
  add('RUB one kopeck debt', 'ROUNDING', baselineBill({ currency: 'RUB', taxPercent: 0, tipPercent: 0,
    items: [baselineItem({ price: 0.02 })] }), 2n);
  add('empty timeline ignores root', 'LEGACY_MODE', baselineBill({ mode: 'TIMELINE', expenses: [] }), 0n);
  add('missing mode explicit timeline preview', 'LEGACY_MODE', baselineBill({ mode: undefined,
    expenses: [baselineExpense({ items: [baselineItem({ price: 10 })] })] }), 12n, undefined,
  { mode: 'TIMELINE', taxBase: 'SUBTOTAL' });
  add('EQUAL unresolved', 'UNSPECIFIED', baselineBill({ splitMode: 'EQUAL' }), 120000n, 'UNSUPPORTED_SPLIT_MODE');
  add('numeric string rates', 'LEGACY_MODE', { ...baselineBill(), taxPercent: '10', tipPercent: '10' } as unknown as BillSession, 120000n);
  add('timeline empty participants unassigned', 'MISSING_DATA', baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense({ participantIds: [], items: [baselineItem({ assignedMemberIds: [] })] })] }), 120000n, 'UNASSIGNED_ITEM');
  add('timeline dangling participant', 'MISSING_DATA', baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense({ participantIds: ['ghost'] })] }), 120000n, 'UNKNOWN_MEMBER');
  add('timeline item overrides participants', 'BASELINE', baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense({ items: [baselineItem({ assignedMemberIds: ['c'] })] })] }), 120000n);
  add('timeline multiple payers/rates', 'BASELINE', baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense(), baselineExpense({ id: 'second', payerId: 'b', taxPercent: 8, tipPercent: 5,
    items: [baselineItem({ price: 60000, quantity: 1.5, assignedMemberIds: ['a', 'b', 'c'] })] })] }), 221700n);
  add('empty single', 'BASELINE', baselineBill({ items: [] }), 0n);
  for (const [taxPercent, tipPercent, total] of [[0, 0, 100000n], [10, 0, 110000n], [0, 10, 110000n], [8, 5, 113000n]] as const) {
    add(`rates ${taxPercent}/${tipPercent}`, 'BASELINE', baselineBill({ taxPercent, tipPercent }), total);
  }
  for (const price of [0.018, 0.02, 0.022]) {
    add(`VND sub-unit line ${price}`, 'ROUNDING', baselineBill({ taxPercent: 0, tipPercent: 0,
      items: [baselineItem({ price })] }), 0n);
  }
  add('partially unassigned single', 'MISSING_DATA', baselineBill({ items: [baselineItem({ price: 50000 }),
    baselineItem({ id: 'unassigned', price: 50000, assignedMemberIds: [] })] }), 120000n, 'UNASSIGNED_ITEM');
  add('declared timeline-only member', 'BASELINE', baselineBill({ mode: 'TIMELINE',
    timelineMembers: [{ id: 'd', name: 'Synthetic d', avatarColor: '' }],
    expenses: [baselineExpense({ payerId: 'd', items: [baselineItem({ assignedMemberIds: ['d'] })] })] }), 120000n);
  const duplicateMember = baselineBill();
  duplicateMember.members.push({ ...duplicateMember.members[0] });
  add('duplicate member declaration', 'MISSING_DATA', duplicateMember, 120000n, 'DUPLICATE_ID');
  add('blank payer', 'MISSING_DATA', baselineBill({ paidByMemberId: '' }), 120000n, 'INVALID_PAYER');
  add('missing mode explicit single preview', 'LEGACY_MODE', baselineBill({ mode: undefined,
    expenses: [baselineExpense({ items: [baselineItem({ price: 10 })] })] }), 120000n);
  return fixtures;
}
