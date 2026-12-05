import { createJSONStorage } from 'zustand/middleware';
import type { BillSession, BillMode, MemberGroup } from '../types/bill';
import { normalizeHistoryBills, sanitizeBillForLocalStorage, stripBase64Images } from './billSnapshot';

export type BillPersistenceOwner =
  | { kind: 'account'; id: string }
  | { kind: 'guest' };

export const persistenceOwnerMatches = (owner: unknown, userId?: string): owner is BillPersistenceOwner =>
  Boolean(owner && typeof owner === 'object' && (
    userId
      ? (owner as BillPersistenceOwner).kind === 'account' && (owner as { id?: string }).id === userId
      : (owner as BillPersistenceOwner).kind === 'guest'
  ));

export const billBelongsToPersistenceOwner = (bill: unknown, userId?: string): bill is BillSession => {
  if (!bill || typeof bill !== 'object' || Array.isArray(bill)) return false;
  const candidate = bill as BillSession;
  if (typeof candidate.id !== 'string' || !candidate.id ||
      !Array.isArray(candidate.members) || !Array.isArray(candidate.items) ||
      (candidate.expenses !== undefined && !Array.isArray(candidate.expenses))) return false;
  // A received bill remains valid only as an explicitly read-only shared record.
  if (candidate.isSharedBill) return false;
  if (userId) return !candidate.user_id || candidate.user_id === userId;
  return !candidate.user_id;
};

export const filterPersistedBills = (bills: unknown, userId?: string): BillSession[] =>
  Array.isArray(bills)
    ? normalizeHistoryBills(bills.filter((bill): bill is BillSession => billBelongsToPersistenceOwner(bill, userId)))
    : [];

// Keep failed recovery records until their own durable writes are verified.
// A failure in one transition must not become a permanent global lock.
const pendingRecoveryRecords = new Map<string, {
  key: string;
  record: Record<string, unknown>;
}>();

export const recoverySnapshotKey = (snapshot: unknown): string => JSON.stringify(snapshot);

export function readRecoveryRecords(key: string): Record<string, unknown>[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    const records = Array.isArray(parsed) ? parsed : [parsed];
    if (records.some(item =>
      !item || typeof item !== 'object' || Array.isArray(item)
    )) return null;
    return records as Record<string, unknown>[];
  } catch {
    return null;
  }
}

export function financialRecoverySnapshot(persisted: Record<string, unknown>): Record<string, unknown> {
  return {
    currentBill: persisted.currentBill ?? null,
    workspaceDrafts: persisted.workspaceDrafts ?? {},
    history: persisted.history ?? [],
    savedGroups: persisted.savedGroups ?? [],
    persistenceOwner: persisted.persistenceOwner ?? null,
  };
}

function appendRecoveryRecord(key: string, record: Record<string, unknown>): boolean {
  const serializedRecord = recoverySnapshotKey(record);
  const identity = key + ':' + serializedRecord;
  const snapshot = JSON.parse(serializedRecord) as Record<string, unknown>;
  try {
    const previous = readRecoveryRecords(key);
    if (previous === null) throw new Error('Recovery storage cannot be read safely');
    const next = previous.some(item => recoverySnapshotKey(item) === serializedRecord)
      ? previous : [...previous, snapshot];
    const serialized = JSON.stringify(next);
    if (localStorage.getItem(key) !== serialized) localStorage.setItem(key, serialized);
    if (localStorage.getItem(key) !== serialized) throw new Error('Recovery write was not verified');
    pendingRecoveryRecords.delete(identity);
    return true;
  } catch {
    pendingRecoveryRecords.set(identity, { key, record: snapshot });
    return false;
  }
}

export function preserveUnownedPersistence(persisted: Record<string, unknown>): boolean {
  const owner = persisted.persistenceOwner as BillPersistenceOwner | undefined;
  const accountId = owner?.kind === 'account' && typeof owner.id === 'string' && owner.id
    ? owner.id : undefined;
  const key = 'fairshare_bill_recovery:' + (accountId || 'legacy');
  const recovery = financialRecoverySnapshot(persisted);
  if (Array.isArray(persisted.dirtyBills) && persisted.dirtyBills.length > 0) {
    recovery.dirtyBills = persisted.dirtyBills;
  }
  return appendRecoveryRecord(key, recovery);
}

