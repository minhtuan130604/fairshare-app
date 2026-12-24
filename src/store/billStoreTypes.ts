import type { BillSession, BillExpense, BillMode, Member, ExpenseItem, CurrencyCode, MemberGroup, BillCategory } from '../types/bill';
import type { ReceivedPaymentEvidence } from '../lib/financialPaymentWorkspace';
import type { FinancialCreateDraft } from '../lib/financialCreateV2';
import type { FinancialEdit } from '../lib/financialEditV2';
import type { FinancialSaveRequest, FinancialSaveOutcome } from '../lib/financialSaveClient';
import type { FinancialRecoveryEntry, VersionedSaveBaseline } from '../lib/financialSaveRecovery';
import type { BillPersistenceOwner } from './billLocalPersistence';
import type { StoreApi } from 'zustand';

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

export type HistoryPaymentStatus = 'PAID' | 'PENDING' | 'UNKNOWN' | 'NONE';
export type HistorySecurePayment = { bill: BillSession; keys: string[] | null; status?: HistoryPaymentStatus; financialV2Status?: HistoryPaymentStatus };

type HistoryFetchState = 'idle' | 'loading' | 'success' | 'error';
type BillPersistenceHydration = 'pending' | 'ready' | 'quarantined';

export interface BillState {
  cloudSave: BillSaveState | null;
  // Session-only evidence of a matching fresh V2 full-row read. Never persisted.
  verifiedVersionedPayment: BillSaveResult | null;
  verifiedReceivedPayment: ReceivedPaymentEvidence | null;
  persistenceOwner: BillPersistenceOwner | null;
  persistenceHydration: BillPersistenceHydration;
  cloudSaves: Record<string, BillSaveState>;
  currentBill: BillSession | null;
  history: BillSession[];
  recordedHistory: BillSession[] | null;
  historySecurePayments: Record<string, HistorySecurePayment>;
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
  addMember: (name: string) => void;
  removeMember: (memberId: string) => void;
  updateMember: (memberId: string, updates: Partial<Member>) => void;
  saveCurrentMembersAsGroup: (name: string, members?: Omit<Member, 'id'>[], avatarUrl?: string) => void;
  updateGroupDetails: (groupId: string, updates: { name?: string; avatar_url?: string }) => void;
  applyGroupToBill: (groupId: string) => void;
  deleteGroup: (groupId: string) => void;
  removeMemberFromGroup: (groupId: string, memberName: string) => void;
  updateGroupAvatar: (groupId: string, url: string) => void;
  syncGroupsToCloud: (groups?: MemberGroup[], force?: boolean) => Promise<void>;
  fetchUserGroups: () => Promise<void>;
  shareAccessRevision: number;
  shareVersionedParticipants: (billId: string) => Promise<boolean>;
  shareBillWithFriends: (billId: string, friendUserIds: string[]) => Promise<boolean>;
  addItem: (item: Omit<ExpenseItem, 'id'>) => void;
  updateItem: (itemId: string, updates: Partial<ExpenseItem>) => void;
  removeItem: (itemId: string) => void;
  clearAllItems: () => void;
  toggleMemberOnItem: (itemId: string, memberId: string) => void;
  assignAllMembersToItem: (itemId: string) => void;
  deleteSharedBill: (shareId: string) => Promise<boolean>;
  saveBillToHistory: () => Promise<BillSaveResult>;
  loadBillFromHistory: (billId: string) => void | boolean | Promise<void | boolean>;
  deleteBillFromHistory: (billId: string) => Promise<boolean>;
  fetchUserBills: (force?: boolean) => Promise<boolean>;
  saveBillToCloud: (bill?: BillSession, retryLegacy?: boolean) => Promise<BillSaveResult>;
  createVersionedBill: (expected: BillSession, draft: FinancialCreateDraft) => Promise<FinancialSaveOutcome | null>;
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
  deleteBillFromCloud: (billId: string) => Promise<boolean>;
  activatePersistenceOwner: (userId?: string) => void;
  updateGlobalDisplayName: (newName: string) => Promise<void>;
  toggleTheme: () => void;
  resetCurrentBill: () => void;
  resetSessionState: (ownerId?: string) => void;
  importBillFromURL: (encodedData: string) => boolean;
}

export type BillStoreSet = StoreApi<BillState>['setState'];

export type BillStoreGet = () => BillState;
