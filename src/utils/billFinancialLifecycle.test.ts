import { describe, expect, it } from 'vitest';
import type { BillSession } from '../types/bill';
import { financialSaveRevision, isVersionedBill } from './billFinancialLifecycle';

const bill: BillSession = { id: 'b', title: '', date: '', currency: 'RUB', mode: 'SINGLE',
  members: [], items: [], paidByMemberId: '', taxPercent: 0, tipPercent: 0, splitMode: 'ITEMIZED',
  expenses: [{ id: 'e', title: '', time: '', payerId: '', participantIds: [], items: [], taxPercent: 0, tipPercent: 0, taxBase: 'SUBTOTAL_PLUS_SERVICE' }] };

describe('financial version lifecycle boundary', () => {
  it('retains the legacy mode normalization', () => {
    expect(JSON.parse(financialSaveRevision(bill)).mode).toBe('TIMELINE');
  });
  it('preserves explicit versioned mode and nested VAT policy', () => {
    const versioned = { ...bill, calculationVersion: 'fairshare-financial-v2.0.0', taxBase: 'SUBTOTAL' };
    expect(JSON.parse(financialSaveRevision(versioned))).toEqual(versioned);
  });
  it('does not repair missing mode or expenses on a versioned document', () => {
    const versioned = { ...bill, calculationVersion: 'future', mode: undefined, expenses: undefined };
    expect(JSON.parse(financialSaveRevision(versioned))).not.toHaveProperty('mode');
    expect(JSON.parse(financialSaveRevision(versioned))).not.toHaveProperty('expenses');
  });
  it('detects unsupported and malformed declared versions', () => {
    for (const calculationVersion of [null, '', false, 0, 'future']) {
      expect(isVersionedBill({ calculationVersion })).toBe(true);
    }
    expect(isVersionedBill(bill)).toBe(false);
    expect(isVersionedBill(null)).toBe(false);
  });
  it('changes the fingerprint when either VAT policy or version changes', () => {
    const versioned = { ...bill, calculationVersion: 'v2', taxBase: 'SUBTOTAL' };
    expect(financialSaveRevision(versioned)).not.toBe(financialSaveRevision({ ...versioned, taxBase: 'SUBTOTAL_PLUS_SERVICE' }));
    expect(financialSaveRevision(versioned)).not.toBe(financialSaveRevision({ ...versioned, calculationVersion: 'future' }));
  });
});
