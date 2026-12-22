import { writableDocument } from './financialWritableDocument';
import { createFinancialSaveRequest, type FinancialSaveOutcome, type FinancialSaveRequest } from './financialSaveClient';
import { captureStrictVersionedSaveSnapshot } from '../utils/financialSaveSnapshot';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid financial recovery record');
  return value as Record<string, unknown>;
};

/** A fresh document/token pair, not a token to attach to an older local draft. */
export function parseVersionedSaveBaseline(value: unknown, ownerId: string, billId: string) {
  const row = object(value);
  if (row.id !== billId || row.user_id !== ownerId || !uuid.test(ownerId) ||
      typeof row.save_revision_token !== 'string' || !uuid.test(row.save_revision_token)) throw new Error('Invalid owned financial baseline');
  const data = object(row.data);
  if (data.id !== billId || data.user_id !== ownerId || data.title !== row.title || typeof row.title !== 'string') throw new Error('Invalid baseline document');
  const snapshot = captureStrictVersionedSaveSnapshot(data);
  return Object.freeze({ ownerId, billId, saveRevisionToken: row.save_revision_token, snapshot });
}
export type VersionedSaveBaseline = ReturnType<typeof parseVersionedSaveBaseline>;
export type FinancialRecoveryEntry = Readonly<{
  status: 'pending' | 'saved' | 'conflict' | 'rejected';
  request: FinancialSaveRequest;
}>;
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type LockPort = <T>(key: string, task: () => Promise<T>) => Promise<T | undefined>;
const keyFor = (owner: string, bill: string) => `fairshare_financial_outbox_v1:${encodeURIComponent(owner)}:${encodeURIComponent(bill)}`;
function canonicalRequest(value: unknown): FinancialSaveRequest {
  const r = object(value);
  if (typeof r.ownerId !== 'string' || typeof r.requestId !== 'string' ||
      (r.expectedSaveRevision !== null && typeof r.expectedSaveRevision !== 'string')) throw new Error('Invalid recovery identity');
  const request = createFinancialSaveRequest(r.ownerId, r.payload, r.expectedSaveRevision, r.requestId);
  if (r.billId !== request.billId || r.title !== request.title || r.revision !== request.revision) throw new Error('Recovery request mismatch');
  return request;
}
const sameRequest = (a: FinancialSaveRequest, b: FinancialSaveRequest) => a.ownerId === b.ownerId &&
  a.billId === b.billId && a.requestId === b.requestId && a.expectedSaveRevision === b.expectedSaveRevision &&
  a.title === b.title && a.revision === b.revision;

/** Write-ahead local outbox. No automatic replay, rebase or acknowledgement hydration.
 * Web Locks serialize cooperating tabs; unsupported browsers fail closed.
 * Terminal entries remain until explicitly reconciled/cleared by the caller. */
export function createFinancialSaveRecovery(storage: StoragePort, lock: LockPort) {
  const read = (owner: string, bill: string): FinancialRecoveryEntry | null => {
    const raw = storage.getItem(keyFor(owner, bill));
    if (raw === null) return null;
    const entry = object(JSON.parse(raw));
    if (entry.status !== 'pending' && entry.status !== 'saved' && entry.status !== 'conflict' && entry.status !== 'rejected') throw new Error('Invalid recovery status');
    const request = canonicalRequest(entry.request);
    if (request.ownerId !== owner || request.billId !== bill) throw new Error('Recovery scope mismatch');
    return Object.freeze({ status: entry.status, request });
  };
  const persist = (entry: FinancialRecoveryEntry) => {
    const key = keyFor(entry.request.ownerId, entry.request.billId);
    const raw = JSON.stringify(entry);
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) throw new Error('Recovery write not verified');
  };
  async function save(input: FinancialSaveRequest, valid: () => boolean,
    dispatch: (request: FinancialSaveRequest) => Promise<FinancialSaveOutcome>,
    onPrepared?: (request: FinancialSaveRequest) => void): Promise<FinancialSaveOutcome> {
    if (!valid()) return { status: 'cancelled', request: input };
    try {
      const request = canonicalRequest(input);
      const result = await lock(keyFor(request.ownerId, request.billId), async (): Promise<FinancialSaveOutcome> => {
        if (!valid()) return { status: 'cancelled', request };
        const existing = read(request.ownerId, request.billId);
        if (existing && !sameRequest(existing.request, request)) return { status: 'busy', request };
        if (existing?.status === 'conflict' || existing?.status === 'rejected') return { status: existing.status, request };
        if (!existing) {
          persist({ status: 'pending', request });
          // Only after verified durable storage, under the same cross-tab lock.
          if (valid()) onPrepared?.(request);
        }
        if (!valid()) return { status: 'cancelled', request };
        const outcome = await dispatch(existing?.request ?? request);
        if (!valid()) return { status: 'cancelled', request };
        // A replay of an old successful request can fail after deletion/revocation.
        // Never downgrade the previously observed commit or use its token as fresh.
        if (existing?.status !== 'saved' && (outcome.status === 'saved' || outcome.status === 'conflict' || outcome.status === 'rejected')) {
          persist({ status: outcome.status, request });
        }
        return outcome;
      });
      return result ?? { status: 'busy', request };
    } catch { return { status: 'unknown', request: input }; }
  }
  return {
    read, save,
    async clear(owner: string, bill: string, requestId: string, valid: () => boolean, verified?: FinancialRecoveryEntry): Promise<boolean> {
      if (!valid()) return false;
      try {
        return (await lock(keyFor(owner, bill), async () => {
          if (!valid()) return false;
          const entry = read(owner, bill);
          if (!entry || entry.request.requestId !== requestId || entry.status === 'pending') return false;
          if (verified && (entry.status !== 'saved' || verified.status !== 'saved' || !sameRequest(entry.request, verified.request))) return false;
          const key = keyFor(owner, bill);
          storage.removeItem(key);
          return storage.getItem(key) === null;
        })) === true;
      } catch { return false; }
    },
  };
}

