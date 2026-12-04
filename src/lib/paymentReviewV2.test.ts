import { describe, expect, it } from 'vitest';
import { parsePaymentLedgerV2, paymentActionV2, paymentViewKey, paymentSnapshotMatches } from './paymentReviewV2';
const payer = '11111111-1111-4111-8111-111111111111';
const receiver = '22222222-2222-4222-8222-222222222222';
const token = '33333333-3333-4333-8333-333333333333';
function fixture() {
  return {
    billId: 'bill', revisionToken: token, revisionNumber: 2, currency: 'RUB', consentRequired: false,
    bill: { id: 'bill', title: 'Meal', currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', members: [{ id: 'a', name: 'A', userId: payer }, { id: 'b', name: 'B', userId: receiver }], paidByMemberId: 'b', taxPercent: 0, tipPercent: 0, items: [{ id: 'i', name: 'Item', price: 100, quantity: 1, assignedMemberIds: ['a'] }] },
    transfers: [{ key: 'a>b:100', fromMemberId: 'a', toMemberId: 'b', amount: 100, status: 'pending', source: 'none', locked: false, historicalReviewRequired: false, payerIdentityVerified: false, receiverIdentityVerified: false, payerConsented: false, receiverConsented: false, payerUserId: payer, receiverUserId: receiver, authorizationReady: true, canReport: true, canConfirm: false }],
  };
}
describe('simplified SQL 125 payment ledger', () => {
  it('accepts eligible account claims without requiring separate verification or consent', () => {
    const row = parsePaymentLedgerV2(fixture(), 'bill', payer)[0];
    expect(row.server?.revisionToken).toBe(token);
    expect(row.server?.fromName).toBe('A');
    expect(row.server?.currency).toBe('RUB');
    expect(paymentActionV2(row, payer)).toBe('report');
  });
  it('requires the simplified API contract and exact bill identity', () => {
    const data = fixture(); data.consentRequired = true;
    expect(() => parsePaymentLedgerV2(data, 'bill', payer)).toThrow();
    expect(() => parsePaymentLedgerV2(fixture(), 'other', payer)).toThrow();
  });
  it('rejects invalid revision tokens', () => {
    const data = fixture(); data.revisionToken = 'invalid';
    expect(() => parsePaymentLedgerV2(data, 'bill', payer)).toThrow();
  });
  it('rejects a payer action flag for an unrelated viewer', () => {
    expect(() => parsePaymentLedgerV2(fixture(), 'bill', receiver)).toThrow();
  });
  it('allows the recipient to confirm only a reported payment', () => {
    const data = fixture(); Object.assign(data.transfers[0], { status: 'reported', source: 'v2', canReport: false, canConfirm: true });
    const row = parsePaymentLedgerV2(data, 'bill', receiver)[0];
    expect(paymentActionV2(row, receiver)).toBe('confirm');
    expect(paymentActionV2(row, payer)).toBe('cancel_report');
    expect(paymentActionV2(row, 'outsider')).toBeNull();
  });
  it('preserves current legacy confirmations without unlocking them', () => {
    const data = fixture(); Object.assign(data.transfers[0], { status: 'confirmed', source: 'legacy', locked: true, canReport: false });
    const row = parsePaymentLedgerV2(data, 'bill', receiver)[0];
    expect(row.status).toBe('confirmed');
    expect(row.server?.historical).toBe(false);
    expect(paymentActionV2(row, receiver)).toBeNull();
  });
  it('rejects action flags on historical locks', () => {
    const data = fixture(); Object.assign(data.transfers[0], { locked: true, historicalReviewRequired: true });
    expect(() => parsePaymentLedgerV2(data, 'bill', payer)).toThrow();
  });
  it('blocks locked historical transfers and incomplete account claims', () => {
    const data = fixture(); Object.assign(data.transfers[0], { status: 'legacy_locked', locked: true, historicalReviewRequired: true, canReport: false });
    expect(paymentActionV2(parsePaymentLedgerV2(data, 'bill', payer)[0], payer)).toBeNull();
    const missing = fixture(); Object.assign(missing.transfers[0], { payerUserId: null, authorizationReady: false, canReport: false });
    expect(paymentActionV2(parsePaymentLedgerV2(missing, 'bill', payer)[0], payer)).toBeNull();
  });
  it('disables actions while local prices, assignments or identities differ from the server', () => {
    const data = fixture(), row = parsePaymentLedgerV2(data, 'bill', payer)[0];
    expect(paymentSnapshotMatches(row, paymentViewKey(data.bill))).toBe(true);
    data.bill.items[0].price = 200;
    expect(paymentSnapshotMatches(row, paymentViewKey(data.bill))).toBe(false);
    data.bill.items[0].price = 100; data.bill.items[0].assignedMemberIds = ['b'];
    expect(paymentSnapshotMatches(row, paymentViewKey(data.bill))).toBe(false);
    data.bill.items[0].assignedMemberIds = ['a']; data.bill.members[0].userId = receiver;
    expect(paymentSnapshotMatches(row, paymentViewKey(data.bill))).toBe(false);
  });
  it('does not require another ledger request for member names or avatars', () => {
    const data = fixture(), row = parsePaymentLedgerV2(data, 'bill', payer)[0];
    data.bill.members[0].name = 'Renamed';
    Object.assign(data.bill.members[0], { avatar_url: 'https://example.test/a' });
    expect(paymentSnapshotMatches(row, paymentViewKey(data.bill))).toBe(true);
  });
  it('detects changed timeline payer and item values', () => {
    const data = fixture();
    const bill = { ...data.bill, mode: 'TIMELINE', expenses: [{ id: 'leg', title: 'Dinner', payerId: 'b', participantIds: ['a','b'], taxPercent: 0, tipPercent: 0, items: data.bill.items }] };
    const before = paymentViewKey(bill);
    expect(before).not.toBeNull();
    bill.expenses[0].payerId = 'a';
    expect(paymentViewKey(bill)).not.toBe(before);
  });
});
