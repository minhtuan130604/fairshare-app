// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Member } from '../types/bill';
import { copyMemberForNewSnapshot } from '../utils/paymentSnapshots';

const OWNER = '11111111-1111-4111-8111-111111111111';
const FRIEND = '22222222-2222-4222-8222-222222222222';
const profileState = { profile: {
  id: OWNER, display_name: 'Owner', bank_name: 'test-bank',
  account_number: 'test-account', account_holder: 'test-holder',
  phone_number: 'test-phone', russia_qr_url: 'https://example.test/qr',
} };
const authState = { user: { id: OWNER, user_metadata: {} } };
vi.mock('../lib/supabase', () => ({ supabase: null }));
vi.mock('./useAuthStore', () => ({ useAuthStore: { getState: () => authState } }));
vi.mock('./useProfileStore', () => ({ useProfileStore: { getState: () => profileState } }));
import { useBillStore } from './useBillStore';

const guest: Member = { id: 'guest-1', name: 'Guest', avatarColor: '#111', account_number: 'manual-guest' };
const linked: Member = { id: 'friend-1', userId: FRIEND, name: 'Friend', avatarColor: '#222', account_number: 'old-linked', phone_number: 'old-phone' };

describe('payment snapshot minimization', () => {
  beforeEach(() => {
    useBillStore.getState().resetSessionState();
    localStorage.clear(); sessionStorage.clear();
    useBillStore.getState().activatePersistenceOwner(OWNER);
    expect(useBillStore.getState().persistenceHydration).toBe('ready');
    useBillStore.getState().initializeNewBill();
  });
  afterEach(() => {
    useBillStore.getState().resetSessionState();
    localStorage.clear(); sessionStorage.clear();
  });

  it('creates a new bill with identity but without profile payment fields', () => {
    const member = useBillStore.getState().currentBill!.members[0];
    expect(member).toMatchObject({ id: OWNER, userId: OWNER, name: 'Owner' });
    for (const key of ['bank_name', 'account_number', 'account_holder', 'phone_number', 'russia_qr_url']) {
      expect(member).not.toHaveProperty(key);
    }
  });

  it('changes payer and syncs identity without copying profile payment fields', () => {
    const bill = useBillStore.getState().currentBill!;
    useBillStore.setState({ currentBill: { ...bill, members: [...bill.members, guest] } });
    useBillStore.getState().updatePayer(OWNER);
    useBillStore.getState().syncProfileToMember();
    const current = useBillStore.getState().currentBill!;
    expect(current.paidByMemberId).toBe(OWNER);
    expect(current.members[0]).not.toHaveProperty('account_number');
    expect(current.members[1]).toEqual(guest);
  });

  it('saves a group without linked payment data and preserves the source bill', () => {
    const bill = useBillStore.getState().currentBill!;
    useBillStore.setState({ currentBill: { ...bill, members: [...bill.members, linked, guest] } });
    useBillStore.getState().saveCurrentMembersAsGroup('Example');
    const members = useBillStore.getState().savedGroups[0].members;
    expect(members.find(m => m.userId === FRIEND)).not.toHaveProperty('account_number');
    expect(members.find(m => m.name === 'Guest')?.account_number).toBe('manual-guest');
    expect(useBillStore.getState().currentBill!.members[1]).toEqual(linked);
  });

  it('imports linked identities without copying old payment fields, keeping guest fields and the original group', () => {
    const linkedGroupMember = { name: linked.name, userId: linked.userId, avatarColor: linked.avatarColor, account_number: linked.account_number };
    const guestGroupMember = { name: guest.name, avatarColor: guest.avatarColor, account_number: guest.account_number };
    useBillStore.setState({ savedGroups: [{ id: 'g1', name: 'Old group', createdAt: '2026-01-01', members: [linkedGroupMember, guestGroupMember] }] });
    useBillStore.getState().applyGroupToBill('g1');
    const members = useBillStore.getState().currentBill!.members;
    expect(members.find(m => m.userId === FRIEND)).not.toHaveProperty('account_number');
    expect(members.find(m => m.name === 'Guest')?.account_number).toBe('manual-guest');
    expect(useBillStore.getState().savedGroups[0].members[0].account_number).toBe('old-linked');
  });

  it('strips legacy payment aliases only from a new linked snapshot, without mutating its source', () => {
    const source = { ...linked, user_id: FRIEND, accountHolder: 'old holder', sbp_phone: 'old sbp', bankInfo: 'old bank' };
    const copied = copyMemberForNewSnapshot(source);
    for (const field of ['account_number', 'phone_number', 'accountHolder', 'sbp_phone', 'bankInfo']) expect(copied).not.toHaveProperty(field);
    expect(copied.userId).toBe(FRIEND);
    expect(source.account_number).toBe('old-linked');
    expect(copyMemberForNewSnapshot(guest)).toEqual(guest);
  });
});
