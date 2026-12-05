import { projectFinancialBill } from '../utils/financialAdapter';
import { calculateFinancialV2, CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
import { assertStrictFinancialTransport } from '../utils/financialTransport';
import type { FinancialPaymentContext } from './financialPaymentV2';

// A projection alone is never proof of a server-acknowledged save.
// This owner-only boundary remains closed until the V2 save path supplies an ack.
export type WorkspacePaymentContext = FinancialPaymentContext & { snapshotRevision: string };
export interface WorkspacePaymentEvidence {
  actorId: string | null;
  bill: unknown;
  ready: boolean;
  save?: { status: string; ownerId?: string; billId?: string; revision?: string } | null;
}

export function workspacePaymentContext(evidence: WorkspacePaymentEvidence): WorkspacePaymentContext | null {
  const { actorId, bill, ready, save } = evidence;
  if (!ready || !actorId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(actorId) || !bill || typeof bill !== 'object' || Array.isArray(bill)) return null;
  const b = bill as Record<string, unknown>;
  if (b.calculationVersion !== CALCULATION_VERSION_V2 || b.user_id !== actorId || b.isSharedBill || b.__historyProjection ||
      typeof b.id !== 'string' || !b.id.trim() || new TextEncoder().encode(b.id).length > 200 ||
      save?.status !== 'saved' || save.ownerId !== actorId || save.billId !== b.id) return null;
  try {
    const revision = JSON.stringify(b);
    if (save.revision !== revision) return null;
    // Do not normalize incoming numbers or silently repair malformed data.
    const payload: unknown = JSON.parse(revision);
    assertStrictFinancialTransport(payload);
    const projection = projectFinancialBill(payload);
    if (projection.kind !== 'v2' || calculateFinancialV2(projection.input).status !== 'complete') return null;
    return { actorId, billId: b.id, isOwner: true, financialInput: projection.input, snapshotRevision: revision };
  } catch { return null; }
}
