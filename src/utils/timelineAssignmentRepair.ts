import type { BillSession } from '../types/bill';

export interface TimelineAssignmentIssue {
  expenseId: string;
  itemId: string;
  itemName: string;
  missingIds: string[];
  validIds: string[];
}

/** Only the active Timeline items matter; bill.items is a legacy SINGLE snapshot. */
export function findTimelineAssignmentIssues(bill: BillSession | null | undefined): TimelineAssignmentIssue[] {
  if (!bill || bill.mode !== 'TIMELINE') return [];
  const knownIds = new Set([...(bill.members || []), ...(bill.timelineMembers || [])].map(member => member.id));
  return (bill.expenses || []).flatMap(expense => (expense.items || []).flatMap(item => {
    const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
    const missingIds = [...new Set(assigned.filter(id => !knownIds.has(id)))];
    return missingIds.length ? [{
      expenseId: expense.id,
      itemId: item.id,
      itemName: item.name,
      missingIds,
      validIds: [...new Set(assigned.filter(id => knownIds.has(id)))],
    }] : [];
  }));
}

/** Suggest only the known members common to every damaged item; never modify bill data implicitly. */
export function suggestRepairMembers(bill: BillSession): string[] {
  const issues = findTimelineAssignmentIssues(bill);
  if (!issues.length) return [];
  return issues[0].validIds.filter(id => issues.every(issue => issue.validIds.includes(id)));
}

/** An explicit, owner-confirmed repair of orphaned assignment IDs in Timeline only. */
export function repairTimelineAssignments(bill: BillSession, selectedMemberIds: string[]): BillSession {
  if (bill.mode !== 'TIMELINE') return bill;
  const valid = new Set([...(bill.members || []), ...(bill.timelineMembers || [])].map(member => member.id));
  const selected = [...new Set(selectedMemberIds)];
  if (!selected.length || selected.some(id => !valid.has(id))) return bill;
  const issues = findTimelineAssignmentIssues(bill);
  if (!issues.length) return bill;
  const issueKeys = new Set(issues.map(issue => `${issue.expenseId}\u0000${issue.itemId}`));
  return {
    ...bill,
    expenses: (bill.expenses || []).map(expense => ({
      ...expense,
      items: expense.items.map(item => issueKeys.has(`${expense.id}\u0000${item.id}`)
        ? { ...item, assignedMemberIds: [...selected] }
        : item),
    })),
  };
}
