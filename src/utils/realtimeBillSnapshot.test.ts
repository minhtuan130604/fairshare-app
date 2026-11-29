import { describe, expect, it } from 'vitest';
import { isRedundantBillUpdate } from './realtimeBillSnapshot';
import type { BillSession } from '../types/bill';

const owner = 'person-a';
const bill = {
  id: 'bill-one', user_id: owner, title: 'Dinner', currency: 'VND',
  mode: 'SINGLE', members: [], items: [], expenses: [],
  transfer_confirmations: { 'a>b:100': { payerConfirmed: true, receiverConfirmed: false } },
  settled_transfers: [],
} as unknown as BillSession;
const local = { currentBill: bill, history: [bill] };
const row = { id: bill.id, user_id: owner, title: bill.title, data: bill,
  transfer_confirmations: bill.transfer_confirmations, settled_transfers: bill.settled_transfers };

describe('Realtime owner update deduplication', () => {
  it('skips only an identical, complete server snapshot', () => {
    expect(isRedundantBillUpdate({ new: row }, local, owner)).toBe(true);
  });
  it('does not skip a remote payment confirmation', () => {
    expect(isRedundantBillUpdate({ new: { ...row, transfer_confirmations: { 'a>b:100': { payerConfirmed: true, receiverConfirmed: true } } } }, local, owner)).toBe(false);
  });
  it('does not skip a remote bill edit', () => {
    expect(isRedundantBillUpdate({ new: { ...row, data: { ...bill, title: 'Updated Dinner' } } }, local, owner)).toBe(false);
  });
  it('does not skip incomplete, unknown or different-owner updates', () => {
    expect(isRedundantBillUpdate({ new: { id: bill.id, user_id: owner } }, local, owner)).toBe(false);
    expect(isRedundantBillUpdate({ new: { ...row, user_id: 'person-b' } }, local, owner)).toBe(false);
    expect(isRedundantBillUpdate({ new: row }, { currentBill: null, history: [] }, owner)).toBe(false);
    expect(isRedundantBillUpdate({ new: { ...row, settled_transfers: ['a>b:100'] } }, local, owner)).toBe(false);
  });
  it('accepts logically equivalent JSONB objects with reordered keys', () => {
    const reordered = { ...bill, transfer_confirmations: bill.transfer_confirmations };
    expect(isRedundantBillUpdate({ new: { ...row, data: reordered } }, local, owner)).toBe(true);
  });
});
