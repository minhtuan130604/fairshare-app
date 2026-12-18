import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { bindTimelineMembers, classifyTimelineReadback } from './p122-timeline-ui.mjs';

const owner = randomUUID();
const a = { id: owner, name: 'P122 Timeline A' };
const b = { id: 'guest' + randomUUID().slice(0, 8), name: 'P122 Timeline B' };
const title = 'timeline';
const runtime = { legIds: [randomUUID(), randomUUID()] };
const billId = randomUUID();
const items = [randomUUID(), randomUUID()];
const members = () => [{ ...a, userId: owner }, { ...b, userId: null }];
const row = () => ({
  id: billId, user_id: owner, title, legacy_save_revision_token: 'revision',
  summary: { currency: 'VND', total: 155000, memberCount: 2 },
  data: { id: billId, user_id: owner, title, mode: 'TIMELINE', currency: 'VND', splitMode: 'ITEMIZED',
    members: members(), timelineMembers: members(),
    expenses: [
      { id: runtime.legIds[0], title: 'A ứng tiền', payerId: a.id, participantIds: [a.id, b.id], taxPercent: 10, tipPercent: 5, items: [{ id: items[0], name: 'Món dùng chung', quantity: 2, price: 50000, assignedMemberIds: [a.id, b.id] }] },
      { id: runtime.legIds[1], title: 'B ứng tiền', payerId: b.id, participantIds: [a.id, b.id], taxPercent: 0, tipPercent: 0, items: [{ id: items[1], name: 'Món của A', quantity: 1, price: 40000, assignedMemberIds: [a.id] }] },
    ],
  },
});
const classify = (actual, binding = runtime) => classifyTimelineReadback(actual, owner, title, a, b, binding);
const ready = { kind: 'ready', billId };

test('binds runtime-generated owner and guest IDs from exact UI option names', () => {
  assert.deepEqual(bindTimelineMembers([b, a], owner, a.name, b.name), { ownerId: owner, guestId: b.id });
  for (const options of [[{ ...a, id: randomUUID() }, b], [a, { ...b, id: owner }], [a, { ...b, name: a.name }],
    [a, b, { id: 'extra', name: 'Extra' }], [a], [a, { ...b, id: '' }]]) {
    assert.throws(() => bindTimelineMembers(options, owner, a.name, b.name));
  }
});

test('TIMELINE persisted validator identifies the first bounded field mismatch', () => {
  const actual = row();
  actual.data.expenses[1].items[0].price = 41000;
  assert.deepEqual(classify(actual), {
    kind: 'mismatch', field: 'data.expenses[1].items[0].price', expected: 40000, actual: 41000,
  });
});

test('accepts actual runtime IDs and members as the complete source when timelineMembers is empty', () => {
  const actual = row();
  actual.data.timelineMembers = [];
  assert.deepEqual(classify(actual), ready);
});

test('accepts canonical members distributed across both sources and different set order', () => {
  const actual = row();
  actual.data.members = [members()[1]];
  actual.data.timelineMembers = [members()[0]];
  actual.data.expenses[0].participantIds.reverse();
  actual.data.expenses[0].items[0].assignedMemberIds.reverse();
  assert.deepEqual(classify(actual), ready);
});

test('rejects membership, owner, payer, item and allocation violations', () => {
  for (const change of [
    bill => { bill.user_id = randomUUID(); },
    bill => { bill.data.user_id = randomUUID(); },
    bill => { bill.data.members = [members()[0]]; bill.data.timelineMembers = []; },
    bill => { bill.data.timelineMembers.push({ id: 'unexpected', userId: null }); },
    bill => { bill.data.members.push(members()[0]); },
    bill => { bill.data.timelineMembers[0].userId = randomUUID(); },
    bill => { bill.data.members[0].name = 'Wrong'; },
    bill => { bill.data.expenses[0].payerId = b.id; },
    bill => { bill.data.expenses[1].payerId = a.id; },
    bill => { bill.data.expenses[0].id = randomUUID(); },
    bill => { bill.data.expenses[1].participantIds = [a.id]; },
    bill => { bill.data.expenses[0].items[0].assignedMemberIds = ['unexpected']; },
    bill => { bill.data.expenses[1].items[0].assignedMemberIds = [a.id, b.id]; },
    bill => { bill.data.expenses[1].items[0].assignedMemberIds = [b.id]; },
    bill => { bill.data.expenses[1].items.push({ ...bill.data.expenses[1].items[0] }); },
    bill => { bill.data.expenses[1].items[0].id = items[0]; },
    bill => { bill.data.expenses[1].items[0].id = ''; },
    bill => { bill.data.expenses[1].items[0].name = 'Wrong'; },
    bill => { bill.data.expenses[0].title = 'Wrong'; },
    bill => { bill.data.expenses[0].taxPercent = 0; },
    bill => { bill.data.expenses[0].tipPercent = 0; },
  ]) {
    const actual = row();
    change(actual);
    assert.notEqual(classify(actual).kind, 'ready');
  }
  assert.notEqual(classify(row(), { legIds: [] }).kind, 'ready');
  assert.notEqual(classifyTimelineReadback(row(), owner, title, { ...a, id: 'owner-a' }, b, runtime).kind, 'ready');
});

test('requires bill and item identity stability on subsequent readbacks', () => {
  const binding = { ...runtime, billId, itemIds: items };
  assert.deepEqual(classify(row(), binding), ready);
  const changedItem = row();
  changedItem.data.expenses[0].items[0].id = randomUUID();
  assert.equal(classify(changedItem, binding).field, 'data.itemIds.stability');
  const changedBill = row();
  changedBill.id = changedBill.data.id = randomUUID();
  assert.equal(classify(changedBill, binding).field, 'id.stability');
});

test('distinguishes revision pending from a complete row', () => {
  const actual = row();
  actual.legacy_save_revision_token = null;
  assert.deepEqual(classify(actual), {
    kind: 'revision-pending', field: 'legacy_save_revision_token', expected: 'present', actual: null,
  });
  assert.deepEqual(classify(row()), ready);
});

test('checks canonical subtotal and summary', () => {
  const actual = row();
  actual.summary.total = 154000;
  assert.deepEqual(classify(actual), {
    kind: 'mismatch', field: 'summary.total', expected: 155000, actual: 154000,
  });
});
