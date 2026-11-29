import { describe, expect, it } from 'vitest';
import type { BillSession, Member } from '../types/bill';
import { calculateBillTotals, calculateTimelineBreakdowns, calculateSettlements } from './calculations';
import { findTimelineAssignmentIssues, suggestRepairMembers, repairTimelineAssignments } from './timelineAssignmentRepair';

const member = (id: string, name: string): Member => ({ id, name, avatarColor: '' });
const fixture = (): BillSession => ({
  id: 'test-bill', title: 'test', date: '', currency: 'VND', mode: 'TIMELINE',
  splitMode: 'ITEMIZED', members: [member('a','A'),member('b','B'),member('c','Paid')],
  items: [{ id: 'legacy', name: 'Old', price: 500000, quantity: 1, assignedMemberIds: ['a','b','c'] }],
  paidByMemberId:'c',taxPercent:0,tipPercent:0,
  expenses: [{ id:'leg',title:'leg',time:'12:00', payerId:'c', participantIds:[],taxPercent:0,tipPercent:0,
    items: [
      { id:'one',name:'1',price:100,quantity:1,assignedMemberIds:['a','b'] },
      { id:'two',name:'2',price:200,quantity:1,assignedMemberIds:['a','ghost1','b','ghost2'] },
    ],
  }],
});

describe('Timeline repair (owner-confirmed; does not touch main snapshot or payer)', () => {
  it('detects only orphaned assignments and suggests the common known members', () => {
    const bill = fixture();
    expect(findTimelineAssignmentIssues(bill)).toHaveLength(1);
    expect(suggestRepairMembers(bill)).toEqual(['a','b']);
  });
  it('repairs only affected items and settles only the selected two', () => {
    const bill = fixture();
    const repaired = repairTimelineAssignments(bill, ['a','b']);
    expect(findTimelineAssignmentIssues(repaired)).toHaveLength(0);
    expect(repaired.expenses?.[0].payerId).toBe('c');
    expect(repaired.expenses?.[0].items[0]).toEqual(bill.expenses?.[0].items[0]);
    expect(repaired.items).toEqual(bill.items);
    expect(bill.expenses?.[0].items[1].assignedMemberIds).toContain('ghost1');
    expect(calculateBillTotals(repaired).total).toBe(300);
    expect(calculateSettlements(calculateTimelineBreakdowns(repaired))).toEqual([
      {fromMemberId:'a',toMemberId:'c',amount:150},
      {fromMemberId:'b',toMemberId:'c',amount:150},
    ]);
  });
  it('does not modify invalid or single-mode requests', () => {
    const bill = fixture();
    expect(repairTimelineAssignments(bill, ['unknown'])).toBe(bill);
    bill.mode = 'SINGLE';
    expect(repairTimelineAssignments(bill, ['a'])).toBe(bill);
  });
});
