import { supabase } from './supabase';
import { ReadFlight } from './readFlight';
import { bounded } from '../store/saveQueue';
import { captureIdentitySession } from './accountIdentity';
import type { BillSession, Member } from '../types/bill';

// A candidate is a claim, not proof of identity. Never match names or email.
export function ownClaim(bill: BillSession, accountId: string): Member | undefined {
  const actor = accountId.toLowerCase();
  const members = [...(bill.members ?? []), ...(bill.timelineMembers ?? [])];
  const aliases = (m: Member) => [m.userId, (m as Member & { user_id?: string }).user_id]
    .filter((id): id is string => typeof id === 'string' && id !== '').map(id => id.toLowerCase());
  const candidates = members.filter(m => aliases(m).includes(actor));
  const ids = new Set(candidates.map(m => m.id));
  if (ids.size !== 1) return undefined;
  const member = candidates[0];
  if (!member.id || member.id.length > 200 || members.some(m => m.id === member.id
    ? !aliases(m).length || aliases(m).some(id => id !== actor)
    : m.id.toLowerCase() === actor)) return undefined;
  return member;
}

const verificationReads = new ReadFlight<boolean>();
const verificationVersions = new Map<string, number>();
const verificationKey = (actor: string, billId: string, epoch: number) => JSON.stringify([actor, billId, epoch]);

export async function readOwnVerification(billId: string, memberId: string, actor: string): Promise<boolean> {
  const session = captureIdentitySession();
  if (!supabase || session.owner !== actor) throw new Error('Identity session unavailable');
  const scope = verificationKey(actor, billId, session.epoch);
  const version = verificationVersions.get(scope) ?? 0;
  const client = supabase;
  const verified = await verificationReads.run(JSON.stringify([scope, memberId, version]), async () => {
    if (!session.current()) throw new Error('Identity session unavailable');
    const { data, error } = await bounded(client.rpc('fairshare_get_verified_bill_members', { p_bill_id: billId }));
    if (!session.current() || error || !Array.isArray(data)) throw new Error('Identity read failed');
    return data.some((row: unknown) => {
      if (!row || typeof row !== 'object') return false;
      const r = row as Record<string, unknown>;
      return r.memberId === memberId && r.accountId === actor && typeof r.verifiedAt === 'string';
    });
  });
  if (!session.current() || (verificationVersions.get(scope) ?? 0) !== version) throw new Error('Identity read invalidated');
  return verified;
}

const locks = new Set<string>();
export async function changeOwnVerification(billId: string, memberId: string, actor: string, verify: boolean): Promise<void> {
  const session = captureIdentitySession();
  const client = supabase;
  if (!client || session.owner !== actor) throw new Error('Identity session unavailable');
  const key = JSON.stringify([actor, billId]);
  if (locks.has(key)) throw new Error('Identity operation in progress');
  locks.add(key);
  try {
    const { data, error } = await client.rpc(verify ? 'fairshare_verify_bill_member' : 'fairshare_revoke_bill_member', {
      p_bill_id: billId, p_member_id: memberId,
    });
    if (!session.current() || error || data !== true) throw new Error('Identity update failed');
  } finally {
    const scope = verificationKey(actor, billId, session.epoch);
    verificationVersions.set(scope, (verificationVersions.get(scope) ?? 0) + 1);
    locks.delete(key);
  }
}
