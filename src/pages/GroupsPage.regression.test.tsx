// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../hooks/useLocale';
import { deferred } from '../test/fixtures/persistence';

const cloud = vi.hoisted(() => ({
  insert: vi.fn(), update: vi.fn(), delete: vi.fn(), request: vi.fn(),
}));
const social = vi.hoisted(() => ({
  friendships: vi.fn(), profiles: vi.fn(), invalidate: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  user: { id: 'owner-a', email: 'owner@example.test', user_metadata: { display_name: 'Owner' } } as { id: string; email: string; user_metadata: Record<string, string> } | null,
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table !== 'friendships') throw new Error(`Unexpected table: ${table}`);
      return {
        select: () => {
          const query: Record<string, unknown> = {
            eq: () => query,
            in: () => cloud.request(),
            or: () => query,
            maybeSingle: () => cloud.request(),
            order: () => Promise.resolve({ data: [], error: null }),
          };
          return query;
        },
        insert: cloud.insert,
        update: () => ({ eq: () => cloud.update() }),
        delete: () => ({ eq: () => cloud.delete() }),
      };
    },
  },
  isSupabaseConfigured: true,
}));
vi.mock('../lib/socialCache', () => ({
  getCachedFriendships: () => social.friendships(),
  getCachedFriendProfiles: () => social.profiles(),
  invalidateSocialCache: () => social.invalidate(),
}));
vi.mock('../lib/storage', () => ({ uploadProfileImage: vi.fn() }));
vi.mock('../components/mascot/PipEmptyArtwork', () => ({ PipEmptyArtwork: () => null }));
vi.mock('../components/ui/Avatar', () => ({ Avatar: ({ name }: { name: string }) => <span>{name}</span> }));
vi.mock('../store/useAuthStore', () => {
  const useAuthStore = Object.assign(() => ({ user: auth.user }), { getState: () => ({ user: auth.user }) });
  return { useAuthStore };
});
vi.mock('../store/useProfileStore', () => ({ useProfileStore: (selector: (state: { profile: null }) => unknown) => selector({ profile: null }) }));
vi.mock('../store/useBillStore', () => ({
  useBillStore: () => ({
    savedGroups: [], saveCurrentMembersAsGroup: vi.fn(), deleteGroup: vi.fn(),
    removeMemberFromGroup: vi.fn(), addMemberToGroup: vi.fn(), updateGroupDetails: vi.fn(),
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
  cloud.update.mockResolvedValue({ error: null });
  cloud.delete.mockReturnValue(new Promise(() => undefined));
  cloud.request.mockResolvedValue({ data: null, error: null });
  social.friendships.mockResolvedValue([]);
  social.profiles.mockResolvedValue([]);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });


describe('P3.0B.1-A GroupsPage friend reliability', () => {
  it('sends one invitation mutation when the same form is submitted twice while pending', async () => {
    const pending = deferred<{ error: null }>(); cloud.insert.mockReturnValue(pending.promise);
    await render(); await click(friendsTab());
    await setInput(inviteInput(), 'friend@example.test');
    const form = host.querySelector<HTMLFormElement>('.groups-neo__invite')!;
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(cloud.insert).toHaveBeenCalledTimes(1);
    pending.resolve({ error: null }); await act(async () => Promise.resolve());
  });

  it('sends one mutation when accept and reject race for the same request', async () => {
    const lookup = deferred<{ data: { user_id: string; friend_id: null }; error: null }>();
    cloud.request.mockReturnValueOnce(lookup.promise).mockResolvedValueOnce({ data: null, error: null });
    social.friendships.mockResolvedValue([{ id: 'request-1', user_id: 'sender', friend_id: null, friend_email: 'owner@example.test', status: 'pending' }]);
    await render(); await click(friendsTab());
    const request = host.querySelector('.groups-neo__request')!;
    const [accept, reject] = request.querySelectorAll('button');
    await click(accept); await click(reject);
    lookup.resolve({ data: { user_id: 'sender', friend_id: null }, error: null });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(cloud.update).toHaveBeenCalledTimes(1);
    expect(cloud.delete).not.toHaveBeenCalled();
  });

  it('sends one removal mutation when the same friend removal is confirmed twice', async () => {
    const deletion = deferred<{ error: null }>(); cloud.delete.mockReturnValue(deletion.promise);
    social.friendships.mockResolvedValue([{ id: 'friendship-1', user_id: 'owner-a', friend_id: 'friend-1', friend_email: 'friend@example.test', status: 'accepted' }]);
    social.profiles.mockResolvedValue([{ id: 'friend-1', display_name: 'Friend', email: 'friend@example.test' }]);
    await render(); await click(friendsTab());
    await click(host.querySelector<HTMLButtonElement>('.groups-neo__friend-remove'));
    const confirm = host.querySelector<HTMLButtonElement>('.groups-neo__member-confirm .groups-neo__danger')!;
    await click(confirm); await click(confirm);
    expect(cloud.delete).toHaveBeenCalledTimes(1);
    deletion.resolve({ error: null }); await act(async () => Promise.resolve());
  });

  it('ignores a late friend load after the page unmounts', async () => {
    const loading = deferred<Record<string, unknown>[]>(); social.friendships.mockReturnValue(loading.promise);
    await render(); await act(async () => root.unmount());
    loading.resolve([{ id: 'late', user_id: 'friend', friend_id: 'owner-a', friend_email: 'friend@example.test', status: 'accepted' }]);
    await act(async () => Promise.resolve());
    expect(host.textContent).not.toContain('friend@example.test');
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
