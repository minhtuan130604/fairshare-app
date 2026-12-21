import { describe, it, expect } from 'vitest';
import { versionedReportMetrics, versionedReportMinorMetrics } from './financialReportMetrics';
const bill = () => ({ calculationVersion: 'fairshare-financial-v2.0.0', mode: 'SINGLE', currency: 'RUB', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', user_id: 'owner', title: 'Dinner', members: [{ id: 'a', userId: 'owner', name: 'Owner' }, { id: 'b', userId: 'other', name: 'Owner' }], items: [{ id: 'i', price: '0.03', quantity: '1', assignedMemberIds: ['a','b'] }], paidByMemberId: 'a', tipPercent: '0', taxPercent: '0' });
describe('versioned report metrics', () => {
  it('uses exact minor-unit allocation and declared currency', () => expect(versionedReportMetrics(bill(), 'owner')).toEqual({ currency: 'RUB', total: 0.03, share: 0.02 }));
  it('exposes the same allocation as exact bigint minor units for aggregation', () => expect(versionedReportMinorMetrics(bill(), 'owner')).toEqual({ currency: 'RUB', totalMinor: 3n, shareMinor: 2n }));
  it('rejects unknown owners', () => expect(versionedReportMetrics(bill(), 'other')).toBeNull());
  it('does not guess identity from names', () => expect(versionedReportMetrics({ ...bill(), members: [{ id: 'a', name: 'Owner' }, { id: 'b', name: 'Owner' }] }, 'owner')).toBeNull());
  it('withholds incomplete and unsupported bills', () => {
    expect(versionedReportMetrics({ ...bill(), paidByMemberId: 'missing' }, 'owner')).toBeNull();
    expect(versionedReportMetrics({ ...bill(), calculationVersion: 'unknown' }, 'owner')).toBeNull();
  });
  it('rejects ambiguous account claims', () => expect(versionedReportMetrics({ ...bill(), members: [{ id: 'a', userId: 'owner' }, { id: 'b', userId: 'owner' }] }, 'owner')).toBeNull());
  it('rejects conflicting duplicate catalog identities in both helpers', () => {
    const duplicate = { ...bill(), members: [{ id: 'a', userId: 'owner' }, { id: 'b', userId: 'other' }], timelineMembers: [{ id: 'a', user_id: 'other' }] };
    expect(versionedReportMetrics(duplicate, 'owner')).toBeNull();
    expect(versionedReportMinorMetrics(duplicate, 'owner')).toBeNull();
  });
  it('accepts a consistent member repeated across catalogs', () => {
    const repeated = { ...bill(), timelineMembers: [{ id: 'a', user_id: 'owner' }] };
    expect(versionedReportMinorMetrics(repeated, 'owner')).toEqual({ currency: 'RUB', totalMinor: 3n, shareMinor: 2n });
  });
});
