import { describe, expect, it } from 'vitest';
import type { BillSession } from '../types/bill';
import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';
import { buildFinancialViewModel, formatV2ViewAmount } from './financialViewModel';

const item = { id: 'i', name: 'Food', price: 100, quantity: 1, assignedMemberIds: ['a', 'b', 'c'] };
const bill = (overrides: Record<string, unknown> = {}) => ({
  id: 'bill', title: 'Test', date: '2026-12-04', currency: 'VND', mode: 'SINGLE',
  splitMode: 'ITEMIZED', members: ['a', 'b', 'c'].map(id => ({ id, name: id, avatarColor: '' })),
  paidByMemberId: 'a', items: [item], taxPercent: 0, tipPercent: 0, ...overrides,
} as unknown as BillSession);
const versioned = (overrides: Record<string, unknown> = {}) => bill({
  calculationVersion: CALCULATION_VERSION_V2, taxBase: 'SUBTOTAL', ...overrides,
});
function v2(document: BillSession) {
  const view = buildFinancialViewModel(document);
  if (view.kind !== 'v2') throw new Error('Expected V2 view');
  return view;
}

describe('P6.3A read-only financial view model', () => {
  it('distinguishes no bill from a zero-value bill', () => {
    expect(buildFinancialViewModel(null)).toEqual({ kind: 'empty' });
    expect(buildFinancialViewModel(undefined)).toEqual({ kind: 'empty' });
    expect(v2(versioned({ items: [] })).result.totals?.total).toBe(0n);
  });
  it.each(['SINGLE', 'TIMELINE'] as const)('preserves %s legacy calculations exactly', mode => {
    const source = bill({ mode, expenses: [{ id: 'e', payerId: 'b', participantIds: ['a', 'b', 'c'], items: [item], taxPercent: 8, tipPercent: 5 }] });
    const rows = calculateMemberBreakdowns(source);
    expect(buildFinancialViewModel(source)).toEqual({ kind: 'legacy', totals: calculateBillTotals(source),
      memberBreakdowns: rows, settlements: calculateSettlements(rows) });
  });
  it('preserves minor units and does not mutate V2 bills', () => {
    const source = versioned();
    const before = structuredClone(source);
    const view = v2(source);
    expect(view.result.totals?.total).toBe(100n);
    expect(view.result.memberBreakdowns?.map(row => row.owed)).toEqual([34n, 33n, 33n]);
    expect(source).toEqual(before);
  });
  it('preserves RUB one-kopeck transfers and exact formatting', () => {
    const view = v2(versioned({ currency: 'RUB', items: [{ ...item, price: '0.02', assignedMemberIds: ['a', 'b'] }] }));
    expect(view.result.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: 1n }]);
    expect(formatV2ViewAmount(view, 1n, 'ru')).toContain('0,01');
    expect(formatV2ViewAmount(view, -1n, 'en')).toContain('0.01');
  });
  it('distinguishes incomplete from a complete empty settlement', () => {
    const incomplete = v2(versioned({ items: [{ ...item, assignedMemberIds: [] }] }));
    expect(incomplete.result.status).toBe('incomplete');
    expect(incomplete.result.totals?.total).toBe(100n);
    expect(incomplete.result.memberBreakdowns).toBeNull();
    expect(incomplete.result.settlements).toBeNull();
    const complete = v2(versioned({ items: [{ ...item, assignedMemberIds: ['a'] }] }));
    expect(complete.result.status).toBe('complete');
    expect(complete.result.settlements).toEqual([]);
  });
  it('does not present malformed amounts as zero', () => {
    const view = v2(versioned({ items: [{ ...item, price: 'bad' }] }));
    expect(view.result.totals).toBeNull();
    expect(formatV2ViewAmount(view, null, 'vi')).toBeNull();
  });
  it('never falls back to V1 on unknown version or malformed V2 shape', () => {
    expect(buildFinancialViewModel(versioned({ calculationVersion: 'future' }))).toMatchObject({ kind: 'invalid' });
    expect(buildFinancialViewModel(versioned({ items: null }))).toMatchObject({ kind: 'invalid' });
  });
  it('ignores inactive root data in TIMELINE and retains explicit tax policy', () => {
    const view = v2(versioned({ mode: 'TIMELINE', items: null, expenses: [{ id: 'e', payerId: 'b', participantIds: ['a', 'b', 'c'], items: [item], taxPercent: 10, tipPercent: 10, taxBase: 'SUBTOTAL_PLUS_SERVICE' }] }));
    expect(view.result.totals?.total).toBe(121n);
    expect(view.result.memberBreakdowns?.find(row => row.memberId === 'b')?.paid).toBe(121n);
  });
  it('preserves exact display beyond Number.MAX_SAFE_INTEGER without number conversion', () => {
    const view = v2(versioned({ items: [{ ...item, price: '9007199254740993', assignedMemberIds: ['a'] }] }));
    expect(view.result.totals?.total).toBe(9007199254740993n);
    expect(formatV2ViewAmount(view, view.result.totals!.total, 'en')).toContain('9,007,199,254,740,993');
  });
});
