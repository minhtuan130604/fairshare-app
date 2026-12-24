import { readPendingGroups, setGroupsPending, getSessionSyncTime, setSessionSyncTime } from './billSyncStorage';
import { isValidHistoryBill, normalizeHistoryBills, withBillInHistory, createBillSummary, stripBase64Images, sanitizeBillForLocalStorage, sanitizeGroups } from './billSnapshot';
import { type BillPersistenceOwner, persistenceOwnerMatches, billBelongsToPersistenceOwner, filterPersistedBills, recoverySnapshotKey, readRecoveryRecords, financialRecoverySnapshot, preserveUnownedPersistence, retryPendingRecovery, readActivePersistence, recoveryEnvelopeMatches, persistedHasRejectedBills, makeDurablePersistenceValue, writeDurablePersistence, emptyPersistedBillState, createBillLocalStorage } from './billLocalPersistence';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isBillReadOnly, type BillSession, type BillMode, type Member, type MemberGroup, type BillCategory } from '../types/bill';
import { supabase } from '../lib/supabase';
import { bindOpeningHistoryLedger, clearHistoryLedgers, hasHistoryLedger } from '../lib/historyLedgerPrefetch';
import { useAuthStore } from './useAuthStore';
import { SaveQueue, bounded } from './saveQueue';
import { bindLegacyDraft, createLegacyBrowserMutationClient } from '../lib/legacyMutationClient';
import { createLegacyMutationWorkspace, mergeIndependentLegacyAdditions } from '../lib/legacyMutationWorkspace';
import { createFinancialSaveClient } from '../lib/financialSaveClient';
import { enqueueFinancialSave } from './financialSaveQueue';
import { financialSaveRecovery, notifyFinancialRecoveryChange, matchesRecoveredDocument, matchesVersionedBaseline, parseVersionedSaveBaseline, readNewBillRecoveries, type VersionedSaveBaseline } from '../lib/financialSaveRecovery';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
import { createNewFinancialRequest } from '../lib/financialCreateV2';
import { createVersionedEditRequest } from '../lib/financialEditV2';
import { isValidUUID } from '../utils/isValidUUID';
import { readDefaultCurrency } from '../utils/currencyPreference';
import { rememberLocalBillWrite } from '../utils/realtimeBillSnapshot';
import { isVersionedBill, financialSaveRevision } from '../utils/billFinancialLifecycle';
import { assertStrictFinancialTransport } from '../utils/financialTransport';

import { useProfileStore } from './useProfileStore';

import type { BillState, BillSaveResult } from './billStoreTypes';
import { createBillWorkspaceActions } from './billStoreWorkspaceActions';
import { createBillGroupActions } from './billStoreGroupActions';
import { createBillPaymentActions } from './billStorePaymentActions';
import { AVATAR_COLORS, canSyncOwnedBill, generateId, USER_SELF_ID } from './billStoreIdentity';

export type { BillSaveResult, BillSaveState } from './billStoreTypes';
export type { BillPersistenceOwner } from './billLocalPersistence';
export { USER_SELF_ID } from './billStoreIdentity';
export const billSaveRevision = financialSaveRevision;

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
  id: createWorkspaceBillId(),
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

let allowPersistenceWrites = false;
const safeLocalStorage = createBillLocalStorage(() => allowPersistenceWrites);

const saveQueue = new SaveQueue();
let saveRequestId = 0;
let saveSession = 0;
let billMutationRevision = 0;
let billAcknowledgementRevision = 0;
let loadGeneration = 0;
let fetchGeneration = 0;
let remoteUpdate = false;
const dirtyBills = new Map<string, BillSession>();
// A delete holds its physical lock even when the caller's timeout expires.
// Acknowledged IDs prevent stale callbacks from recreating a deleted V1 bill
// via the legacy upsert. These are tab-local guards, not server tombstones.
const pendingOwnedDeletes = new Set<string>();
const acknowledgedOwnedDeletes = new Set<string>();
const ownedDeleteKey = (owner: string, billId: string) => owner + ':' + billId;
const ownedDeleteBlocked = (key: string) => pendingOwnedDeletes.has(key) || acknowledgedOwnedDeletes.has(key);
const OWNED_DELETE_FAILED = 'Owned bill deletion not confirmed; local data retained.';
const OWNED_DELETE_BUSY = 'Bill has pending local changes or a cloud operation; sync before deleting.';
const OWNED_DELETE_CONFLICT = 'Cloud deletion confirmed; newer local edits retained. Review before deleting again.';
// Independent opt-in. The legacy autosave and mutation guards remain in place.
const versionedSaveEnabled = import.meta.env.VITE_FINANCIAL_SAVE_V2 === 'true';
const versionedActionsEnabled = import.meta.env.VITE_FINANCIAL_PAYMENT_V2_PREVIEW === 'true' &&
  import.meta.env.VITE_FINANCIAL_PAYMENT_V2_ACTIONS === 'true';
// The build guard rejects this flag outside approved financial-staging.
const legacyCasEnabled = import.meta.env.VITE_LEGACY_CAS_R22 === 'true' &&
  import.meta.env.MODE === 'financial-staging' && !versionedSaveEnabled;
const legacyClient = createLegacyBrowserMutationClient({
  enabled: legacyCasEnabled,
  session: () => ({ owner: useAuthStore.getState().user?.id ?? null, epoch: saveSession }),
  rpc: async (name, args) => {
    if (!supabase) throw new Error('Supabase unavailable');
    return await supabase.rpc(name, args);
  },
});
const legacyFullColumns = 'id,user_id,title,data,summary,created_at,transfer_confirmations,settled_transfers,legacy_save_revision_token';
async function readLegacyOwnedRow(owner: string, id: string) {
  if (!supabase) throw new Error('Supabase unavailable');
  const { data, error } = await bounded(supabase.from('bills').select(legacyFullColumns)
    .eq('user_id', owner).eq('id', id).maybeSingle());
  if (error) throw error;
  if (data && (data.id !== id || data.user_id !== owner)) throw new Error('Invalid owned row');
  return data;
}
const legacyWorkspace = createLegacyMutationWorkspace(legacyClient, readLegacyOwnedRow);
function createWorkspaceBillId() {
  const id = generateId();
  if (legacyCasEnabled) {
    const owner = useAuthStore.getState().user?.id;
    if (owner) legacyWorkspace.markNew(owner, id);
  }
  return id;
}
export function readActiveLegacyMutationRecovery(billId: string) {
  if (!legacyCasEnabled) return null;
  const owner = useAuthStore.getState().user?.id;
  const bill = useBillStore.getState().currentBill;
  if (!owner || !bill || bill.id !== billId || !fullLegacyLocal(bill, owner)) return null;
  return legacyClient.inspect(billId);
}
const fullLegacyLocal = (bill: BillSession | null | undefined, owner: string): bill is BillSession => Boolean(
  bill && !isVersionedBill(bill) && !bill.isSharedBill && (!bill.user_id || bill.user_id === owner) &&
  !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection);
