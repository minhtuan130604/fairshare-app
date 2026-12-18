import { describe, expect, it } from 'vitest';
import type { BillSession } from '../types/bill';
import { financialSaveRevision, hasVerifiedLegacyLedgerRevision, isVersionedBill } from './billFinancialLifecycle';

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

describe('verified legacy ledger revision', () => {
  const owned = { ...bill, user_id: 'owner' };
  const revision = financialSaveRevision(owned);
  it('rejects new drafts, stale save acknowledgements and changed financial content', () => {
    expect(hasVerifiedLegacyLedgerRevision(owned, 'owner', undefined)).toBe(false);
    expect(hasVerifiedLegacyLedgerRevision({ ...owned, taxPercent: 10 }, 'owner', revision)).toBe(false);
    expect(hasVerifiedLegacyLedgerRevision({ ...owned, id: 'another' }, 'owner', revision)).toBe(false);
  });
  it('accepts a matching full owned revision after save or history readback', () => {
    expect(hasVerifiedLegacyLedgerRevision(owned, 'owner', revision)).toBe(true);
    const reopened = JSON.parse(revision) as BillSession;
    expect(hasVerifiedLegacyLedgerRevision(reopened, 'owner', financialSaveRevision(reopened))).toBe(true);
  });
  it('rejects wrong owner, shared bills, projections and versioned documents', () => {
    for (const invalid of [
      { ...owned, user_id: 'other' },
      { ...owned, isSharedBill: true },
      { ...owned, __historyProjection: true },
      { ...owned, calculationVersion: 'future' },
    ]) {
      expect(hasVerifiedLegacyLedgerRevision(invalid, 'owner', financialSaveRevision(invalid))).toBe(false);
    }
  });
});
