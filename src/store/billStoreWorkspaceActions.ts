import { isBillReadOnly, type BillSession, type BillExpense, type BillMode, type Member, type ExpenseItem } from '../types/bill';
import { useAuthStore } from './useAuthStore';
import { useProfileStore } from './useProfileStore';
import { isValidHistoryBill, withBillInHistory } from './billSnapshot';
import { persistenceOwnerMatches } from './billLocalPersistence';
import { isValidUUID } from '../utils/isValidUUID';
import { isVersionedBill } from '../utils/billFinancialLifecycle';
import { findTimelineAssignmentIssues, repairTimelineAssignments as applyTimelineRepair } from '../utils/timelineAssignmentRepair';
import { AVATAR_COLORS, canSyncOwnedBill, findSelfMemberId, generateId, USER_SELF_ID } from './billStoreIdentity';
import type { BillState, BillSaveResult, BillStoreGet, BillStoreSet } from './billStoreTypes';
import { withExpandedBillMembers } from './billStoreMemberAssignments';

type WorkspaceActionDependencies = {
  get: BillStoreGet;
  set: BillStoreSet;
  allowPersistenceWrites: () => boolean;
  incrementLoadGeneration: () => void;
  createEmptyBill: (mode?: BillMode) => BillSession;
  getCurrentUserMember: () => Member;
};

type WorkspaceActions = Pick<BillState,
  'syncProfileToMember' | 'setBillMode' | 'addExpense' | 'ensureCurrentUserMember' |
  'createFreshBill' | 'switchWorkspaceMode' | 'initializeNewBill' | 'updateBillTitle' |
  'updateCurrency' | 'updatePayer' | 'updateTax' | 'updateTip' | 'updateExpense' |
  'removeExpense' | 'clearAllExpenses' | 'addItemToExpense' | 'updateExpenseItem' |
  'repairTimelineAssignments' | 'removeExpenseItem' | 'addMember' | 'removeMember' |
  'updateMember' |
  'addItem' | 'updateItem' | 'removeItem' | 'clearAllItems' | 'toggleMemberOnItem' |
  'assignAllMembersToItem'>;

export function createBillWorkspaceActions(deps: WorkspaceActionDependencies): WorkspaceActions {
  const { get, set, allowPersistenceWrites, incrementLoadGeneration, createEmptyBill, getCurrentUserMember } = deps;

  // Keep the existing legacy guard and synchronous state/history update before cloud save.
  const editLegacyBill = (edit: (bill: BillSession) => Partial<BillSession>) => {
    const { currentBill } = get();
    if (!currentBill || isVersionedBill(currentBill)) return;
    const updatedBill = { ...currentBill, ...edit(currentBill) };
    set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
    void get().saveBillToCloud(updatedBill);
  };
  const editExpenses = (edit: (expenses: BillExpense[]) => BillExpense[]) =>
    editLegacyBill(bill => ({ expenses: edit(Array.isArray(bill.expenses) ? bill.expenses : []) }));
  const editExpenseItems = (expenseId: string, edit: (items: ExpenseItem[]) => ExpenseItem[]) =>
    editExpenses(expenses => expenses.map(expense => expense.id === expenseId
      ? { ...expense, items: edit(Array.isArray(expense.items) ? expense.items : []) }
      : expense));
  const editItems = (edit: (items: ExpenseItem[], bill: BillSession) => ExpenseItem[]) =>
    editLegacyBill(bill => ({ items: edit(Array.isArray(bill.items) ? bill.items : [], bill) }));

  return {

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
        !persistenceOwnerMatches(get().persistenceOwner, userId) || !allowPersistenceWrites()) {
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
    incrementLoadGeneration();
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
        !persistenceOwnerMatches(get().persistenceOwner, owner) || !allowPersistenceWrites()) {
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
    incrementLoadGeneration();
    set(state => ({
      currentBill: next,
      // An already archived immutable snapshot needs no new history write.
      history: state.history.includes(previous) || !isValidHistoryBill(previous)
        ? state.history : withBillInHistory(state, previous),
      workspaceDrafts: { ...state.workspaceDrafts, [previousMode]: previous, [mode]: next },
    }));
    return { status: 'saved', billId: next.id };
  },

  initializeNewBill: (mode: BillMode = 'SINGLE') => {
    const activeUserId = useAuthStore.getState().user?.id;
    if (get().persistenceHydration !== 'ready' || !persistenceOwnerMatches(get().persistenceOwner, activeUserId) || !allowPersistenceWrites()) return;
    incrementLoadGeneration();
    const me = getCurrentUserMember();
    const blank: BillSession = { ...createEmptyBill(mode), members: [me], paidByMemberId: me.id };
    set(state => ({
      currentBill: blank,
      workspaceDrafts: { ...state.workspaceDrafts, [mode]: blank },
    }));
  },

  updateBillTitle: title => editLegacyBill(() => ({ title })),

  updateCurrency: currency => editLegacyBill(() => ({ currency })),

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

  updateTax: taxPercent => editLegacyBill(() => ({ taxPercent })),

  updateTip: tipPercent => editLegacyBill(() => ({ tipPercent })),

  updateExpense: (expenseId, updates) => editExpenses(expenses => expenses.map(expense =>
    expense.id === expenseId ? { ...expense, ...updates, id: expense.id } : expense)),

  removeExpense: expenseId => editExpenses(expenses => expenses.filter(expense => expense.id !== expenseId)),

  clearAllExpenses: () => editLegacyBill(() => ({ expenses: [] })),

  addItemToExpense: (expenseId, item) => editExpenseItems(expenseId, items =>
    [...items, { ...item, id: generateId() }]),

  updateExpenseItem: (expenseId, itemId, updates) => editExpenseItems(expenseId, items =>
    items.map(item => item.id === itemId ? { ...item, ...updates, id: item.id } : item)),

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

  removeExpenseItem: (expenseId, itemId) => editExpenseItems(expenseId, items =>
    items.filter(item => item.id !== itemId)),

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
    const updatedBill = withExpandedBillMembers(currentBill, safeItems, safeMembers, updatedMembers, newMember.id);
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

  addItem: item => editItems(items => [...items, { ...item, id: generateId() }]),

  updateItem: (itemId, updates) => editItems(items =>
    items.map(item => item.id === itemId ? { ...item, ...updates } : item)),

  removeItem: itemId => editItems(items => items.filter(item => item.id !== itemId)),

  clearAllItems: () => editLegacyBill(() => ({ items: [] })),

  toggleMemberOnItem: (itemId, memberId) => editItems(items => items.map(item => {
    if (item.id !== itemId) return item;
    const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
    return {
      ...item,
      assignedMemberIds: assigned.includes(memberId)
        ? assigned.filter(id => id !== memberId)
        : [...assigned, memberId],
    };
  })),

  assignAllMembersToItem: itemId => editItems((items, bill) => {
    const members = Array.isArray(bill.members) ? bill.members : [];
    return items.map(item => item.id === itemId
      ? { ...item, assignedMemberIds: members.map(member => member.id) }
      : item);
  }),

  };
}
