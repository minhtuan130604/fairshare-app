import type { BillSession } from '../types/bill';

/** Orphan item assignees are kept in financial calculations until the owner explicitly repairs the bill. */
export function findUnknownAssignmentIds(bill: BillSession): string[] {
  const knownIds = new Set([
    ...(Array.isArray(bill.members) ? bill.members : []),
    ...(Array.isArray(bill.timelineMembers) ? bill.timelineMembers : []),
  ].map(member => member.id));
  const result = new Set<string>();
  const addUnknown = (ids?: string[]) => {
    for (const id of Array.isArray(ids) ? ids : []) {
      if (id && !knownIds.has(id)) result.add(id);
    }
  };
  if (bill.mode === 'TIMELINE') {
    for (const expense of bill.expenses || []) {
      // A participant not ticked for an item is not an unknown assignee.
      for (const item of expense.items || []) {
        addUnknown(Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : expense.participantIds);
      }
    }
  } else {
    for (const item of bill.items || []) addUnknown(item.assignedMemberIds);
  }
  return [...result];
}

/** Missing payer IDs require manual verification, never an inferred replacement.
 * Do not infer identity from display names, owner IDs, or recipient accounts.
 */
export function findUnknownPayerIds(bill: BillSession): string[] {
  const knownIds = new Set([
    ...(Array.isArray(bill.members) ? bill.members : []),
    ...(Array.isArray(bill.timelineMembers) ? bill.timelineMembers : []),
  ].map(member => member.id));
  const missing = new Set<string>();
  if (bill.mode === 'TIMELINE') {
    for (const expense of Array.isArray(bill.expenses) ? bill.expenses : []) {
      if (!expense.payerId || !knownIds.has(expense.payerId)) {
        missing.add(expense.payerId || '(missing)');
      }
    }
  } else if (bill.items?.length && (!bill.paidByMemberId || !knownIds.has(bill.paidByMemberId))) {
    missing.add(bill.paidByMemberId || '(missing)');
  }
  return [...missing];
}
