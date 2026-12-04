import { describe, expect, it } from 'vitest';
import { resolveFinancialBill } from './financialAdapter';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';

const item = (overrides: Record<string, unknown> = {}) => ({
  id: 'item', price: 100, quantity: 1, assignedMemberIds: ['a', 'b', 'c'], ...overrides,
});
const expense = (overrides: Record<string, unknown> = {}) => ({
  id: 'expense', payerId: 'a', participantIds: ['a', 'b', 'c'],
  items: [item()], taxPercent: 0, tipPercent: 0, ...overrides,
});
const bill = (overrides: Record<string, unknown> = {}) => ({
  calculationVersion: CALCULATION_VERSION_V2, mode: 'SINGLE', currency: 'VND',
  splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', members: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  paidByMemberId: 'a', items: [item()], taxPercent: 0, tipPercent: 0, ...overrides,
});
function v2(document: unknown) {
  const resolution = resolveFinancialBill(document);
  if (resolution.kind !== 'v2') throw new Error('Expected V2 result');
  return resolution.result;
}
function invalid(document: unknown, code: string, path: string) {
  const resolution = resolveFinancialBill(document);
  if (resolution.kind !== 'invalid') throw new Error('Expected invalid projection');
  expect(resolution.issues[0]).toMatchObject({ code, path });
}
function incomplete(document: unknown, code: string) {
  const result = v2(document);
  expect(result.status).toBe('incomplete');
  expect(result.memberBreakdowns).toBeNull();
  expect(result.settlements).toBeNull();
  expect(result.issues.some(issue => issue.code === code)).toBe(true);
}

