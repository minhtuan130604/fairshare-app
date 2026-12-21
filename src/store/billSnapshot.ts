import type { BillSession, MemberGroup } from '../types/bill';
import { calculateBillTotals } from '../utils/calculations';
import { isVersionedBill } from '../utils/billFinancialLifecycle';
import { billTotalOrLegacy } from '../utils/financialRead';

const BASE64_DATA_URL_RE = /^data:image\/[^;]+;base64,/i;

export function createBillSummary(bill: BillSession) {
  const clean = stripBase64Images(bill);
  const mode = clean.mode || (clean.expenses?.length ? 'TIMELINE' : 'SINGLE');
  const total = clean.calculationVersion === undefined ? calculateBillTotals(clean).total : billTotalOrLegacy(clean);
  const members = mode === 'TIMELINE'
    ? (clean.timelineMembers?.length ? clean.timelineMembers : clean.members || [])
    : clean.members || [];
  return {
    title: clean.title || 'Hóa đơn',
    currency: clean.currency || 'VND',
    total,
    memberCount: members.length,
  };
}


export function stripBase64Images<T>(value: T): T {
  if (typeof value === 'string') return (BASE64_DATA_URL_RE.test(value) ? '' : value) as T;
  if (Array.isArray(value)) return value.map((item) => stripBase64Images(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, stripBase64Images(item)]),
    ) as T;
  }
  return value;
}

export function sanitizeBillForLocalStorage(bill: BillSession | null): BillSession | null {
  // Chỉ lọc ở persistence/UI cục bộ; không dùng kết quả này để ghi lên DB.
  return bill ? stripBase64Images(bill) : null;
}

export const sanitizeGroups = (groups: MemberGroup[]): MemberGroup[] =>
  groups.map((group) => ({
    ...group,
    members: (group.members || []).map((member) => ({ ...member })),
  }));

export const isValidHistoryBill = (bill: BillSession): boolean => {
  if (isVersionedBill(bill)) return Boolean(bill.id);
  const normalizedTitle = bill.title?.trim().toLowerCase();
  const hasTitle = Boolean(normalizedTitle && normalizedTitle !== 'hóa đơn' && normalizedTitle !== 'hoa don');
  const hasValidTotal = (createBillSummary(bill).total ?? 0) > 0;
  // Preserve manually created members, zero-priced items and empty Timeline legs.
  // An untouched initial bill with only its owner is still not pushed to cloud.
  const hasManualContent = Boolean(bill.items?.length || bill.expenses?.length || (bill.members?.length || 0) > 1);
  return Boolean(bill.id && (hasTitle || hasValidTotal || hasManualContent));
};

export const normalizeHistoryBills = (bills: BillSession[]): BillSession[] => {
  const unique = bills.filter((bill, index, self) => Boolean(bill?.id) && index === self.findIndex((candidate) => candidate?.id === bill.id));
  return unique.filter(isValidHistoryBill);
};

export const withBillInHistory = (state: { history: BillSession[] }, bill: BillSession): BillSession[] => {
  if (!Array.isArray(state.history)) return [];
  return normalizeHistoryBills([bill, ...state.history.filter((savedBill) => savedBill.id !== bill.id)]);
};
