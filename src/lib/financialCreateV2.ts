import { isValidUUID } from '../utils/isValidUUID';
import type { BillMode, CurrencyCode } from '../types/bill';
import { CALCULATION_VERSION_V2, type TaxBaseV2 } from '../utils/financialEngineV2';
import { resolveFinancialBill } from '../utils/financialAdapter';
import { minorUnitsToCheckedNumber } from '../utils/financialMoney';
import { createFinancialSaveRequest } from './financialSaveClient';

export type CreateLine = { id: string; name: string; price: string; quantity: string; assignedMemberIds: string[] };
export type CreateExpense = { id: string; title: string; time: string; payerId: string; taxBase: TaxBaseV2; taxPercent: string; tipPercent: string; items: CreateLine[] };
export type FinancialCreateDraft = {
  title: string; date: string; mode: BillMode; currency: CurrencyCode;
  members: { id: string; name: string; accountId?: string }[]; expenses: CreateExpense[];
};

export const newCreateLine = (members: string[]): CreateLine => ({
  id: crypto.randomUUID(), name: '', price: '', quantity: '1', assignedMemberIds: [...members],
});
export const newCreateExpense = (members: string[]): CreateExpense => ({
  id: crypto.randomUUID(), title: '', time: new Date().toTimeString().slice(0, 5), payerId: members[0], taxBase: 'SUBTOTAL',
  taxPercent: '0', tipPercent: '0', items: [newCreateLine(members)],
});
export function newFinancialDraft(owner: string, name: string, mode: BillMode, currency: CurrencyCode): FinancialCreateDraft {
  return { title: '', date: new Date().toISOString(), mode, currency,
    members: [{ id: owner, name }], expenses: [newCreateExpense([owner])] };
}

const decimal = (value: string) => typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) && value.length <= 128;
const named = (value: string) => typeof value === 'string' && Boolean(value.trim()) && Array.from(value).length <= 500;

/** Explicit new-document boundary. No V1 import/conversion, inherited payment
 * state, account claims for guests, or token from an existing document. */
export function buildCreateDocument(draft: FinancialCreateDraft, owner: string, billId: string) {
  if (!named(draft.title) || !draft.members.length || draft.members[0].id !== owner ||
      !draft.members.every(member => named(member.name)) ||
      !draft.expenses.length || (draft.mode === 'SINGLE' && draft.expenses.length !== 1)) return null;
  const linked = draft.members.filter(member => member.accountId !== undefined);
  if (new Set(draft.members.map(member => member.id)).size !== draft.members.length ||
      linked.some(member => !member.accountId || !isValidUUID(member.accountId) ||
        member.accountId !== member.id || member.id === owner)) return null;
  const members = draft.members.map(member => ({ id: member.id, name: member.name.trim(),
    avatarColor: 'bg-blue-500', ...(member.id === owner ? { userId: owner } : member.accountId ? { userId: member.accountId } : {}) }));
  const participantIds = members.map(member => member.id);
  const expenses = draft.expenses.map(expense => ({
    id: expense.id, title: expense.title.trim(), time: expense.time, payerId: expense.payerId,
    participantIds, taxPercent: expense.taxPercent, tipPercent: expense.tipPercent,
    taxBase: expense.taxBase, items: expense.items.map(item => ({
      id: item.id, name: item.name.trim(), price: item.price, quantity: item.quantity,
      assignedMemberIds: [...item.assignedMemberIds],
    })),
  }));
  if (expenses.some(expense => !expense.items.length ||
      (draft.mode === 'TIMELINE' && (!named(expense.title) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(expense.time))) ||
      !decimal(expense.taxPercent) || !decimal(expense.tipPercent) ||
      expense.items.some(item => !named(item.name) || !decimal(item.price) || !decimal(item.quantity)))) return null;
  const first = expenses[0];
  const document = { id: billId, title: draft.title.trim(), date: draft.date, user_id: owner,
    calculationVersion: CALCULATION_VERSION_V2, currency: draft.currency, mode: draft.mode,
    splitMode: 'ITEMIZED', members, paidByMemberId: first.payerId,
    taxBase: first.taxBase, taxPercent: first.taxPercent, tipPercent: first.tipPercent,
    items: draft.mode === 'SINGLE' ? first.items : [],
    expenses: draft.mode === 'TIMELINE' ? expenses : [],
  };
  const resolved = resolveFinancialBill(document);
  if (resolved.kind !== 'v2' || resolved.result.status !== 'complete' || !resolved.result.totals) return null;
  try { minorUnitsToCheckedNumber(resolved.result.totals.total, resolved.result.currency); }
  catch { return null; }
  return { document, result: resolved.result };
}
export function createNewFinancialRequest(draft: FinancialCreateDraft, owner: string, billId: string, requestId: string) {
  const built = buildCreateDocument(draft, owner, billId);
  return built ? createFinancialSaveRequest(owner, built.document, null, requestId) : null;
}
