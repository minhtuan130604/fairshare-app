import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from } = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(() => { throw new Error('profiles SELECT is forbidden'); }),
}));

vi.mock('./supabase', () => ({
  supabase: { rpc, from },
}));
vi.mock('../store/saveQueue', () => ({
  bounded: (request: Promise<unknown>) => request,
}));

import {
  SOCIAL_CACHE_TTL_MS,
  getCachedFriendProfiles,
  invalidateSocialCache,
} from './socialCache';

const reply = (data: unknown, error: unknown = null) => Promise.resolve({ data, error });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  invalidateSocialCache();
});

afterEach(() => {
  invalidateSocialCache();
  vi.useRealTimers();
});

describe('getCachedFriendProfiles identity cache', () => {
  it('calls the identity RPC without arguments and never selects profiles', async () => {
    rpc.mockReturnValueOnce(reply([{ id: 'friend-1', display_name: 'Friend', username: 'friend', avatar_url: null }]));
    await expect(getCachedFriendProfiles()).resolves.toEqual([
      { id: 'friend-1', display_name: 'Friend', username: 'friend', avatar_url: null },
    ]);
    expect(rpc).toHaveBeenCalledWith('fairshare_get_friend_profiles');
    expect(from).not.toHaveBeenCalled();
  });

  it('keeps only the four identity fields and discards malformed rows', async () => {
    rpc.mockReturnValueOnce(reply([
      { id: 'friend-1', display_name: 'Friend', username: 'friend', avatar_url: '/friend.png', bank_name: 'private-bank', account_number: 'private-account', custom_qr_url: 'private-qr' },
      { id: 42, display_name: 'Invalid' },
      { id: 'friend-2', display_name: 42 },
    ]));
    await expect(getCachedFriendProfiles()).resolves.toEqual([
      { id: 'friend-1', display_name: 'Friend', username: 'friend', avatar_url: '/friend.png' },
    ]);
  });

  it('coalesces concurrent requests and respects the TTL', async () => {
    let resolve!: (value: { data: unknown[]; error: null }) => void;
    rpc.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    const first = getCachedFriendProfiles();
    const second = getCachedFriendProfiles();
    expect(first).toBe(second);
    expect(rpc).toHaveBeenCalledTimes(1);
    resolve({ data: [{ id: 'friend-1' }], error: null });
    await expect(first).resolves.toEqual([{ id: 'friend-1', display_name: null, username: null, avatar_url: null }]);
    await getCachedFriendProfiles();
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SOCIAL_CACHE_TTL_MS);
    rpc.mockReturnValueOnce(reply([]));
    await getCachedFriendProfiles();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not cache RPC errors', async () => {
    rpc.mockReturnValueOnce(reply(null, new Error('RPC failed'))).mockReturnValueOnce(reply([]));
    await expect(getCachedFriendProfiles()).rejects.toThrow('RPC failed');
    await expect(getCachedFriendProfiles()).resolves.toEqual([]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('rejects stale responses after invalidation without disturbing the new request', async () => {
    let resolveOld!: (value: { data: unknown[]; error: null }) => void;
    rpc.mockReturnValueOnce(new Promise(r => { resolveOld = r; }));
    const oldRequest = getCachedFriendProfiles();
    invalidateSocialCache();
    rpc.mockReturnValueOnce(reply([{ id: 'friend-b' }]));
    const newRequest = getCachedFriendProfiles();
    await expect(newRequest).resolves.toEqual([{ id: 'friend-b', display_name: null, username: null, avatar_url: null }]);
    resolveOld({ data: [{ id: 'friend-a' }], error: null });
    await expect(oldRequest).resolves.toEqual([]);
    await expect(getCachedFriendProfiles()).resolves.toEqual([{ id: 'friend-b', display_name: null, username: null, avatar_url: null }]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not let an old finally handler clear the active request after invalidation', async () => {
    let resolveOld!: (value: { data: unknown[]; error: null }) => void;
    rpc.mockReturnValueOnce(new Promise(r => { resolveOld = r; }));
    const oldRequest = getCachedFriendProfiles();
    invalidateSocialCache();
    let resolveNew!: (value: { data: unknown[]; error: null }) => void;
    rpc.mockReturnValueOnce(new Promise(r => { resolveNew = r; }));
    const newRequest = getCachedFriendProfiles();
    resolveOld({ data: [], error: null });
    await oldRequest;
    const repeated = getCachedFriendProfiles();
    expect(repeated).toBe(newRequest);
    resolveNew({ data: [{ id: 'friend-b' }], error: null });
    await expect(repeated).resolves.toEqual([{ id: 'friend-b', display_name: null, username: null, avatar_url: null }]);
  });
});
