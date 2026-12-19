// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../hooks/useLocale';
import { deferred } from '../test/fixtures/persistence';

const cloud = vi.hoisted(() => ({
  insert: vi.fn(), update: vi.fn(), delete: vi.fn(),
}));
const social = vi.hoisted(() => ({
  friendships: vi.fn(), profiles: vi.fn(), identities: vi.fn(), invalidate: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  user: { id: 'owner-a', email: 'owner@example.test', user_metadata: { display_name: 'Owner' } } as { id: string; email: string; user_metadata: Record<string, string> } | null,
}));

const groupStore = vi.hoisted(() => ({
  savedGroups: [] as Array<{ id: string; name: string; members: Array<Record<string, unknown>> }>,
  addMemberToGroup: vi.fn<(groupId: string, member: Record<string, unknown>) => void>(),
  saveGroup: vi.fn(),
  updateGroup: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => { throw new Error(`Unexpected direct table request: ${table}`); },
    rpc: (name: string, args: Record<string, string>) => {
      switch (name) {
        case 'fairshare_send_friend_request': return cloud.insert(args);
        case 'fairshare_respond_friend_request': return cloud.update(args);
        case 'fairshare_remove_friendship': return cloud.delete(args);
        default: throw new Error(`Unexpected RPC: ${name}`);
      }
    },
  },
  isSupabaseConfigured: true,
}));
vi.mock('../lib/socialCache', () => ({
  getCachedFriendships: () => social.friendships(),
  getCachedFriendProfiles: () => social.profiles(),
  invalidateSocialCache: () => social.invalidate(),
}));
vi.mock('../lib/accountIdentity', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/accountIdentity')>(),
  getAccountIdentities: (ids: string[]) => social.identities(ids),
}));
vi.mock('../lib/storage', () => ({ uploadProfileImage: vi.fn() }));
import { uploadProfileImage } from '../lib/storage';
vi.mock('../components/mascot/PipEmptyArtwork', () => ({ PipEmptyArtwork: () => null }));
vi.mock('../components/ui/Avatar', () => ({ Avatar: ({ name, avatarUrl }: { name: string; avatarUrl?: string }) => <span data-avatar-url={avatarUrl}>{name}</span> }));
vi.mock('../store/useAuthStore', () => {
  const useAuthStore = Object.assign(() => ({ user: auth.user }), { getState: () => ({ user: auth.user }), subscribe: () => () => {} });
  return { useAuthStore };
});
vi.mock('../store/useProfileStore', () => ({ useProfileStore: (selector: (state: { profile: null }) => unknown) => selector({ profile: null }) }));
vi.mock('../store/useBillStore', () => ({
  useBillStore: () => ({
    savedGroups: groupStore.savedGroups, saveCurrentMembersAsGroup: groupStore.saveGroup, deleteGroup: vi.fn(),
    removeMemberFromGroup: vi.fn(), addMemberToGroup: groupStore.addMemberToGroup, updateGroupDetails: groupStore.updateGroup,
    fetchUserGroups: vi.fn(), syncError: null,
  }),
}));

import { GroupsPage } from './GroupsPage';

let root: Root;
let host: HTMLDivElement;
const render = async () => act(async () => root.render(<LocaleProvider><GroupsPage onBack={() => {}} /></LocaleProvider>));
const click = (element: Element | null) => act(async () => (element as HTMLElement).click());
const setInput = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const inviteInput = () => host.querySelector<HTMLInputElement>('.groups-neo__invite input')!;
const friendsTab = () => host.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(2)')!;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  auth.user = { id: 'owner-a', email: 'owner@example.test', user_metadata: { display_name: 'Owner' } };
  cloud.insert.mockReturnValue(new Promise(() => undefined));
  cloud.update.mockResolvedValue({ data: true, error: null });
  cloud.delete.mockReturnValue(new Promise(() => undefined));
  social.friendships.mockResolvedValue([]);
  social.profiles.mockResolvedValue([]);
  social.identities.mockResolvedValue([]);
  groupStore.savedGroups = [];
  groupStore.addMemberToGroup.mockReset();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });


