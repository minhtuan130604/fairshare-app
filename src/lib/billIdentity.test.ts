import { describe, expect, it, vi } from 'vitest';
import type { BillSession, Member } from '../types/bill';
const cloud = vi.hoisted(() => ({ rpc: vi.fn(), current: true, owner: 'account-a' }));
vi.mock('./supabase', () => ({ supabase: { rpc: cloud.rpc } }));
vi.mock('./accountIdentity', () => ({ captureIdentitySession: () => ({ owner: cloud.owner, current: () => cloud.current }) }));
vi.mock('../store/saveQueue', () => ({ bounded: (p: PromiseLike<unknown>) => Promise.resolve(p) }));
import { ownClaim, readOwnVerification, changeOwnVerification } from './billIdentity';
const member = (id: string, userId?: string): Member => ({ id, userId, name: 'Same name', avatarColor: '#123' });
const bill = (members: Member[], timelineMembers: Member[] = []) => ({ members, timelineMembers } as BillSession);
describe('bill identity claims', () => {
  it('only matches explicit account claims, not names or implicit IDs', () => {
    expect(ownClaim(bill([member('account-a'), member('guest')]), 'account-a')).toBeUndefined();
    expect(ownClaim(bill([member('guest'), member('actual', 'account-a')]), 'account-a')?.id).toBe('actual');
  });
  it('rejects duplicate and contradictory claims across snapshots', () => {
    expect(ownClaim(bill([member('a', 'account-a'), member('b', 'account-a')]), 'account-a')).toBeUndefined();
    expect(ownClaim(bill([member('a', 'account-a')], [member('a', 'account-b')]), 'account-a')).toBeUndefined();
    expect(ownClaim(bill([member('a', 'account-a')], [member('a', 'account-a')]), 'account-a')?.id).toBe('a');
  });
  it('requires a server verification for the exact member and actor', async () => {
    cloud.rpc.mockResolvedValue({ data: [{ memberId: 'other', accountId: 'account-a', verifiedAt: '2026-01-01' }], error: null });
    expect(await readOwnVerification('bill', 'a', 'account-a')).toBe(false);
    cloud.rpc.mockResolvedValue({ data: [{ memberId: 'a', accountId: 'account-a', verifiedAt: '2026-01-01' }], error: null });
    expect(await readOwnVerification('bill', 'a', 'account-a')).toBe(true);
  });
  it('coalesces overlapping reads but reads again after completion', async () => {
    cloud.rpc.mockClear();
    cloud.rpc.mockResolvedValue({ data: [], error: null });
    const reads = await Promise.all([
      readOwnVerification('duplicate', 'a', 'account-a'),
      readOwnVerification('duplicate', 'a', 'account-a'),
    ]);
    expect(reads).toEqual([false, false]);
    expect(cloud.rpc).toHaveBeenCalledTimes(1);
    await readOwnVerification('duplicate', 'a', 'account-a');
    expect(cloud.rpc).toHaveBeenCalledTimes(2);
  });
  it('rejects an overlapping read invalidated by a verification change', async () => {
    let complete!: (result: { data: unknown; error: null }) => void;
    const pending = new Promise<{ data: unknown; error: null }>(resolve => { complete = resolve; });
    cloud.rpc.mockReturnValueOnce(pending).mockResolvedValueOnce({ data: true, error: null });
    const old = readOwnVerification('invalidate', 'a', 'account-a');
    await changeOwnVerification('invalidate', 'a', 'account-a', false);
    complete({ data: [{ memberId: 'a', accountId: 'account-a', verifiedAt: '2026-01-01' }], error: null });
    await expect(old).rejects.toThrow('invalidated');
  });
  it('rejects denied mutations and stale responses', async () => {
    cloud.rpc.mockResolvedValue({ data: false, error: null });
    await expect(changeOwnVerification('bill', 'a', 'account-a', true)).rejects.toThrow();
    cloud.rpc.mockImplementation(async () => { cloud.current = false; return { data: true, error: null }; });
    try { await expect(changeOwnVerification('bill', 'a', 'account-a', true)).rejects.toThrow(); }
    finally { cloud.current = true; }
    expect(cloud.rpc).toHaveBeenLastCalledWith('fairshare_verify_bill_member', { p_bill_id: 'bill', p_member_id: 'a' });
  });
});
