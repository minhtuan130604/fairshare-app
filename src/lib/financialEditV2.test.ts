import { describe, expect, it } from 'vitest';
import { createVersionedEditRequest, readFinancialEditableLines } from './financialEditV2';
import { parseVersionedSaveBaseline } from './financialSaveRecovery';
import { resolveFinancialBill } from '../utils/financialAdapter';

const owner = '10000000-0000-4000-8000-000000000001';
const token = '10000000-0000-4000-8000-000000000002';
const requestId = '10000000-0000-4000-8000-000000000003';
const item = { id: 'i', name: 'Food', price: '1.25', quantity: '1', assignedMemberIds: ['b'], note: 'keep' };
const bill = { id: 'bill', user_id: owner, title: 'Test', calculationVersion: 'fairshare-financial-v2.0.0', currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', paidByMemberId: 'a', taxPercent: '0', tipPercent: '0', members: [{ id: 'a', name: 'A', userId: owner }, { id: 'b', name: 'B' }], items: [item] };
const baseline = (data = bill) => parseVersionedSaveBaseline({ id: data.id, user_id: owner, title: data.title, data, save_revision_token: token }, owner, data.id);
const change = { expenseId: null, itemId: 'i', price: '1.26', quantity: '2' };
const expense = { id: 'e1', title: 'First', payerId: 'a', participantIds: ['a','b'], taxPercent: '0', tipPercent: '0', items: [item] };
const timeline = { ...bill, mode: 'TIMELINE', expenses: [expense, { ...expense, id: 'e2', title: 'Second' }] };

describe('exact versioned edit requests', () => {
  it('uses the cloud CAS token and preserves all non-editable fields', () => {
    const request = createVersionedEditRequest(baseline(), bill, { title: ' Updated ', lines: [change] }, requestId)!;
    expect(request.expectedSaveRevision).toBe(token);
    expect(request.requestId).toBe(requestId);
    expect(request.payload).toEqual({ ...bill, title: 'Updated', items: [{ ...item, price: '1.26', quantity: '2' }] });
    expect(Object.isFrozen(request.payload.items)).toBe(true);
    expect(bill.items[0].price).toBe('1.25');
    const result = resolveFinancialBill(request.payload);
    expect(result.kind === 'v2' && result.result.totals?.total).toBe(252n);
  });
  it('does not send a no-op', () => {
    expect(createVersionedEditRequest(baseline(), bill, { title: bill.title, lines: readFinancialEditableLines(bill) }, requestId)).toBeNull();
  });
  it('accepts a title-only edit', () => {
    expect(createVersionedEditRequest(baseline(), bill, { title: 'New', lines: [] }, requestId)?.payload).toEqual({ ...bill, title: 'New' });
  });
  it('rejects stale local documents rather than attaching a fresh token', () => {
    expect(() => createVersionedEditRequest(baseline(), { ...bill, title: 'Old' }, { title: 'New', lines: [change] }, requestId)).toThrow();
  });
  it('rejects duplicate and unknown edit lines', () => {
    for (const lines of [[change, change], [{ ...change, itemId: 'missing' }], [{ ...change, expenseId: 'e1' }]]) {
      expect(() => createVersionedEditRequest(baseline(), bill, { title: 'New', lines }, requestId)).toThrow();
    }
  });
  it('rejects invalid titles and decimal inputs', () => {
    for (const title of ['', ' ', 'x'.repeat(501)]) expect(() => createVersionedEditRequest(baseline(), bill, { title, lines: [] }, requestId)).toThrow();
    for (const price of ['-1','1,25','NaN','1e101','1\n','1e20']) expect(() => createVersionedEditRequest(baseline(), bill, { title: 'New', lines: [{ ...change, price }] }, requestId)).toThrow();
  });
  it('preserves exact decimal strings and fractional quantity', () => {
    const request = createVersionedEditRequest(baseline(), bill, { title: bill.title, lines: [{ ...change, price: '0.03', quantity: '0.5' }] }, requestId)!;
    const result = resolveFinancialBill(request.payload);
    expect(result.kind === 'v2' && result.result.totals?.total).toBe(2n);
    expect(request.payload.items).toEqual([{ ...item, price: '0.03', quantity: '0.5' }]);
  });
  it('uses composite line identities in timeline and preserves inactive root items', () => {
    const lines = readFinancialEditableLines(timeline);
    expect(lines.map(line => [line.expenseId, line.itemId])).toEqual([['e1','i'],['e2','i']]);
    const request = createVersionedEditRequest(baseline(timeline), timeline, { title: timeline.title, lines: [{ ...change, expenseId: 'e2' }] }, requestId)!;
    expect(request.payload).toEqual({ ...timeline, expenses: [expense, { ...timeline.expenses[1], items: [{ ...item, price: '1.26', quantity: '2' }] }] });
    expect(() => createVersionedEditRequest(baseline(timeline), timeline, { title: 'New', lines: [change] }, requestId)).toThrow();
  });
  it('rejects unsupported, shared, projected and incomplete documents', () => {
    for (const source of [{ ...bill, calculationVersion: 'future' }, { ...bill, isSharedBill: true }, { ...bill, __historyProjection: true }, { ...bill, items: [{ ...item, assignedMemberIds: [] }] }, { ...bill, items: [{ ...item, price: 1.25 }] }]) {
      expect(() => readFinancialEditableLines(source)).toThrow();
    }
  });
  it('preserves explicit tax policy and assignment', () => {
    const source = { ...bill, taxBase: 'SUBTOTAL_PLUS_SERVICE', taxPercent: '10', tipPercent: '5' };
    const request = createVersionedEditRequest(baseline(source), source, { title: source.title, lines: [change] }, requestId)!;
    expect(request.payload).toMatchObject({ taxBase: source.taxBase, taxPercent: source.taxPercent, tipPercent: source.tipPercent, items: [{ assignedMemberIds: ['b'] }] });
  });
});
