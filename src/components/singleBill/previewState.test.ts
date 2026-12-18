import { describe, expect, it } from 'vitest';
import type { BillSession, Member } from '../../types/bill';
import { getPreviewPaymentState, isPreviewReady, legacyLedgerScope, remainingPreviewTransfers, previewTransferKey, resolvePreviewViewer, shouldRenderNeoSingleBill } from './previewState';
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

describe('authoritative SINGLE payment summary', () => {
  const account = 'account-a';
  const scope = legacyLedgerScope(bill, account, 1, 'document');
  if (!scope) throw new Error('Missing fixture ledger scope');
  const row = { ...transfer, key: 'server-key', status: 'confirmed' as const,
    payerUserId: 'account-b', receiverUserId: account, canReport: false, canConfirm: true };
  const expected = (rows: typeof row[]) => remainingPreviewTransfers(bill, [transfer], account, scope, { scope, rows });

  it('only removes an exactly matched confirmed transfer', () => {
    expect(expected([row])).toEqual({ remaining: [], verified: true });
    for (const rows of [[], [row, row], [{ ...row, amount: 50.01 }], [{ ...row, fromMemberId: 'other' }]]) {
      expect(expected(rows)).toEqual({ remaining: [transfer], verified: false });
    }
  });

  it('keeps partially confirmed and locked transfers outstanding', () => {
    const other = { ...transfer, fromMemberId: 'c', amount: 25 };
    const rows = [row, { ...row, ...other, status: 'legacy_locked' as const }];
    expect(remainingPreviewTransfers(bill, [transfer, other], account, scope, { scope, rows }))
      .toEqual({ remaining: [other], verified: true });
  });

  it('rejects stale account, session, bill, share and document scopes without trusting legacy metadata', () => {
    const optimistic = { ...bill, transfer_confirmations: {
      [previewTransferKey(transfer)]: { payerConfirmed: true, receiverConfirmed: true },
    } };
    const stale = [
      legacyLedgerScope(bill, 'account-b', 1, 'document'),
      legacyLedgerScope(bill, account, 2, 'document'),
      legacyLedgerScope({ ...bill, id: 'another' }, account, 1, 'document'),
      legacyLedgerScope({ ...bill, shareId: 'share', isSharedBill: true }, account, 1, 'document'),
      legacyLedgerScope(bill, account, 1, 'edited'),
    ];
    for (const key of stale) {
      expect(remainingPreviewTransfers(optimistic, [transfer], account, key, { scope, rows: [row] }))
        .toEqual({ remaining: [transfer], verified: false });
    }
    expect(remainingPreviewTransfers(optimistic, [transfer], account, scope, null).remaining).toEqual([transfer]);
    expect(remainingPreviewTransfers(optimistic, [transfer], null, null, null).remaining).toEqual([]);
  });
});
