import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { isBillReadOnly, type BillSession, type BillExpense, type BillMode, type Member, type ExpenseItem, type CurrencyCode, type MemberGroup, type BillCategory } from '../types/bill';
import { supabase } from '../lib/supabase';
import { useAuthStore } from './useAuthStore';
import { SaveQueue, bounded } from './saveQueue';
import { createFinancialSaveClient, type FinancialSaveRequest, type FinancialSaveOutcome } from '../lib/financialSaveClient';
import { enqueueFinancialSave } from './financialSaveQueue';
import { financialSaveRecovery, notifyFinancialRecoveryChange, matchesRecoveredDocument, matchesVersionedBaseline, parseVersionedSaveBaseline, type FinancialRecoveryEntry, type VersionedSaveBaseline } from '../lib/financialSaveRecovery';
import { createVersionedEditRequest, type FinancialEdit } from '../lib/financialEditV2';
import { isValidUUID } from '../utils/isValidUUID';
import { copyMemberForNewSnapshot } from '../utils/paymentSnapshots';
import { readDefaultCurrency } from '../utils/currencyPreference';
import { rememberLocalBillWrite } from '../utils/realtimeBillSnapshot';
import { calculateBillTotals } from '../utils/calculations';
import { isVersionedBill, financialSaveRevision } from '../utils/billFinancialLifecycle';
import { assertStrictFinancialTransport } from '../utils/financialTransport';

import { useProfileStore } from './useProfileStore';
import { findTimelineAssignmentIssues, repairTimelineAssignments as applyTimelineRepair } from '../utils/timelineAssignmentRepair';

export type BillSaveResult = {
  status: 'saved' | 'error' | 'cancelled' | 'superseded' | 'skipped';
  ownerId?: string;
  billId?: string;
  revision?: string;
  error?: string;
};
export type BillSaveState = Omit<BillSaveResult, 'status'> & {
  requestId: number;
  status: BillSaveResult['status'] | 'queued' | 'saving';
};
export type HistoryFetchState = 'idle' | 'loading' | 'success' | 'error';
export const billSaveRevision = financialSaveRevision;

export type BillPersistenceOwner =
  | { kind: 'account'; id: string }
  | { kind: 'guest' };

export type BillPersistenceHydration = 'pending' | 'ready' | 'quarantined';

interface BillState {
  cloudSave: BillSaveState | null;
  persistenceOwner: BillPersistenceOwner | null;
  persistenceHydration: BillPersistenceHydration;
  cloudSaves: Record<string, BillSaveState>;
  currentBill: BillSession | null;
  history: BillSession[];
  historyFetchState: HistoryFetchState;
  savedGroups: MemberGroup[];
  sharedBills: (BillSession & { sharedBy?: string; shareId?: string; isSharedBill?: boolean })[];
  theme: 'dark' | 'light';
  isSyncing: boolean;
  syncError: string | null;
  addMemberToGroup: (groupId: string, member: Omit<Member, 'id'>) => void;
  linkGroupMemberAccount: (groupId: string, index: number, accountId: string) => void;
  toggleTransferSettled: (transferKey: string) => void;
  updateTransferConfirmation: (transferKey: string, role: 'payer' | 'receiver') => Promise<void>;
  updateBillCategory: (category: BillCategory) => void;
  // Actions
  initializeNewBill: (mode?: BillMode) => void;
  createFreshBill: (mode?: BillMode) => Promise<BillSaveResult>;
  switchWorkspaceMode: (mode: BillMode) => Promise<BillSaveResult>;
  workspaceDrafts: Partial<Record<BillMode, BillSession>>;
  updateBillTitle: (title: string) => void;
  updateCurrency: (currency: CurrencyCode) => void;
  updatePayer: (memberId: string) => void;
  updateTax: (percent: number) => void;
  updateTip: (percent: number) => void;
  setBillMode: (mode: BillMode) => void;
  addExpense: (expense?: Partial<BillExpense>) => void;
  updateExpense: (expenseId: string, updates: Partial<BillExpense>) => void;
  removeExpense: (expenseId: string) => void;
  clearAllExpenses: () => void;
  addItemToExpense: (expenseId: string, item: Omit<ExpenseItem, 'id'>) => void;
  updateExpenseItem: (expenseId: string, itemId: string, updates: Partial<ExpenseItem>) => void;
  repairTimelineAssignments: (selectedMemberIds: string[]) => boolean;
  removeExpenseItem: (expenseId: string, itemId: string) => void;
  ensureCurrentUserMember: () => void;
  syncProfileToMember: () => void;
  // Member actions
  addMember: (name: string) => void;
  removeMember: (memberId: string) => void;
  updateMember: (memberId: string, updates: Partial<Member>) => void;
  // Member Group actions (localStorage)
  saveCurrentMembersAsGroup: (name: string, members?: Omit<Member, 'id'>[], avatarUrl?: string) => void;
  updateGroupDetails: (groupId: string, updates: { name?: string; avatar_url?: string }) => void;
  applyGroupToBill: (groupId: string) => void;
  deleteGroup: (groupId: string) => void;
  removeMemberFromGroup: (groupId: string, memberName: string) => void;
  updateGroupAvatar: (groupId: string, url: string) => void;
  // Cloud Sync cho Nhóm & Chia sẻ bạn bè
  syncGroupsToCloud: (groups?: MemberGroup[], force?: boolean) => Promise<void>;
  fetchUserGroups: () => Promise<void>;
  shareAccessRevision: number;
  shareBillWithFriends: (billId: string, friendUserIds: string[]) => Promise<boolean>;
  // Item actions
  addItem: (item: Omit<ExpenseItem, 'id'>) => void;
  updateItem: (itemId: string, updates: Partial<ExpenseItem>) => void;
  removeItem: (itemId: string) => void;
  clearAllItems: () => void;
  toggleMemberOnItem: (itemId: string, memberId: string) => void;
  assignAllMembersToItem: (itemId: string) => void;
  deleteSharedBill: (shareId: string) => Promise<boolean>;
  // History
  saveBillToHistory: () => Promise<BillSaveResult>;
  loadBillFromHistory: (billId: string) => void | Promise<void>;
  deleteBillFromHistory: (billId: string) => Promise<void>;
  // Cloud Sync
  fetchUserBills: (force?: boolean) => Promise<boolean>;
  saveBillToCloud: (bill?: BillSession) => Promise<BillSaveResult>;
  editVersionedBill: (expected: BillSession, edit: FinancialEdit) => Promise<FinancialSaveOutcome | null>;
  saveVersionedBill: (request: FinancialSaveRequest) => Promise<FinancialSaveOutcome>;
  readVersionedSaveBaseline: (billId: string) => Promise<VersionedSaveBaseline | null>;
  readVersionedSaveRecovery: (billId: string) => FinancialRecoveryEntry | null;
  retryVersionedBillSave: (billId: string, expectedRequestId?: string) => Promise<FinancialSaveOutcome | null>;
  clearVersionedSaveRecovery: (billId: string, requestId: string) => Promise<boolean>;
  reconcileVersionedSave: (billId: string, expectedRequestId?: string) => Promise<boolean>;
  verifyVersionedBill: (billId: string) => Promise<boolean>;
  flushPendingSaves: () => Promise<BillSaveResult[]>;
  syncHistory: () => Promise<boolean>;
  deleteBillFromCloud: (billId: string) => Promise<void>;
  activatePersistenceOwner: (userId?: string) => void;

  // Global Update
  updateGlobalDisplayName: (newName: string) => Promise<void>;
  // Theme
  toggleTheme: () => void;
  // Reset
  resetCurrentBill: () => void;
  resetSessionState: (ownerId?: string) => void;
  // Cloud links replace the former base64-in-query URL sharing.
  importBillFromURL: (encodedData: string) => boolean;
}

const AVATAR_COLORS = [
  'bg-emerald-500',
  'bg-blue-500',
  'bg-purple-500',
  'bg-pink-500',
  'bg-orange-500',
  'bg-cyan-500',
  'bg-rose-500',
  'bg-indigo-500',
  'bg-amber-500',
  'bg-teal-500',
];

const generateId = () => Math.random().toString(36).substring(2, 11);
export const USER_SELF_ID = 'member_me_default';

// A member ID is a financial reference, not a mutable profile field.
// Legacy owner IDs are supported, but guest markers never claim an account.
const matchesSelfIdentity = (member: Member, ownerId?: string): boolean => {
  const legacy = (member as Member & { user_id?: string }).user_id;
  if (member.userId && legacy && member.userId !== legacy) return false;
  const claim = member.userId || legacy;
  return ownerId
    ? (claim ? claim === ownerId : member.id === ownerId)
      && (member.id !== USER_SELF_ID)
    : !claim && member.id === USER_SELF_ID;
};

const canSyncOwnedBill = (bill: BillSession, ownerId?: string): boolean =>
  !isVersionedBill(bill) && !bill.isSharedBill && (!bill.user_id || bill.user_id === ownerId) &&
  !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection;

// Refuse ambiguous identities instead of silently merging financial members.
const findSelfMemberId = (bill: BillSession, ownerId?: string): string | undefined => {
  const members = [...(bill.members || []), ...(bill.timelineMembers || [])];
  const ids = new Set(members.filter(member => matchesSelfIdentity(member, ownerId)).map(member => member.id));
  if (ids.size !== 1) return undefined;
  const id = [...ids][0];
  return members.every(member => member.id !== id || matchesSelfIdentity(member, ownerId)) ? id : undefined;
};

const getCurrentUserMember = (): Member => {
  const user = useAuthStore.getState().user;
  const cachedProfile = useProfileStore.getState().profile;
  const profile = user && cachedProfile?.id === user.id ? cachedProfile : null;
  const defaultMemberName =
    profile?.display_name ||
    user?.user_metadata?.display_name ||
    user?.email?.split('@')[0] ||
    'Tôi';
  const defaultMemberId = user?.id || USER_SELF_ID;
  return {
    id: defaultMemberId,
    userId: user?.id || undefined,
    name: defaultMemberName,
    avatarColor: AVATAR_COLORS[0],
    avatar_url: profile?.avatar_url || '',
  };
};

const createEmptyBill = (mode: BillMode = 'SINGLE'): BillSession => ({
  id: generateId(),
  title: '',
  date: new Date().toISOString(),
  currency: readDefaultCurrency(),
  category: 'dining',
  members: [],
  items: [],
  paidByMemberId: '',
  taxPercent: 0,
  tipPercent: 0,
  splitMode: 'ITEMIZED',
  mode,
  expenses: [],
  timelineMembers: [],
  user_id: useAuthStore.getState().user?.id,
});

// Received V2 projections must preserve exact decimal strings. An invalid or
// unsupported version remains visibly versioned, never a legacy zero balance.
function receivedFinancialDocument(row: { data: Record<string, unknown>; title?: unknown; created_at?: unknown }): Record<string, unknown> {
  const raw = row.data;
  if (!isVersionedBill(raw)) return raw;
  let document = raw;
  try {
    assertStrictFinancialTransport(raw);
  } catch {
    document = {
      calculationVersion: typeof raw.calculationVersion === 'string' ? raw.calculationVersion : null,
      members: [], items: [], expenses: [],
    };
  }
  return {
    ...document,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : typeof row.title === 'string' ? row.title : '',
    date: typeof raw.date === 'string' && raw.date ? raw.date : typeof row.created_at === 'string' ? row.created_at : '',
  };
}

const isValidHistoryBill = (bill: BillSession): boolean => {
  if (isVersionedBill(bill)) return Boolean(bill.id);
  const normalizedTitle = bill.title?.trim().toLowerCase();
  const hasTitle = Boolean(normalizedTitle && normalizedTitle !== 'hóa đơn' && normalizedTitle !== 'hoa don');
  const hasValidTotal = createBillSummary(bill).total > 0;
  // Preserve manually created members, zero-priced items and empty Timeline legs.
  // An untouched initial bill with only its owner is still not pushed to cloud.
  const hasManualContent = Boolean(bill.items?.length || bill.expenses?.length || (bill.members?.length || 0) > 1);
  return Boolean(bill.id && (hasTitle || hasValidTotal || hasManualContent));
};

const normalizeHistoryBills = (bills: BillSession[]): BillSession[] => {
  const unique = bills.filter((bill, index, self) => Boolean(bill?.id) && index === self.findIndex((candidate) => candidate?.id === bill.id));
  return unique.filter(isValidHistoryBill);
};

const withBillInHistory = (state: Pick<BillState, 'history'>, bill: BillSession): BillSession[] => {
  if (!Array.isArray(state.history)) return [];
  return normalizeHistoryBills([bill, ...state.history.filter((savedBill) => savedBill.id !== bill.id)]);
};


const BASE64_DATA_URL_RE = /^data:image\/[^;]+;base64,/i;

function createBillSummary(bill: BillSession) {
  const clean = stripBase64Images(bill);
  const mode = clean.mode || (clean.expenses?.length ? 'TIMELINE' : 'SINGLE');
  const total = calculateBillTotals(clean).total;
  const members = mode === 'TIMELINE' ? clean.timelineMembers || clean.members || [] : clean.members || [];
  return {
    title: clean.title || 'Hóa đơn',
    currency: clean.currency || 'VND',
    total,
    memberCount: members.length,
  };
}


function stripBase64Images<T>(value: T): T {
  if (typeof value === 'string') return (BASE64_DATA_URL_RE.test(value) ? '' : value) as T;
  if (Array.isArray(value)) return value.map((item) => stripBase64Images(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, stripBase64Images(item)]),
    ) as T;
  }
  return value;
}

