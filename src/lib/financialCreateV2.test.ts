import { describe, expect, it } from 'vitest';
import { buildCreateDocument, createNewFinancialRequest, newCreateExpense, newFinancialDraft } from './financialCreateV2';
import { parseFinancialSaveAcknowledgement } from './financialSaveClient';
import type { BillMode, CurrencyCode } from '../types/bill';

const owner = '10000000-0000-4000-8000-000000000001';
const token = '10000000-0000-4000-8000-000000000002';
const id = '10000000-0000-4000-8000-000000000003';
const requestId = '10000000-0000-4000-8000-000000000004';
function fixture(currency: CurrencyCode, mode: BillMode) {
  const draft = newFinancialDraft(owner, 'Owner', mode, currency);
  draft.title = 'Dinner';
  draft.members.push({ id: 'guest', name: 'Guest' });
  const expense = draft.expenses[0];
  expense.title = 'Food';
  expense.taxBase = currency === 'VND' ? 'SUBTOTAL_PLUS_SERVICE' : 'SUBTOTAL';
  expense.taxPercent = currency === 'VND' ? '20' : '0';
  expense.tipPercent = currency === 'VND' ? '10' : '0';
  Object.assign(expense.items[0], { name: 'Meal', price: currency === 'VND' ? '100' : '1.25', assignedMemberIds: ['guest'] });
  return draft;
}

describe('new financial V2 creation', () => {
  it.each([['VND', 'SINGLE', 132n], ['VND', 'TIMELINE', 132n], ['RUB', 'SINGLE', 125n], ['RUB', 'TIMELINE', 125n]] as const)(
    'creates %s %s with exact minor units and null CAS token', (currency, mode, total) => {
      const draft = fixture(currency, mode);
      const built = buildCreateDocument(draft, owner, id)!;
      expect(built.result.totals?.total).toBe(total);
      const request = createNewFinancialRequest(draft, owner, id, requestId)!;
      expect(request).toMatchObject({ billId: id, requestId, ownerId: owner, expectedSaveRevision: null });
      expect(request.payload).toMatchObject({ user_id: owner, mode, currency, calculationVersion: 'fairshare-financial-v2.0.0' });
      const lines = mode === 'SINGLE' ? built.document.items : built.document.expenses[0].items;
      expect(lines[0].price).toBe(currency === 'VND' ? '100' : '1.25');
      expect(built.document.members[1]).not.toHaveProperty('userId');
      expect(built.document).not.toHaveProperty('settled_transfers');
    },
  );
  it('supports an explicit linked account without treating guests as accounts', () => {
    const draft = fixture('RUB', 'SINGLE');
    draft.members[1] = { id: token, accountId: token, name: 'Friend' };
    draft.expenses[0].items[0].assignedMemberIds = [token];
    expect(buildCreateDocument(draft, owner, id)?.document.members[1]).toMatchObject({ id: token, userId: token });
    draft.members[1].accountId = owner;
    expect(buildCreateDocument(draft, owner, id)).toBeNull();
    draft.members[1].accountId = token;
    draft.members.push({ id: token, accountId: token, name: 'Duplicate' });
    expect(buildCreateDocument(draft, owner, id)).toBeNull();
  });
  it('supports multiple timeline expenses with separate payers and charges', () => {
    const draft = fixture('RUB', 'TIMELINE');
    const second = newCreateExpense([owner, 'guest']);
    second.title = 'Taxi'; second.payerId = 'guest';
    Object.assign(second.items[0], { name: 'Ride', price: '2.35', assignedMemberIds: [owner] });
    draft.expenses.push(second);
    const built = buildCreateDocument(draft, owner, id)!;
    expect(built.document.items).toEqual([]);
    expect(built.result.totals?.total).toBe(360n);
    expect(built.result.memberBreakdowns?.find(member => member.memberId === 'guest')?.paid).toBe(235n);
  });
  it('fails closed on missing text, bad amounts, unassigned items and wrong owner', () => {
    const draft = fixture('RUB', 'SINGLE');
    const line = draft.expenses[0].items[0];
    for (const price of ['', 'NaN', '-1', '1,25', '999999999999999999999999']) {
      line.price = price;
      expect(buildCreateDocument(draft, owner, id)).toBeNull();
    }
    line.price = '1.25'; line.assignedMemberIds = [];
    expect(buildCreateDocument(draft, owner, id)).toBeNull();
    line.assignedMemberIds = ['guest'];
    expect(buildCreateDocument(draft, token, id)).toBeNull();
    draft.title = '';
    expect(createNewFinancialRequest(draft, owner, id, requestId)).toBeNull();
  });
  it('rejects a changed create acknowledgement or nonexact summary', () => {
    const request = createNewFinancialRequest(fixture('RUB', 'SINGLE'), owner, id, requestId)!;
    const ack = { billId: id, ownerId: owner, requestId, calculationVersion: request.payload.calculationVersion,
      saveRevisionToken: token, revisionToken: token, revisionNumber: '1', data: request.payload,
      summary: { title: request.title, currency: 'RUB', total: 1.25, memberCount: 2 } };
    expect(parseFinancialSaveAcknowledgement(ack, request).billId).toBe(id);
    expect(() => parseFinancialSaveAcknowledgement({ ...ack, summary: { ...ack.summary, total: 1.24 } }, request)).toThrow();
    expect(() => parseFinancialSaveAcknowledgement({ ...ack, summary: { ...ack.summary, memberCount: 1 } }, request)).toThrow();
    expect(() => parseFinancialSaveAcknowledgement({ ...ack, data: { ...request.payload, date: 'changed' } }, request)).toThrow();
  });
});