describe('P3.0B.1-A GroupsPage friend reliability', () => {
  it('sends one invitation mutation when the same form is submitted twice while pending', async () => {
    const pending = deferred<{ data: string; error: null }>(); cloud.insert.mockReturnValue(pending.promise);
    await render(); await click(friendsTab());
    await setInput(inviteInput(), 'friend@example.test');
    const form = host.querySelector<HTMLFormElement>('.groups-neo__invite')!;
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(cloud.insert).toHaveBeenCalledTimes(1);
    expect(cloud.insert).toHaveBeenCalledWith({ p_email: 'friend@example.test' });
    pending.resolve({ data: 'request-id', error: null }); await act(async () => Promise.resolve());
  });

  it('sends one mutation when accept and reject race for the same request', async () => {
    const response = deferred<{ data: boolean; error: null }>();
    cloud.update.mockReturnValueOnce(response.promise);
    social.friendships.mockResolvedValue([{ id: 'request-1', user_id: 'sender', friend_id: null, friend_email: 'owner@example.test', status: 'pending' }]);
    await render(); await click(friendsTab());
    const request = host.querySelector('.groups-neo__request')!;
    const [accept, reject] = request.querySelectorAll('button');
    await click(accept); await click(reject);
    response.resolve({ data: true, error: null });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(cloud.update).toHaveBeenCalledTimes(1);
    expect(cloud.update).toHaveBeenCalledWith({ p_request_id: 'request-1', p_status: 'accepted' });
    expect(cloud.delete).not.toHaveBeenCalled();
  });

  it('shows the sender of incoming invitations, never the invitation target email', async () => {
    social.friendships.mockResolvedValue([
      { id: 'incoming', user_id: 'friend-1', friend_id: null, friend_email: 'owner@example.test', status: 'pending' },
      { id: 'outgoing', user_id: 'owner-a', friend_id: null, friend_email: 'friend@example.test', status: 'pending' },
      { id: 'self', user_id: 'owner-a', friend_id: 'owner-a', friend_email: 'owner@example.test', status: 'pending' },
    ]);
    social.identities.mockResolvedValue([{ id: 'friend-1', display_name: 'Actual sender', username: 'sender', avatar_url: 'https://example.test/sender.png' }]);
    await render(); await click(friendsTab());
    const requests = host.querySelectorAll('.groups-neo__request');
    expect(requests).toHaveLength(1);
    expect(requests[0].textContent).toContain('Actual sender');
    expect(requests[0].querySelector('[data-avatar-url]')?.getAttribute('data-avatar-url')).toBe('https://example.test/sender.png');
    expect(requests[0].textContent).toContain('@sender');
    expect(requests[0].textContent).not.toContain('owner@example.test');
  });

  it('uses the opposite account for an accepted incoming friendship and rejects unrelated rows', async () => {
    social.friendships.mockResolvedValue([
      { id: 'accepted', user_id: 'friend-1', friend_id: 'owner-a', friend_email: 'owner@example.test', status: 'accepted' },
      { id: 'foreign', user_id: 'friend-2', friend_id: 'friend-3', friend_email: 'other@example.test', status: 'accepted' },
    ]);
    social.identities.mockResolvedValue([{ id: 'friend-1', display_name: 'Actual friend', username: 'actual' }]);
    await render(); await click(friendsTab());
    const friends = host.querySelectorAll('.groups-neo__friend');
    expect(friends).toHaveLength(1);
    expect(friends[0].textContent).toContain('Actual friend');
    expect(friends[0].textContent).toContain('@actual');
    expect(friends[0].textContent).not.toContain('owner@example.test');
  });

  it('sends one removal mutation when the same friend removal is confirmed twice', async () => {
    const deletion = deferred<{ data: boolean; error: null }>(); cloud.delete.mockReturnValue(deletion.promise);
    social.friendships.mockResolvedValue([{ id: 'friendship-1', user_id: 'owner-a', friend_id: 'friend-1', friend_email: 'friend@example.test', status: 'accepted' }]);
    social.profiles.mockResolvedValue([{ id: 'friend-1', display_name: 'Friend', email: 'friend@example.test' }]);
    await render(); await click(friendsTab());
    await click(host.querySelector<HTMLButtonElement>('.groups-neo__friend-remove'));
    const confirm = host.querySelector<HTMLButtonElement>('.groups-neo__member-confirm .groups-neo__danger')!;
    await click(confirm); await click(confirm);
    expect(cloud.delete).toHaveBeenCalledTimes(1);
    expect(cloud.delete).toHaveBeenCalledWith({ p_friendship_id: 'friendship-1' });
    deletion.resolve({ data: true, error: null }); await act(async () => Promise.resolve());
  });

  it('ignores a late friend load after the page unmounts', async () => {
    const loading = deferred<Record<string, unknown>[]>(); social.friendships.mockReturnValue(loading.promise);
    await render(); await act(async () => root.unmount());
    loading.resolve([{ id: 'late', user_id: 'friend', friend_id: 'owner-a', friend_email: 'friend@example.test', status: 'accepted' }]);
    await act(async () => Promise.resolve());
    expect(host.textContent).not.toContain('friend@example.test');
  });

  it('adds friend identity to a saved group without copying private payment fields or changing legacy members', async () => {
    const legacy = {
      name: 'Legacy guest', bank_name: 'legacy-bank', account_number: 'legacy-account',
      account_holder: 'Legacy Holder', phone_number: 'legacy-phone', custom_qr_url: 'legacy-qr',
    };
    groupStore.savedGroups = [{ id: 'group-1', name: 'Trip', members: [legacy] }];
    social.friendships.mockResolvedValue([
      { id: 'friendship-1', user_id: 'owner-a', friend_id: 'friend-1', friend_email: 'friend@example.test', status: 'accepted' },
    ]);
    social.profiles.mockResolvedValue([{
      id: 'friend-1', display_name: 'Friend', username: 'friend', avatar_url: '/friend.png',
      bank_name: 'sentinel-bank', account_number: 'sentinel-account',
      account_holder: 'Sentinel Holder', phone_number: 'sentinel-phone',
      russia_bank: 'sentinel-russia-bank', custom_qr_url: 'sentinel-qr', russia_qr_url: 'sentinel-russia-qr',
    }]);
    groupStore.addMemberToGroup.mockImplementation((groupId, member) => {
      const group = groupStore.savedGroups.find(entry => entry.id === groupId);
      group?.members.push(member);
    });

        await render();

    const groupToggle = host.querySelector(
      '.groups-neo__group-top'
    );

    expect(groupToggle).not.toBeNull();
    expect(groupToggle?.textContent).toContain('Trip');

    await click(groupToggle);

    const memberInput =
      host.querySelector<HTMLInputElement>(
        '#group-member-group-1'
      );

    expect(memberInput).not.toBeNull();

    await setInput(memberInput!, 'Friend');

    const suggestion = Array.from(
      host.querySelectorAll(
        '.groups-neo__saved-suggestions button'
      )
    ).find(button =>
      button.textContent?.includes('Friend')
    );

    expect(suggestion).toBeDefined();

    await click(suggestion ?? null);

    expect(groupStore.addMemberToGroup).toHaveBeenCalledTimes(1);
    expect(groupStore.addMemberToGroup).toHaveBeenCalledWith('group-1', {
      name: 'Friend',
      userId: 'friend-1',
      avatarColor: 'bg-emerald-500',
      avatar_url: '/friend.png',
    });
        expect(groupStore.savedGroups[0].members[0]).toEqual({
      name: 'Legacy guest',
      bank_name: 'legacy-bank',
      account_number: 'legacy-account',
      account_holder: 'Legacy Holder',
      phone_number: 'legacy-phone',
      custom_qr_url: 'legacy-qr',
    });
    expect(groupStore.savedGroups[0].members[1]).not.toHaveProperty('bank_name');
    expect(groupStore.savedGroups[0].members[1]).not.toHaveProperty('account_number');
    expect(groupStore.savedGroups[0].members[1]).not.toHaveProperty('custom_qr_url');
  });

  it('ignores a late friend load after the authenticated owner switches', async () => {
    const loading = deferred<Record<string, unknown>[]>(); social.friendships.mockReturnValue(loading.promise);

    await render();
    auth.user = { id: 'owner-b', email: 'b@example.test', user_metadata: { display_name: 'B' } };
    loading.resolve([{ id: 'late', user_id: 'friend', friend_id: 'owner-a', friend_email: 'friend@example.test', status: 'accepted' }]);
    await act(async () => Promise.resolve());
    expect(host.textContent).not.toContain('friend@example.test');
  });
});