function sanitizeBillForLocalStorage(bill: BillSession | null): BillSession | null {
  // Chỉ lọc ở persistence/UI cục bộ; không dùng kết quả này để ghi lên DB.
  return bill ? stripBase64Images(bill) : null;
}

const sanitizeGroups = (groups: MemberGroup[]): MemberGroup[] =>
  groups.map((group) => ({
    ...group,
    members: (group.members || []).map((member) => ({ ...member })),
  }));

const persistenceOwnerMatches = (owner: unknown, userId?: string): owner is BillPersistenceOwner =>
  Boolean(owner && typeof owner === 'object' && (
    userId
      ? (owner as BillPersistenceOwner).kind === 'account' && (owner as { id?: string }).id === userId
      : (owner as BillPersistenceOwner).kind === 'guest'
  ));

const billBelongsToPersistenceOwner = (bill: unknown, userId?: string): bill is BillSession => {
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

const filterPersistedBills = (bills: unknown, userId?: string): BillSession[] =>
  Array.isArray(bills)
    ? normalizeHistoryBills(bills.filter((bill): bill is BillSession => billBelongsToPersistenceOwner(bill, userId)))
    : [];

// Keep failed recovery records until their own durable writes are verified.
// A failure in one transition must not become a permanent global lock.
const pendingRecoveryRecords = new Map<string, {
  key: string;
  record: Record<string, unknown>;
}>();

const recoverySnapshotKey = (snapshot: unknown): string => JSON.stringify(snapshot);

function readRecoveryRecords(key: string): Record<string, unknown>[] | null {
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

function financialRecoverySnapshot(persisted: Record<string, unknown>): Record<string, unknown> {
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

function preserveUnownedPersistence(persisted: Record<string, unknown>): boolean {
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

function retryPendingRecovery(): boolean {
  for (const { key, record } of [...pendingRecoveryRecords.values()]) {
    appendRecoveryRecord(key, record);
  }
  return pendingRecoveryRecords.size === 0;
}

function readActivePersistence(): { snapshot: Record<string, unknown> | null; failed: boolean } {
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

function recoveryEnvelopeMatches(record: unknown, userId?: string): record is Record<string, unknown> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const envelope = record as Record<string, unknown>;
  if (!persistenceOwnerMatches(envelope.persistenceOwner, userId)) return false;
  return (envelope.currentBill === null || typeof envelope.currentBill === 'object') &&
    Boolean(envelope.workspaceDrafts && typeof envelope.workspaceDrafts === 'object' && !Array.isArray(envelope.workspaceDrafts)) &&
    Array.isArray(envelope.history) && Array.isArray(envelope.savedGroups) &&
    envelope.savedGroups.every(group => group && typeof group === 'object' &&
      !Array.isArray(group) && Array.isArray((group as MemberGroup).members));
}

function persistedHasRejectedBills(persisted: Record<string, unknown>, userId?: string): boolean {
  const drafts = persisted.workspaceDrafts && typeof persisted.workspaceDrafts === 'object'
    ? Object.values(persisted.workspaceDrafts as Record<string, unknown>) : [];
  const bills = [persisted.currentBill, ...drafts, ...(Array.isArray(persisted.history) ? persisted.history : [])];
  return bills.some(bill => bill != null && !billBelongsToPersistenceOwner(bill, userId));
}

function makeDurablePersistenceValue(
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

function writeDurablePersistence(value: string): boolean {
  try {
    localStorage.setItem('fairshare-storage', value);
    return localStorage.getItem('fairshare-storage') === value;
  } catch {
    return false;
  }
}

let allowPersistenceWrites = false;

const emptyPersistedBillState: {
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



const safeLocalStorage = createJSONStorage(() => {
  return {
    getItem: (name: string) => localStorage.getItem(name),
    removeItem: (name: string) => localStorage.removeItem(name),
    setItem: (name: string, value: string) => {
      if (!allowPersistenceWrites) return;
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

const saveQueue = new SaveQueue();
let saveRequestId = 0;
let saveSession = 0;
let billMutationRevision = 0;
let billAcknowledgementRevision = 0;
let loadGeneration = 0;
let fetchGeneration = 0;
let remoteUpdate = false;
const dirtyBills = new Map<string, BillSession>();
// Independent opt-in. The legacy autosave and mutation guards remain in place.
const versionedSaveEnabled = import.meta.env.VITE_FINANCIAL_SAVE_V2 === 'true';
// A corrupted/unreadable recovery record is also a reason not to replace a
// local versioned snapshot with a remote projection.
function hasVersionedRecoveryId(owner: string, billId: string): boolean {
  if (!versionedSaveEnabled) return false;
  try { return financialSaveRecovery.read(owner, billId) !== null; }
  catch { return true; }
}
function hasVersionedRecovery(owner: string, bill: BillSession): boolean {
  return !bill.isSharedBill && bill.user_id === owner && hasVersionedRecoveryId(owner, bill.id);
}
const versionedSaveClient = createFinancialSaveClient({
  enabled: versionedSaveEnabled,
  sessionEpoch: () => saveSession,
  async accountId() {
    if (!supabase) return null;
    const { data, error } = await bounded(supabase.auth.getSession());
    if (error) throw error;
    return data.session?.user.id ?? null;
  },
  async write(args) {
    if (!supabase) throw new Error('Supabase unavailable');
    // Do not race a timeout against a physical write. SaveQueue retains its lane.
    return await supabase.rpc('fairshare_save_financial_bill_v2', args);
  },
});
let groupsRevision = 0;
export const captureGroupsRevision = () => groupsRevision;
export const captureBillSession = () => saveSession;
export const isBillSessionCurrent = (session: number, owner: string) => sessionValid(session, owner);
export const hydrateGroups = (groups: MemberGroup[], revision: number) => {
  if (groupsRevision !== revision) {
    useBillStore.setState({ syncError: 'Cloud groups conflict with local groups; local groups retained.' });
    return;
  }
  groupsRevision++;
  hydrate(() => useBillStore.setState({ savedGroups: sanitizeGroups(groups) }));
};
const sessionValid = (session: number, owner: string | undefined) =>
  session === saveSession && useAuthStore.getState().user?.id === owner;
const hydrate = (apply: () => void) => {
  remoteUpdate = true;
  try { apply(); } finally { remoteUpdate = false; }
};
export const applyRemoteBillUpdate = (update: (state: BillState) => Partial<BillState>) =>
  hydrate(() => useBillStore.setState(update));

/**
 * Consume a complete Realtime UPDATE for an owned, INACTIVE history bill.
 * Does not touch currentBill, dirty saves or the payment ledger. Reject any
 * partial event or locally modified bill; the caller will do the normal cloud
 * refresh in that case. No extra HTTP request is made on the accepted path.
 */
export function applyInactiveOwnedBillRealtime(event: unknown, ownerId: string): boolean {
  if (!event || typeof event !== 'object') return false;
  const row = (event as { new?: unknown }).new;
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const data = (row as Record<string, unknown>);
  const billId = data.id;
  if (typeof billId !== 'string' || data.user_id !== ownerId) return false;
  const raw = data.data;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const document = raw as Record<string, unknown>;
  if (isVersionedBill(document)) return false;
  if (!Array.isArray(document.items) || !Array.isArray(document.members) ||
      (document.expenses !== undefined && !Array.isArray(document.expenses)) ||
      !Object.prototype.hasOwnProperty.call(data, 'transfer_confirmations') ||
      !Object.prototype.hasOwnProperty.call(data, 'settled_transfers') ||
      !Array.isArray(data.settled_transfers) ||
      !data.transfer_confirmations || typeof data.transfer_confirmations !== 'object' ||
      Array.isArray(data.transfer_confirmations)) return false;
  if (isFetchingBills) return false;
  const state = useBillStore.getState();
  if (state.currentBill?.id === billId) return false;
  const key = ownerId + ':' + billId;
  if (dirtyBills.has(key) || saveQueue.busy(key)) return false;
  const prior = state.history.find(bill => bill.id === billId);
  if (!prior || prior.isSharedBill || isVersionedBill(prior) ||
      (prior.user_id && prior.user_id !== ownerId) || hasVersionedRecovery(ownerId, prior)) return false;
  if (useAuthStore.getState().user?.id !== ownerId) return false;

  const refreshed: BillSession = {
    ...(document as unknown as BillSession),
    id: billId,
    user_id: ownerId,
    title: typeof document.title === 'string' && document.title.trim()
      ? document.title : (typeof data.title === 'string' ? data.title : 'Hóa đơn'),
    date: typeof document.date === 'string' ? document.date :
      (typeof data.created_at === 'string' ? data.created_at : prior.date),
    ...(isVersionedBill(document) ? {} : {
    currency: (document.currency || (data.summary && typeof data.summary === 'object'
      ? (data.summary as Record<string, unknown>).currency : undefined) || 'VND') as BillSession['currency'],
    mode: Array.isArray(document.expenses) && document.expenses.length > 0
      ? 'TIMELINE' : (document.mode === 'TIMELINE' ? 'TIMELINE' : 'SINGLE'),
    items: document.items as BillSession['items'],
    expenses: Array.isArray(document.expenses) ? document.expenses as BillSession['expenses'] : [],
    members: document.members as BillSession['members'],
    timelineMembers: Array.isArray(document.timelineMembers) ? document.timelineMembers as BillSession['timelineMembers'] : [],
    }),
    transfer_confirmations: data.transfer_confirmations as BillSession['transfer_confirmations'],
    settled_transfers: data.settled_transfers as BillSession['settled_transfers'],
    isSharedBill: false,
  };
  // Recheck synchronously before applying; hydration must not create dirty bills
  // or enqueue a cloud save from the store subscription.
  if (useBillStore.getState().currentBill?.id === billId ||
      dirtyBills.has(key) || saveQueue.busy(key) ||
      useAuthStore.getState().user?.id !== ownerId) return false;
  persistedBillFingerprints.delete(key);
  hydrate(() => useBillStore.setState(current => ({
    history: current.history.map(bill => bill.id === billId ? refreshed : bill),
  })));
  return true;
}


/** Capture when a read/subscription starts, not when its callback finally arrives. */
export const captureBillHydrationGuard = () => {
  const session = saveSession;
  const owner = useAuthStore.getState().user?.id;
  const mutation = billMutationRevision;
  const navigation = loadGeneration;
  const groups = groupsRevision;
  return () => {
    if (!sessionValid(session, owner) || navigation !== loadGeneration) return false;
    const active = useBillStore.getState().currentBill;
    if (mutation !== billMutationRevision || groups !== groupsRevision ||
        (active && owner && dirtyBills.has(owner + ':' + active.id))) {
      useBillStore.setState({ syncError: 'Remote update conflicts with local changes; local data retained.' });
      return false;
    }
    return true;
  };
};
const persistedBillFingerprints = new Map<string, string>();
const lastSyncedGroupsByUser = new Map<string, string>();
const GROUPS_FETCH_COOLDOWN_MS = 30 * 1000;
const FETCH_BILLS_COOLDOWN_MS = 30 * 1000;
const BILLS_SYNC_TIME_KEY = 'fairshare_last_bills_fetch_time';
const GROUPS_SYNC_TIME_KEY = 'fairshare_last_groups_fetch_time';
const GROUPS_PENDING_KEY_PREFIX = 'fairshare_groups_pending:';
let groupsWriteQueue: Promise<void> = Promise.resolve();
const readPendingGroups = (userId: string): MemberGroup[] | null => {
  try {
    const raw = localStorage.getItem(GROUPS_PENDING_KEY_PREFIX + userId);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? sanitizeGroups(parsed as MemberGroup[]) : null;
  } catch { return null; }
};
const setGroupsPending = (userId: string, snapshot: MemberGroup[] | null) => {
  try {
    if (snapshot !== null) localStorage.setItem(GROUPS_PENDING_KEY_PREFIX + userId, JSON.stringify(stripBase64Images(snapshot)));
    else localStorage.removeItem(GROUPS_PENDING_KEY_PREFIX + userId);
  } catch { /* Storage might be unavailable; in-memory group state is retained. */ }
};
let lastFetchGroupsTime = 0;
let isFetchingGroupsInProgress = false;
let lastFetchBillsTime = 0;
let isFetchingBills = false;

const getSessionSyncTime = (key: string, userId: string): number => {
  try {
    return Number(sessionStorage.getItem(`${key}:${userId}`) || 0);
  } catch {
    return 0;
  }
};

const setSessionSyncTime = (key: string, userId: string): void => {
  try {
    sessionStorage.setItem(`${key}:${userId}`, String(Date.now()));
  } catch {
    // sessionStorage có thể bị chặn trong private browsing.
  }
};


export const useBillStore = create<BillState>()(
  persist(
    (set, get) => ({
      shareAccessRevision: 0,
      cloudSave: null,
      cloudSaves: {},
      persistenceOwner: null,
      persistenceHydration: 'pending',
      currentBill: null,
      workspaceDrafts: {},
      history: [],
      historyFetchState: 'idle',
      savedGroups: [],
      sharedBills: [],
      theme: 'dark',
      isSyncing: false,
      syncError: null,

      addMemberToGroup: (groupId: string, member: Omit<Member, 'id'>) => {
        const { savedGroups } = get();
        const updated = savedGroups.map((g) => {
          if (g.id !== groupId) return g;
          if (g.members.some((m) => member.userId ? m.userId === member.userId : !m.userId && m.name.toLowerCase() === member.name.toLowerCase())) {
            return g;
          }
          return {
            ...g,
            members: [...g.members, copyMemberForNewSnapshot(member, useAuthStore.getState().user?.id)],
          };
        });
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated);
      },

      linkGroupMemberAccount: (groupId: string, index: number, accountId: string) => {
        if (!isValidUUID(accountId)) return;
        const groups = get().savedGroups;
        const target = groups.find(group => group.id === groupId);
        if (!target || !target.members[index] || target.members[index].userId === accountId) return;
        if (target.members.some((member, i) => i !== index && member.userId === accountId)) return;
        const updated = groups.map(group => group.id !== groupId ? group : {
          ...group,
          members: group.members.map((member, i) => i === index ? { ...member, userId: accountId } : member),
        });
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated);
      },

      updateGroupDetails: (groupId: string, updates: { name?: string; avatar_url?: string }) => {
        const name = updates.name?.trim();
        if (updates.name !== undefined && !name) return;
        const current = get().savedGroups;
        if (!current.some(group => group.id === groupId)) return;
        const updated = current.map(group => group.id === groupId ? { ...group, ...(name !== undefined ? { name: name.slice(0, 80) } : {}), ...(updates.avatar_url !== undefined ? { avatar_url: updates.avatar_url } : {}) } : group);
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated);
      },

      updateGroupAvatar: (groupId: string, url: string) => {
        if (!get().savedGroups.some(g => g.id === groupId)) return;
        const updated = get().savedGroups.map(g => g.id === groupId ? { ...g, avatar_url: url } : g);
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated);
      },

      removeMemberFromGroup: (groupId: string, memberName: string) => {
        const { savedGroups } = get();
        const updated = savedGroups.map((g) => {
          if (g.id !== groupId) return g;
          return {
            ...g,
            members: g.members.filter(
              (m) => m.name.toLowerCase() !== memberName.toLowerCase()
            ),
          };
        });
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated);
      },

      shareBillWithFriends: async (billId: string, friendUserIds: string[]) => {
        const user = useAuthStore.getState().user;
        const client = supabase;
        const session = saveSession;
        const currentBill = get().currentBill;
        if (!user || !client || !currentBill || currentBill.id !== billId ||
            !canSyncOwnedBill(currentBill, user.id) || isBillReadOnly(currentBill, user.id) ||
            get().sharedBills.some(bill => bill.id === billId && bill.isSharedBill)) return false;
        const receiverIds = [...new Set(friendUserIds)];
        if (!receiverIds.length || receiverIds.length > 100 ||
            receiverIds.some(id => typeof id !== 'string' || !id || id === user.id)) return false;
        const navigation = loadGeneration;
        const revision = billSaveRevision(currentBill);
        const valid = () => sessionValid(session, user.id);
        const stillCurrent = () => {
          const active = get().currentBill;
          return valid() && navigation === loadGeneration && active?.id === billId &&
            canSyncOwnedBill(active, user.id) && billSaveRevision(active) === revision;
        };
        try {
          // Do not bypass the serialized financial save queue.
          const saved = await get().saveBillToCloud(currentBill);
          if (!stillCurrent() || saved.status !== 'saved' || saved.billId !== billId ||
              saved.ownerId !== user.id || saved.revision !== revision) return false;
          const { data, error } = await bounded(client.rpc('fairshare_share_bill', {
            p_bill_id: billId, p_receiver_ids: receiverIds,
          }));
          if (!valid()) return false;
          // Zero means the requested recipients already had access.
          if (error || typeof data !== 'number' || !Number.isInteger(data) ||
              data < 0 || data > receiverIds.length) return false;
          if (data > 0) set(state => ({ shareAccessRevision: state.shareAccessRevision + 1 }));
          return stillCurrent();
        } catch {
          // Recipient pickers already show localized errors on false.
          return false;
        }
      },

      updateBillCategory: (category: BillCategory) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = { ...currentBill, category };
        set((state) => ({
          currentBill: updatedBill,
          history: withBillInHistory(state, updatedBill),
        }));
        const user = useAuthStore.getState().user;
        if (user && !updatedBill.isSharedBill) {
          void get().saveBillToCloud(updatedBill);
        }
      },

      // Legacy marks are local guest bookkeeping, never verified cloud payments.
      toggleTransferSettled: (transferKey: string) => {
        const { currentBill, persistenceOwner, persistenceHydration } = get();
        if (useAuthStore.getState().user || persistenceHydration !== 'ready' ||
            persistenceOwner?.kind !== 'guest' || !currentBill ||
            isVersionedBill(currentBill) || currentBill.user_id || currentBill.isSharedBill || !transferKey) return;
        set((state) => {
          if (!state.currentBill) return state;
          const currentSettled = Array.isArray(state.currentBill.settled_transfers)
            ? state.currentBill.settled_transfers
            : [];
          const exists = currentSettled.includes(transferKey);
          const updatedSettled = exists
            ? currentSettled.filter((k) => k !== transferKey)
            : [...currentSettled, transferKey];
          const updatedBill = {
            ...state.currentBill,
            settled_transfers: updatedSettled,
          };
          const updatedHistory = state.history.map((b) =>
            b.id === updatedBill.id ? updatedBill : b
          );
          return {
            currentBill: updatedBill,
            history: updatedHistory,
          };
        });
      },

      updateTransferConfirmation: async (transferKey: string, role: 'payer' | 'receiver') => {
        const { currentBill, persistenceOwner, persistenceHydration } = get();
        if (useAuthStore.getState().user || persistenceHydration !== 'ready' ||
            persistenceOwner?.kind !== 'guest' || !currentBill ||
            isVersionedBill(currentBill) || currentBill.user_id || currentBill.isSharedBill || !transferKey) return;

        const current = currentBill.transfer_confirmations?.[transferKey] ?? {
          payerConfirmed: false,
          receiverConfirmed: false,
        };

        // Payer báo chuyển tiền lần đầu; bấm lại để hủy toàn bộ handshake.
        // Khi payer hủy, receiver luôn bị đưa về trạng thái chưa xác nhận.
        const newConfirmation =
          role === 'payer'
            ? {
                payerConfirmed: !current.payerConfirmed,
                receiverConfirmed: false,
              }
            : {
                ...current,
                receiverConfirmed: !current.receiverConfirmed,
              };

        const updatedConfirmations = {
          ...(currentBill.transfer_confirmations ?? {}),
          [transferKey]: newConfirmation,
        };

        const currentSettled = Array.isArray(currentBill.settled_transfers)
          ? currentBill.settled_transfers
          : [];

        const isSettled = newConfirmation.payerConfirmed && newConfirmation.receiverConfirmed;

        const settledTransfers = isSettled
          ? currentSettled.includes(transferKey)
            ? currentSettled
            : [...currentSettled, transferKey]
          : currentSettled.filter((k) => k !== transferKey);





        const updatedBill: BillSession = {
          ...currentBill,
          transfer_confirmations: updatedConfirmations,
          settled_transfers: settledTransfers,
        };

        // Cập nhật State cục bộ ngay lập tức
        set((state) => ({
          currentBill: updatedBill,
          history: withBillInHistory(state, updatedBill),
        }));

      },

      // Persist only the member_groups column; do not upsert or overwrite profile fields.
      // Serialize writes to avoid older group snapshots arriving after newer edits.
      syncGroupsToCloud: async (groups?: MemberGroup[]) => {
        const userId = useAuthStore.getState().user?.id;
        if (!userId || !supabase) return;
        const client = supabase;
        const snapshot = sanitizeGroups(groups ?? get().savedGroups);
        const snapshotRevision = groupsRevision;
        const ownerSession = saveSession;
        setGroupsPending(userId, snapshot);
        const job = async () => {
          if (!sessionValid(ownerSession, userId)) return;
          try {
            const { data, error } = await bounded(client
              .from('profiles')
              .update({ member_groups: stripBase64Images(snapshot) })
              .eq('id', userId)
              .select('id')
              .maybeSingle());
            if (error) throw error;
            if (!data) throw new Error('Unable to save groups: profile row not found or access denied');
            if (!sessionValid(ownerSession, userId)) return;
            lastSyncedGroupsByUser.set(userId, JSON.stringify(snapshot));
            if (groupsRevision === snapshotRevision) {
              setGroupsPending(userId, null);
              set({ syncError: null });
            }
          } catch (err) {
            console.error('Lỗi lưu nhóm lên cloud:', err);
            if (sessionValid(ownerSession, userId)) {
              set({ syncError: 'Unable to sync saved groups. Local changes have been retained.' });
            }
          }
        };
        groupsWriteQueue = groupsWriteQueue.then(job, job);
        await groupsWriteQueue;
      },

      deleteSharedBill: async (shareId: string) => {
        const client = supabase;
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        if (!client || !owner || !shareId) return false;
        // Resolve legacy callers that passed a bill ID, never delete an owned bill.
        const shares = get().sharedBills;
        const target = shares.find(b => b.shareId === shareId) || shares.find(b => b.id === shareId);
        const resolvedId = target?.shareId;
        if (!target || !resolvedId || !target.isSharedBill || !isValidUUID(resolvedId)) return false;
        try {
          const { data, error } = await bounded(client.rpc('fairshare_remove_bill_share', {
            p_share_id: resolvedId,
          }));
          if (!sessionValid(session, owner)) return false;
          if (error || typeof data !== 'boolean') throw error || new Error('Invalid share removal response');
          // A false response can mean this share was already removed remotely.
          // Both outcomes mean the previously received share is no longer available.
          // Invalidate pending History and bill reads before dropping the cached row.
          billMutationRevision++;
          hydrate(() => set(state => ({
            sharedBills: state.sharedBills.filter(b => b.shareId !== resolvedId),
            currentBill: state.currentBill?.isSharedBill && state.currentBill.shareId === resolvedId
              ? null : state.currentBill,
            syncError: state.syncError === 'Shared bill removal failed.' ? null : state.syncError,
          })));
          return true;
        } catch {
          if (sessionValid(session, owner)) set({ syncError: 'Shared bill removal failed.' });
          return false;
        }
      },

      fetchUserGroups: async () => {
        const user = useAuthStore.getState().user;
        if (!user || !supabase) return;

        const session = saveSession;
        const revision = captureGroupsRevision();
        const valid = () => sessionValid(session, user.id);
        const now = Date.now();
        if (isFetchingGroupsInProgress) return;
        if (now - lastFetchGroupsTime < GROUPS_FETCH_COOLDOWN_MS) return;
        if (now - getSessionSyncTime(GROUPS_SYNC_TIME_KEY, user.id) < GROUPS_FETCH_COOLDOWN_MS) return;

        isFetchingGroupsInProgress = true;
        setSessionSyncTime(GROUPS_SYNC_TIME_KEY, user.id);
        try {
          const { data, error } = await bounded(supabase
            .from('profiles')
            .select('member_groups')
            .eq('id', user.id)
            .single());
          if (!valid()) return;
          if (error) throw error;
          const rawCloudGroups = Array.isArray(data?.member_groups)
            ? (data.member_groups as MemberGroup[])
            : [];
          const cloudGroups = sanitizeGroups(rawCloudGroups);
          lastSyncedGroupsByUser.set(user.id, JSON.stringify(rawCloudGroups));
          const localGroups = get().savedGroups;
          const pendingSnapshot = readPendingGroups(user.id);
          // A pending snapshot survives a session reset (which clears fairshare-storage),
          // including a deliberate deletion that leaves an empty group list.
          if (pendingSnapshot !== null) {
            if (localGroups.length === 0 && pendingSnapshot.length > 0) {
              hydrateGroups(pendingSnapshot, revision);
            }
            void get().syncGroupsToCloud(pendingSnapshot);
            return;
          }
          // Cloud can be empty/stale after a failed save; recover local groups.
          if (cloudGroups.length === 0 && localGroups.length > 0) {
            void get().syncGroupsToCloud(localGroups);
            return;
          }
          hydrateGroups(cloudGroups, revision);
        } catch (err) {
          console.error('Lỗi tải nhóm từ cloud:', err);
        } finally {
          if (valid()) isFetchingGroupsInProgress = false;
          if (valid()) lastFetchGroupsTime = Date.now();
        }
      },


      syncProfileToMember: () => {
        const { currentBill, history, savedGroups, workspaceDrafts } = get();
        const user = useAuthStore.getState().user;
        const ownerId = user?.id;
        const rawProfile = useProfileStore.getState().profile;
        const profile = ownerId && rawProfile?.id === ownerId ? rawProfile : null;
        if (!user) return;
        const name = (profile?.display_name || user.user_metadata?.display_name || '').trim();
        const avatar = profile?.avatar_url ?? user.user_metadata?.avatar_url ?? user.user_metadata?.picture;
        const updateDisplay = <T extends Omit<Member, 'id'>>(member: T): T => {
          const nextName = name || member.name;
          const nextAvatar = typeof avatar === 'string' ? avatar : member.avatar_url;
          if (nextName === member.name && nextAvatar === member.avatar_url) return member;
          return { ...member, name: nextName, avatar_url: nextAvatar };
        };
        const syncBill = (bill: BillSession): BillSession => {
          if (!canSyncOwnedBill(bill, ownerId)) return bill;
          const selfId = findSelfMemberId(bill, ownerId);
          if (!selfId) return bill;
          const members = bill.members.map(member => member.id === selfId ? updateDisplay(member) : member);
          const timelineMembers = bill.timelineMembers?.map(member => member.id === selfId ? updateDisplay(member) : member);
          if (members.every((member, index) => member === bill.members[index]) &&
              (!timelineMembers || timelineMembers.every((member, index) => member === bill.timelineMembers![index]))) return bill;
          return { ...bill, members, ...(timelineMembers ? { timelineMembers } : {}) };
        };
        const updatedCurrentBill = currentBill ? syncBill(currentBill) : null;
        const mappedHistory = history.map(syncBill);
        const updatedHistory = mappedHistory.every((bill, index) => bill === history[index]) ? history : mappedHistory;
        const updatedDrafts = { ...workspaceDrafts };
        for (const mode of ['SINGLE', 'TIMELINE'] as const) {
          const draft = workspaceDrafts[mode];
          if (draft) updatedDrafts[mode] = syncBill(draft);
        }
        const mappedGroups = savedGroups.map(group => {
          const members = group.members.map(member => member.userId === ownerId ? updateDisplay(member) : member);
          return members.every((member, index) => member === group.members[index]) ? group : { ...group, members };
        });
        const updatedGroups = mappedGroups.every((group, index) => group === savedGroups[index]) ? savedGroups : mappedGroups;
        const draftsChanged = updatedDrafts.SINGLE !== workspaceDrafts.SINGLE || updatedDrafts.TIMELINE !== workspaceDrafts.TIMELINE;
        // Profile hydration often runs during the first History request. A no-op
        // must not advance the causal revision or trigger persistence subscribers.
        if (updatedCurrentBill === currentBill && updatedHistory === history && !draftsChanged && updatedGroups === savedGroups) return;
        set({ currentBill: updatedCurrentBill, history: updatedHistory, workspaceDrafts: draftsChanged ? updatedDrafts : workspaceDrafts, savedGroups: updatedGroups });
        if (updatedCurrentBill && updatedCurrentBill !== currentBill) void get().saveBillToCloud(updatedCurrentBill);
      },

      setBillMode: (mode: BillMode) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill) || isBillReadOnly(currentBill, useAuthStore.getState().user?.id)) return;
        // Existing timeline legs cannot be hidden by switching to SINGLE.
        if (mode === 'SINGLE' && Array.isArray(currentBill.expenses) && currentBill.expenses.length > 0) return;

        // Nếu chuyển sang TIMELINE và chưa có chặng nào, tạo chặng khởi đầu với đúng người trả trước hiện tại
        if (mode === 'TIMELINE' && (!Array.isArray(currentBill.expenses) || currentBill.expenses.length === 0)) {
          const timelineMembers = Array.isArray(currentBill.timelineMembers)
            ? currentBill.timelineMembers
            : (Array.isArray(currentBill.members) ? currentBill.members : []);
          const existingIds = new Set(
            (Array.isArray(currentBill.members) ? currentBill.members : []).map((member) => member.id)
          );
          const newUniqueMembers = timelineMembers.filter((member) => !existingIds.has(member.id));
          const updatedMembers = [
            ...(Array.isArray(currentBill.members) ? currentBill.members : []),
            ...newUniqueMembers,
          ];
          const initialPayerId = currentBill.paidByMemberId || timelineMembers[0]?.id || '';

          const firstExpense: BillExpense = {
            id: crypto.randomUUID(),
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
            title: currentBill.title || 'Chặng 1',
            payerId: initialPayerId,
            participantIds: timelineMembers.map((member) => member.id),
            items: Array.isArray(currentBill.items) ? currentBill.items : [],
            taxPercent: currentBill.taxPercent,
            tipPercent: currentBill.tipPercent,
          };
          const updatedBill = {
            ...currentBill,
            mode,
            timelineMembers: timelineMembers,
            members: updatedMembers,
            expenses: [firstExpense],
          };
          set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
          void get().saveBillToCloud(updatedBill);
          return;
        }

        const updatedBill = { ...currentBill, mode };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      addExpense: (expense?: Partial<BillExpense>) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const members = [
          ...(Array.isArray(currentBill.members) ? currentBill.members : []),
          ...(Array.isArray(currentBill.timelineMembers) ? currentBill.timelineMembers : []),
        ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);
        const currentExpenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
        
        // Ưu tiên chọn người trả tiền theo chặng trước đó hoặc người trả tiền mặc định của bill
        const defaultPayer =
          expense?.payerId ||
          currentExpenses[currentExpenses.length - 1]?.payerId ||
          currentBill.paidByMemberId ||
          members[0]?.id ||
          '';

        const newExpense: BillExpense = {
          id: crypto.randomUUID(),
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
          title: `Chặng ${currentExpenses.length + 1}`,
          payerId: defaultPayer,
          participantIds: members.map((member) => member.id),
          items: [],
          taxPercent: 0,
          tipPercent: 0,
          ...expense,
        };

        const updatedBill = {
          ...currentBill,
          mode: 'TIMELINE' as const,
          expenses: [...currentExpenses, newExpense],
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      ensureCurrentUserMember: () => {
        const { currentBill } = get();
        const ownerId = useAuthStore.getState().user?.id;
        if (!currentBill) {
          get().initializeNewBill();
          return;
        }
        if (!canSyncOwnedBill(currentBill, ownerId)) return;
        const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
        const timelineMembers = currentBill.timelineMembers || [];
        // Existing bills are not repaired by guessing identities or adding participants.
        if (safeMembers.length || timelineMembers.length || currentBill.items?.length || currentBill.expenses?.length) {
          if (findSelfMemberId(currentBill, ownerId)) get().syncProfileToMember();
          return;
        }
        const member = getCurrentUserMember();
        set({ currentBill: { ...currentBill, members: [member], paidByMemberId: member.id } });
      },

      createFreshBill: async (modeOverride?: BillMode): Promise<BillSaveResult> => {
        const previous = get().currentBill;
        const userId = useAuthStore.getState().user?.id;
        if (get().persistenceHydration !== 'ready' ||
            !persistenceOwnerMatches(get().persistenceOwner, userId) || !allowPersistenceWrites) {
          return { status: 'error', error: 'Local persistence owner is not ready.' };
        }
        const mode: BillMode = modeOverride || (previous?.mode === 'TIMELINE' || (!isVersionedBill(previous) && previous?.expenses?.length) ? 'TIMELINE' : 'SINGLE');
        // Switching the visible workspace must NOT wait for a network roundtrip.
        // Save the outgoing snapshot to local History in the same synchronous state commit.
        // The existing per-bill cloud queue then persists this exact snapshot independently.
        const shouldArchive = Boolean(previous && !previous.isSharedBill &&
          (!previous.user_id || previous.user_id === userId) && isValidHistoryBill(previous));
        const me = getCurrentUserMember();
        const blank: BillSession = { ...createEmptyBill(mode), members: [me], paidByMemberId: me.id };
        loadGeneration++;
        set(state => ({
          currentBill: blank,
          history: shouldArchive && previous ? withBillInHistory(state, previous) : state.history,
          workspaceDrafts: { ...state.workspaceDrafts, [mode]: blank },
        }));
        // "saved" here means the local transition completed; cloud sync is queued.
        // Failed remote writes remain in dirtyBills for a later retry (syncHistory).
        return { status: 'saved', billId: blank.id };
      },

      switchWorkspaceMode: async (mode: BillMode): Promise<BillSaveResult> => {
        const previous = get().currentBill;
        const owner = useAuthStore.getState().user?.id;
        if (get().persistenceHydration !== 'ready' ||
            !persistenceOwnerMatches(get().persistenceOwner, owner) || !allowPersistenceWrites) {
          return { status: 'error', error: 'Local persistence owner is not ready.' };
        }
        if (!previous || previous.isSharedBill || (previous.user_id && previous.user_id !== owner) || isBillReadOnly(previous, owner)) return { status: 'cancelled' };
        const previousMode: BillMode = previous.mode === 'TIMELINE' || (!isVersionedBill(previous) && previous.expenses?.length) ? 'TIMELINE' : 'SINGLE';
        if (previousMode === mode) return { status: 'skipped', billId: previous.id };
        // Switch immediately. The outgoing revision is preserved in local History
        // in the SAME state commit; the existing dirtyBills subscriber queues the
        // cloud write after navigation. Never block workspace navigation on network.
        // A failed cloud save remains dirty and reports syncError, not data loss.
        // Two independent workspaces: never mutate or hide a bill's Timeline expenses.
        const draft = get().workspaceDrafts[mode];
        const target = draft && !draft.isSharedBill && draft.user_id === owner &&
          (draft.mode === 'TIMELINE' || (!isVersionedBill(draft) && draft.expenses?.length) ? 'TIMELINE' : 'SINGLE') === mode
          ? draft : null;
        const me = getCurrentUserMember();
        const next: BillSession = target || { ...createEmptyBill(mode), members: [me], paidByMemberId: me.id };
        loadGeneration++;
        set(state => ({
          currentBill: next,
          history: isValidHistoryBill(previous) ? withBillInHistory(state, previous) : state.history,
          workspaceDrafts: { ...state.workspaceDrafts, [previousMode]: previous, [mode]: next },
        }));
        return { status: 'saved', billId: next.id };
      },

      initializeNewBill: (mode: BillMode = 'SINGLE') => {
        const activeUserId = useAuthStore.getState().user?.id;
        if (get().persistenceHydration !== 'ready' || !persistenceOwnerMatches(get().persistenceOwner, activeUserId) || !allowPersistenceWrites) return;
        loadGeneration++;
        const me = getCurrentUserMember();
        const blank: BillSession = { ...createEmptyBill(mode), members: [me], paidByMemberId: me.id };
        set(state => ({
          currentBill: blank,
          workspaceDrafts: { ...state.workspaceDrafts, [mode]: blank },
        }));
      },

      updateBillTitle: (title: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = { ...currentBill, title };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      updateCurrency: (currency: CurrencyCode) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = { ...currentBill, currency };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      updatePayer: (memberId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const user = useAuthStore.getState().user;
        // Changing the payer must not copy banking information into the bill.
        const updatedBill = {
          ...currentBill,
          paidByMemberId: memberId,
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        if (user && !updatedBill.isSharedBill) {
          void get().saveBillToCloud(updatedBill);
        }
      },

      updateTax: (percent: number) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = { ...currentBill, taxPercent: percent };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      updateTip: (percent: number) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = { ...currentBill, tipPercent: percent };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      

      
      updateExpense: (expenseId: string, updates: Partial<BillExpense>) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const expenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
        const updatedBill = {
          ...currentBill,
          expenses: expenses.map((expense) =>
            expense.id === expenseId ? { ...expense, ...updates, id: expense.id } : expense
          ),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      removeExpense: (expenseId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const expenses = (Array.isArray(currentBill.expenses) ? currentBill.expenses : []).filter(
          (expense) => expense.id !== expenseId
        );
        const updatedBill = { ...currentBill, expenses };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      clearAllExpenses: () => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = { ...currentBill, expenses: [] };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      addItemToExpense: (expenseId: string, item: Omit<ExpenseItem, 'id'>) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const expenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
        const updatedBill = {
          ...currentBill,
          expenses: expenses.map((expense) =>
            expense.id === expenseId
              ? {
                  ...expense,
                  items: [...(Array.isArray(expense.items) ? expense.items : []), { ...item, id: generateId() }],
                }
              : expense
          ),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      updateExpenseItem: (expenseId: string, itemId: string, updates: Partial<ExpenseItem>) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const expenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
        const updatedBill = {
          ...currentBill,
          expenses: expenses.map((expense) =>
            expense.id === expenseId
              ? {
                  ...expense,
                  items: (Array.isArray(expense.items) ? expense.items : []).map((item) =>
                    item.id === itemId ? { ...item, ...updates, id: item.id } : item
                  ),
                }
              : expense
          ),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      repairTimelineAssignments: (selectedMemberIds: string[]) => {
        const { currentBill } = get();
        const accountId = useAuthStore.getState().user?.id;
        if (!currentBill || isVersionedBill(currentBill) || currentBill.mode !== 'TIMELINE' || currentBill.isSharedBill || isBillReadOnly(currentBill, accountId)) return false;
        // Reported/confirmed transfers use keys derived from old allocations.
        // Never silently invalidate them during a repair.
        if ((currentBill.settled_transfers || []).length > 0 ||
            Object.values(currentBill.transfer_confirmations || {}).some(record => record.payerConfirmed || record.receiverConfirmed)) return false;
        if (!findTimelineAssignmentIssues(currentBill).length) return false;
        const repaired = applyTimelineRepair(currentBill, selectedMemberIds);
        if (repaired === currentBill) return false;
        set((state) => ({ currentBill: repaired, history: withBillInHistory(state, repaired) }));
        void get().saveBillToCloud(repaired);
        return true;
      },

      removeExpenseItem: (expenseId: string, itemId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const expenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
        const updatedBill = {
          ...currentBill,
          expenses: expenses.map((expense) =>
            expense.id === expenseId
              ? {
                  ...expense,
                  items: (Array.isArray(expense.items) ? expense.items : []).filter((item) => item.id !== itemId),
                }
              : expense
          ),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      addMember: (name: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const proposed = name.trim();
        const me = getCurrentUserMember();
        const norm = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        if (!proposed || norm(proposed) === norm(me.name) ||
            safeMembers.some(member => norm(member.name) === norm(proposed) ||
              member.id === me.id && norm(proposed) === norm(me.name))) return;
        // Text input always creates a guest; verified friends are linked through
        // an explicit account selection (never a matching display name).
        const newMember: Member = {
          id: generateId(),
          name: name.trim(),
          avatarColor: AVATAR_COLORS[safeMembers.length % AVATAR_COLORS.length],
        };
        const updatedMembers = [...safeMembers, newMember];
        // Adding a new Timeline member must never retroactively assign old items.
        const updatedItems = currentBill.mode === 'TIMELINE' ? safeItems : safeItems.map((item) => {
          const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
          const wasAssignedToAll = safeMembers.length > 0 && assigned.length === safeMembers.length;
          const isUnassigned = assigned.length === 0;
          if (isUnassigned || wasAssignedToAll) {
            return {
              ...item,
              assignedMemberIds: updatedMembers.map((m) => m.id),
            };
          }
          return item;
        });
        const updatedBill = {
          ...currentBill,
          members: updatedMembers,
          items: updatedItems,
          paidByMemberId: currentBill.paidByMemberId || newMember.id,
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
      },

      removeMember: (memberId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const me = getCurrentUserMember();
        if (memberId === me.id || memberId === USER_SELF_ID ||
            currentBill.members.some(member => member.id === memberId && member.userId === me.userId && me.userId)) return;
        // A payer must be reassigned before removal, or money is orphaned.
        if (currentBill.mode === 'TIMELINE' && (currentBill.expenses || []).some(expense => expense.payerId === memberId)) return;
        const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
        const updatedMembers = safeMembers.filter(m => m.id !== memberId);
        const updatedBill = {
          ...currentBill,
          members: updatedMembers,
          timelineMembers: (currentBill.timelineMembers || []).filter(m => m.id !== memberId),
          items: (currentBill.items || []).map(item => ({
            ...item,
            assignedMemberIds: (item.assignedMemberIds || []).filter(id => id !== memberId),
          })),
          // Do not leave a removed member's ID in Timeline allocations.
          expenses: (currentBill.expenses || []).map(expense => ({
            ...expense,
            participantIds: (expense.participantIds || []).filter(id => id !== memberId),
            items: (expense.items || []).map(item => ({
              ...item,
              assignedMemberIds: (item.assignedMemberIds || []).filter(id => id !== memberId),
            })),
          })),
          paidByMemberId: currentBill.paidByMemberId === memberId ? (updatedMembers[0]?.id || '') : currentBill.paidByMemberId,
        };
        set(state => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      updateMember: (memberId: string, updates: Partial<Member>) => {
        const { currentBill } = get();
        if (!currentBill || !canSyncOwnedBill(currentBill, useAuthStore.getState().user?.id)) return;
        if (updates.id !== undefined && updates.id !== memberId) return;
        const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
        // One verified account may be represented by only one member per bill.
        // Never change bill member IDs: item allocations and settlement keys use them.
        if (updates.userId && (
          !isValidUUID(updates.userId) ||
          [...safeMembers, ...(currentBill.timelineMembers || [])].some(member => member.id !== memberId && member.userId === updates.userId)
        )) return;
        const updatedBill = {
          ...currentBill,
          members: safeMembers.map((m) =>
            m.id === memberId ? { ...m, ...updates } : m
          ),
          timelineMembers: (currentBill.timelineMembers || []).map(m => m.id === memberId ? { ...m, ...updates } : m),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
      },

      saveCurrentMembersAsGroup: (name: string, selectedMembers?: Omit<Member, 'id'>[], avatarUrl?: string) => {
        const { currentBill, savedGroups } = get();
        if (!name.trim()) return;
        const groupMembers: Omit<Member, 'id'>[] = selectedMembers ?? (currentBill?.members || []).map(original => {
          const { id, ...member } = copyMemberForNewSnapshot(original, useAuthStore.getState().user?.id);
          return copyMemberForNewSnapshot({
            name: member.name,
            userId: member.userId || (useAuthStore.getState().user?.id === id ? id : undefined),
            avatarColor: member.avatarColor,
            avatar_url: member.avatar_url,
            bank_name: member.bank_name,
            account_number: member.account_number,
            account_holder: member.account_holder,
            phone_number: member.phone_number,
            russia_bank: member.russia_bank,
            custom_qr_url: member.custom_qr_url,
            russia_account_holder: member.russia_account_holder,
            russia_qr_url: member.russia_qr_url,
            bankInfo: member.bankInfo,
          }, useAuthStore.getState().user?.id);
        });
        if (!groupMembers.length) return;
        const newGroup: MemberGroup = {
          id: generateId(),
          name: name.trim(),
          ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
          members: groupMembers.map(member => copyMemberForNewSnapshot(member, useAuthStore.getState().user?.id)),
          createdAt: new Date().toISOString(),
        };
        const updated = [newGroup, ...savedGroups];
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated, true);
      },

      applyGroupToBill: (groupId: string) => {
        const { currentBill, savedGroups } = get();
        if (!currentBill || isVersionedBill(currentBill) || currentBill.isSharedBill) return;
        const group = savedGroups.find((g) => g.id === groupId);
        if (!group || !Array.isArray(group.members) || group.members.length === 0) return;
        const user = useAuthStore.getState().user;
        const profile = useProfileStore.getState().profile;
        const myId = user?.id || profile?.id || USER_SELF_ID;
        const myLatestAvatar = profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '';
        const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const currentMemberNames = new Set(
          safeMembers.filter(m => !m.userId).map((m) => (m.name || '').trim().toLowerCase())
        );
        const currentMemberAccounts = new Set(safeMembers.map(m => m.userId).filter(Boolean));
        const newMembersToAdd: Member[] = [];
        group.members.forEach((gm, idx) => {
          const rawName = (gm.name || '').trim();
          if (!rawName) return;
          const verifiedId = isValidUUID(gm.userId || '') ? gm.userId : undefined;
          const norm = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
          const ownDisplayName = profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '';
          // Only suppress a duplicate self entry; never infer an account link by display name.
          if (verifiedId === user?.id || (!verifiedId && ownDisplayName && norm(rawName) === norm(ownDisplayName))) return;
          if (verifiedId && currentMemberAccounts.has(verifiedId)) return;
          if (!verifiedId && currentMemberNames.has(rawName.toLowerCase())) return;
          const isMe = Boolean(verifiedId && user?.id && verifiedId === user.id);
          const sourceMember = copyMemberForNewSnapshot(gm, user?.id);
          newMembersToAdd.push({
            id: isMe ? myId : generateId(),
            name: isMe && profile?.display_name ? profile.display_name : rawName,
            userId: isMe ? (user?.id || undefined) : (isValidUUID(gm.userId || '') ? gm.userId : undefined),
            avatarColor:
              gm.avatarColor ||
              AVATAR_COLORS[(safeMembers.length + idx) % AVATAR_COLORS.length],
            avatar_url: isMe ? (myLatestAvatar || gm.avatar_url || '') : (gm.avatar_url || ''),
            ...(verifiedId ? {} : {
              bank_name: sourceMember.bank_name,
              account_number: sourceMember.account_number,
              account_holder: sourceMember.account_holder,
              phone_number: sourceMember.phone_number,
              russia_bank: sourceMember.russia_bank,
              custom_qr_url: sourceMember.custom_qr_url,
              russia_account_holder: sourceMember.russia_account_holder,
              russia_qr_url: sourceMember.russia_qr_url,
              bankInfo: sourceMember.bankInfo,
            }),
          });
          if (verifiedId) currentMemberAccounts.add(verifiedId);
          else currentMemberNames.add(rawName.toLowerCase());
        });

        const syncedExistingMembers = safeMembers.map((m) => {
          const isMe = m.id === myId || m.id === USER_SELF_ID || Boolean(user?.id && m.userId === user.id);
          if (!isMe) return m;
          return {
            ...m,
            avatar_url: myLatestAvatar || m.avatar_url,
          };
        });
        const updatedMembers = [...syncedExistingMembers, ...newMembersToAdd];
        const updatedItems = currentBill.mode === 'TIMELINE' ? safeItems : safeItems.map((item) => {
          const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
          const wasAssignedToAll = safeMembers.length > 0 && assigned.length === safeMembers.length;
          const isUnassigned = assigned.length === 0;
          if (isUnassigned || wasAssignedToAll) {
            return {
              ...item,
              assignedMemberIds: updatedMembers.map((m) => m.id),
            };
          }
          return item;
        });
        const updatedBill = {
          ...currentBill,
          members: updatedMembers,
          items: updatedItems,
          paidByMemberId: currentBill.paidByMemberId || updatedMembers[0]?.id || '',
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      deleteGroup: (groupId: string) => {
        const { savedGroups } = get();
        const updated = savedGroups.filter((g) => g.id !== groupId);
        set({ savedGroups: updated });
        void get().syncGroupsToCloud(updated);
      },

      addItem: (item: Omit<ExpenseItem, 'id'>) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const newItem: ExpenseItem = {
          ...item,
          id: generateId(),
        };
        const updatedBill = {
          ...currentBill,
          items: [...safeItems, newItem],
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      updateItem: (itemId: string, updates: Partial<ExpenseItem>) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const updatedBill = {
          ...currentBill,
          items: safeItems.map((item) =>
            item.id === itemId ? { ...item, ...updates } : item
          ),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      removeItem: (itemId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const updatedBill = {
          ...currentBill,
          items: safeItems.filter((item) => item.id !== itemId),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      clearAllItems: () => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const updatedBill = {
          ...currentBill,
          items: [],
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      toggleMemberOnItem: (itemId: string, memberId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const updatedBill = {
          ...currentBill,
          items: safeItems.map((item) => {
            if (item.id !== itemId) return item;
            const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
            const isAssigned = assigned.includes(memberId);
            return {
              ...item,
              assignedMemberIds: isAssigned
                ? assigned.filter((id) => id !== memberId)
                : [...assigned, memberId],
            };
          }),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      assignAllMembersToItem: (itemId: string) => {
        const { currentBill } = get();
        if (!currentBill || isVersionedBill(currentBill)) return;
        const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
        const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
        const updatedBill = {
          ...currentBill,
          items: safeItems.map((item) =>
            item.id === itemId
              ? { ...item, assignedMemberIds: safeMembers.map((m) => m.id) }
              : item
          ),
        };
        set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
        void get().saveBillToCloud(updatedBill);
      },

      saveBillToHistory: async (): Promise<BillSaveResult> => {
        const { currentBill, history } = get();
        if (!currentBill || currentBill.isSharedBill || (currentBill.user_id && currentBill.user_id !== useAuthStore.getState().user?.id)) return { status: 'skipped' };
        const existingIndex = history.findIndex((b) => b.id === currentBill.id);
        const updatedHistory =
          existingIndex >= 0
            ? history.map((b, i) => (i === existingIndex ? currentBill : b))
            : [currentBill, ...history];
        set({ history: updatedHistory });
        const user = useAuthStore.getState().user;
        if (user) {
          return get().saveBillToCloud(currentBill);
        }
        return { status: 'skipped', billId: currentBill.id };
      },

      loadBillFromHistory: async (billId: string) => {
        const departing = get().currentBill;
        const departingOwner = useAuthStore.getState().user?.id;
        if (departing && departingOwner && dirtyBills.has(departingOwner + ':' + departing.id)) {
          void get().saveBillToCloud(dirtyBills.get(departingOwner + ':' + departing.id));
        }
        const generation = ++loadGeneration;
        const session = saveSession;
        const owner = useAuthStore.getState().user?.id;
        const mutation = billMutationRevision;
        const valid = () => generation === loadGeneration && sessionValid(session, owner) && mutation === billMutationRevision;
        const { history, sharedBills } = get();
        const localDirty = owner ? dirtyBills.get(owner + ':' + billId) : undefined;
        if (localDirty) {
          hydrate(() => set({ currentBill: localDirty }));
          return;
        }
        const bill = history.find((b) => b.id === billId)
          || sharedBills.find((b) => b.id === billId || b.shareId === billId);
        if (owner && !bill?.isSharedBill && hasVersionedRecoveryId(owner, billId)) {
          const candidates = [get().currentBill, bill];
          const local = candidates.find((candidate): candidate is BillSession => Boolean(candidate &&
            candidate.id === billId && candidate.user_id === owner && !candidate.isSharedBill &&
            isVersionedBill(candidate) && !(candidate as BillSession & { __historyProjection?: boolean }).__historyProjection));
          if (local) {
            hydrate(() => set({ currentBill: local }));
            return;
          }
          try {
            const entry = get().readVersionedSaveRecovery(billId);
            if (entry && valid()) {
              const restored = { ...entry.request.payload, user_id: owner, isSharedBill: false } as unknown as BillSession;
              hydrate(() => set(state => ({ currentBill: restored, history: withBillInHistory(state, restored) })));
              return;
            }
          } catch { /* Corrupted recovery must not be replaced with a cloud projection. */ }
          if (valid()) set({ syncError: 'Financial recovery unavailable; local data retained.' });
          return;
        }
        // History rows from fairshare_list_history_light are financial projections.
        // Never open or save a projection as if it were the complete bill.
        if (bill && !bill.isSharedBill && (!bill.user_id || bill.user_id === owner) && !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection &&
            (!versionedSaveEnabled || !isVersionedBill(bill) || Boolean(owner && hasVersionedRecovery(owner, bill)))) {
          const userId = useAuthStore.getState().user?.id;
          const ownerId = bill.user_id || (history.some((item) => item.id === bill.id) ? userId : undefined);
          const isOwnedBill = Boolean(userId && ownerId === userId);
          hydrate(() => set({
            currentBill: {
              ...bill,
              user_id: ownerId,
              isSharedBill: isOwnedBill ? false : Boolean(bill.isSharedBill && ownerId && userId && ownerId !== userId),
              ...(isVersionedBill(bill) ? {} : {
              mode: (bill.expenses && bill.expenses.length > 0) ? 'TIMELINE' : (bill.mode || 'SINGLE'),
              expenses: Array.isArray(bill.expenses) ? bill.expenses : [],
              items: Array.isArray(bill.items) ? bill.items : [],
              members: Array.isArray(bill.members) ? bill.members : [],
              }),
            },
          }));
          return;
        }

        const user = useAuthStore.getState().user;
        if (!user || !supabase) return;
        try {
          let data: any;
          let shareId: string | undefined;
          if (!bill?.isSharedBill) {
            const { data: ownedBill, error: ownedError } = await bounded(supabase.from('bills')
              .select('id,user_id,title,data,summary,created_at,transfer_confirmations,settled_transfers')
              .eq('user_id', user.id).eq('id', billId).maybeSingle());
            if (!valid()) return;
            if (ownedError) throw ownedError;
            if (ownedBill && ownedBill.user_id !== user.id) throw new Error('Invalid owned bill response');
            data = ownedBill;
          }
          if (!data) {
            const { data: received, error: sharedError } = await bounded(supabase.rpc('fairshare_get_shared_bill', {
              p_bill_id: bill?.shareId || billId,
            }));
            if (!valid()) return;
            if (sharedError) throw sharedError;
            if (received === null) {
              hydrate(() => set(state => ({
                sharedBills: state.sharedBills.filter(b => b.id !== billId && b.shareId !== billId && b.id !== bill?.id),
                currentBill: state.currentBill?.isSharedBill && (state.currentBill.id === billId || state.currentBill.shareId === billId || state.currentBill.id === bill?.id) ? null : state.currentBill,
                syncError: 'Shared bill unavailable.',
              })));
              return;
            }
            if (!received || typeof received.id !== 'string' || !received.bill ||
                typeof received.bill.user_id !== 'string' || received.bill.user_id === user.id ||
                (received.bill.id !== billId && received.id !== billId && received.bill.id !== bill?.id) ||
                !received.bill.data || !Array.isArray(received.bill.data.members) || !Array.isArray(received.bill.data.items)) {
              throw new Error('Invalid shared bill response');
            }
            data = received.bill;
            shareId = received.id;
          }
          if (!valid() || !data) return;
          if (data.user_id === user.id && hasVersionedRecoveryId(user.id, data.id)) {
            set({ syncError: 'Financial recovery pending; cloud document not substituted.' });
            return;
          }
          const raw = data.user_id !== user.id
            ? receivedFinancialDocument(data)
            : (data as any).data || data;
          const loadedBill: BillSession = {
            ...(raw as BillSession),
            ...(isVersionedBill(raw) ? {} : {
            mode: Array.isArray((raw as BillSession).expenses) && (raw as BillSession).expenses!.length > 0
              ? 'TIMELINE'
              : ((raw as BillSession).mode || 'SINGLE'),
            }),
            id: data.id,
            user_id: data.user_id,
            isSharedBill: data.user_id !== user.id,
            shareId: data.user_id !== user.id ? shareId : undefined,
            transfer_confirmations: data.user_id === user.id ? (data.transfer_confirmations ?? raw.transfer_confirmations ?? {}) : {},
            settled_transfers: data.user_id === user.id ? (data.settled_transfers ?? raw.settled_transfers ?? []) : [],
          };
          hydrate(() => set((state) => ({
            currentBill: loadedBill,
            history: loadedBill.isSharedBill ? state.history : withBillInHistory(state, loadedBill),
            sharedBills: loadedBill.isSharedBill
              ? [{ ...loadedBill, sharedBy: state.sharedBills.find(b => b.id === loadedBill.id)?.sharedBy }, ...state.sharedBills.filter(b => b.id !== loadedBill.id)]
              : state.sharedBills,
          })));
        } catch (error) {
          if (valid()) set({ syncError: error instanceof Error ? error.message : 'Bill load failed' });
        }
      },

      deleteBillFromHistory: async (billId: string) => {
        const recoveryOwner = useAuthStore.getState().user?.id;
        if (recoveryOwner && hasVersionedRecoveryId(recoveryOwner, billId)) {
          set({ syncError: 'Financial recovery pending; bill retained.' });
          return;
        }
        const { history } = get();
        set({ history: history.filter((b) => b.id !== billId) });
        const user = useAuthStore.getState().user;
        if (user) {
          await get().deleteBillFromCloud(billId);
        }
      },

      fetchUserBills: async (force = false) => {
        const user = useAuthStore.getState().user;
        if (!user || !supabase) return false;
        if (get().persistenceHydration !== 'ready' ||
            !persistenceOwnerMatches(get().persistenceOwner, user.id)) return false;

        const now = Date.now();
        const hasHistory = get().history.length > 0;
        const startupHistory = get().historyFetchState === 'idle';
        const initialHistory = get().history;
        const initialShared = get().sharedBills;
        if (isFetchingBills) return false;
        // Chỉ cooldown khi store đã có dữ liệu. State rỗng luôn phải được hydrate từ cloud.
        if (!force && !startupHistory && hasHistory && now - lastFetchBillsTime < FETCH_BILLS_COOLDOWN_MS) return true;
        if (!force && !startupHistory && hasHistory && now - getSessionSyncTime(BILLS_SYNC_TIME_KEY, user.id) < FETCH_BILLS_COOLDOWN_MS) return true;
        if (!force && !hasHistory && get().historyFetchState === 'success' && now - getSessionSyncTime(BILLS_SYNC_TIME_KEY, user.id) < FETCH_BILLS_COOLDOWN_MS) return true;

        // Không chặn thao tác Đồng bộ chủ động bởi khóa chống dội ngược.
        const session = saveSession;
        const generation = ++fetchGeneration;
        let mutation = billMutationRevision;
        let acknowledgement = billAcknowledgementRevision;
        let navigation = loadGeneration;
        const valid = () => sessionValid(session, user.id) && generation === fetchGeneration;
        let fetchSucceeded = false;
        isFetchingBills = true;
        set({ historyFetchState: 'loading', syncError: null });
          // The bill payload is authoritative. Keep summary only as optional metadata.
          const normalizeBillRow = (row: any): BillSession => {
            const raw = row?.data && typeof row.data === 'object' ? row.data : {};
            return {
              ...(raw as BillSession),
              id: row?.id || raw.id || generateId(),
              user_id: row?.user_id,
              title: raw.title || row?.title || 'Hóa đơn',
              date: raw.date || row?.created_at || new Date().toISOString(),
              ...(isVersionedBill(raw) ? {} : {
              currency: raw.currency || row?.summary?.currency || 'VND',
              mode: Array.isArray(raw.expenses) && raw.expenses.length > 0 ? 'TIMELINE' : (raw.mode || 'SINGLE'),
              items: Array.isArray(raw.items) ? raw.items : [],
              expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
              members: Array.isArray(raw.members) ? raw.members : [],
              timelineMembers: Array.isArray(raw.timelineMembers) ? raw.timelineMembers : [],
              }),
              transfer_confirmations: row?.transfer_confirmations ?? raw.transfer_confirmations ?? {},
              settled_transfers: row?.settled_transfers ?? raw.settled_transfers ?? [],
            };
          };

        try {
          // One compact RPC replaces two full-JSON queries. It retains all fields
          // needed by History, Reports and the payment-notification counter, but
          // omits image/payment-media blobs and other non-financial details.
          // Fail closed: never fall back to unprojected received bill data.
          let myBillsData: any[];
          let sharedData: any[];
          for (let attempt = 0; ; attempt++) {
            const { data: projected, error: projectionError } = await bounded(
              supabase.rpc('fairshare_list_history_light')
            );
            if (!valid()) return false;
            if (projectionError || !projected || typeof projected !== 'object' ||
                !Array.isArray((projected as any).owned) || !Array.isArray((projected as any).received)) {
              throw projectionError || new Error('Invalid history projection response');
            }
            if (mutation !== billMutationRevision || acknowledgement !== billAcknowledgementRevision) {
              // Startup can create an empty workspace while the initial History
              // read is pending. Discard that response, then read at most once
              // more under a fresh guard. Never relax the guard for local edits.
              const state = get();
              const hasDirtyBills = [...dirtyBills.keys()].some(key => key.startsWith(user.id + ':'));
              if (attempt === 0 && startupHistory && !hasDirtyBills && acknowledgement === billAcknowledgementRevision &&
                  state.history === initialHistory && state.sharedBills === initialShared) {
                mutation = billMutationRevision;
                acknowledgement = billAcknowledgementRevision;
                navigation = loadGeneration;
                continue;
              }
              set({ historyFetchState: 'error', syncError: 'Cloud refresh conflicted with local changes; local data retained.' });
              return false;
            }
            myBillsData = (projected as any).owned;
            sharedData = (projected as any).received;
            break;
          }

          const myBills = normalizeHistoryBills((myBillsData || [])
            .map((row) => ({ ...normalizeBillRow(row), user_id: user.id, isSharedBill: false })))
            .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

          const sharedBillsList = (sharedData || [])
            .filter((item: any) => typeof item?.id === 'string' && typeof item.bill?.user_id === 'string' && item.bill.user_id !== user.id && typeof item.bill.id === 'string' && Array.isArray(item.bill.data?.members) && Array.isArray(item.bill.data?.items))
            .map((item: any) => ({
              ...normalizeBillRow({ ...item.bill, data: receivedFinancialDocument(item.bill) }),
              user_id: item.bill.user_id,
              shareId: item.id,
              sharedBy: item.sender?.display_name || 'Bạn bè',
              isSharedBill: true,
              transfer_confirmations: {},
              settled_transfers: [],
            }));

          if (mutation !== billMutationRevision || acknowledgement !== billAcknowledgementRevision) {
            set({ historyFetchState: 'error', syncError: 'Cloud refresh conflicted with local changes; local data retained.' });
            return false;
          }
          const protectedBills = [...dirtyBills.entries()].filter(([key]) => key.startsWith(user.id + ':')).map(([, bill]) => bill);
          const local = get();
          for (const bill of [local.currentBill, ...local.history]) {
            if (bill && hasVersionedRecovery(user.id, bill) &&
                !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection &&
                !protectedBills.some(protectedBill => protectedBill.id === bill.id)) protectedBills.push(bill);
          }
          const conflict = protectedBills.length > 0;
          const protectedIds = new Set(protectedBills.map(bill => bill.id));
          const safeHistory = [...protectedBills, ...myBills.filter(bill => !protectedIds.has(bill.id))];
          const activeBill = get().currentBill;
          let refreshedCurrentBill = activeBill;
          if (activeBill && navigation === loadGeneration && !protectedIds.has(activeBill.id)) {
            const matchedCloudBill =
              myBills.find((b) => b.id === activeBill.id) ||
              sharedBillsList.find((b) => b.id === activeBill.id);
            if (activeBill.isSharedBill && !sharedBillsList.some(b => b.id === activeBill.id)) refreshedCurrentBill = null;
            // Do not replace an editable full bill with a read-only list projection.
            if (matchedCloudBill && (!versionedSaveEnabled || activeBill.isSharedBill || !isVersionedBill(activeBill)) && (!activeBill.isSharedBill || matchedCloudBill.isSharedBill) && !(matchedCloudBill as BillSession & { __historyProjection?: boolean }).__historyProjection) {
              refreshedCurrentBill = {
                ...matchedCloudBill,
                currency: matchedCloudBill.currency,
                transfer_confirmations:
                  matchedCloudBill.transfer_confirmations ?? activeBill.transfer_confirmations ?? {},
                settled_transfers:
                  matchedCloudBill.settled_transfers ?? activeBill.settled_transfers ?? [],
              };
            }
          }

          // A pending received-bill read can predate an authoritative revocation.
          // Invalidate it before committing the new share list, not after it can
          // reintroduce a removed record. Owned data is still guarded above.
          const receivedShareIds = new Set(sharedBillsList.map(bill => bill.shareId));
          if (get().sharedBills.some(bill => !receivedShareIds.has(bill.shareId))) billMutationRevision++;
          hydrate(() => set({
            history: safeHistory,
            historyFetchState: 'success',
            syncError: conflict ? 'Cloud refresh conflicted with unsaved local changes; local data retained.' : null,
            sharedBills: sharedBillsList,
            currentBill: refreshedCurrentBill,
            isSyncing: false,
          }));
          setSessionSyncTime(BILLS_SYNC_TIME_KEY, user.id);
          fetchSucceeded = true;
          return true;
        } catch (err) {
          if (!valid()) return false;
          set({
            historyFetchState: 'error',
            isSyncing: false,
            syncError: err instanceof Error ? err.message : 'Lỗi đồng bộ',
          });
          return false;
        } finally {
          if (generation === fetchGeneration) {
            isFetchingBills = false;
            if (fetchSucceeded && valid()) lastFetchBillsTime = Date.now();
          }
        }
      },

      // Read the exact current server document/token pair. A historical replay
      // acknowledgement is NOT a fresh token. No implicit merge with local drafts.
      readVersionedSaveBaseline: async (billId) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const valid = () => Boolean(owner && sessionValid(session, owner) &&
          get().persistenceHydration === 'ready' && persistenceOwnerMatches(get().persistenceOwner, owner));
        if (!versionedSaveEnabled || !supabase || !owner || !valid()) return null;
        const { data, error } = await bounded(supabase.from('bills')
          .select('id,user_id,title,data,save_revision_token').eq('id', billId).eq('user_id', owner).maybeSingle());
        if (!valid()) return null;
        if (error) throw error;
        return data ? parseVersionedSaveBaseline(data, owner, billId) : null;
      },

      readVersionedSaveRecovery: (billId) => {
        const owner = useAuthStore.getState().user?.id;
        if (!versionedSaveEnabled || !owner || get().persistenceHydration !== 'ready' ||
            !persistenceOwnerMatches(get().persistenceOwner, owner)) return null;
        return financialSaveRecovery.read(owner, billId);
      },

      retryVersionedBillSave: async (billId, expectedRequestId) => {
        const entry = get().readVersionedSaveRecovery(billId);
        if (!entry || (expectedRequestId !== undefined &&
            (entry.request.requestId !== expectedRequestId || entry.status !== 'pending'))) return null;
        return get().saveVersionedBill(entry.request);
      },

      // A retry never advances the local baseline using a historical ack token.
      // Only a matching fresh cloud read and unchanged local document permit cleanup.
      reconcileVersionedSave: async (billId, expectedRequestId) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const generation = loadGeneration;
        const current = get().currentBill;
        const valid = () => Boolean(versionedSaveEnabled && owner && current &&
          current.id === billId && current.user_id === owner && !current.isSharedBill &&
          isVersionedBill(current) && sessionValid(session, owner) && loadGeneration === generation &&
          get().currentBill === current && get().persistenceHydration === 'ready' &&
          persistenceOwnerMatches(get().persistenceOwner, owner) && allowPersistenceWrites);
        if (!owner || !valid()) return false;
        const entry = get().readVersionedSaveRecovery(billId);
        if (!entry || entry.status !== 'saved' ||
            (expectedRequestId !== undefined && entry.request.requestId !== expectedRequestId)) return false;
        const baseline = await get().readVersionedSaveBaseline(billId);
        if (!valid() || !baseline || !matchesRecoveredDocument(entry, baseline, current)) return false;
        const cleared = await financialSaveRecovery.clear(owner, billId, entry.request.requestId, valid, entry);
        if (cleared) notifyFinancialRecoveryChange();
        return cleared;
      },

      // Explicit read-only verification: never replace a document with an outstanding
      // or unreadable outbox. The remote row/token are read together under RLS.
      verifyVersionedBill: async (billId) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const generation = loadGeneration;
        const current = get().currentBill;
        const valid = () => Boolean(versionedSaveEnabled && owner && current &&
          current.id === billId && current.user_id === owner && !current.isSharedBill &&
          isVersionedBill(current) && sessionValid(session, owner) && loadGeneration === generation &&
          get().currentBill === current && get().persistenceHydration === 'ready' &&
          persistenceOwnerMatches(get().persistenceOwner, owner) && allowPersistenceWrites);
        if (!owner || !current || !valid() || hasVersionedRecovery(owner, current)) return false;
        const baseline = await get().readVersionedSaveBaseline(billId);
        if (!valid() || !baseline || hasVersionedRecovery(owner, current)) return false;
        // Do not replace a differing local document. Explicit conflict resolution
        // belongs to the editor; this is only a verification of the cloud state.
        return matchesVersionedBaseline(baseline, current);
      },

      // Local terminal cleanup is explicit. Never discard unknown writes.
      clearVersionedSaveRecovery: async (billId, requestId) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const valid = () => Boolean(owner && sessionValid(session, owner) &&
          get().persistenceHydration === 'ready' && persistenceOwnerMatches(get().persistenceOwner, owner) && allowPersistenceWrites);
        if (!versionedSaveEnabled || !owner || !valid()) return false;
        const cleared = await financialSaveRecovery.clear(owner, billId, requestId, valid);
        if (cleared) notifyFinancialRecoveryChange();
        return cleared;
      },

      // Existing complete owned V2 documents only. The draft is staged in the
      // write-ahead outbox before publishing it to the local workspace. Never
      // attach a freshly fetched token to a differing local document.
      editVersionedBill: async (expected, edit) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const generation = loadGeneration;
        let staged: BillSession | undefined;
        const valid = () => Boolean(versionedSaveEnabled && import.meta.env.VITE_FINANCIAL_EDIT_V2 === 'true' &&
          owner && expected.user_id === owner && !expected.isSharedBill && isVersionedBill(expected) &&
          sessionValid(session, owner) && loadGeneration === generation &&
          (get().currentBill === expected || (staged && get().currentBill === staged)) &&
          get().persistenceHydration === 'ready' && persistenceOwnerMatches(get().persistenceOwner, owner) && allowPersistenceWrites);
        if (!supabase || !owner || !valid() || hasVersionedRecovery(owner, expected)) return null;
        const baseline = await get().readVersionedSaveBaseline(expected.id);
        if (!valid() || !baseline || hasVersionedRecovery(owner, expected)) return null;
        const request = createVersionedEditRequest(baseline, expected, edit, crypto.randomUUID());
        if (!request) return null;
        const outcome = await financialSaveRecovery.save(request, valid,
          captured => enqueueFinancialSave(saveQueue, versionedSaveClient, captured, valid),
          captured => {
            // No local edit until the exact request is durably recoverable.
            staged = { ...captured.payload, isSharedBill: false } as unknown as BillSession;
            set(state => ({ currentBill: staged!, history: withBillInHistory(state, staged!) }));
            notifyFinancialRecoveryChange();
          });
        notifyFinancialRecoveryChange();
        if (!valid()) return { status: 'cancelled', request };
        if (outcome.status === 'saved') billAcknowledgementRevision++;
        return outcome;
      },

      // Write-ahead recovery stores the exact request before dispatch. No implicit
      // rebase, automatic retry or legacy autosave for versioned bills.
      saveVersionedBill: async (request) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const valid = () => Boolean(owner && owner === request.ownerId &&
          sessionValid(session, owner) && get().persistenceHydration === 'ready' &&
          persistenceOwnerMatches(get().persistenceOwner, owner) && allowPersistenceWrites);
        if (!versionedSaveEnabled || !supabase) return { status: 'rejected', request };
        if (!valid()) return { status: 'cancelled', request };
        const result = await financialSaveRecovery.save(request, valid,
          captured => enqueueFinancialSave(saveQueue, versionedSaveClient, captured, valid));
        notifyFinancialRecoveryChange();
        if (!valid()) return { status: 'cancelled', request };
        if (result.status === 'saved') billAcknowledgementRevision++;
        return result;
      },

      saveBillToCloud: async (billToSave?: BillSession): Promise<BillSaveResult> => {
        const targetBill = billToSave || get().currentBill;
        const user = useAuthStore.getState().user;
        if (!user || !supabase || !targetBill || targetBill.isSharedBill || (targetBill.user_id && targetBill.user_id !== user.id)) return { status: 'skipped' };
        if (get().persistenceHydration !== 'ready' || !persistenceOwnerMatches(get().persistenceOwner, user.id) || !allowPersistenceWrites) return { status: 'skipped' };
        if (isVersionedBill(targetBill)) return { status: 'error', billId: targetBill.id, ownerId: user.id, error: 'Versioned bills are read-only until backend financial parity is enabled.' };
        if (!isValidHistoryBill(targetBill)) return { status: 'skipped' };
        // Capture exactly the requested revision; never acknowledge a different payload.
        const cleanBill: BillSession = JSON.parse(billSaveRevision(targetBill));
        const revision = billSaveRevision(cleanBill);
        const key = user.id + ':' + cleanBill.id;
        const identity = { ownerId: user.id, billId: cleanBill.id, revision };
        const requestId = ++saveRequestId;
        const session = saveSession;
        const valid = () => sessionValid(session, user.id);
        if (!saveQueue.busy(key) && persistedBillFingerprints.get(key) === revision) {
          if (dirtyBills.has(key) && billSaveRevision(dirtyBills.get(key)!) === revision) dirtyBills.delete(key);
          return { ...identity, status: 'saved' };
        }
        dirtyBills.set(key, cleanBill);
        const result = await saveQueue.enqueue(key, {
          revision, valid,
          notify: result => {
            if (!valid()) return;
            if ((get().cloudSaves[key]?.requestId || 0) <= requestId) {
              set(state => ({ cloudSaves: { ...state.cloudSaves, [key]: { ...identity, requestId, ...result } } }));
            }
            if (result.status === 'saved') {
              billAcknowledgementRevision++;
              persistedBillFingerprints.set(key, revision);
              if (dirtyBills.has(key) && billSaveRevision(dirtyBills.get(key)!) === revision) dirtyBills.delete(key);
            }
            const active = get().currentBill;
            if (active?.id === cleanBill.id && billSaveRevision(active) === revision) {
              const error = 'error' in result ? result.error : undefined;
              set({ cloudSave: { ...identity, requestId, ...result }, syncError: error || null });
            }
          },
          write: async () => {
              // One financial authority for autosave, share, History and Reports.
              const summary = createBillSummary(cleanBill);

              // Legacy embedded images must survive edits until a verified Storage migration.
              const persistedData = cleanBill;
              // Realtime can deliver our own UPDATE before this RPC resolves.
              rememberLocalBillWrite(user.id, cleanBill.id, persistedData, cleanBill.title || 'Hóa đơn');
              const { error } = await supabase!.rpc('fairshare_save_bill', {
                p_bill_id: cleanBill.id,
                p_title: cleanBill.title || 'Hóa đơn',
                p_data: persistedData,
                p_summary: summary,
              });
              return { error };
          },
        });
        return { ...identity, ...result };
      },

      flushPendingSaves: async () => {
        const owner = useAuthStore.getState().user?.id;
        if (!owner) return [{ status: 'skipped' }];
        const pending = [...dirtyBills.entries()].filter(([key]) => key.startsWith(owner + ':'))
          .map(([, bill]) => get().saveBillToCloud(bill));
        saveQueue.flush();
        return Promise.all(pending);
      },

      syncHistory: async () => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        if (!owner) return false;
        const results = await get().flushPendingSaves();
        if (!sessionValid(session, owner)) return false;
        if (results.some(result => result.status !== 'saved')) {
          set({ syncError: results.find(result => result.error)?.error || 'Some local changes were not acknowledged; refresh stopped.' });
          return false;
        }
        await get().fetchUserBills(true);
        return sessionValid(session, owner) && !get().syncError;
      },

      updateGlobalDisplayName: async (newName: string) => {
        const user = useAuthStore.getState().user;
        if (!newName.trim()) return;
        const trimmed = newName.trim();
        const myId = user?.id || USER_SELF_ID;
        const myEmail = user?.email?.toLowerCase().trim();
        let targetBillToSave: BillSession | null = null;
        set((state) => {
          let updatedCurrentBill = state.currentBill;
          if (updatedCurrentBill && !isVersionedBill(updatedCurrentBill)) {
            const updatedMembers = updatedCurrentBill.members.map((m) => {
              const isMe =
                m.id === myId ||
                (myEmail && (m as any).email?.toLowerCase().trim() === myEmail) ||
                m.name === 'Tôi' ||
                m.name.toLowerCase().includes('tuân') ||
                m.name.toLowerCase().includes('tuan');
              return isMe ? { ...m, name: trimmed } : m;
            });
            updatedCurrentBill = { ...updatedCurrentBill, members: updatedMembers };
            targetBillToSave = updatedCurrentBill;
          }
          const updatedHistory = state.history.map((bill) => {
            if (isVersionedBill(bill)) return bill;
            const updatedMembers = bill.members.map((m) => {
              const isMe =
                m.id === myId ||
                (myEmail && (m as any).email?.toLowerCase().trim() === myEmail) ||
                m.name === 'Tôi' ||
                m.name.toLowerCase().includes('tuân') ||
                m.name.toLowerCase().includes('tuan');
              return isMe ? { ...m, name: trimmed } : m;
            });
            return { ...bill, members: updatedMembers };
          });
          const updatedGroups = state.savedGroups.map((g) => ({
            ...g,
            members: g.members.map((m) => {
              const isMe =
                (myEmail && (m as any).email?.toLowerCase().trim() === myEmail) ||
                m.name === 'Tôi' ||
                m.name.toLowerCase().includes('tuân') ||
                m.name.toLowerCase().includes('tuan');
              return isMe ? { ...m, name: trimmed } : m;
            }),
          }));
          return {
            currentBill: updatedCurrentBill,
            history: updatedHistory,
            savedGroups: updatedGroups,
          };
        });

        if (user && supabase) {
          try {
            const billToSync: BillSession | null = targetBillToSave;
            if (billToSync && !Boolean((billToSync as any).isSharedBill)) {
              void get().saveBillToCloud(billToSync);
            }
          } catch (err) {
            console.error('Lỗi lưu đồng bộ tên lên Cloud:', err);
          }
        }
      },

      deleteBillFromCloud: async (billId: string) => {
        if (!supabase) return;
        const owner = useAuthStore.getState().user?.id;
        if (owner && hasVersionedRecoveryId(owner, billId)) {
          set({ syncError: 'Financial recovery pending; bill retained.' });
          return;
        }
        const session = saveSession;
        set({ isSyncing: true, syncError: null });
        try {
          const { error } = await bounded(supabase.from('bills').delete().eq('id', billId));
          if (!sessionValid(session, owner)) return;
          if (error) throw error;
          set({ isSyncing: false });
        } catch (err) {
          if (!sessionValid(session, owner)) return;
          set({
            syncError:
              'Lỗi xóa cloud: ' +
              (err instanceof Error ? err.message : 'Lỗi không xác định'),
            isSyncing: false,
          });
        }
      },

      toggleTheme: () => {
        set((state) => ({ theme: state.theme === 'dark' ? 'light' : 'dark' }));
      },

      resetCurrentBill: () => {
        const activeUserId = useAuthStore.getState().user?.id;
        if (get().persistenceHydration !== 'ready' || !persistenceOwnerMatches(get().persistenceOwner, activeUserId) || !allowPersistenceWrites) return;
        loadGeneration++;
        const me = getCurrentUserMember();
        const previous = get().currentBill;
        const mode: BillMode = previous?.mode === 'TIMELINE' || (!isVersionedBill(previous) && previous?.expenses?.length) ? 'TIMELINE' : 'SINGLE';

        const blank: BillSession = { ...createEmptyBill(mode), members: [me], paidByMemberId: me.id };
        set(state => ({ currentBill: blank, workspaceDrafts: { ...state.workspaceDrafts, [mode]: blank } }));
      },

      resetSessionState: (_ownerId?: string) => {
        allowPersistenceWrites = false;
        const active = get();
        // The envelope owns the data. A caller-supplied or newly authenticated ID
        // must never relabel the old workspace.
        const owner = active.persistenceOwner;
        const dirty = [...dirtyBills.entries()];
        const ownerDirty = owner?.kind === 'account'
          ? dirty.filter(([key, bill]) => key.startsWith(owner.id + ':') &&
              (!bill.user_id || bill.user_id === owner.id))
          : [];
        const ownerDirtyKeys = new Set(ownerDirty.map(([key]) => key));
        const unresolvedDirty = dirty.filter(([key]) => !ownerDirtyKeys.has(key));
        if (unresolvedDirty.length) {
          // Do not relabel an unresolved queue entry as the current account.
          preserveUnownedPersistence({ persistenceOwner: null, dirtyBills: unresolvedDirty });
        }
        if (active.currentBill || Object.keys(active.workspaceDrafts).length ||
            active.history.length || ownerDirty.length || active.savedGroups.length) {
          const recovery = {
            currentBill: active.currentBill,
            workspaceDrafts: active.workspaceDrafts,
            history: active.history,
            savedGroups: active.savedGroups,
            persistenceOwner: owner,
            dirtyBills: ownerDirty,
          };
          // Failed writes remain pending in memory and will be retried before
          // replacing the original localStorage snapshot.
          preserveUnownedPersistence(recovery);
        }
        saveSession++;
        groupsRevision++;
        loadGeneration++; fetchGeneration++;
        saveQueue.cancel();
        dirtyBills.clear();
        persistedBillFingerprints.clear(); lastSyncedGroupsByUser.clear();
        lastFetchBillsTime = 0; lastFetchGroupsTime = 0;
        isFetchingBills = false; isFetchingGroupsInProgress = false;
        try {
          for (let i = sessionStorage.length - 1; i >= 0; i--) {
            const key = sessionStorage.key(i);
            if (key?.startsWith(BILLS_SYNC_TIME_KEY) || key?.startsWith(GROUPS_SYNC_TIME_KEY)) sessionStorage.removeItem(key);
          }
        } catch { /* In-memory session guards remain authoritative. */ }
        hydrate(() => set({
          shareAccessRevision: 0,
          cloudSave: null,
          cloudSaves: {},
          persistenceOwner: null,
          persistenceHydration: 'pending',
          currentBill: null,
          workspaceDrafts: {},
          history: [],
          savedGroups: [],
          sharedBills: [],
          historyFetchState: 'idle',
          isSyncing: false,
          syncError: null,
        }));
      },

      activatePersistenceOwner: (userId?: string) => {
        // Activation may only use the identity already established by AuthStore.
        if (useAuthStore.getState().user?.id !== userId) return;
        const desiredOwner: BillPersistenceOwner = userId
          ? { kind: 'account', id: userId } : { kind: 'guest' };
        const live = get();
        if (live.persistenceHydration === 'ready' && allowPersistenceWrites &&
            persistenceOwnerMatches(live.persistenceOwner, userId)) return;
        allowPersistenceWrites = false;

        const { snapshot: persisted, failed: readFailed } = readActivePersistence();
        const restoredTheme = persisted?.theme === 'light' || persisted?.theme === 'dark'
          ? persisted.theme : live.theme;
        const block = () => hydrate(() => set({
          ...emptyPersistedBillState,
          theme: restoredTheme,
          persistenceOwner: desiredOwner,
          persistenceHydration: 'quarantined',
          sharedBills: [],
          historyFetchState: 'idle',
          syncError: 'Local recovery could not be verified. Retry after storage is available.',
        }));

        if (readFailed || !retryPendingRecovery()) {
          block();
          return;
        }

        let restored = emptyPersistedBillState;
        let verifiedRecovery: Record<string, unknown> | null = null;
        if (persisted && recoveryEnvelopeMatches(persisted, userId)) {
          // Current verified storage takes precedence, including an empty
          // workspace (do not resurrect a deliberately removed bill).
          verifiedRecovery = persisted;
        } else {
          if (persisted && !preserveUnownedPersistence(persisted)) {
            block();
            return;
          }
          const recoveryKey = 'fairshare_bill_recovery:' + (userId || 'legacy');
          const records = readRecoveryRecords(recoveryKey);
          if (records === null) {
            block();
            return;
          }
          const eligible = records.filter(record =>
            recoveryEnvelopeMatches(record, userId) &&
            !persistedHasRejectedBills(record, userId) &&
            (record.currentBill !== null ||
              Object.keys(record.workspaceDrafts as Record<string, unknown>).length > 0 ||
              (record.history as unknown[]).length > 0 ||
              (record.savedGroups as unknown[]).length > 0)
          );
          // Snapshots may have different dirty-bill metadata but identical
          // financial contents. Retain every original record on disk.
          const unique = new Map(eligible.map(record => [
            recoverySnapshotKey(financialRecoverySnapshot(record)), record,
          ]));
          if (unique.size === 1) verifiedRecovery = [...unique.values()][0];
          // Conflicting records are retained, never merged destructively.
        }

        let durable: string;
        try {
          if (verifiedRecovery) {
            const rawDrafts = verifiedRecovery.workspaceDrafts as Record<string, unknown>;
            restored = {
              currentBill: billBelongsToPersistenceOwner(verifiedRecovery.currentBill, userId)
                ? verifiedRecovery.currentBill : null,
              workspaceDrafts: Object.fromEntries(Object.entries(rawDrafts)
                .filter(([, draft]) => billBelongsToPersistenceOwner(draft, userId))) as Partial<Record<BillMode, BillSession>>,
              history: filterPersistedBills(verifiedRecovery.history, userId),
              savedGroups: sanitizeGroups(verifiedRecovery.savedGroups as MemberGroup[]),
            };
          }

          durable = makeDurablePersistenceValue(desiredOwner, restored, restoredTheme);
          // Keep any records omitted by normalization, sanitization, or the
          // five-entry history cache before replacing the original storage.
          if (persisted && verifiedRecovery === persisted &&
              recoverySnapshotKey(financialRecoverySnapshot(persisted)) !==
                recoverySnapshotKey(financialRecoverySnapshot(JSON.parse(durable).state)) &&
              !preserveUnownedPersistence(persisted)) {
            block();
            return;
          }
        } catch {
          // Invalid nested data must not crash auth or replace the only copy.
          block();
          return;
        }

        // Do not remove the original first. A quota failure must leave it
        // intact; recovery records are never consumed here.
        if (!writeDurablePersistence(durable)) {
          block();
          return;
        }

        allowPersistenceWrites = true;
        hydrate(() => set({
          ...restored,
          theme: restoredTheme,
          persistenceOwner: desiredOwner,
          persistenceHydration: 'ready',
          sharedBills: [],
          historyFetchState: 'idle',
          syncError: null,
        }));
      },

      importBillFromURL: (encodedData: string) => {
        loadGeneration++;
        try {
          const json = decodeURIComponent(escape(atob(encodedData)));
          const bill = JSON.parse(json) as BillSession;
          if (
            !bill.id ||
            !bill.title ||
            !Array.isArray(bill.members) ||
            !Array.isArray(bill.items)
          ) {
            console.error('Invalid bill data structure');
            return false;
          }
          set({ currentBill: bill });
          return true;
        } catch (error) {
          console.error('Failed to import bill:', error);
          return false;
        }
      },
    }),
    {
      name: 'fairshare-storage',
      storage: safeLocalStorage,
      partialize: (state) => ({
        persistenceOwner: state.persistenceOwner,
        currentBill: sanitizeBillForLocalStorage(state.currentBill),
        workspaceDrafts: Object.fromEntries(Object.entries(state.workspaceDrafts).map(([mode, draft]) => [mode, sanitizeBillForLocalStorage(draft)])),
        currency: state.currentBill?.currency ?? 'VND',
        history: state.history.slice(0, 5).map((bill) => sanitizeBillForLocalStorage(bill)),
        savedGroups: stripBase64Images(state.savedGroups),
        theme: state.theme,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Record<string, unknown> | undefined;
        return {
          ...currentState,
          theme: persisted?.theme === 'light' || persisted?.theme === 'dark' ? persisted.theme : currentState.theme,
          persistenceOwner: null,
          persistenceHydration: 'pending',
          currentBill: null,
          workspaceDrafts: {},
          history: [],
          savedGroups: [],
        };
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        if (Array.isArray(state.savedGroups)) {
          state.savedGroups = sanitizeGroups(state.savedGroups);
        }
        if (!state.workspaceDrafts || typeof state.workspaceDrafts !== 'object') state.workspaceDrafts = {};
        if (Array.isArray(state.history)) {
          state.history = state.history.map((b) => isVersionedBill(b) ? b : ({
            ...b,
            mode: Array.isArray(b?.expenses) && b.expenses.length > 0 ? 'TIMELINE' : (b?.mode || 'SINGLE'),
            expenses: Array.isArray(b?.expenses) ? b.expenses : [],
            items: Array.isArray(b?.items) ? b.items : [],
            members: Array.isArray(b?.members) ? b.members : [],
          }));
        } else {
          state.history = [];
        }
        if (!state.currentBill || isVersionedBill(state.currentBill)) return;
        state.currentBill.mode =
          state.currentBill.mode ||
          (Array.isArray(state.currentBill.expenses) && state.currentBill.expenses.length > 0 ? 'TIMELINE' : 'SINGLE');
        state.currentBill.expenses = Array.isArray(state.currentBill.expenses) ? state.currentBill.expenses : [];
        if (!Array.isArray(state.currentBill.items)) {
          state.currentBill.items = [];
        }
        const members = state.currentBill.members;
        if (!Array.isArray(members) || members.length === 0) {
          const defaultMember = getCurrentUserMember();
          state.currentBill.members = [defaultMember];
          state.currentBill.paidByMemberId = defaultMember.id;
          return;
        }
        // Preserve historical member IDs and allocations. Never deduplicate by name.
      },
    }
  )
);
// Track committed edits, including mutations whose save is scheduled by the hook.
useBillStore.subscribe((state, previous) => {
  if (remoteUpdate) return;
  if (state.savedGroups !== previous.savedGroups && JSON.stringify(state.savedGroups) !== JSON.stringify(previous.savedGroups)) {
    groupsRevision++;
  }
  if (state.currentBill?.id !== previous.currentBill?.id) loadGeneration++;
  if (state.currentBill === previous.currentBill && state.history === previous.history && state.sharedBills === previous.sharedBills) return;
  billMutationRevision++;
  const owner = useAuthStore.getState().user?.id;
  if (!owner) return;
  const changed = state.history.filter(bill => {
    // List projections must never enter dirtyBills/SaveQueue: they intentionally
    // omit avatar, banking and payment-media fields from the authoritative bill.
    if ((bill as BillSession & { __historyProjection?: boolean }).__historyProjection) return false;
    const old = previous.history.find(candidate => candidate.id === bill.id);
    return !old || billSaveRevision(old) !== billSaveRevision(bill);
  });
  if (state.currentBill && previous.currentBill?.id === state.currentBill.id &&
      billSaveRevision(state.currentBill) !== billSaveRevision(previous.currentBill)) changed.push(state.currentBill);
  for (const bill of changed) {
    if (!isVersionedBill(bill) && !bill.isSharedBill && (!bill.user_id || bill.user_id === owner)) dirtyBills.set(owner + ':' + bill.id, JSON.parse(billSaveRevision(bill)));
  }
  const old = previous.currentBill;
  if (old && state.currentBill && old.id !== state.currentBill.id && dirtyBills.has(owner + ':' + old.id)) {
    // Defer the network queue until after the navigation render, not during the click.
    // Capture the bill ID, then re-read the freshest dirty revision for this account.
    const outgoingKey = owner + ':' + old.id;
    setTimeout(() => {
      if (useAuthStore.getState().user?.id !== owner) return;
      const snapshot = dirtyBills.get(outgoingKey);
      if (!snapshot) return;
      void useBillStore.getState().saveBillToCloud(snapshot).then(result => {
        if (result.status === 'error' && useAuthStore.getState().user?.id === owner) {
          useBillStore.setState({ syncError: result.error || 'Background bill sync failed. Previous bill is in local History; retry sync.' });
        }
      }).catch(error => {
        if (useAuthStore.getState().user?.id === owner) {
          useBillStore.setState({ syncError: error instanceof Error ? error.message : 'Background bill sync failed.' });
        }
      });
    }, 0);
  }
});
