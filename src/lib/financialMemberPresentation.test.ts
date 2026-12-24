import { describe, expect, it } from 'vitest';
import { financialMemberLabel, linkedFriendName, outgoingFriendAlias } from './financialMemberPresentation';

const owner = '10000000-0000-4000-8000-000000000001';
const friend = '20000000-0000-4000-8000-000000000002';
const profile = { id: friend, display_name: null, username: null, avatar_url: null };

describe('Financial V2 participant presentation', () => {
  it('prefers a display name and username over a neutral friend label without showing IDs', () => {
    expect(linkedFriendName({ ...profile, display_name: ' An ' }, 'vi', 'alias')).toBe('An');
    expect(linkedFriendName({ ...profile, username: 'an' }, 'vi', 'alias')).toBe('@an');
    expect(linkedFriendName(profile, 'vi', 'an-test')).toBe('an-test');
    expect(linkedFriendName(profile, 'vi')).toBe('Bạn FairShare');
  });
  it('uses only an accepted outgoing recipient email alias, never the incoming recipient address', () => {
    const row = { status: 'accepted', user_id: owner, friend_id: friend, friend_email: 'an@example.test' };
    expect(outgoingFriendAlias([row], owner, friend)).toBe('an');
    expect(outgoingFriendAlias([row], friend, owner)).toBe('');
    expect(outgoingFriendAlias([{ ...row, status: 'pending' }], owner, friend)).toBe('');
    expect(outgoingFriendAlias([{ ...row, friend_id: 'other' }], owner, friend)).toBe('');
  });
  it('renders only the authenticated ledger party as self and does not mislabel the shared owner', () => {
    expect(financialMemberLabel(owner, 'Tôi', 'vi', { owner: true, shared: true })).toBe('Chủ hóa đơn');
    expect(financialMemberLabel(friend, friend.slice(0, 8), 'vi', { shared: true })).toBe('Thành viên');
    expect(financialMemberLabel(friend, friend.slice(0, 8), 'vi', { self: true })).toBe('Tôi');
    expect(financialMemberLabel(friend, 'An', 'vi')).toBe('An');
    expect(financialMemberLabel(owner, 'Tôi', 'vi', { owner: true })).toBe('Tôi');
  });
});
