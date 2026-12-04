import { CALCULATION_VERSION_V2 } from './financialEngineV2';
import { resolveFinancialBill } from './financialAdapter';
import { assertStrictFinancialTransport, FinancialTransportError, prepareFinancialTransport } from './financialTransport';

/** Preparation only: no write authority, no legacy conversion, no server CAS. */
export interface VersionedSaveSnapshot {
  readonly billId: string;
  readonly revision: string;
  /** Detached JSON snapshot; nested values are frozen at runtime. */
  readonly payload: Readonly<Record<string, unknown>>;
}

function requireVersion(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new FinancialTransportError('bill', 'Expected an object');
  }
  const bill = value as Record<string, unknown>;
  if (bill.calculationVersion !== CALCULATION_VERSION_V2) {
    throw new FinancialTransportError('calculationVersion', 'Explicit supported V2 version required');
  }
  if (typeof bill.id !== 'string' || !bill.id.trim()) {
    throw new FinancialTransportError('id', 'Expected a bill ID');
  }
  if (bill.isSharedBill || bill.__historyProjection) {
    throw new FinancialTransportError('bill', 'Read-only document cannot be prepared for saving');
  }
  return bill;
}

function freezeJson(value: unknown): void {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeJson);
    Object.freeze(value);
  }
}

/** Validate an already strict document; never coerce numbers from a remote read.
 * Projection errors are rejected. Semantic incomplete results remain drafts,
 * not payment authority. Server limits, ownership and revision CAS are separate.
 */
export function captureStrictVersionedSaveSnapshot(value: unknown): VersionedSaveSnapshot {
  const bill = requireVersion(value);
  assertStrictFinancialTransport(bill);
  const revision = JSON.stringify(bill);
  const payload = requireVersion(JSON.parse(revision));
  assertStrictFinancialTransport(payload);
  if (payload.id !== bill.id) throw new FinancialTransportError('id', 'Serialized bill ID changed');
  const resolution = resolveFinancialBill(payload);
  if (resolution.kind === 'invalid') {
    const issue = resolution.issues[0];
    throw new FinancialTransportError(issue.path, issue.message);
  }
  if (resolution.kind !== 'v2') throw new FinancialTransportError('calculationVersion', 'Expected V2 result');
  freezeJson(payload);
  return Object.freeze({ billId: payload.id as string, revision, payload });
}

/** Trusted local draft only. Normalize BEFORE capturing the payload/revision.
 * Keep the existing raw comparison fingerprint and legacy save path unchanged.
 */
export function prepareVersionedSaveSnapshot(value: unknown): VersionedSaveSnapshot {
  return captureStrictVersionedSaveSnapshot(prepareFinancialTransport(requireVersion(value)));
}
