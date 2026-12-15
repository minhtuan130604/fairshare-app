import type { BillSession, ExpenseItem, Member } from '../types/bill';

/** Expand unassigned/all-member SINGLE items, without changing historical Timeline allocations. */
export function withExpandedBillMembers(
  bill: BillSession,
  items: ExpenseItem[],
  previousMembers: Member[],
  nextMembers: Member[],
  fallbackPayerId: string,
): BillSession {
  const expandedItems = bill.mode === 'TIMELINE' ? items : items.map(item => {
    const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
    const wasAssignedToAll = previousMembers.length > 0 && assigned.length === previousMembers.length;
    if (assigned.length === 0 || wasAssignedToAll) {
      return { ...item, assignedMemberIds: nextMembers.map(member => member.id) };
    }
    return item;
  });
  return {
    ...bill,
    members: nextMembers,
    items: expandedItems,
    paidByMemberId: bill.paidByMemberId || fallbackPayerId,
  };
}