// Storage events only fire in other tabs. Same-tab consumers refresh from the
// outbox after edits, retries and cleanup without starting another write.
export const FINANCIAL_RECOVERY_CHANGE_EVENT = 'fairshare:financial-recovery-change';
export function notifyFinancialRecoveryChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FINANCIAL_RECOVERY_CHANGE_EVENT));
}

export const financialSaveRecovery = createFinancialSaveRecovery({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: key => localStorage.removeItem(key),
}, async <T>(key: string, task: () => Promise<T>): Promise<T | undefined> => {
  if (typeof navigator === 'undefined' || !navigator.locks) return undefined;
  return navigator.locks.request(key, { ifAvailable: true }, lock => lock ? task() : undefined);
});

/** A new create can outlive the five-entry local History cache, or a crash
 * between the outbox write and workspace persistence. Recover only exact
 * owner-scoped create requests; enumeration does not dispatch or clear them. */
export function readNewBillRecoveries(owner: string, storage: Storage = localStorage): FinancialRecoveryEntry[] {
  const prefix = keyFor(owner, '');
  const reader = createFinancialSaveRecovery(storage, async () => undefined);
  const entries: FinancialRecoveryEntry[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const entry = reader.read(owner, decodeURIComponent(key.slice(prefix.length)));
      if (entry?.request.expectedSaveRevision === null) entries.push(entry);
    } catch { /* Leave unreadable records untouched; never invent a replacement. */ }
  }
  return entries;
}

// Compare the complete writable document, not a financial-only projection or
// JSON.stringify insertion order. Only SQL233-managed top-level fields differ.
/** Match only a full, strict owned document, never a History projection. */
export function matchesVersionedBaseline(baseline: VersionedSaveBaseline, current: unknown): boolean {
  try {
    const local = captureStrictVersionedSaveSnapshot(current).payload;
    const remote = baseline.snapshot.payload;
    const { ownerId, billId } = baseline;
    if (local.id !== billId || local.user_id !== ownerId || local.title !== remote.title ||
        remote.id !== billId || remote.user_id !== ownerId || typeof remote.title !== 'string') return false;
    return writableDocument(local, ownerId, billId, remote.title) ===
      writableDocument(remote, ownerId, billId, remote.title);
  } catch { return false; }
}
/** An acknowledgement alone is not evidence that the current cloud row still
 * contains this request. A mismatch retains the entire recovery record. */
export function matchesRecoveredDocument(entry: FinancialRecoveryEntry, baseline: VersionedSaveBaseline,
  current: unknown): boolean {
  try {
    const r = entry.request;
    if (entry.status !== 'saved' || baseline.ownerId !== r.ownerId || baseline.billId !== r.billId ||
        baseline.snapshot.payload.title !== r.title || !matchesVersionedBaseline(baseline, current)) return false;
    return writableDocument(baseline.snapshot.payload, r.ownerId, r.billId, r.title) ===
      writableDocument(r.payload, r.ownerId, r.billId, r.title);
  } catch { return false; }
}