export function retryPendingRecovery(): boolean {
  for (const { key, record } of [...pendingRecoveryRecords.values()]) {
    appendRecoveryRecord(key, record);
  }
  return pendingRecoveryRecords.size === 0;
}

export function readActivePersistence(): { snapshot: Record<string, unknown> | null; failed: boolean } {
  try {
    const raw = localStorage.getItem('fairshare-storage');
    if (raw === null) return { snapshot: null, failed: false };
    const parsed = JSON.parse(raw);
    if (!parsed?.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state)) {
      return { snapshot: null, failed: true };
    }
    return { snapshot: parsed.state, failed: false };
  } catch {
    return { snapshot: null, failed: true };
  }
}

export function recoveryEnvelopeMatches(record: unknown, userId?: string): record is Record<string, unknown> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const envelope = record as Record<string, unknown>;
  if (!persistenceOwnerMatches(envelope.persistenceOwner, userId)) return false;
  return (envelope.currentBill === null || typeof envelope.currentBill === 'object') &&
    Boolean(envelope.workspaceDrafts && typeof envelope.workspaceDrafts === 'object' && !Array.isArray(envelope.workspaceDrafts)) &&
    Array.isArray(envelope.history) && Array.isArray(envelope.savedGroups) &&
    envelope.savedGroups.every(group => group && typeof group === 'object' &&
      !Array.isArray(group) && Array.isArray((group as MemberGroup).members));
}

export function persistedHasRejectedBills(persisted: Record<string, unknown>, userId?: string): boolean {
  const drafts = persisted.workspaceDrafts && typeof persisted.workspaceDrafts === 'object'
    ? Object.values(persisted.workspaceDrafts as Record<string, unknown>) : [];
  const bills = [persisted.currentBill, ...drafts, ...(Array.isArray(persisted.history) ? persisted.history : [])];
  return bills.some(bill => bill != null && !billBelongsToPersistenceOwner(bill, userId));
}

export function makeDurablePersistenceValue(
  owner: BillPersistenceOwner,
  snapshot: { currentBill: BillSession | null; workspaceDrafts: Partial<Record<BillMode, BillSession>>; history: BillSession[]; savedGroups: MemberGroup[] },
  theme: unknown,
): string {
  return JSON.stringify({
    state: {
      persistenceOwner: owner,
      currentBill: sanitizeBillForLocalStorage(snapshot.currentBill),
      workspaceDrafts: Object.fromEntries(Object.entries(snapshot.workspaceDrafts).map(([mode, draft]) => [mode, sanitizeBillForLocalStorage(draft || null)])),
      currency: snapshot.currentBill?.currency ?? 'VND',
      history: snapshot.history.slice(0, 5).map(bill => sanitizeBillForLocalStorage(bill)),
      savedGroups: stripBase64Images(snapshot.savedGroups),
      theme: theme === 'light' || theme === 'dark' ? theme : 'dark',
    },
    version: 0,
  });
}

export function writeDurablePersistence(value: string): boolean {
  try {
    localStorage.setItem('fairshare-storage', value);
    return localStorage.getItem('fairshare-storage') === value;
  } catch {
    return false;
  }
}



export const emptyPersistedBillState: {
  currentBill: BillSession | null;
  workspaceDrafts: Partial<Record<BillMode, BillSession>>;
  history: BillSession[];
  savedGroups: MemberGroup[];
} = {
  currentBill: null,
  workspaceDrafts: {},
  history: [],
  savedGroups: [],
};



export const createBillLocalStorage = (canWrite: () => boolean) => createJSONStorage(() => {
  return {
    getItem: (name: string) => localStorage.getItem(name),
    removeItem: (name: string) => localStorage.removeItem(name),
    setItem: (name: string, value: string) => {
      if (!canWrite()) return;
      try {
        localStorage.setItem(name, value);
      } catch (error) {
        const isQuotaError =
          error instanceof DOMException &&
          (error.name === 'QuotaExceededError' || error.code === 22);
        if (isQuotaError) {
          console.warn('LocalStorage đầy quota; giữ nguyên snapshot tài chính hiện có.');
        }
      }
    },
  };
});