describe('P5.3 group avatar upload lifecycle', () => {
  const openCreate = async () => {
    await render();
    await click(host.querySelector('button.groups-neo__primary'));
    const dialog = host.querySelector<HTMLFormElement>('form[role="dialog"]')!;
    await setInput(dialog.querySelector<HTMLInputElement>('#groups-new-name')!, 'Photo group');
    return dialog;
  };
  const choosePhoto = async (dialog: HTMLFormElement) => {
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
    const photo = new File(['image'], 'photo.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { configurable: true, value: [photo] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  };
  const submit = (dialog: HTMLFormElement) => act(async () => dialog.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

  it('does not create a group when an avatar upload completes after account change', async () => {
    const pending = deferred<string>();
    vi.mocked(uploadProfileImage).mockReturnValueOnce(pending.promise);
    const dialog = await openCreate();
    await choosePhoto(dialog);
    await submit(dialog);
    expect(uploadProfileImage).toHaveBeenCalledTimes(1);
    auth.user = { id: 'owner-b', email: 'b@example.test', user_metadata: { display_name: 'B' } };
    await act(async () => pending.resolve('https://example.test/old.png'));
    expect(groupStore.saveGroup).not.toHaveBeenCalled();
  });

  it('does not create a group when the upload finishes after the dialog is cancelled', async () => {
    const pending = deferred<string>();
    vi.mocked(uploadProfileImage).mockReturnValueOnce(pending.promise);
    const dialog = await openCreate();
    await choosePhoto(dialog);
    await submit(dialog);
    await click(dialog.querySelector('.groups-neo__dialog-head button'));
    await act(async () => pending.resolve('https://example.test/old.png'));
    expect(groupStore.saveGroup).not.toHaveBeenCalled();
  });

  it('prevents duplicate create submits while an avatar upload is pending', async () => {
    const pending = deferred<string>();
    vi.mocked(uploadProfileImage).mockReturnValueOnce(pending.promise);
    const dialog = await openCreate();
    await choosePhoto(dialog);
    await act(async () => {
      dialog.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      dialog.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(uploadProfileImage).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve('https://example.test/new.png'));
    expect(groupStore.saveGroup).toHaveBeenCalledTimes(1);
  });
});