const legacyLocalComparable = (bill: BillSession, owner: string) => {
  const { transfer_confirmations: _confirmations, settled_transfers: _settled, ...document } = bill;
  return JSON.stringify(JSON.parse(billSaveRevision({ ...document, title: document.title || 'Hóa đơn', user_id: owner, isSharedBill: false, shareId: undefined })), (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value);
};
// Read-only cloud preview and explicit recovery actions. No new token is
// attached to a differing draft; only the cloud document itself may adopt it.
function legacyCloudDocument(row: NonNullable<Awaited<ReturnType<typeof readLegacyOwnedRow>>>, owner: string): BillSession {
  const raw = row.data as BillSession;
  if (!raw || raw.id !== row.id || raw.title !== row.title || !Array.isArray(raw.items) || !Array.isArray(raw.members) || !fullLegacyLocal(raw, owner)) {
    throw new Error('Invalid owned cloud document');
  }
  return { ...raw, id: row.id, user_id: owner, isSharedBill: false, shareId: undefined,
    mode: raw.expenses?.length ? 'TIMELINE' : (raw.mode || 'SINGLE'),
    transfer_confirmations: row.transfer_confirmations ?? raw.transfer_confirmations ?? {},
    settled_transfers: row.settled_transfers ?? raw.settled_transfers ?? [] };
}
function activeLegacyContext(expected: BillSession) {
  const owner = useAuthStore.getState().user?.id;
  const session = saveSession;
  const state = useBillStore.getState();
  if (!legacyCasEnabled || !owner || state.currentBill !== expected || !fullLegacyLocal(expected, owner) ||
      !allowPersistenceWrites || state.persistenceHydration !== 'ready' || !persistenceOwnerMatches(state.persistenceOwner, owner)) return null;
  const key = ownedDeleteKey(owner, expected.id);
  const valid = () => {
    const current = useBillStore.getState();
    return sessionValid(session, owner) && current.currentBill === expected && allowPersistenceWrites &&
      current.persistenceHydration === 'ready' && persistenceOwnerMatches(current.persistenceOwner, owner) &&
      !saveQueue.busy(key) && !ownedDeleteBlocked(key);
  };
  return { owner, key, valid };
}
// Only a preview produced by this tab's authorized full-row read can be used
// for a confirmed resolution. A changed token requires another comparison.
const legacyPreviewRevisions = new WeakMap<BillSession, string>();
export async function readActiveLegacyCloudPreview(expected: BillSession): Promise<BillSession | null> {
  const ctx = activeLegacyContext(expected);
  if (!ctx || !ctx.valid()) throw new Error('Cloud preview unavailable');
  const row = await readLegacyOwnedRow(ctx.owner, expected.id);
  if (!ctx.valid()) throw new Error('Cloud preview expired');
  const cloud = row ? legacyCloudDocument(row, ctx.owner) : null;
  if (cloud && row) {
    if (typeof row.legacy_save_revision_token !== 'string') throw new Error('Invalid cloud preview revision');
    legacyPreviewRevisions.set(cloud, row.legacy_save_revision_token);
    rememberRecordedBill(cloud);
  }
  return cloud;
}
function rememberVerifiedVersionedBill(baseline: VersionedSaveBaseline, current: BillSession) {
  rememberRecordedBill({ ...baseline.snapshot.payload, isSharedBill: false } as unknown as BillSession,
    { status: 'saved', ownerId: baseline.ownerId, billId: baseline.billId, revision: JSON.stringify(current) });
}
function rememberRecordedBill(bill: BillSession, verifiedVersionedPayment?: BillSaveResult) {
  // Invalidate a list request started before this verified full-row read.
  billAcknowledgementRevision++;
  hydrate(() => useBillStore.setState(state => ({
    recordedHistory: withBillInHistory({ history: state.recordedHistory ?? [] }, bill),
    ...(verifiedVersionedPayment ? { verifiedVersionedPayment } : {}),
  })));
}
export function hasLegacyHistoryRecovery(billId: string): boolean {
  return legacyCasEnabled && Boolean(useAuthStore.getState().user?.id) && legacyWorkspace.hasRecovery(billId);
}
function installLegacyCloudDocument(owner: string, bill: BillSession) {
  rememberRecordedBill(bill);
  const key = ownedDeleteKey(owner, bill.id);
  dirtyBills.delete(key);
  persistedBillFingerprints.set(key, billSaveRevision(bill));
  billMutationRevision++;
  loadGeneration++;
  hydrate(() => useBillStore.setState(state => {
    const cloudSaves = { ...state.cloudSaves };
    delete cloudSaves[key];
    return { currentBill: bill, history: withBillInHistory(state, bill), cloudSaves, cloudSave: null, syncError: null,
      workspaceDrafts: Object.fromEntries(Object.entries(state.workspaceDrafts).map(([mode, draft]) => [mode, draft?.id === bill.id ? bill : draft])) };
  }));
}
type LegacyResolutionContext = NonNullable<ReturnType<typeof activeLegacyContext>>;
async function readLegacyResolution(ctx: LegacyResolutionContext, id: string, viewed?: BillSession) {
  const row = await readLegacyOwnedRow(ctx.owner, id);
  if (!row || !ctx.valid()) return null;
  const cloud = legacyCloudDocument(row, ctx.owner);
  if (viewed && (legacyPreviewRevisions.get(viewed) !== row.legacy_save_revision_token || billSaveRevision(cloud) !== billSaveRevision(viewed))) return null;
  return { row, cloud };
}
async function bindLegacyResolution(ctx: LegacyResolutionContext, row: NonNullable<Awaited<ReturnType<typeof readLegacyOwnedRow>>>, entry: ReturnType<typeof legacyClient.inspect>) {
  // Validate the full raw row before dismissing anything.
  if (!ctx.valid()) return false;
  bindLegacyDraft(ctx.owner, row.id, row, row.data);
  if (entry && !await legacyClient.dismissRejected(row.id, JSON.parse(entry.request.body).p_request, true)) return false;
  if (!ctx.valid() || legacyClient.inspect(row.id)) return false;
  legacyWorkspace.bind(ctx.owner, row);
  return true;
}
/** Only an explicitly confirmed terminal rejection (or no retained operation)
 * may be discarded. Pending/acknowledged requests are never erased here. */
export async function acceptActiveLegacyCloudVersion(expected: BillSession, viewed?: BillSession): Promise<boolean> {
  const ctx = activeLegacyContext(expected);
  if (!ctx || !ctx.valid()) return false;
  try {
    const entry = legacyClient.inspect(expected.id);
    if (entry && entry.status !== 'conflict' && entry.status !== 'rejected') return false;
    const resolution = await readLegacyResolution(ctx, expected.id, viewed);
    if (!resolution || !await bindLegacyResolution(ctx, resolution.row, entry) || !ctx.valid()) return false;
    installLegacyCloudDocument(ctx.owner, resolution.cloud);
    return true;
  } catch { return false; }
}
/** A merge proposal is available only when the original loaded baseline still
 * exists in this session and both sides only added separate items. */
export function previewActiveLegacyMerge(expected: BillSession, cloud: BillSession): BillSession | null {
  const ctx = activeLegacyContext(expected);
  if (!ctx || !ctx.valid() || !legacyPreviewRevisions.has(cloud)) return null;
  try {
    const base = legacyWorkspace.conflictBaseline(ctx.owner, expected.id);
    if (!base) return null;
    const merged = mergeIndependentLegacyAdditions(legacyCloudDocument(base, ctx.owner), expected, cloud);
    return merged && Number.isFinite(createBillSummary(merged).total) ? merged : null;
  } catch { return null; }
}
/** Explicitly confirm a reviewed merge, then CAS against the same cloud
 * document. A later cloud edit cannot be overwritten by this operation. */
export async function mergeActiveLegacyDraft(expected: BillSession, viewed: BillSession): Promise<boolean> {
  const ctx = activeLegacyContext(expected);
  if (!ctx || !ctx.valid()) return false;
  try {
    const entry = legacyClient.inspect(expected.id);
    if (entry?.status !== 'conflict') return false;
    const resolution = await readLegacyResolution(ctx, expected.id, viewed);
    if (!resolution) return false;
    const merged = previewActiveLegacyMerge(expected, viewed);
    if (!merged || !Number.isFinite(createBillSummary(merged).total)) return false;
    if (!await bindLegacyResolution(ctx, resolution.row, entry) || !ctx.valid()) return false;
    rememberRecordedBill(resolution.cloud);
    persistedBillFingerprints.delete(ctx.key);
    dirtyBills.set(ctx.key, merged);
    billMutationRevision++;
    loadGeneration++;
    hydrate(() => useBillStore.setState(state => ({ currentBill: merged, history: withBillInHistory(state, merged),
      workspaceDrafts: { ...state.workspaceDrafts, SINGLE: merged }, cloudSave: null, syncError: null })));
    return (await useBillStore.getState().saveBillToCloud(merged)).status === 'saved';
  } catch { return false; }
}
/** One bounded reconnect attempt for an active retained SAVE. Never retry a
 * delete or terminal conflict, and only advance newer edits after own exact ack. */
export async function resumeActiveLegacySave(): Promise<void> {
  const bill = useBillStore.getState().currentBill;
  if (!bill || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  const ctx = activeLegacyContext(bill);
  if (!ctx || !ctx.valid()) return;
  try {
    const entry = legacyClient.inspect(bill.id);
    if (!entry || !['pending', 'acknowledged'].includes(entry.status) || JSON.parse(entry.request.body).p_action !== 'save') return;
    const result = await useBillStore.getState().saveBillToCloud(bill, true);
    if (result.error === 'Previous save confirmed; newer local changes retained. Save again.' &&
        ctx.valid() && !legacyClient.inspect(bill.id)) {
      await useBillStore.getState().saveBillToCloud(bill);
    }
  } catch { /* Leave the retained operation available for manual recovery. */ }
}
/** Explicit fork: the original draft/outbox is not dismissed or overwritten.
 * Reset legacy settlement metadata for the new independent bill. */
export async function copyActiveLegacyDraft(expected: BillSession): Promise<boolean> {
  const ctx = activeLegacyContext(expected);
  if (!ctx || !ctx.valid()) return false;
  try {
    const copy: BillSession = { ...JSON.parse(billSaveRevision(expected)), id: crypto.randomUUID(), user_id: ctx.owner,
      isSharedBill: false, shareId: undefined, sharedBy: undefined, transfer_confirmations: {}, settled_transfers: [] };
    if (!isValidHistoryBill(copy) || !ctx.valid()) return false;
    legacyWorkspace.markNew(ctx.owner, copy.id);
    billMutationRevision++;
    loadGeneration++;
    hydrate(() => useBillStore.setState(state => ({ currentBill: copy,
      history: withBillInHistory({ history: withBillInHistory(state, expected) }, copy),
      workspaceDrafts: { ...state.workspaceDrafts, [copy.mode || 'SINGLE']: copy }, cloudSave: null, syncError: null })));
    return (await useBillStore.getState().saveBillToCloud(copy)).status === 'saved';
  } catch { return false; }
}
/** Reconnect/Realtime may refresh a known clean active snapshot, never a draft
 * with an unresolved outbox, queued write or unknown hydration baseline. */
export async function refreshCleanActiveLegacyBill(): Promise<void> {
  const bill = useBillStore.getState().currentBill;
  if (!bill) return;
  const ctx = activeLegacyContext(bill);
  if (!ctx) return;
  const knownClean = () => legacyWorkspace.bound(ctx.owner, bill.id) &&
    persistedBillFingerprints.get(ctx.key) === billSaveRevision(bill);
  const clean = () => ctx.valid() && !dirtyBills.has(ctx.key) && !legacyWorkspace.hasRecovery(bill.id) &&
    (knownClean() || !legacyWorkspace.bound(ctx.owner, bill.id));
  if (!isValidHistoryBill(bill) || !clean()) return;
  try {
    const row = await readLegacyOwnedRow(ctx.owner, bill.id);
    if (!clean()) return;
    const cloud = row ? legacyCloudDocument(row, ctx.owner) : null;
    // A restored but unbound draft may only adopt a token when it still
    // exactly matches the cloud. Never silently rebase a differing draft.
    if (!row || !cloud || (!knownClean() && legacyLocalComparable(bill, ctx.owner) !== legacyLocalComparable(cloud, ctx.owner))) {
      useBillStore.setState({ syncError: 'Cloud bill has changed; local draft retained.' });
      return;
    }
    legacyWorkspace.bind(ctx.owner, row);
    if (billSaveRevision(cloud) !== billSaveRevision(bill)) installLegacyCloudDocument(ctx.owner, cloud);
    else persistedBillFingerprints.set(ctx.key, billSaveRevision(bill));
  } catch { /* A failed read must never replace a local document. */ }
}
// A corrupted/unreadable recovery record is also a reason not to replace a
// local versioned snapshot with a remote projection.
function hasVersionedRecoveryId(owner: string, billId: string): boolean {
  if (!versionedSaveEnabled) return false;
  try { return financialSaveRecovery.read(owner, billId) !== null; }
  catch { return true; }
}
// Do not hide a draft if its recovery record is unreadable.
export function hasVersionedHistoryRecovery(billId: string): boolean {
  const owner = useAuthStore.getState().user?.id;
  return Boolean(owner && hasVersionedRecoveryId(owner, billId));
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

// Only called for an explicitly deleted guest bill or an acknowledged owned
// deletion. Invalidate older reads and remove the matching parked workspace
// as well as History; a fresh active bill has a different financial identity.
function removeOwnedBillLocally(billId: string, owner?: string) {
  const key = owner ? ownedDeleteKey(owner, billId) : undefined;
  if (key) {
    dirtyBills.delete(key);
    persistedBillFingerprints.delete(key);
  }
  billMutationRevision++;
  loadGeneration++;
  hydrate(() => useBillStore.setState(state => {
    const workspaceDrafts = { ...state.workspaceDrafts };
    for (const mode of ['SINGLE', 'TIMELINE'] as const) {
      if (workspaceDrafts[mode]?.id === billId) delete workspaceDrafts[mode];
    }
    let currentBill = state.currentBill;
    if (currentBill?.id === billId && !currentBill.isSharedBill) {
      const mode: BillMode = currentBill.mode === 'TIMELINE' || currentBill.expenses?.length ? 'TIMELINE' : 'SINGLE';
      const me = getCurrentUserMember();
      currentBill = { ...createEmptyBill(mode), members: [me], paidByMemberId: me.id };
      workspaceDrafts[mode] = currentBill;
    }
    const cloudSaves = { ...state.cloudSaves };
    if (key) delete cloudSaves[key];
    return {
      history: state.history.filter(bill => bill.id !== billId),
      recordedHistory: state.recordedHistory?.filter(bill => bill.id !== billId) ?? null,
      currentBill, workspaceDrafts, cloudSaves,
      cloudSave: state.cloudSave?.billId === billId ? null : state.cloudSave,
      syncError: null,
    };
  }));
}

/**
 * Consume a complete Realtime UPDATE for an owned, INACTIVE history bill.
 * Does not touch currentBill, dirty saves or the payment ledger. Reject any
 * partial event or locally modified bill; the caller will do the normal cloud
 * refresh in that case. No extra HTTP request is made on the accepted path.
 */
export function applyInactiveOwnedBillRealtime(event: unknown, ownerId: string): boolean {
  if (legacyCasEnabled) return false;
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
  if (dirtyBills.has(key) || saveQueue.busy(key) || ownedDeleteBlocked(key)) return false;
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
      dirtyBills.has(key) || saveQueue.busy(key) || ownedDeleteBlocked(key) ||
      useAuthStore.getState().user?.id !== ownerId) return false;
  persistedBillFingerprints.delete(key);
  hydrate(() => useBillStore.setState(current => ({
    history: current.history.map(bill => bill.id === billId ? refreshed : bill),
    ...(versionedSaveEnabled && current.recordedHistory ? {
      recordedHistory: withBillInHistory({ history: current.recordedHistory }, refreshed),
    } : {}),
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
// Full owned readbacks and completed saves populate this session-local map.
// A History list projection or locally hydrated draft cannot establish readiness.
export function verifiedOwnedLegacyLedgerRevision(owner: string, billId: string): string | undefined {
  const key = ownedDeleteKey(owner, billId);
  const status = useBillStore.getState().cloudSaves[key]?.status;
  if (useAuthStore.getState().user?.id !== owner ||
      ownedDeleteBlocked(key) || (legacyCasEnabled && legacyWorkspace.hasRecovery(billId)) ||
      status === 'queued' || status === 'saving') return undefined;
  return persistedBillFingerprints.get(key);
}
const lastSyncedGroupsByUser = new Map<string, string>();
const GROUPS_FETCH_COOLDOWN_MS = 30 * 1000;
const FETCH_BILLS_COOLDOWN_MS = 30 * 1000;
const BILLS_SYNC_TIME_KEY = 'fairshare_last_bills_fetch_time';
const GROUPS_SYNC_TIME_KEY = 'fairshare_last_groups_fetch_time';
let groupsWriteQueue: Promise<void> = Promise.resolve();
let lastFetchGroupsTime = 0;
let isFetchingGroupsInProgress = false;
let lastFetchBillsTime = 0;
let isFetchingBills = false;

export const useBillStore = create<BillState>()(
  persist(
    (set, get) => ({
      shareAccessRevision: 0,
      cloudSave: null,
      cloudSaves: {},
      verifiedVersionedPayment: null,
      verifiedReceivedPayment: null,
      persistenceOwner: null,
      persistenceHydration: 'pending',
      currentBill: null,
      workspaceDrafts: {},
      history: [],
      recordedHistory: null,
      historySecurePayments: {},
      historyFetchState: 'idle',
      savedGroups: [],
      sharedBills: [],
      theme: 'dark',
      isSyncing: false,
      syncError: null,

      ...createBillGroupActions({ get, set }),
      // Explicit share of linked members only, after a fresh owner verification.
      shareVersionedParticipants: async (billId) => {
        const owner = useAuthStore.getState().user?.id;
        const client = supabase;
        const current = get().currentBill;
        const session = saveSession, generation = loadGeneration;
        if (!versionedActionsEnabled || !versionedSaveEnabled || !owner || !client ||
            !current || current.id !== billId || current.user_id !== owner || current.isSharedBill ||
            current.calculationVersion !== CALCULATION_VERSION_V2) return false;
        const recipients = [...new Set([...(current.members || []), ...(current.timelineMembers || [])]
          .map(member => member.userId).filter((id): id is string => Boolean(id && id !== owner && isValidUUID(id))))];
        if (!recipients.length || recipients.length > 100) return false;
        const valid = () => sessionValid(session, owner) && loadGeneration === generation &&
          get().currentBill === current && get().persistenceHydration === 'ready' &&
          persistenceOwnerMatches(get().persistenceOwner, owner) && !hasVersionedRecoveryId(owner, billId);
        try {
          if (!valid()) return false;
          const baseline = await get().readVersionedSaveBaseline(billId);
          if (!valid() || !baseline || !matchesVersionedBaseline(baseline, current)) {
            if (valid()) set({ verifiedVersionedPayment: null });
            return false;
          }
          const { data, error } = await bounded(client.rpc('fairshare_share_bill', {
            p_bill_id: billId, p_receiver_ids: recipients,
          }));
          if (!valid() || error || typeof data !== 'number' || !Number.isInteger(data) ||
              data < 0 || data > recipients.length) return false;
          if (data > 0) set(state => ({ shareAccessRevision: state.shareAccessRevision + 1 }));
          return true;
        } catch { return false; }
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
            !ownedDeleteBlocked(ownedDeleteKey(user.id, billId)) &&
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
      ...createBillPaymentActions({ get, set }),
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
            .maybeSingle());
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


      ...createBillWorkspaceActions({
        get,
        set,
        allowPersistenceWrites: () => allowPersistenceWrites,
        incrementLoadGeneration: () => { loadGeneration++; },
        createEmptyBill,
        getCurrentUserMember,
      }),

      saveBillToHistory: async (): Promise<BillSaveResult> => {
        const { currentBill, history } = get();
        if (!currentBill || currentBill.isSharedBill || (currentBill.user_id && currentBill.user_id !== useAuthStore.getState().user?.id)) return { status: 'skipped' };
        if ((currentBill as BillSession & { __historyProjection?: boolean }).__historyProjection) {
          return { status: 'error', billId: currentBill.id, error: 'History projections cannot be saved as full bills.' };
        }
        const owner = useAuthStore.getState().user?.id;
        if (owner && ownedDeleteBlocked(ownedDeleteKey(owner, currentBill.id))) {
          return { status: 'error', billId: currentBill.id, ownerId: owner, error: OWNED_DELETE_FAILED };
        }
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
        set({ verifiedReceivedPayment: null });
        const departing = get().currentBill;
        const departingOwner = useAuthStore.getState().user?.id;
        if (departingOwner && ownedDeleteBlocked(ownedDeleteKey(departingOwner, billId))) {
          set({ syncError: OWNED_DELETE_FAILED });
          return;
        }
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
        if (legacyCasEnabled && owner && !bill?.isSharedBill && legacyWorkspace.hasRecovery(billId)) {
          const local = [get().currentBill, ...Object.values(get().workspaceDrafts), bill]
            .find(candidate => fullLegacyLocal(candidate, owner) && candidate.id === billId);
          if (local) hydrate(() => set({ currentBill: local }));
          else {
            // A retained save is full content, not a lossy History projection.
            // Never replace a newer complete local draft with the outbox.
            try {
              const entry = legacyClient.inspect(billId);
              const request = entry && JSON.parse(entry.request.body);
              if (request?.p_action === 'save' && request.p_data && valid()) {
                const restored = request.p_data as BillSession;
                hydrate(() => set(state => ({ currentBill: restored, history: withBillInHistory(state, restored) })));
              }
            } catch { /* Corrupt storage stays untouched. */ }
          }
          set({ syncError: 'Previous cloud operation unresolved; local draft retained. Use History sync to retry the same save.' });
          return;
        }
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
            (!legacyCasEnabled || isVersionedBill(bill)) &&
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
            const query = supabase.from('bills');
            // Keep each select literal separate for Supabase's type-level parser.
            const { data: ownedBill, error: ownedError } = legacyCasEnabled
              ? await bounded(query.select(legacyFullColumns).eq('user_id', user.id).eq('id', billId).maybeSingle())
              : hasHistoryLedger(user.id, billId)
                ? await bounded(query.select('id,user_id,title,data,summary,created_at,transfer_confirmations,settled_transfers,fairshare_payment_revision')
                  .eq('user_id', user.id).eq('id', billId).maybeSingle())
                : await bounded(query.select('id,user_id,title,data,summary,created_at,transfer_confirmations,settled_transfers')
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
              return false;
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
          if (legacyCasEnabled && fullLegacyLocal(loadedBill, user.id)) {
            rememberRecordedBill(loadedBill);
            // A restored full local draft is not assumed to be clean. Never
            // attach a newer cloud token to a differing local document.
            const local = [get().currentBill, bill, ...Object.values(get().workspaceDrafts)]
              .find(candidate => fullLegacyLocal(candidate, user.id) && candidate.id === loadedBill.id);
            if (local && legacyLocalComparable(local, user.id) !== legacyLocalComparable(loadedBill, user.id) &&
                persistedBillFingerprints.get(ownedDeleteKey(user.id, local.id)) !== billSaveRevision(local)) {
              hydrate(() => set({ currentBill: local, syncError: 'Cloud bill has changed; local draft retained.' }));
              return;
            }
            legacyWorkspace.bind(user.id, data);
          }
          // A complete owner-scoped cloud read is an acknowledgement in both
          // legacy modes. History projections and local drafts are not.
          if (data.user_id === user.id && data.id === billId && fullLegacyLocal(loadedBill, user.id) &&
              Array.isArray(raw.items) && Array.isArray(raw.members)) {
            persistedBillFingerprints.set(ownedDeleteKey(user.id, loadedBill.id), billSaveRevision(loadedBill));
          }
          // The server revision must match the complete, freshly authorized
          // document. No prefetched result can unlock a local draft or save.
          if (!legacyCasEnabled && !versionedSaveEnabled && !isVersionedBill(loadedBill) &&
              Array.isArray(raw.items) && Array.isArray(raw.members) &&
              (loadedBill.isSharedBill ? !!shareId : data.id === billId && fullLegacyLocal(loadedBill, user.id))) {
            bindOpeningHistoryLedger(loadedBill, user.id, data.fairshare_payment_revision);
          }
          hydrate(() => set((state) => ({
            currentBill: loadedBill,
            verifiedReceivedPayment: versionedActionsEnabled && loadedBill.isSharedBill &&
              loadedBill.calculationVersion === CALCULATION_VERSION_V2 && shareId && isValidUUID(shareId) &&
              state.persistenceHydration === 'ready' && persistenceOwnerMatches(state.persistenceOwner, user.id)
              ? { actorId: user.id, ownerId: data.user_id, billId: loadedBill.id, shareId, revision: JSON.stringify(loadedBill) } : null,
            ...(legacyCasEnabled && !loadedBill.isSharedBill ? {
              workspaceDrafts: Object.fromEntries(Object.entries(state.workspaceDrafts)
                .map(([mode, draft]) => [mode, draft?.id === loadedBill.id ? loadedBill : draft])),
            } : {}),
            history: loadedBill.isSharedBill ? state.history : withBillInHistory(state, loadedBill),
            sharedBills: loadedBill.isSharedBill
              ? [{ ...loadedBill, sharedBy: state.sharedBills.find(b => b.id === loadedBill.id)?.sharedBy }, ...state.sharedBills.filter(b => b.id !== loadedBill.id)]
              : state.sharedBills,
          })));
          return true;
        } catch (error) {
          if (valid()) set({ syncError: error instanceof Error ? error.message : 'Bill load failed' });
          return false;
        }
      },

      deleteBillFromHistory: async (billId: string) => {
        const owner = useAuthStore.getState().user?.id;
        const state = get();
        if (state.persistenceHydration !== 'ready' || !persistenceOwnerMatches(state.persistenceOwner, owner) || !allowPersistenceWrites) return false;
        if (owner) return get().deleteBillFromCloud(billId);
        const target = state.history.find(bill => bill.id === billId);
        if (!target || target.isSharedBill || target.user_id || isVersionedBill(target)) return false;
        removeOwnedBillLocally(billId);
        return true;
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
          if (legacyCasEnabled) {
            for (const bill of [local.currentBill, ...Object.values(local.workspaceDrafts), ...local.history]) {
              if (fullLegacyLocal(bill, user.id) && isValidHistoryBill(bill) &&
                  !protectedBills.some(protectedBill => protectedBill.id === bill.id)) protectedBills.push(bill);
            }
          }
          const protectedIds = new Set(protectedBills.map(bill => bill.id));
          // A concurrent list read is not a deletion acknowledgement. Keep the
          // previous local row until the owner-scoped delete actually settles.
          const deletingRows = local.history.filter(bill =>
            !protectedIds.has(bill.id) && pendingOwnedDeletes.has(ownedDeleteKey(user.id, bill.id)));
          const deletingIds = new Set(deletingRows.map(bill => bill.id));
          const safeHistory = [...protectedBills, ...deletingRows, ...myBills.filter(bill => !protectedIds.has(bill.id) && !deletingIds.has(bill.id))];
          const activeBill = get().currentBill;
          let refreshedCurrentBill = activeBill;
          if (activeBill && navigation === loadGeneration && !protectedIds.has(activeBill.id) &&
              !pendingOwnedDeletes.has(ownedDeleteKey(user.id, activeBill.id))) {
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
          const historySecurePayments: BillState['historySecurePayments'] = Object.create(null);
          for (const row of myBillsData) {
            const bill = myBills.find(candidate => candidate.id === row?.id);
            const keys: unknown = row?.secure_confirmed_transfer_keys;
            if (bill && (keys === null || (Array.isArray(keys) && keys.every(key => typeof key === 'string')))) {
              const status = row.secure_payment_status;
              const v2Status = row.financial_payment_status_v2;
              historySecurePayments[bill.id] = {
                bill, keys,
                ...(status === undefined ? {} : {
                  status: status === 'PAID' || status === 'PENDING' || status === 'NONE' ? status : 'UNKNOWN',
                }),
                ...(bill.calculationVersion === CALCULATION_VERSION_V2 && keys === null ? {
                  financialV2Status: v2Status === 'PAID' || v2Status === 'PENDING' || v2Status === 'NONE' ? v2Status : 'UNKNOWN',
                } : {}),
              };
            }
          }
          hydrate(() => set({
            history: safeHistory,
            recordedHistory: legacyCasEnabled || versionedSaveEnabled ? myBills : null,
            historySecurePayments,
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
        set({ verifiedVersionedPayment: null });
        const entry = get().readVersionedSaveRecovery(billId);
        if (!entry || entry.status !== 'saved' ||
            (expectedRequestId !== undefined && entry.request.requestId !== expectedRequestId)) return false;
        const baseline = await get().readVersionedSaveBaseline(billId);
        if (!valid() || !baseline || !matchesRecoveredDocument(entry, baseline, current)) return false;
        const cleared = await financialSaveRecovery.clear(owner, billId, entry.request.requestId, valid, entry);
        if (cleared) {
          if (current && valid()) rememberVerifiedVersionedBill(baseline, current);
          notifyFinancialRecoveryChange();
        }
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
        if (!owner || !current || !valid()) return false;
        set({ verifiedVersionedPayment: null });
        if (hasVersionedRecovery(owner, current)) return false;
        const baseline = await get().readVersionedSaveBaseline(billId);
        if (!valid() || !baseline || hasVersionedRecovery(owner, current)) return false;
        // Do not replace a differing local document. Explicit conflict resolution
        // belongs to the editor; this is only a verification of the cloud state.
        if (!matchesVersionedBaseline(baseline, current)) return false;
        rememberVerifiedVersionedBill(baseline, current);
        return true;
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

      // Only a new random ID and a null CAS token can enter the creation path.
      // Archive the outgoing workspace and publish the exact request only after
      // the write-ahead outbox has been verified under its cross-tab lock.
      createVersionedBill: async (expected, draft) => {
        const owner = useAuthStore.getState().user?.id;
        const session = saveSession;
        const generation = loadGeneration;
        let prepared = false;
        const valid = () => Boolean(versionedSaveEnabled && owner && sessionValid(session, owner) &&
          get().persistenceHydration === 'ready' && persistenceOwnerMatches(get().persistenceOwner, owner) &&
          allowPersistenceWrites && (prepared || (get().currentBill === expected && loadGeneration === generation)));
        if (!supabase || !owner || !valid()) return null;
        // Recheck linked accounts against the authenticated friend directory.
        const capturedDraft = structuredClone(draft);
        const linked = capturedDraft.members.filter(member => member.accountId !== undefined);
        if (linked.length) {
          if (!versionedActionsEnabled) return null;
          try {
            const { data, error } = await bounded(supabase.rpc('fairshare_get_friend_profiles'));
            if (!valid() || error || !Array.isArray(data) ||
                linked.some(member => !data.some((row: { id?: unknown }) => row?.id === member.accountId))) return null;
          } catch { return null; }
        }
        const request = createNewFinancialRequest(capturedDraft, owner, crypto.randomUUID(), crypto.randomUUID());
        if (!request) return null;
        const outcome = await financialSaveRecovery.save(request, valid,
          captured => enqueueFinancialSave(saveQueue, versionedSaveClient, captured, valid),
          captured => {
            prepared = true;
            const bill = { ...captured.payload, isSharedBill: false } as unknown as BillSession;
            set(state => {
              const archive = !expected.isSharedBill && (!expected.user_id || expected.user_id === owner) &&
                !(expected as BillSession & { __historyProjection?: boolean }).__historyProjection && isValidHistoryBill(expected);
              const history = archive ? withBillInHistory(state, expected) : state.history;
              return { currentBill: bill, history: withBillInHistory({ history }, bill), verifiedVersionedPayment: null };
            });
            notifyFinancialRecoveryChange();
          });
        notifyFinancialRecoveryChange();
        if (!valid()) return { status: 'cancelled', request };
        if (outcome.status === 'saved') billAcknowledgementRevision++;
        return outcome;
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
            set(state => ({ currentBill: staged!, history: withBillInHistory(state, staged!), verifiedVersionedPayment: null }));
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
        set({ verifiedVersionedPayment: null });
        const result = await financialSaveRecovery.save(request, valid,
          captured => enqueueFinancialSave(saveQueue, versionedSaveClient, captured, valid));
        notifyFinancialRecoveryChange();
        if (!valid()) return { status: 'cancelled', request };
        if (result.status === 'saved') billAcknowledgementRevision++;
        return result;
      },

      saveBillToCloud: async (billToSave?: BillSession, retryLegacy = false): Promise<BillSaveResult> => {
        const targetBill = billToSave || get().currentBill;
        const user = useAuthStore.getState().user;
        if (!user || !supabase || !targetBill || targetBill.isSharedBill || (targetBill.user_id && targetBill.user_id !== user.id)) return { status: 'skipped' };
        if (get().persistenceHydration !== 'ready' || !persistenceOwnerMatches(get().persistenceOwner, user.id) || !allowPersistenceWrites) return { status: 'skipped' };
        if (isVersionedBill(targetBill)) return { status: 'error', billId: targetBill.id, ownerId: user.id, error: 'Versioned bills are read-only until backend financial parity is enabled.' };
        if ((targetBill as BillSession & { __historyProjection?: boolean }).__historyProjection) {
          return { status: 'error', billId: targetBill.id, ownerId: user.id, error: 'History projections cannot be saved as full bills.' };
        }
        if (ownedDeleteBlocked(ownedDeleteKey(user.id, targetBill.id))) {
          return { status: 'error', billId: targetBill.id, ownerId: user.id, error: OWNED_DELETE_FAILED };
        }
        if (!isValidHistoryBill(targetBill)) return { status: 'skipped' };
        // Capture exactly the requested revision; never acknowledge a different payload.
        const cleanBill: BillSession = JSON.parse(billSaveRevision(targetBill));
        const revision = billSaveRevision(cleanBill);
        const key = user.id + ':' + cleanBill.id;
        const identity = { ownerId: user.id, billId: cleanBill.id, revision };
        const requestId = ++saveRequestId;
        const session = saveSession;
        const valid = () => sessionValid(session, user.id) && (!legacyCasEnabled ||
          (allowPersistenceWrites && get().persistenceHydration === 'ready' && persistenceOwnerMatches(get().persistenceOwner, user.id)));
        if (!saveQueue.busy(key) && persistedBillFingerprints.get(key) === revision &&
            (!legacyCasEnabled || (legacyWorkspace.bound(user.id, cleanBill.id) && !legacyWorkspace.hasRecovery(cleanBill.id)))) {
          if (dirtyBills.has(key) && billSaveRevision(dirtyBills.get(key)!) === revision) dirtyBills.delete(key);
          return { ...identity, status: 'saved' };
        }
        dirtyBills.set(key, cleanBill);
        const result = await saveQueue.enqueue(key, {
          revision, valid,
          notify: result => {
            if (!valid()) return;
            if (result.status === 'saved') {
              billAcknowledgementRevision++;
              persistedBillFingerprints.set(key, revision);
              if (dirtyBills.has(key) && billSaveRevision(dirtyBills.get(key)!) === revision) dirtyBills.delete(key);
              if (versionedSaveEnabled) rememberRecordedBill({ ...cleanBill, user_id: user.id, title: cleanBill.title || 'Hóa đơn', isSharedBill: false });
            }
            if ((get().cloudSaves[key]?.requestId || 0) <= requestId) {
              set(state => ({ cloudSaves: { ...state.cloudSaves, [key]: { ...identity, requestId, ...result } } }));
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
              if (legacyCasEnabled) {
                // The queue owns the physical write lane, including readback.
                const latest = dirtyBills.get(key);
                if (!valid() || (latest && billSaveRevision(latest) !== revision)) {
                  return { error: { message: 'Newer local changes retained; stale save stopped.' } };
                }
                // A retained request can be acknowledged while the editor has
                // newer content. Invalidate the previous fingerprint before
                // dispatch; only a verified latest save may restore it.
                persistedBillFingerprints.delete(key);
                const draft = { ...persistedData, title: persistedData.title || 'Hóa đơn' };
                return legacyWorkspace.save(user.id, draft, summary, valid, retryLegacy, row => {
                  if (valid()) rememberRecordedBill(legacyCloudDocument(row, user.id));
                });
              }
              // Only record the payload actually sent by the legacy route.
              // CAS retry may send an older immutable outbox document instead.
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
        const drafts = new Map([...dirtyBills.entries()].filter(([key]) => key.startsWith(owner + ':')));
        if (legacyCasEnabled) {
          const state = get();
          for (const bill of [state.currentBill, ...Object.values(state.workspaceDrafts), ...state.history]) {
            if (fullLegacyLocal(bill, owner) && legacyWorkspace.hasRecovery(bill.id) && !drafts.has(owner + ':' + bill.id)) {
              drafts.set(owner + ':' + bill.id, bill);
            }
          }
        }
        const pending = [...drafts.values()].map(bill => get().saveBillToCloud(bill, legacyCasEnabled));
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
        const refreshed = await get().fetchUserBills(true);
        return refreshed && sessionValid(session, owner) && !get().syncError;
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
            if (billToSync && !(billToSync as any).isSharedBill) {
              void get().saveBillToCloud(billToSync);
            }
          } catch (err) {
            console.error('Lỗi lưu đồng bộ tên lên Cloud:', err);
          }
        }
      },

      deleteBillFromCloud: async (billId: string) => {
        const client = supabase;
        const owner = useAuthStore.getState().user?.id;
        const state = get();
        if (!client || !owner || state.persistenceHydration !== 'ready' ||
            !persistenceOwnerMatches(state.persistenceOwner, owner) || !allowPersistenceWrites) return false;
        const key = ownedDeleteKey(owner, billId);
        const target = state.history.find(bill => bill.id === billId);
        const acknowledged = acknowledgedOwnedDeletes.has(key);
        if (!target) return acknowledged && !pendingOwnedDeletes.has(key);
        // This is the legacy V1 deletion path. Never remove a received or
        // versioned financial document through it.
        if (target.isSharedBill || (target.user_id && target.user_id !== owner) ||
            isVersionedBill(target) || hasVersionedRecoveryId(owner, billId)) return false;
        const dirtyAtStart = dirtyBills.get(key);
        if (pendingOwnedDeletes.has(key) || saveQueue.busy(key) || (dirtyAtStart && !acknowledged)) {
          set({ syncError: OWNED_DELETE_BUSY });
          return false;
        }
        const session = saveSession;
        const valid = () => sessionValid(session, owner);
        pendingOwnedDeletes.add(key);
        billMutationRevision++;
        set({ syncError: null });
        const operation = (async () => {
          try {
            if (legacyCasEnabled) {
              const operationId = await legacyWorkspace.remove(owner, billId, valid);
              if (!operationId || !valid()) throw new Error(OWNED_DELETE_FAILED);
              acknowledgedOwnedDeletes.add(key);
              hydrate(() => set(state => ({ recordedHistory: state.recordedHistory?.filter(bill => bill.id !== billId) ?? null })));
              if (dirtyBills.get(key) !== dirtyAtStart || saveQueue.busy(key)) {
                set({ syncError: OWNED_DELETE_CONFLICT });
                return false;
              }
              removeOwnedBillLocally(billId, owner);
              const localPresent = [get().currentBill, ...Object.values(get().workspaceDrafts), ...get().history]
                .some(bill => bill?.id === billId);
              await legacyWorkspace.finishDelete(owner, billId, operationId, localPresent);
              return true;
            }
            const { data, error } = await client.from('bills').delete()
              .eq('id', billId).eq('user_id', owner).select('id');
            // HTTP success with zero affected rows is not a first delete ack.
            // A retry after our own verified deletion may legitimately be empty.
            const confirmed = Array.isArray(data) &&
              ((data.length === 1 && data[0]?.id === billId) || (acknowledged && data.length === 0));
            if (error || !confirmed) throw new Error(OWNED_DELETE_FAILED);
            acknowledgedOwnedDeletes.add(key);
            if (!valid()) return false;
            if (versionedSaveEnabled) hydrate(() => set(state => ({
              recordedHistory: state.recordedHistory?.filter(bill => bill.id !== billId) ?? null,
            })));
            if (dirtyBills.get(key) !== dirtyAtStart || saveQueue.busy(key)) {
              set({ syncError: OWNED_DELETE_CONFLICT });
              return false;
            }
            removeOwnedBillLocally(billId, owner);
            return true;
          } catch {
            if (valid()) set({ syncError: OWNED_DELETE_FAILED });
            return false;
          } finally {
            pendingOwnedDeletes.delete(key);
          }
        })();
        try {
          return await bounded(operation);
        } catch {
          // Timeout is not rollback. Retain the physical lock until the above
          // operation settles; a late ack is session/dirty-state guarded.
          if (valid()) set({ syncError: OWNED_DELETE_FAILED });
          return false;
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
        legacyWorkspace.clear();
        groupsRevision++;
        loadGeneration++; fetchGeneration++;
        saveQueue.cancel();
        dirtyBills.clear();
        persistedBillFingerprints.clear(); lastSyncedGroupsByUser.clear();
        clearHistoryLedgers();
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
          verifiedVersionedPayment: null,
          verifiedReceivedPayment: null,
          persistenceOwner: null,
          persistenceHydration: 'pending',
          currentBill: null,
          workspaceDrafts: {},
          history: [],
          recordedHistory: null,
          historySecurePayments: {},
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
          recordedHistory: (legacyCasEnabled || versionedSaveEnabled) && userId ? [] : null,
          verifiedVersionedPayment: null,
          verifiedReceivedPayment: null,
          historySecurePayments: {},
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

          if (versionedSaveEnabled && userId) {
            for (const entry of readNewBillRecoveries(userId)) {
              const billId = entry.request.billId;
              if (restored.currentBill?.id === billId || restored.history.some(bill => bill.id === billId &&
                  !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection)) continue;
              const recovered = { ...entry.request.payload, user_id: userId, isSharedBill: false } as unknown as BillSession;
              restored = { ...restored, history: withBillInHistory(restored, recovered) };
            }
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
          recordedHistory: (legacyCasEnabled || versionedSaveEnabled) && userId ? [] : null,
          verifiedVersionedPayment: null,
          verifiedReceivedPayment: null,
          historySecurePayments: {},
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
          verifiedVersionedPayment: null,
          verifiedReceivedPayment: null,
          theme: persisted?.theme === 'light' || persisted?.theme === 'dark' ? persisted.theme : currentState.theme,
          persistenceOwner: null,
          persistenceHydration: 'pending',
          currentBill: null,
          workspaceDrafts: {},
          history: [],
          recordedHistory: null,
          historySecurePayments: {},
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
  const previousHistory = state.history === previous.history ? null : new Map<string, BillSession>();
  if (previousHistory) {
    for (const bill of previous.history) {
      if (!previousHistory.has(bill.id)) previousHistory.set(bill.id, bill);
    }
  }
  const changed = previousHistory ? state.history.filter(bill => {
    // List projections must never enter dirtyBills/SaveQueue: they intentionally
    // omit avatar, banking and payment-media fields from the authoritative bill.
    if ((bill as BillSession & { __historyProjection?: boolean }).__historyProjection) return false;
    const old = previousHistory.get(bill.id);
    return !old || (old !== bill && billSaveRevision(old) !== billSaveRevision(bill));
  }) : [];
  if (state.currentBill && state.currentBill !== previous.currentBill && previous.currentBill?.id === state.currentBill.id &&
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