describe('P6.2A version-aware financial boundary (not enabled in production)', () => {
  it('leaves unversioned documents on the original legacy path without conversion', () => {
    const legacy = { id: 'old', mode: undefined, expenses: [expense()] };
    const before = structuredClone(legacy);
    expect(resolveFinancialBill(legacy)).toEqual({ kind: 'legacy' });
    expect(legacy).toEqual(before);
  });

  it('rejects unknown and null calculation versions instead of falling back', () => {
    for (const version of ['future', '', null, 2]) {
      invalid(bill({ calculationVersion: version }), 'UNSUPPORTED_VERSION', 'calculationVersion');
    }
  });

  it('requires an object', () => {
    invalid(null, 'INVALID_SHAPE', 'bill');
    invalid([], 'INVALID_SHAPE', 'bill');
  });

  it('requires an explicit mode, currency and root VAT policy', () => {
    invalid(bill({ mode: undefined }), 'MODE_REQUIRED', 'mode');
    invalid(bill({ currency: 'USD' }), 'INVALID_CURRENCY', 'currency');
    invalid(bill({ taxBase: undefined }), 'INVALID_TAX_BASE', 'taxBase');
    invalid(bill({ taxBase: null }), 'INVALID_TAX_BASE', 'taxBase');
  });

  it('conserves VND minor units and does not mutate the source bill', () => {
    const source = bill();
    const before = structuredClone(source);
    const result = v2(source);
    expect(result.status).toBe('complete');
    expect(result.totals?.total).toBe(100n);
    expect(result.memberBreakdowns?.map(row => [row.memberId, row.owed])).toEqual([
      ['a', 34n], ['b', 33n], ['c', 33n],
    ]);
    expect(result.settlements).toEqual([
      { fromMemberId: 'b', toMemberId: 'a', amount: 33n },
      { fromMemberId: 'c', toMemberId: 'a', amount: 33n },
    ]);
    expect(source).toEqual(before);
  });

  it('retains a one-kopeck RUB debt as an integer minor unit', () => {
    const result = v2(bill({ currency: 'RUB', items: [item({ price: '0.02', assignedMemberIds: ['a', 'b'] })] }));
    expect(result.minorUnitScale).toBe(100);
    expect(result.totals?.total).toBe(2n);
    expect(result.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: 1n }]);
  });

  it('preserves decimal strings until the engine rounds the line', () => {
    const result = v2(bill({ currency: 'RUB', items: [item({ price: '1.005', assignedMemberIds: ['a'] })] }));
    expect(result.totals?.subtotal).toBe(101n);
  });

  it('uses explicit SINGLE mode even if inactive timeline expenses exist', () => {
    const result = v2(bill({ expenses: [expense({ items: [item({ price: 999 })] })] }));
    expect(result.totals?.total).toBe(100n);
  });

  it('uses TIMELINE only, with distinct payers and expense VAT policies', () => {
    const result = v2(bill({ mode: 'TIMELINE', items: null, paidByMemberId: null,
      expenses: [expense({ id: 'one', taxPercent: 10, tipPercent: 10 }),
        expense({ id: 'two', payerId: 'b', taxPercent: 10, tipPercent: 10, taxBase: 'SUBTOTAL_PLUS_SERVICE' })],
    }));
    expect(result.status).toBe('complete');
    expect(result.totals).toEqual({ subtotal: 200n, service: 20n, tax: 21n, total: 241n, itemCount: 2 });
    expect(result.memberBreakdowns?.map(row => row.paid)).toEqual([120n, 121n, 0n]);
  });

  it('keeps an explicit empty timeline empty and rejects a missing expense array', () => {
    expect(v2(bill({ mode: 'TIMELINE', expenses: [] })).totals?.total).toBe(0n);
    invalid(bill({ mode: 'TIMELINE' }), 'INVALID_SHAPE', 'expenses');
  });

  it('does not silently fill missing assignments or malformed active arrays', () => {
    invalid(bill({ items: null }), 'INVALID_SHAPE', 'items');
    invalid(bill({ items: [item({ assignedMemberIds: undefined })] }), 'INVALID_SHAPE', 'items[0].assignedMemberIds');
    invalid(bill({ mode: 'TIMELINE', expenses: [expense({ participantIds: null })] }), 'INVALID_SHAPE', 'expenses[0].participantIds');
  });

  it('withholds the ledger for empty, orphan and duplicate assignments', () => {
    incomplete(bill({ items: [item({ assignedMemberIds: [] })] }), 'UNASSIGNED_ITEM');
    incomplete(bill({ items: [item({ assignedMemberIds: ['a', 'ghost'] })] }), 'UNKNOWN_MEMBER');
    incomplete(bill({ items: [item({ assignedMemberIds: ['a', 'a'] })] }), 'DUPLICATE_ID');
  });

  it('merges a shared member ID across catalogs but preserves within-catalog duplicates for validation', () => {
    const result = v2(bill({ timelineMembers: [{ id: 'a' }, { id: 'd' }] }));
    expect(result.status).toBe('complete');
    expect(result.memberBreakdowns?.map(row => row.memberId)).toEqual(['a', 'b', 'c', 'd']);
    incomplete(bill({ timelineMembers: [{ id: 'a' }, { id: 'a' }] }), 'DUPLICATE_ID');
    incomplete(bill({ members: [{ id: 'a' }, { id: 'a' }, { id: 'b' }, { id: 'c' }] }), 'DUPLICATE_ID');
  });

  it('rejects an undeclared payer and does not implement EQUAL implicitly', () => {
    incomplete(bill({ paidByMemberId: 'ghost' }), 'INVALID_PAYER');
    incomplete(bill({ splitMode: 'EQUAL' }), 'UNSUPPORTED_SPLIT_MODE');
    invalid(bill({ splitMode: 'other' }), 'UNSUPPORTED_SPLIT_MODE', 'splitMode');
  });

  it('does not coerce missing money fields to zero or invalid values to numbers', () => {
    invalid(bill({ taxPercent: undefined }), 'INVALID_DECIMAL', 'taxPercent');
    invalid(bill({ items: [item({ price: null })] }), 'INVALID_DECIMAL', 'items[0].price');
    const result = v2(bill({ items: [item({ price: 'bad' })] }));
    expect(result.status).toBe('incomplete');
    expect(result.totals).toBeNull();
    expect(result.settlements).toBeNull();
  });
});
