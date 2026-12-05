import { createFinancialSaveRequest, type FinancialSaveRequest } from './financialSaveClient';
import { matchesVersionedBaseline, type VersionedSaveBaseline } from './financialSaveRecovery';
import { captureStrictVersionedSaveSnapshot } from '../utils/financialSaveSnapshot';
import { resolveFinancialBill } from '../utils/financialAdapter';
import { PAYMENT_MAJOR_LIMIT } from '../utils/financialMoney';

type Document = Record<string, unknown>;
const record = (value: unknown): Document => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid edit document');
  return value as Document;
};
const text = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Invalid edit text');
  return value;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid edit list');
  return value;
};
const id = (value: unknown): string => {
  const result = text(value);
  if (!result.trim()) throw new Error('Invalid edit ID');
  return result;
};
const decimal = (value: unknown): string => {
  const result = text(value);
  if (result.length > 128 || !/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\s\S])/.test(result)) throw new Error('Invalid decimal');
  return result;
};
const key = (expenseId: string | null, itemId: string) => JSON.stringify([expenseId, itemId]);
export type FinancialLineEdit = { expenseId: string | null; itemId: string; price: string; quantity: string };
export type FinancialEdit = { title: string; lines: readonly FinancialLineEdit[] };
export type FinancialEditableLine = FinancialLineEdit & { label: string; expenseLabel: string };

/** Only full, strict, complete V2 documents enter the pilot editor. */
function completeDocument(value: unknown): Document {
  const snapshot = captureStrictVersionedSaveSnapshot(value);
  const resolution = resolveFinancialBill(snapshot.payload);
  if (resolution.kind !== 'v2' || resolution.result.status !== 'complete' || !resolution.result.totals ||
      resolution.result.totals.total > PAYMENT_MAJOR_LIMIT * BigInt(resolution.result.minorUnitScale)) throw new Error('Unsupported or incomplete edit document');
  return snapshot.payload as Document;
}
function activeExpenses(document: Document): { expenseId: string | null; source: Document }[] {
  if (document.mode === 'SINGLE') return [{ expenseId: null, source: document }];
  if (document.mode === 'TIMELINE') return list(document.expenses).map(value => {
    const source = record(value);
    return { expenseId: id(source.id), source };
  });
  throw new Error('Unsupported mode');
}
export function readFinancialEditableLines(value: unknown): FinancialEditableLine[] {
  const document = completeDocument(value);
  return activeExpenses(document).flatMap(({ expenseId, source }) => list(source.items).map(value => {
    const row = record(value);
    const itemId = id(row.id);
    return { expenseId, itemId, price: decimal(row.price), quantity: decimal(row.quantity),
      label: typeof row.name === 'string' && row.name ? row.name : itemId,
      expenseLabel: expenseId === null ? '' : typeof source.title === 'string' && source.title ? source.title : expenseId };
  }));
}

/** Build a detached exact request against the *same* cloud document, never a
 * freshly obtained token attached to a stale local document. No mode, member,
 * allocation, currency, payment-state or inactive-field rewrites. */
export function createVersionedEditRequest(baseline: VersionedSaveBaseline, current: unknown,
    edit: FinancialEdit, requestId: string): FinancialSaveRequest | null {
  if (!matchesVersionedBaseline(baseline, current)) throw new Error('Local and cloud snapshots differ');
  const source = completeDocument(baseline.snapshot.payload);
  const title = text(edit.title).trim();
  if (!title || Array.from(title).length > 500) throw new Error('Invalid title');
  const changes = new Map<string, FinancialLineEdit>();
  for (const change of edit.lines) {
    const itemKey = key(change.expenseId === null ? null : id(change.expenseId), id(change.itemId));
    if (changes.has(itemKey)) throw new Error('Duplicate edit line');
    changes.set(itemKey, { ...change, price: decimal(change.price), quantity: decimal(change.quantity) });
  }
  let changed = title !== source.title;
  const updateItems = (expense: Document, expenseId: string | null) => list(expense.items).map(value => {
    const row = record(value);
    const itemKey = key(expenseId, id(row.id));
    const next = changes.get(itemKey);
    if (!next) return row;
    changes.delete(itemKey);
    if (row.price === next.price && row.quantity === next.quantity) return row;
    changed = true;
    return { ...row, price: next.price, quantity: next.quantity };
  });
  const draft: Document = { ...source, title };
  if (source.mode === 'SINGLE') draft.items = updateItems(source, null);
  else draft.expenses = activeExpenses(source).map(({ expenseId, source: expense }) => ({ ...expense, items: updateItems(expense, expenseId) }));
  if (changes.size) throw new Error('Unknown or inactive edit line');
  if (!changed) return null;
  completeDocument(draft);
  return createFinancialSaveRequest(baseline.ownerId, draft, baseline.saveRevisionToken, requestId);
}
