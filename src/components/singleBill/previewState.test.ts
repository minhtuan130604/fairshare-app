import { describe, expect, it } from 'vitest';
import type { BillSession, Member } from '../../types/bill';
import { getPreviewPaymentState, isPreviewReady, previewTransferKey, resolvePreviewViewer, shouldRenderNeoSingleBill } from './previewState';
import { settlementKey } from '../../utils/settlementKeys';

const members: Member[] = [
  { id: 'a', name: 'Alex', email: 'a@example.test', avatarColor: 'bg-blue-500' },
  { id: 'b', name: 'Alex', email: 'b@example.test', avatarColor: 'bg-blue-500' },
];
const transfer = { fromMemberId: 'b', toMemberId: 'a', amount: 50 };
const bill: BillSession = {
  id: 'preview-test', title: 'Fixture', date: '2026-11-20', currency: 'RUB',
  mode: 'SINGLE', splitMode: 'ITEMIZED', members, paidByMemberId: 'a', taxPercent: 0, tipPercent: 0,
  items: [{ id: 'item', name: 'Fixture item', price: 100, quantity: 1, assignedMemberIds: ['a', 'b'] }],
};

describe('Single Bill preview safety', () => {
  it('uses Neo Blue by default with an explicit legacy fallback', () => {
    expect(shouldRenderNeoSingleBill(bill, 'a', null)).toBe(true);
    expect(shouldRenderNeoSingleBill(bill, 'a', '1')).toBe(true);
    expect(shouldRenderNeoSingleBill(bill, 'a', '0')).toBe(false);
    expect(shouldRenderNeoSingleBill({ ...bill, mode: 'TIMELINE' }, 'a', null)).toBe(false);
    expect(shouldRenderNeoSingleBill({ ...bill, isSharedBill: true, user_id: 'b' }, 'a', null)).toBe(true);
    expect(shouldRenderNeoSingleBill({ ...bill, mode: 'SINGLE', expenses: [{ id: 'leg', title: 'Leg', payerId: 'a', participantIds: [], time: '12:00', items: [], taxPercent: 0, tipPercent: 0 }] }, 'a', null)).toBe(false);
    expect(shouldRenderNeoSingleBill(null, 'a', null)).toBe(false);
  });
  it('does not identify a viewer from a duplicate display name', () => {
    expect(resolvePreviewViewer(members, { id: 'unknown' })).toBeUndefined();
    expect(resolvePreviewViewer(members, { id: 'b' })).toBe('b');
  });
  it('does not pick an ambiguous email', () => {
    expect(resolvePreviewViewer([...members, { ...members[1], email: 'a@example.test' }], { id: 'unknown', email: 'a@example.test' })).toBeUndefined();
  });
  it('requires an explicit account identifier, not a matching email', () => {
    expect(resolvePreviewViewer(members, { id: 'unknown', email: ' A@example.test ' })).toBeUndefined();
    expect(resolvePreviewViewer([{ ...members[0], userId: 'verified-uuid' }], { id: 'verified-uuid' })).toBe('a');
  });
  it('distinguishes payment reported from confirmed', () => {
    const key = previewTransferKey(transfer);
    expect(getPreviewPaymentState(bill, transfer)).toBe('pending');
    expect(getPreviewPaymentState({ ...bill, transfer_confirmations: { [key]: { payerConfirmed: true, receiverConfirmed: false } } }, transfer)).toBe('reported');
    expect(getPreviewPaymentState({ ...bill, transfer_confirmations: { [key]: { payerConfirmed: true, receiverConfirmed: true } } }, transfer)).toBe('confirmed');
    expect(getPreviewPaymentState({ ...bill, settled_transfers: [key] }, transfer)).toBe('pending');
    expect(getPreviewPaymentState({ ...bill, transfer_confirmations: { [settlementKey({ ...transfer, amount: 50.00000000000001 })]: { payerConfirmed: true, receiverConfirmed: true } } }, transfer)).toBe('confirmed');
  });
  it('requires a payer and valid assignments before settlement preview', () => {
    expect(isPreviewReady(bill)).toBe(true);
    expect(isPreviewReady({ ...bill, paidByMemberId: 'missing' })).toBe(false);
    expect(isPreviewReady({ ...bill, items: [] })).toBe(false);
    for (const assignedMemberIds of [[], ['missing'], ['a','a']]) {
      expect(isPreviewReady({ ...bill, items: [{ ...bill.items[0], assignedMemberIds }] })).toBe(false);
    }
  });
});
