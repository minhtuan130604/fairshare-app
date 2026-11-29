import { describe, expect, it } from 'vitest';
import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { formatCurrency } from './formatters';
import { baselineBill, baselineExpense, baselineItem } from '../test/fixtures/financialBaseline';
import type { BillSession, MemberBreakdown } from '../types/bill';

const sum = (rows: MemberBreakdown[], key: keyof Omit<MemberBreakdown, 'memberId'>) =>
  rows.reduce((total, row) => total + row[key], 0);

function remainingBalances(rows: MemberBreakdown[]) {
  const balances = new Map(rows.map(row => [row.memberId, row.netBalance]));
  for (const transfer of calculateSettlements(rows)) {
    balances.set(transfer.fromMemberId, balances.get(transfer.fromMemberId)! + transfer.amount);
    balances.set(transfer.toMemberId, balances.get(transfer.toMemberId)! - transfer.amount);
  }
  return [...balances.values()];
}

describe('D3.2A current financial behavior (not approval of business rules)', () => {
  it.each(['SINGLE', 'TIMELINE'] as const)('%s uses subtotal-only VAT: 100000 + 10000 + 10000', mode => {
    const bill = baselineBill({ mode, expenses: [baselineExpense()] });
    expect(calculateBillTotals(bill)).toEqual({ subtotal: 100000, tip: 10000, tax: 10000, total: 120000, itemCount: 1 });
    expect(calculateMemberBreakdowns(bill).map(row => row.totalOwed)).toEqual([60000, 60000, 0]);
    expect(calculateSettlements(calculateMemberBreakdowns(bill))).toEqual([
      { fromMemberId: 'b', toMemberId: 'a', amount: 60000 },
    ]);
  });

  it.each([[0, 0, 100000], [10, 0, 110000], [0, 10, 110000], [8, 5, 113000]])(
    'tax=%s, service=%s gives %s without compounding', (taxPercent, tipPercent, total) => {
      expect(calculateBillTotals(baselineBill({ taxPercent, tipPercent })).total).toBe(total);
    },
  );

  it.each(['VND', 'RUB'] as const)('%s keeps fractional quantity and unrounded monetary fractions', currency => {
    const bill = baselineBill({ currency, items: [baselineItem({ price: 101.25, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 });
    const total = calculateBillTotals(bill);
    expect(total.subtotal).toBe(151.875);
    expect(total.tip).toBeCloseTo(7.59375, 10);
    expect(total.tax).toBeCloseTo(12.15, 10);
    expect(total.total).toBeCloseTo(171.61875, 10);
    expect(calculateMemberBreakdowns(bill)[0].totalOwed).toBeCloseTo(85.809375, 10);
  });

  it.each(['VND', 'RUB'] as const)('%s conserves raw totals and clears balances across varied fractional inputs', currency => {
    for (let amount = 1; amount <= 23; amount++) {
      const bill = baselineBill({ currency, items: [baselineItem({ price: amount + 0.13, quantity: 1.25, assignedMemberIds: ['a', 'b', 'c'] })], taxPercent: 8, tipPercent: 2.5 });
      const rows = calculateMemberBreakdowns(bill);
      const totals = calculateBillTotals(bill);
      expect(sum(rows, 'subtotal')).toBeCloseTo(totals.subtotal, 9);
      expect(sum(rows, 'taxAmount')).toBeCloseTo(totals.tax, 9);
      expect(sum(rows, 'tipAmount')).toBeCloseTo(totals.tip, 9);
      expect(sum(rows, 'totalOwed')).toBeCloseTo(totals.total, 9);
      expect(sum(rows, 'totalPaidUpfront')).toBeCloseTo(totals.total, 9);
      expect(sum(rows, 'netBalance')).toBeCloseTo(0, 9);
      remainingBalances(rows).forEach(balance => expect(balance).toBeCloseTo(0, 9));
    }
  });

  it.each(['VND', 'RUB'] as const)('%s independently rounds display shares, losing one displayed minor unit', currency => {
    const amount = currency === 'VND' ? 100 : 1;
    const bill = baselineBill({ currency, items: [baselineItem({ price: amount, assignedMemberIds: ['a', 'b', 'c'] })], taxPercent: 0, tipPercent: 0 });
    const shares = calculateMemberBreakdowns(bill).map(row => formatCurrency(row.totalOwed, currency, 'en'));
    expect(shares).toEqual(Array(3).fill(formatCurrency(currency === 'VND' ? 33 : 0.33, currency, 'en')));
    expect(shares[0]).not.toBe(formatCurrency(amount, currency, 'en'));
    const scale = currency === 'VND' ? 1 : 100;
    expect(calculateMemberBreakdowns(bill).reduce((total, row) => total + Math.round(row.totalOwed * scale), 0)).toBe(amount * scale - 1);
  });

  it.each([0.009, 0.01, 0.011])('settlement tolerance is >0.01 in either currency (balance %s)', amount => {
    const rows = calculateMemberBreakdowns(baselineBill({ items: [baselineItem({ price: amount * 2 })], taxPercent: 0, tipPercent: 0 }));
    expect(calculateSettlements(rows)).toHaveLength(amount > 0.01 ? 1 : 0);
    if (amount <= 0.01) expect(remainingBalances(rows)[0]).toBeCloseTo(amount, 10);
  });

  it('SINGLE unassigned cost remains in total/payer credit but has no debtor', () => {
    const bill = baselineBill({ items: [baselineItem({ price: 50000 }), baselineItem({ id: 'unassigned', price: 50000, assignedMemberIds: [] })] });
    const rows = calculateMemberBreakdowns(bill);
    expect(calculateBillTotals(bill).total).toBe(120000);
    expect(sum(rows, 'totalOwed')).toBe(60000);
    expect(sum(rows, 'netBalance')).toBe(60000);
    expect(remainingBalances(rows)).toEqual([60000, 0, 0]);
  });

  it('TIMELINE explicitly unassigned items stay unallocated even if stage participants exist', () => {
    const bill = baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense({ items: [baselineItem({ assignedMemberIds: [] })] })] });
    expect(sum(calculateMemberBreakdowns(bill), 'netBalance')).toBe(120000);
    bill.expenses![0].participantIds = [];
    expect(sum(calculateMemberBreakdowns(bill), 'netBalance')).toBe(120000);
    expect(calculateSettlements(calculateMemberBreakdowns(bill))).toEqual([]);
  });

  it('TIMELINE uses per-item assignments ahead of participants, even for nonparticipants', () => {
    const bill = baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense({ participantIds: ['a', 'b'], items: [baselineItem({ assignedMemberIds: ['c'] })] })] });
    expect(calculateMemberBreakdowns(bill).map(row => row.totalOwed)).toEqual([0, 0, 120000]);
  });

  it('multiple timeline payers and distinct rates aggregate and settle to zero', () => {
    const bill = baselineBill({ mode: 'TIMELINE', expenses: [
      baselineExpense(),
      baselineExpense({ id: 'second', payerId: 'b', participantIds: ['a', 'b', 'c'], items: [baselineItem({ price: 60000, quantity: 1.5, assignedMemberIds: ['a', 'b', 'c'] })], taxPercent: 8, tipPercent: 5 }),
    ] });
    const rows = calculateMemberBreakdowns(bill);
    expect(calculateBillTotals(bill)).toEqual({ subtotal: 190000, tip: 14500, tax: 17200, total: 221700, itemCount: 2 });
    expect(rows.map(row => row.totalPaidUpfront)).toEqual([120000, 101700, 0]);
    expect(rows.map(row => row.netBalance)).toEqual([26100, 7800, -33900]);
    expect(calculateSettlements(rows)).toEqual([
      { fromMemberId: 'c', toMemberId: 'a', amount: 26100 },
      { fromMemberId: 'c', toMemberId: 'b', amount: 7800 },
    ]);
    expect(sum(rows, 'totalOwed')).toBe(221700);
    expect(sum(rows, 'netBalance')).toBe(0);
    expect(remainingBalances(rows)).toEqual([0, 0, 0]);
  });

  it.each(['SINGLE', 'TIMELINE'] as const)('%s ignores inactive-mode items and rates', mode => {
    const bill = baselineBill({ mode, expenses: [baselineExpense({ items: [baselineItem({ price: 10 })], taxPercent: 0, tipPercent: 0 })] });
    expect(calculateBillTotals(bill).total).toBe(mode === 'SINGLE' ? 120000 : 10);
  });

  it('missing payer is not reconstructed from payerId alone in TIMELINE', () => {
    const bill = baselineBill({ mode: 'TIMELINE', expenses: [baselineExpense({ payerId: 'missing-payer' })] });
    const rows = calculateMemberBreakdowns(bill);
    expect(sum(rows, 'totalPaidUpfront')).toBe(0);
    expect(sum(rows, 'netBalance')).toBe(-120000);
    expect(calculateSettlements(rows)).toEqual([]);
  });

  it('SINGLE missing payer loses credit; dangling/duplicate assignments lose shares', () => {
    const missing = baselineBill({ paidByMemberId: '' });
    expect(sum(calculateMemberBreakdowns(missing), 'netBalance')).toBe(-120000);
    for (const assignedMemberIds of [['a', 'ghost'], ['a', 'a']]) {
      const bill = baselineBill({ items: [baselineItem({ assignedMemberIds })] });
      expect(sum(calculateMemberBreakdowns(bill), 'totalOwed')).toBe(60000);
    }
  });

  it('EQUAL flag alone does not override item assignments', () => {
    const bill = baselineBill({ splitMode: 'EQUAL' });
    expect(calculateMemberBreakdowns(bill).map(row => row.totalOwed)).toEqual([60000, 60000, 0]);
  });

  it('legacy missing mode uses SINGLE in utilities despite expenses', () => {
    const bill = baselineBill({ mode: undefined, expenses: [baselineExpense({ items: [baselineItem({ price: 10 })] })] });
    expect(calculateBillTotals(bill).total).toBe(120000);
  });

  it('SINGLE numeric-string rates differ between totals and breakdowns', () => {
    // Synthetic legacy/malformed JSON: do not claim this is valid typed input.
    const bill = { ...baselineBill(), taxPercent: '10', tipPercent: '10' } as unknown as BillSession;
    expect(calculateBillTotals(bill).total).toBe(120000);
    expect(sum(calculateMemberBreakdowns(bill), 'totalOwed')).toBe(100000);
  });

  it('empty bill is zero and calculation does not mutate saved input', () => {
    const bill = baselineBill({ items: [] });
    const before = JSON.stringify(bill);
    expect(calculateBillTotals(bill).total).toBe(0);
    expect(calculateSettlements(calculateMemberBreakdowns(bill))).toEqual([]);
    expect(JSON.stringify(bill)).toBe(before);
  });
});
