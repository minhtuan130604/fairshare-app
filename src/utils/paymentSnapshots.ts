import type { Member } from '../types/bill';
import { isValidUUID } from './isValidUUID';

type SnapshotMember = Partial<Member> & {
  user_id?: string;
  accountHolder?: string;
  sbp_phone?: string;
};

const PAYMENT_FIELDS = [
  'bank_name', 'account_number', 'account_holder', 'phone_number',
  'russia_bank', 'russia_account_holder', 'russia_qr_url', 'custom_qr_url',
  'bankInfo', 'accountHolder', 'sbp_phone',
] as const;

// A privacy classifier only, never proof of account ownership or consent.
// Keep old source records intact and preserve unlinked guest payment details.
export function copyMemberForNewSnapshot<T extends SnapshotMember>(member: T, ownerId?: string): T {
  const linked = [member.userId, member.user_id].some(id => typeof id === 'string' && isValidUUID(id)) ||
    Boolean(ownerId && member.id === ownerId);
  const copy = { ...member };
  if (linked) {
    for (const key of PAYMENT_FIELDS) delete copy[key];
  }
  return copy;
}
