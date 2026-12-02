// @vitest-environment happy-dom
import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
  afterEach,
} from 'vitest';
import type { BillSession } from '../types/bill';

const authState = { user: { id: 'user-a' } as { id: string } | null };
let rpcResponse: Promise<unknown> | null = null;

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(() => rpcResponse),
  },
}));

vi.mock('./useAuthStore', () => ({
  useAuthStore: { getState: () => authState },
}));

const bill = (id: string): BillSession => ({
  id,
  user_id: 'user-a',
  title: `Bill ${id}`,
  date: '2026-01-01T00:00:00.000Z',
  currency: 'VND',
  category: 'dining',
  members: [{ id: 'user-a', name: 'Owner', avatarColor: 'bg-blue-500' }],
  items: [{ id: 'item-1', name: 'Item', price: 10, quantity: 1, assignedMemberIds: ['user-a'] }],
  expenses: [],
  timelineMembers: [],
  paidByMemberId: 'user-a',
  taxPercent: 0,
  tipPercent: 0,
  splitMode: 'ITEMIZED',
  mode: 'SINGLE',
});

const { useBillStore } = await import('./useBillStore');

describe('history hydration reliability', () => {
  beforeEach(() => {
  useBillStore.getState().resetSessionState();

  localStorage.clear();
  sessionStorage.clear();

  authState.user = { id: 'user-a' };

  rpcResponse = Promise.resolve({
    data: {
      owned: [],
      received: [],
    },
    error: null,
  });

  useBillStore.getState().activatePersistenceOwner(
    'user-a',
  );

  expect(
    useBillStore.getState().persistenceHydration,
  ).toBe('ready');

  useBillStore.setState({
    currentBill: null,
    workspaceDrafts: {},
    history: [],
    sharedBills: [],
    historyFetchState: 'idle',
    syncError: null,
  });
});

afterEach(() => {
  useBillStore.getState().resetSessionState();

  localStorage.clear();
  sessionStorage.clear();

  rpcResponse = null;
});

  it('exposes loading and success-empty separately', async () => {
    let resolve!: (value: unknown) => void;
    rpcResponse = new Promise((done) => { resolve = done; });
    const request = useBillStore.getState().fetchUserBills(true);

    expect(useBillStore.getState().historyFetchState).toBe('loading');
    resolve({ data: { owned: [], received: [] }, error: null });
    await request;

    expect(useBillStore.getState().historyFetchState).toBe('success');
    expect(useBillStore.getState().history).toEqual([]);
  });

  it('preserves existing history on error and allows retry', async () => {
    const existing = bill('existing');
    useBillStore.setState({ history: [existing], historyFetchState: 'success' });
    rpcResponse = Promise.reject(new Error('timeout'));

    await useBillStore.getState().fetchUserBills(true);
    expect(useBillStore.getState().history).toEqual([existing]);
    expect(useBillStore.getState().historyFetchState).toBe('error');

    rpcResponse = Promise.resolve({ data: { owned: [{ data: bill('fresh') }], received: [] }, error: null });
    await useBillStore.getState().fetchUserBills(true);
    expect(useBillStore.getState().history.map((item) => item.id)).toContain('fresh');
    expect(useBillStore.getState().historyFetchState).toBe('success');
  });

  it('ignores a response captured for a previous user session', async () => {
    let resolveOld!: (value: unknown) => void;
    rpcResponse = new Promise((done) => { resolveOld = done; });
    const oldRequest = useBillStore.getState().fetchUserBills(true);

    useBillStore.getState().resetSessionState('user-a');

authState.user = { id: 'user-b' };

useBillStore.getState().activatePersistenceOwner(
  'user-b',
);

expect(
  useBillStore.getState().persistenceHydration,
).toBe('ready');

expect(
  useBillStore.getState().persistenceOwner,
).toEqual({
  kind: 'account',
  id: 'user-b',
});
    rpcResponse = Promise.resolve({ data: { owned: [{ data: { ...bill('new'), user_id: 'user-b' } }], received: [] }, error: null });
    const newRequest = useBillStore.getState().fetchUserBills(true);
    await newRequest;

    resolveOld({ data: { owned: [{ data: bill('old') }], received: [] }, error: null });
    await oldRequest;

    expect(useBillStore.getState().history.map((item) => item.id)).toEqual(['new']);
    expect(useBillStore.getState().historyFetchState).toBe('success');
  });
});
