import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  type State = { user: { id: string } | null };
  let state: State = { user: null };
  const listeners = new Set<(next: State, previous: State) => void>();
  return {
    rpc: vi.fn(),
    from: vi.fn(),
    getState: () => state,
    subscribe: (listener: (next: State, previous: State) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setUser: (id: string | null) => {
      const previous = state;
      state = { user: id ? { id } : null };
      listeners.forEach(listener => listener(state, previous));
    },
  };
});
vi.mock('./supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }));
vi.mock('../store/useAuthStore', () => ({ useAuthStore: { getState: mocks.getState, subscribe: mocks.subscribe } }));
vi.mock('../store/saveQueue', () => ({ bounded: (request: Promise<unknown>) => request }));

import { getAccountIdentities } from './accountIdentity';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const response = (data: unknown) => Promise.resolve({ data, error: null });

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.from.mockReset();
  mocks.setUser(null);
  mocks.setUser(id(1));
});

describe('account identity RPC', () => {
  it('deduplicates UUIDs, drops invalid IDs and unrequested rows, projects identity fields only', async () => {
    mocks.rpc.mockReturnValueOnce(response([
      { id: id(2), display_name: 'Friend', username: 'friend', avatar_url: 'https://example.test/a.png', account_number: 'private' },
      { id: id(3), display_name: 'Unexpected' },
    ]));
    expect(await getAccountIdentities([id(2), id(2), 'invalid'])).toEqual([
      { id: id(2), display_name: 'Friend', username: 'friend', avatar_url: 'https://example.test/a.png' },
    ]);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('fairshare_get_account_identities', { p_account_ids: [id(2)] });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('chunks batches at 100 and returns only authorized rows', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => id(i + 2));
    mocks.rpc.mockReturnValueOnce(response([{ id: ids[0] }])).mockReturnValueOnce(response([]));
    expect(await getAccountIdentities(ids)).toEqual([{ id: ids[0], display_name: null, username: null, avatar_url: null }]);
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'fairshare_get_account_identities', { p_account_ids: ids.slice(0, 100) });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'fairshare_get_account_identities', { p_account_ids: ids.slice(100) });
  });

  it('distinguishes an RPC error from an empty authorized result', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error('network') }).mockReturnValueOnce(response([]));
    await expect(getAccountIdentities([id(2)])).rejects.toThrow('network');
    await expect(getAccountIdentities([id(2)])).resolves.toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('discards late results even after A to B to A', async () => {
    let finish!: (value: { data: unknown; error: null }) => void;
    mocks.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const pending = getAccountIdentities([id(2)]);
    mocks.setUser(id(3));
    mocks.setUser(id(1));
    finish({ data: [{ id: id(2) }], error: null });
    await expect(pending).resolves.toEqual([]);
  });

  it('does not request data without an authenticated owner or valid IDs', async () => {
    await expect(getAccountIdentities(['invalid'])).resolves.toEqual([]);
    mocks.setUser(null);
    await expect(getAccountIdentities([id(2)])).resolves.toEqual([]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});


it('reuses only a recent owned-bill presentation read; normal reads stay fresh', async () => {
  mocks.rpc.mockReturnValue(response([{ id: id(2), display_name: 'Friend' }]));
  await getAccountIdentities([id(3), id(2)], 'bill-a');
  await getAccountIdentities([id(2), id(3)], 'bill-a');
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  await getAccountIdentities([id(2), id(3)]);
  await getAccountIdentities([id(2), id(3)], 'bill-b');
  expect(mocks.rpc).toHaveBeenCalledTimes(3);
  mocks.setUser(id(3));
  mocks.setUser(id(1));
  await getAccountIdentities([id(2), id(3)], 'bill-a');
  expect(mocks.rpc).toHaveBeenCalledTimes(4);
});

it('expires presentation reads and never caches failed reads', async () => {
  const time = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    mocks.rpc.mockRejectedValueOnce(new Error('offline')).mockReturnValue(response([{ id: id(2) }]));
    await expect(getAccountIdentities([id(2)], 'bill')).rejects.toThrow('offline');
    await getAccountIdentities([id(2)], 'bill');
    time.mockReturnValue(16001);
    await getAccountIdentities([id(2)], 'bill');
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
  } finally { time.mockRestore(); }
});
