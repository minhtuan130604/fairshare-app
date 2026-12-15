import type { BillSession, Member } from '../types/bill';
import { isVersionedBill } from '../utils/billFinancialLifecycle';

export const AVATAR_COLORS = [
  'bg-emerald-500',
  'bg-blue-500',
  'bg-purple-500',
  'bg-pink-500',
  'bg-orange-500',
  'bg-cyan-500',
  'bg-rose-500',
  'bg-indigo-500',
  'bg-amber-500',
  'bg-teal-500',
];

export const generateId = () => Math.random().toString(36).substring(2, 11);
export const USER_SELF_ID = 'member_me_default';

const matchesSelfIdentity = (member: Member, ownerId?: string): boolean => {
  const legacy = (member as Member & { user_id?: string }).user_id;
  if (member.userId && legacy && member.userId !== legacy) return false;
  const claim = member.userId || legacy;
  return ownerId
    ? (claim ? claim === ownerId : member.id === ownerId)
      && (member.id !== USER_SELF_ID)
    : !claim && member.id === USER_SELF_ID;
};

export const canSyncOwnedBill = (bill: BillSession, ownerId?: string): boolean =>
  !isVersionedBill(bill) && !bill.isSharedBill && (!bill.user_id || bill.user_id === ownerId) &&
  !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection;

export const findSelfMemberId = (bill: BillSession, ownerId?: string): string | undefined => {
  const members = [...(bill.members || []), ...(bill.timelineMembers || [])];
  const ids = new Set(members.filter(member => matchesSelfIdentity(member, ownerId)).map(member => member.id));
  if (ids.size !== 1) return undefined;
  const id = [...ids][0];
  return members.every(member => member.id !== id || matchesSelfIdentity(member, ownerId)) ? id : undefined;
};
