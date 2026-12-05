import { describe, expect, it } from 'vitest';
import type { BillSession } from '../types/bill';
import { freshEditorDraft, readEditorDraft, writeEditorDraft, discardEditorDraft } from './financialEditorDraft';
const owner = '10000000-0000-4000-8000-000000000001';
const fixture = () => ({ id: 'bill', user_id: owner, title: 'Test', date: '2026-12-05', calculationVersion: 'fairshare-financial-v2.0.0', currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', paidByMemberId: 'a', taxPercent: '0', tipPercent: '0', members: [{ id: 'a', name: 'A', userId: owner }], items: [{ id: 'i', name: 'Food', price: '1.25', quantity: '1', assignedMemberIds: ['a'] }] } as unknown as BillSession);
function storage() {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
}
describe('tab-scoped versioned editor drafts', () => {
  it('restores unsent exact text after reload, including incomplete decimals', () => {
    const db = storage(), bill = fixture(), draft = freshEditorDraft(bill);
    draft.title = 'New'; draft.lines[0].price = '1.';
    writeEditorDraft(db, owner, bill, draft);
    const reopened = fixture(), restored = readEditorDraft(db, owner, reopened);
    expect(restored.source).toBe(reopened); expect(restored.title).toBe('New'); expect(restored.lines[0].price).toBe('1.');
  });
  it('keeps stale edits but never attaches them to a changed snapshot', () => {
    const db = storage(), bill = fixture(), draft = { ...freshEditorDraft(bill), title: 'Local' };
    writeEditorDraft(db, owner, bill, draft);
    const remote = { ...bill, title: 'Remote' }, restored = readEditorDraft(db, owner, remote);
    expect(restored.source).toBeNull(); expect(restored.title).toBe('Local');
    expect(() => writeEditorDraft(db, owner, remote, restored)).toThrow();
  });
  it('isolates owners, bills and tab storage', () => {
    const db = storage(), bill = fixture();
    writeEditorDraft(db, owner, bill, { ...freshEditorDraft(bill), title: 'Local' });
    const otherOwner = 'other';
    expect(readEditorDraft(db, otherOwner, { ...bill, user_id: otherOwner }).title).toBe('Test');
    expect(readEditorDraft(db, owner, { ...bill, id: 'other' }).title).toBe('Test');
    expect(readEditorDraft(storage(), owner, bill).title).toBe('Test');
    expect(() => readEditorDraft(db, otherOwner, bill)).toThrow();
  });
  it('clears only the scoped draft on explicit discard or reverting to original', () => {
    const db = storage(), bill = fixture(), draft = freshEditorDraft(bill);
    writeEditorDraft(db, owner, bill, { ...draft, title: 'Local' });
    writeEditorDraft(db, owner, bill, draft); expect(db.data.size).toBe(0);
    writeEditorDraft(db, owner, bill, { ...draft, title: 'Local' });
    discardEditorDraft(db, owner, bill); expect(db.data.size).toBe(0);
  });
  it('rejects shared documents and malformed stored data', () => {
    const db = storage(), bill = fixture();
    expect(() => readEditorDraft(db, owner, { ...bill, isSharedBill: true })).toThrow();
    writeEditorDraft(db, owner, bill, { ...freshEditorDraft(bill), title: 'Local' });
    db.data.set([...db.data.keys()][0], '{bad');
    expect(() => readEditorDraft(db, owner, bill)).toThrow();
  });
  it('reports unverified storage writes instead of claiming persistence', () => {
    const db = storage(), bill = fixture();
    expect(() => writeEditorDraft({ ...db, setItem: () => {} }, owner, bill, { ...freshEditorDraft(bill), title: 'Local' })).toThrow();
  });
});
