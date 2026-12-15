import type { Member } from '../types/bill';

/** Combine existing presentation members without synthesizing financial participants. */
export function getBillPresentationMembers(members?: Member[] | null, timelineMembers?: Member[] | null): Member[] {
  return [
    ...(Array.isArray(members) ? members : []),
    ...(Array.isArray(timelineMembers) ? timelineMembers : []),
  ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);
}
