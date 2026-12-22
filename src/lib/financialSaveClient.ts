import { writableDocument } from './financialWritableDocument';
import { resolveFinancialBill } from '../utils/financialAdapter';
import { minorUnitsToCheckedNumber } from '../utils/financialMoney';
import { captureStrictVersionedSaveSnapshot } from '../utils/financialSaveSnapshot';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && uuid.test(v);
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Invalid save acknowledgement');
  return v as Record<string, unknown>;
};
export type FinancialSaveRequest = Readonly<{
  ownerId: string; requestId: string; billId: string; title: string;
  expectedSaveRevision: string | null; revision: string;
  payload: Readonly<Record<string, unknown>>;
}>;
export function createFinancialSaveRequest(ownerId: string, document: unknown,
  expectedSaveRevision: string | null, requestId: string): FinancialSaveRequest {
  if (!isUuid(ownerId) || !isUuid(requestId) || (expectedSaveRevision !== null && !isUuid(expectedSaveRevision))) throw new Error('Invalid save identity');
  const snapshot = captureStrictVersionedSaveSnapshot(document);
  const title = snapshot.payload.title;
  if (typeof title !== 'string' || !title.trim() || Array.from(title).length > 500) throw new Error('Invalid bill title');
  if (snapshot.payload.user_id !== undefined && snapshot.payload.user_id !== ownerId) throw new Error('Invalid bill owner');
  return Object.freeze({ ownerId, requestId, billId: snapshot.billId, title, expectedSaveRevision,
    revision: snapshot.revision, payload: snapshot.payload });
}
export function parseFinancialSaveAcknowledgement(value: unknown, request: FinancialSaveRequest) {
  const a = record(value);
  if (a.billId !== request.billId || a.ownerId !== request.ownerId || a.requestId !== request.requestId ||
    a.calculationVersion !== CALCULATION_VERSION_V2 || !isUuid(a.saveRevisionToken) || !isUuid(a.revisionToken) ||
    typeof a.revisionNumber !== 'string' || !/^[1-9][0-9]*$/.test(a.revisionNumber)) throw new Error('Invalid save acknowledgement');
  const data = record(a.data);
  if (data.id !== request.billId || data.user_id !== request.ownerId || data.title !== request.title) throw new Error('Invalid saved document');
  const saved = captureStrictVersionedSaveSnapshot(data);
  const summary = record(a.summary);
  if (summary.title !== request.title || summary.currency !== data.currency || typeof summary.total !== 'number' || !Number.isFinite(summary.total) || summary.total < 0 || typeof summary.memberCount !== 'number' || !Number.isSafeInteger(summary.memberCount) || summary.memberCount < 0) throw new Error('Invalid save summary');
  if (request.expectedSaveRevision === null) {
    // A create acknowledgement must describe the exact new document and totals.
    // The server may remove transport-only metadata and order JSON keys differently.
    if (writableDocument(saved.payload, request.ownerId, request.billId, request.title) !==
        writableDocument(request.payload, request.ownerId, request.billId, request.title)) throw new Error('Created document mismatch');
    const resolved = resolveFinancialBill(saved.payload);
    if (resolved.kind !== 'v2' || !resolved.result.totals ||
        summary.total !== minorUnitsToCheckedNumber(resolved.result.totals.total, resolved.result.currency) ||
        summary.memberCount !== new Set([...((data.members ?? []) as { id: string }[]),
          ...((data.timelineMembers ?? []) as { id: string }[])].map(member => member.id)).size) throw new Error('Created summary mismatch');
  }
  return Object.freeze({ requestId: request.requestId, billId: request.billId, ownerId: request.ownerId,
    saveRevisionToken: a.saveRevisionToken, revisionToken: a.revisionToken, revisionNumber: a.revisionNumber,
    data: saved.payload, summary: Object.freeze({ ...summary }) });
}
export interface FinancialSaveTransport {
  enabled: boolean;
  accountId: () => Promise<string | null>;
  sessionEpoch: () => number;
  write: (args: { p_bill_id: string; p_title: string; p_data: Readonly<Record<string, unknown>>; p_expected_save_revision: string | null; p_request_id: string }) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
}
export type FinancialSaveOutcome =
  | { status: 'saved'; acknowledgement: ReturnType<typeof parseFinancialSaveAcknowledgement> }
  | { status: 'conflict' | 'rejected' | 'unknown' | 'cancelled' | 'busy'; request: FinancialSaveRequest };

/** Explicit requests only: never rebase a stale draft or generate a new ID on retry.
 * A caller must retain the exact request on an unknown outcome and reconcile before saving newer drafts.
 * Not a durable outbox; no automatic retry or store mutation. */
export function createFinancialSaveClient(transport: FinancialSaveTransport) {
  const active = new Set<string>();
  const uncertain = new Map<string, FinancialSaveRequest>();
  return {
    async save(request: FinancialSaveRequest): Promise<FinancialSaveOutcome> {
      const key = `${request.ownerId}:${request.billId}`;
      if (!transport.enabled) return { status: 'rejected', request };
      if (active.has(key)) return { status: 'busy', request };
      const prior = uncertain.get(key);
      if (prior && (prior.requestId !== request.requestId || prior.revision !== request.revision || prior.expectedSaveRevision !== request.expectedSaveRevision || prior.title !== request.title)) return { status: 'busy', request };
      active.add(key);
      const epoch = transport.sessionEpoch();
      let dispatched = false;
      try {
        if (await transport.accountId() !== request.ownerId || transport.sessionEpoch() !== epoch) return { status: 'cancelled', request };
        dispatched = true;
        const result = await transport.write({ p_bill_id: request.billId, p_title: request.title, p_data: request.payload,
          p_expected_save_revision: request.expectedSaveRevision, p_request_id: request.requestId });
        if (await transport.accountId() !== request.ownerId || transport.sessionEpoch() !== epoch) {
          uncertain.set(key, request); return { status: 'cancelled', request };
        }
        if (result.error) {
          if (result.error.code === '40001') { uncertain.delete(key); return { status: 'conflict', request }; }
          if (['22023', '42501'].includes(result.error.code ?? '')) { uncertain.delete(key); return { status: 'rejected', request }; }
          uncertain.set(key, request); return { status: 'unknown', request };
        }
        const acknowledgement = parseFinancialSaveAcknowledgement(result.data, request);
        uncertain.delete(key);
        return { status: 'saved', acknowledgement };
      } catch {
        if (dispatched) uncertain.set(key, request);
        return { status: dispatched ? 'unknown' : 'cancelled', request };
      } finally { active.delete(key); }
    },
  };
}
