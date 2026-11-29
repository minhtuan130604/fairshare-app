import type { BillExpense, BillSession, ExpenseItem } from '../../types/bill';

// Synthetic data only. Each call returns independent objects.
export function baselineBill(overrides: Partial<BillSession> = {}): BillSession {
  return {
    id: 'd32a-synthetic', title: 'Synthetic financial baseline', date: '2026-11-10',
    currency: 'VND', mode: 'SINGLE', splitMode: 'ITEMIZED',
    members: ['a', 'b', 'c'].map(id => ({ id, name: `Test ${id}`, avatarColor: '' })),
    items: [baselineItem()], paidByMemberId: 'a', taxPercent: 10, tipPercent: 10,
    ...overrides,
  };
}

export function baselineItem(overrides: Partial<ExpenseItem> = {}): ExpenseItem {
  return {
    id: 'synthetic-item', name: 'Synthetic item', price: 100000, quantity: 1,
    assignedMemberIds: ['a', 'b'], ...overrides,
  };
}

export function baselineExpense(overrides: Partial<BillExpense> = {}): BillExpense {
  return {
    id: 'synthetic-expense', title: 'Synthetic expense', time: '12:00',
    payerId: 'a', participantIds: ['a', 'b'], items: [baselineItem()],
    taxPercent: 10, tipPercent: 10, ...overrides,
  };
}
