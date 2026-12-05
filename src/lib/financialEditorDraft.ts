import type { BillSession } from '../types/bill';
import { readFinancialEditableLines, type FinancialEditableLine } from './financialEditV2';

// Tab-local recovery only: reload/navigation within the tab, not a durable
// cloud request. Independent tabs do not share writes to sessionStorage.
export type EditorDraft = { source: BillSession | null; baseline: string; title: string; lines: FinancialEditableLine[] };
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const key = (owner: string, bill: string) => 'fairshare:editor-draft:v1:' + JSON.stringify([owner, bill]);
function owned(bill: BillSession, owner: string) {
  return Boolean(owner && bill.user_id === owner && !bill.isSharedBill && bill.id);
}
export function freshEditorDraft(bill: BillSession): EditorDraft {
  return { source: bill, baseline: JSON.stringify(bill), title: bill.title || '', lines: readFinancialEditableLines(bill) };
}
export function sameEditorFields(a: EditorDraft, b: EditorDraft): boolean {
  return a.title.trim() === b.title.trim() && a.lines.length === b.lines.length && a.lines.every((line, i) => {
    const other = b.lines[i];
    return line.expenseId === other.expenseId && line.itemId === other.itemId && line.price === other.price && line.quantity === other.quantity;
  });
}
export function readEditorDraft(storage: DraftStorage, owner: string, bill: BillSession): EditorDraft {
  if (!owned(bill, owner)) throw new Error('Editor owner mismatch');
  const fresh = freshEditorDraft(bill);
  const raw = storage.getItem(key(owner, bill.id));
  if (raw === null) return fresh;
  const saved = JSON.parse(raw);
  if (saved?.version !== 1 || typeof saved.baseline !== 'string' || typeof saved.title !== 'string' || saved.title.length > 500 || !Array.isArray(saved.lines)) throw new Error('Invalid editor draft');
  const original = JSON.parse(saved.baseline) as BillSession;
  if (!owned(original, owner) || original.id !== bill.id) throw new Error('Editor draft scope mismatch');
  const originalLines = readFinancialEditableLines(original);
  if (saved.lines.length !== originalLines.length) throw new Error('Invalid editor draft lines');
  const lines = originalLines.map((line, i) => {
    const edit = saved.lines[i];
    if (!edit || edit.itemId !== line.itemId || edit.expenseId !== line.expenseId || typeof edit.price !== 'string' || typeof edit.quantity !== 'string' || edit.price.length > 128 || edit.quantity.length > 128) throw new Error('Invalid editor draft line');
    return { ...line, price: edit.price, quantity: edit.quantity };
  });
  // Deliberately conservative: different serialized snapshot => stale, even if
  // the change is harmless. Never silently attach unsent edits to a new CAS.
  return { source: saved.baseline === fresh.baseline ? bill : null, baseline: saved.baseline, title: saved.title, lines };
}
export function writeEditorDraft(storage: DraftStorage, owner: string, bill: BillSession, draft: EditorDraft): void {
  if (!owned(bill, owner) || draft.source !== bill || draft.baseline !== JSON.stringify(bill)) throw new Error('Stale editor draft');
  const storageKey = key(owner, bill.id);
  if (sameEditorFields(draft, freshEditorDraft(bill))) {
    storage.removeItem(storageKey);
    if (storage.getItem(storageKey) !== null) throw new Error('Draft removal failed');
    return;
  }
  const value = JSON.stringify({ version: 1, baseline: draft.baseline, title: draft.title, lines: draft.lines.map(({ expenseId, itemId, price, quantity }) => ({ expenseId, itemId, price, quantity })) });
  storage.setItem(storageKey, value);
  if (storage.getItem(storageKey) !== value) throw new Error('Draft write failed');
}
export function discardEditorDraft(storage: DraftStorage, owner: string, bill: BillSession): void {
  if (!owned(bill, owner)) throw new Error('Editor owner mismatch');
  const storageKey = key(owner, bill.id);
  storage.removeItem(storageKey);
  if (storage.getItem(storageKey) !== null) throw new Error('Draft removal failed');
}
