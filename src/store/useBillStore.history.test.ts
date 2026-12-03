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
const cloud = vi.hoisted(() => ({
  identities: vi.fn(),
  tableRows: vi.fn(),
  selections: [] as Array<{ table: string; fields: string }>,
}));

vi.mock('../lib/accountIdentity', () => ({ getAccountIdentities: cloud.identities }));

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(() => rpcResponse),
    from: (table: string) => {
      const query = {
        select: (fields: string) => { cloud.selections.push({ table, fields }); return query; },
        eq: () => query,
        order: () => query,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(cloud.tableRows(table)).then(resolve, reject),
      };
      return query;
    },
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

  cloud.identities.mockReset().mockResolvedValue([]);
  cloud.tableRows.mockReset().mockReturnValue({ data: [], error: null });
  cloud.selections.length = 0;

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

  it('uses the authorized history RPC sender without direct table or identity reads', async () => {
    const sender = '11111111-1111-4111-8111-111111111111';
    rpcResponse = Promise.resolve({ data: { owned: [], received: [{
      id: 'share-1', sender: { display_name: 'Verified sender' },
      bill: { id: 'received', user_id: sender, data: { ...bill('received'), user_id: sender } },
    }] }, error: null });
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    expect(cloud.identities).not.toHaveBeenCalled();
    expect(cloud.selections).toEqual([]);
    expect(useBillStore.getState().sharedBills).toEqual([
      expect.objectContaining({ id: 'received', user_id: sender, shareId: 'share-1', sharedBy: 'Verified sender', isSharedBill: true }),
    ]);
  });

  it('keeps an authorized received bill when the RPC sender name is absent', async () => {
    const sender = '11111111-1111-4111-8111-111111111111';
    rpcResponse = Promise.resolve({ data: { owned: [], received: [{
      id: 'share-1', sender: { display_name: null },
      bill: { id: 'received', user_id: sender, data: { ...bill('received'), user_id: sender } },
    }] }, error: null });
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(true);
    expect(useBillStore.getState().historyFetchState).toBe('success');
    expect(useBillStore.getState().sharedBills).toEqual([
      expect.objectContaining({ id: 'received', sharedBy: 'Bạn bè', isSharedBill: true }),
    ]);
    expect(cloud.identities).not.toHaveBeenCalled();
    expect(cloud.selections).toEqual([]);
  });

  it.each(['PGRST202', '42883'])('fails closed without direct shared bill fallback on %s', async code => {
    const existing = bill('existing');
    useBillStore.setState({ history: [existing] });
    rpcResponse = Promise.resolve({ data: null, error: { code, message: 'History RPC unavailable' } });
    cloud.tableRows.mockImplementation(() => { throw new Error('Direct history read forbidden'); });
    expect(await useBillStore.getState().fetchUserBills(true)).toBe(false);
    expect(useBillStore.getState().historyFetchState).toBe('error');
    expect(useBillStore.getState().history).toEqual([existing]);
    expect(useBillStore.getState().sharedBills).toEqual([]);
    expect(cloud.selections).toEqual([]);
    expect(cloud.tableRows).not.toHaveBeenCalled();
    expect(cloud.identities).not.toHaveBeenCalled();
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
