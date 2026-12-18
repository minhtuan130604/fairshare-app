import type { BillSession, Member, SettlementTransaction } from '../../types/bill';
import type { SecureTransfer } from '../../lib/securePayments';
import { settlementKey } from '../../utils/settlementKeys';

export function shouldRenderNeoSingleBill(bill: BillSession | null | undefined, _userId: string | undefined, previewFlag: string | null): boolean {
  return Boolean(bill && previewFlag !== '0' && bill.mode !== 'TIMELINE' && !bill.expenses?.length);
}


type MemberIdentity = Member & { userId?: string; user_id?: string };
type ViewerIdentity = { id: string; email?: string };

export function resolvePreviewViewer(members: Member[], user?: ViewerIdentity): string | undefined {
  if (!user?.id) return undefined;
  const matches = members.filter((member: MemberIdentity) =>
    member.id === user.id || member.userId === user.id || member.user_id === user.id);
  if (matches.length !== 0) return matches.length === 1 ? matches[0].id : undefined;
  // An email or display name in an editable bill is not verified identity.
  // Historical guests must accept an explicit guest claim first.
  return undefined;
}

// Same transfer-key format as the existing DebtSettlementFlow; do not change the ledger.
export function previewTransferKey(transfer: SettlementTransaction): string {
  return settlementKey(transfer);
}

export function getPreviewPaymentState(bill: BillSession, transfer: SettlementTransaction): 'pending' | 'reported' | 'confirmed' {
  const state = bill.transfer_confirmations?.[previewTransferKey(transfer)];
  if (state?.payerConfirmed && state.receiverConfirmed) return 'confirmed';
  return state?.payerConfirmed ? 'reported' : 'pending';
}

export type LegacyLedgerSnapshot = { scope: string; rows: readonly SecureTransfer[] };
export type LegacyLedgerListener = (snapshot: LegacyLedgerSnapshot | null) => void;

export function legacyLedgerScope(bill: BillSession, accountId: string | null, epoch: number, documentKey: string | null): string | null {
  if (!accountId || !documentKey) return null;
  return JSON.stringify([accountId, epoch, bill.id, bill.user_id ?? null, bill.isSharedBill ?? false, bill.shareId ?? null, documentKey]);
}

/** A rounded legacy transfer key is not enough to identify a current payment. */
export function remainingPreviewTransfers(bill: BillSession, transfers: SettlementTransaction[],
  accountId: string | null, scope: string | null, snapshot: LegacyLedgerSnapshot | null) {
  if (!accountId) {
    return { remaining: transfers.filter(transfer => getPreviewPaymentState(bill, transfer) !== 'confirmed'), verified: true };
  }
  if (!scope || snapshot?.scope !== scope) return { remaining: transfers, verified: false };
  const viewer = resolvePreviewViewer(bill.members, { id: accountId });
  let verified = true;
  const remaining = transfers.filter(transfer => {
    const matches = snapshot.rows.filter(row => row.fromMemberId === transfer.fromMemberId && row.toMemberId === transfer.toMemberId);
    const row = matches[0];
    const valid = matches.length === 1 && Number.isFinite(row.amount) && Math.abs(row.amount - transfer.amount) <= 0.000001;
    const actorMatches = valid && (transfer.fromMemberId !== viewer || row.payerUserId === accountId) &&
      (transfer.toMemberId !== viewer || row.receiverUserId === accountId);
    if (!actorMatches) verified = false;
    return !actorMatches || row.status !== 'confirmed';
  });
  return { remaining, verified };
}

export function isPreviewReady(bill: BillSession): boolean {
  const members = new Set((bill.members ?? []).map(member => member.id));
  return Boolean(bill.items?.length && members.has(bill.paidByMemberId)
    && bill.items.every(item => Number.isFinite(item.price) && item.price >= 0
      && Number.isFinite(item.quantity) && item.quantity > 0
      && Array.isArray(item.assignedMemberIds)
      && item.assignedMemberIds.length > 0
      && new Set(item.assignedMemberIds).size === item.assignedMemberIds.length
      && item.assignedMemberIds.every(id => members.has(id))));
}
