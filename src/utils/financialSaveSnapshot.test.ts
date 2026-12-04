import { describe, expect, it } from 'vitest';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';
import { resolveFinancialBill } from './financialAdapter';
import { captureStrictVersionedSaveSnapshot, prepareVersionedSaveSnapshot } from './financialSaveSnapshot';

const draft = () => ({ id: 'bill-1', calculationVersion: CALCULATION_VERSION_V2,
  mode: 'SINGLE', currency: 'RUB', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL',
  members: [{ id: 'a' }, { id: 'b' }], paidByMemberId: 'a',
  taxPercent: 0, tipPercent: 0, items: [{ id: 'i1', price: 1.005, quantity: 1, assignedMemberIds: ['b'] }],
  expenses: [], title: 'Synthetic' });

describe('P6.4C strict V2 snapshot preparation (no cloud authority)', () => {
  it('uses the exact serialized normalized payload as its revision', () => {
    const bill = draft(); const snapshot = prepareVersionedSaveSnapshot(bill);
    expect(snapshot.billId).toBe(bill.id);
    expect(snapshot.revision).toBe(JSON.stringify(snapshot.payload));
    expect(snapshot.payload).toMatchObject({ taxPercent: '0', tipPercent: '0', items: [{ price: '1.005', quantity: '1' }] });
    expect(resolveFinancialBill(snapshot.payload)).toEqual(resolveFinancialBill(bill));
    expect(bill.items[0].price).toBe(1.005);
  });
  it('detaches and freezes nested data before queue preparation', () => {
    const bill = draft(); const snapshot = prepareVersionedSaveSnapshot(bill);
    bill.items[0].price = 99; bill.members[0].id = 'changed';
    expect(JSON.stringify(snapshot.payload)).toBe(snapshot.revision);
    expect(snapshot.payload).toMatchObject({ members: [{ id: 'a' }, { id: 'b' }], items: [{ price: '1.005' }] });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.payload)).toBe(true);
    expect(Object.isFrozen((snapshot.payload.items as unknown[])[0])).toBe(true);
  });
  it('retains the revision after strict JSON reload', () => {
    const snapshot = prepareVersionedSaveSnapshot(draft());
    expect(captureStrictVersionedSaveSnapshot(JSON.parse(snapshot.revision))).toEqual(snapshot);
    expect(prepareVersionedSaveSnapshot(snapshot.payload)).toEqual(snapshot);
  });
  it('preserves exact strings and inactive fields in Timeline', () => {
    const bill = { ...draft(), mode: 'TIMELINE', expenses: [{ id: 'e1', payerId: 'a',
      participantIds: ['a','b'], taxPercent: 10, tipPercent: '2.50', taxBase: 'SUBTOTAL_PLUS_SERVICE',
      items: [{ id: 'i1', price: '1.0049999999999999999', quantity: 1, assignedMemberIds: ['b'] }] }] };
    const snapshot = prepareVersionedSaveSnapshot(bill);
    expect(snapshot.payload).toMatchObject({ taxPercent: 0, items: [{ price: 1.005 }],
      expenses: [{ taxPercent: '10', tipPercent: '2.50', items: [{ price: '1.0049999999999999999', quantity: '1' }] }] });
    expect(resolveFinancialBill(snapshot.payload)).toEqual(resolveFinancialBill(bill));
  });
  it('keeps strict capture separate from trusted draft conversion', () => {
    expect(() => captureStrictVersionedSaveSnapshot(draft())).toThrow('single.tipPercent');
  });
  it.each([NaN, Infinity, -1, Number.MAX_SAFE_INTEGER + 1])('rejects unsafe draft price %s', price => {
    const bill = draft(); bill.items[0].price = price;
    expect(() => prepareVersionedSaveSnapshot(bill)).toThrow('single.items[0].price');
  });
  it.each([undefined, null, 'future'])('rejects legacy or unsupported version %s', calculationVersion => {
    const bill = { ...draft(), calculationVersion };
    expect(() => prepareVersionedSaveSnapshot(bill)).toThrow('calculationVersion');
    expect(() => captureStrictVersionedSaveSnapshot(bill)).toThrow('calculationVersion');
  });
  it('rejects shared documents and history projections', () => {
    expect(() => prepareVersionedSaveSnapshot({ ...draft(), isSharedBill: true })).toThrow('Read-only');
    expect(() => prepareVersionedSaveSnapshot({ ...draft(), __historyProjection: true })).toThrow('Read-only');
  });
  it('rejects missing IDs and malformed projections', () => {
    expect(() => prepareVersionedSaveSnapshot({ ...draft(), id: '' })).toThrow('id');
    expect(() => prepareVersionedSaveSnapshot({ ...draft(), members: null })).toThrow('members');
  });
  it('preserves incomplete drafts without claiming they are payable', () => {
    const bill = draft(); bill.items[0].assignedMemberIds = [];
    const snapshot = prepareVersionedSaveSnapshot(bill);
    expect(resolveFinancialBill(snapshot.payload)).toMatchObject({ kind: 'v2', result: { status: 'incomplete', settlements: null } });
  });
});
