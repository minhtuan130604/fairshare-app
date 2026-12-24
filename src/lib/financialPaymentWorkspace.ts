import { projectFinancialBill } from '../utils/financialAdapter';
import { calculateFinancialV2, CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
import { assertStrictFinancialTransport } from '../utils/financialTransport';
import type { FinancialPaymentContext } from './financialPaymentV2';

// Require a verified owner cloud snapshot or a fresh authorized shared-detail read.
// History projections, imported documents and persisted drafts are not evidence.
export type WorkspacePaymentContext = FinancialPaymentContext & { snapshotRevision: string };
export type ReceivedPaymentEvidence = { actorId: string; ownerId: string; billId: string; shareId: string; revision: string };
export interface WorkspacePaymentEvidence {
  actorId: string | null;
  bill: unknown;
  ready: boolean;
  received?: ReceivedPaymentEvidence | null;
  save?: { status: string; ownerId?: string; billId?: string; revision?: string } | null;
}

export function workspacePaymentContext(evidence: WorkspacePaymentEvidence): WorkspacePaymentContext | null {
  const { actorId, bill, ready, save, received } = evidence;
  if (!ready || !actorId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(actorId) || !bill || typeof bill !== 'object' || Array.isArray(bill)) return null;
  const b = bill as Record<string, unknown>;
  if (b.calculationVersion !== CALCULATION_VERSION_V2 || b.__historyProjection ||
      typeof b.id !== 'string' || !b.id.trim() || new TextEncoder().encode(b.id).length > 200) return null;
  const isOwner = b.user_id === actorId && !b.isSharedBill;
  if (isOwner ? (save?.status !== 'saved' || save.ownerId !== actorId || save.billId !== b.id) :
      (!b.isSharedBill || b.user_id === actorId || typeof b.user_id !== 'string' ||
       typeof b.shareId !== 'string' || !b.shareId || !received || received.actorId !== actorId ||
       received.ownerId !== b.user_id || received.billId !== b.id || received.shareId !== b.shareId)) return null;
  try {
    const revision = JSON.stringify(b);
    if ((isOwner ? save?.revision : received?.revision) !== revision) return null;
    // Do not normalize incoming numbers or silently repair malformed data.
    const payload: unknown = JSON.parse(revision);
    assertStrictFinancialTransport(payload);
    const projection = projectFinancialBill(payload);
    if (projection.kind !== 'v2' || calculateFinancialV2(projection.input).status !== 'complete') return null;
    return { actorId, billId: b.id, isOwner, financialInput: projection.input, snapshotRevision: revision };
  } catch { return null; }
}
