import { describe, expect, it } from 'vitest';
import type { BillSession } from '../types/bill';
import { calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { findUnknownAssignmentIds, findUnknownPayerIds } from './sharePreviewAudit';

const member = (id: string) => ({ id, name: id, avatarColor: '#2563eb' });

function sampleBill(assignedMemberIds: string[]): BillSession {
  return {
    id: 'audit-fixture', title: 'Shared dinner', date: '2026-11-24', currency: 'VND',
    members: [member('a'), member('b')], timelineMembers: [],
    items: [], paidByMemberId: 'a', taxPercent: 0, tipPercent: 0,
    splitMode: 'ITEMIZED', mode: 'TIMELINE',
    expenses: [{ id: 'exp-1', title: 'Dinner', time: '19:00', payerId: 'a', participantIds: ['a', 'b', 'missing-c', 'missing-d', 'missing-e'],
      taxPercent: 0, tipPercent: 0,
      items: [{ id: 'i1', name: 'Dinner', quantity: 1, price: 1000, assignedMemberIds }],
    }],
  };
}

describe('share preview assignment audit', () => {
  it('does not invent names for missing member IDs', () => {
    expect(findUnknownAssignmentIds(sampleBill(['a', 'b', 'missing-c', 'missing-d', 'missing-e'])).sort())
      .toEqual(['missing-c', 'missing-d', 'missing-e']);
  });
  it('does not flag unticked stage participants as unknown item assignees', () => {
    const bill = sampleBill(['a', 'b']);
    expect(findUnknownAssignmentIds(bill)).toEqual([]);
    expect(calculateMemberBreakdowns(bill).some(row => row.memberId === 'missing-c')).toBe(false);
  });
  it('does not charge anyone for an explicitly unticked item', () => {
    const bill = sampleBill([]);
    expect(findUnknownAssignmentIds(bill)).toEqual([]);
    expect(calculateMemberBreakdowns(bill).every(row => row.totalOwed === 0)).toBe(true);
  });
  it('uses the existing financial engine for the two selected item participants', () => {
    const bill = sampleBill(['a', 'b']);
    const breakdowns = calculateMemberBreakdowns(bill);
    expect(breakdowns.find(b => b.memberId === 'a')?.totalOwed).toBe(500);
    expect(breakdowns.find(b => b.memberId === 'b')?.totalOwed).toBe(500);
    expect(calculateSettlements(breakdowns)).toHaveLength(1);
  });
  it('exposes a five-way split caused by stale item assignees instead of silently rewriting data', () => {
    const bill = sampleBill(['a', 'b', 'missing-c', 'missing-d', 'missing-e']);
    const breakdowns = calculateMemberBreakdowns(bill);
    expect(breakdowns.find(b => b.memberId === 'a')?.totalOwed).toBe(200);
    expect(breakdowns.find(b => b.memberId === 'b')?.totalOwed).toBe(200);
    expect(calculateSettlements(breakdowns)).toHaveLength(4);
  });
});


describe('share preview payer identity guard', () => {
  it('accepts a declared timeline payer without inferring the owner', () => {
    expect(findUnknownPayerIds(sampleBill(['a', 'b']))).toEqual([]);
  });
  it('detects an orphan timeline payer and leaves the original data untouched', () => {
    const bill = sampleBill(['a', 'b']);
    bill.expenses![0].payerId = 'historic-payer-id';
    const before = JSON.stringify(bill);
    expect(findUnknownPayerIds(bill)).toEqual(['historic-payer-id']);
    expect(JSON.stringify(bill)).toBe(before);
  });
  it('detects missing payer in SINGLE when there are actual items', () => {
    const bill = sampleBill(['a', 'b']);
    bill.mode = 'SINGLE';
    bill.items = [{ id: 'one', name: 'Lunch', price: 100, quantity: 1, assignedMemberIds: ['a'] }];
    bill.paidByMemberId = 'ghost';
    expect(findUnknownPayerIds(bill)).toEqual(['ghost']);
  });
  it('does not warn about a payer in a new empty SINGLE bill', () => {
    const bill = sampleBill(['a', 'b']);
    bill.mode = 'SINGLE';
    bill.items = [];
    bill.paidByMemberId = '';
    expect(findUnknownPayerIds(bill)).toEqual([]);
  });
  it('ignores a valid root payer when TIMELINE has an invalid stage payer', () => {
    const bill = sampleBill(['a', 'b']);
    bill.paidByMemberId = 'a';
    bill.expenses![0].payerId = '';
    expect(findUnknownPayerIds(bill)).toEqual(['(missing)']);
  });
});
