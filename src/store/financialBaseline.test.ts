// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillSession } from '../types/bill';
import { baselineBill, baselineExpense, baselineItem } from '../test/fixtures/financialBaseline';
import { calculateBillTotals } from '../utils/calculations';

const mock = vi.hoisted(() => ({
  upsert: vi.fn(async (_payload: unknown) => ({ error: null })),
}));
// No Supabase client, env, credentials, auth persistence or network is loaded.
vi.mock('../lib/supabase', () => ({ supabase: {
  rpc: (name: string, args: Record<string, unknown>) => {
    if (name === 'fairshare_share_bill') return Promise.resolve({ data: 0, error: null });
    if (name !== 'fairshare_save_bill') {
      throw new Error(`Unexpected RPC: ${name}`);
    }
    const data = args.p_data as Record<string, unknown>;
    return mock.upsert({
      id: args.p_bill_id,
      user_id: 'synthetic-owner',
      title: args.p_title,
      data,
      summary: args.p_summary,
      transfer_confirmations: data.transfer_confirmations ?? {},
      settled_transfers: data.settled_transfers ?? [],
      updated_at: new Date().toISOString(),
    });
  },
  from: (table: string) => {
    if (table === 'bills') return { upsert: mock.upsert };
    // Treat receiver as already shared: exercise createBillSummary without notifications.
    if (table === 'bill_shares') return {
      select: () => ({ eq: () => ({ eq: () => ({ in: async () => ({ data: [{ receiver_id: 'synthetic-receiver' }], error: null }) }) }) }),
    };
    throw new Error(`Unexpected mocked table: ${table}`);
  },
} }));
vi.mock('./useAuthStore', () => ({ useAuthStore: { getState: () => ({ user: { id: 'synthetic-owner', user_metadata: {} } }) } }));
vi.mock('./useProfileStore', () => ({ useProfileStore: { getState: () => ({ profile: null }) } }));
import { useBillStore } from './useBillStore';

let sequence = 0;

beforeEach(() => {
  vi.useFakeTimers();

  useBillStore.getState().resetSessionState();

  localStorage.clear();
  sessionStorage.clear();

  useBillStore.getState().activatePersistenceOwner(
    'synthetic-owner',
  );

  expect(
    useBillStore.getState().persistenceHydration,
  ).toBe('ready');

  useBillStore.setState({
    currentBill: null,
    history: [],
    sharedBills: [],
    workspaceDrafts: {},
  });

  mock.upsert.mockClear();
});

afterEach(() => {
  useBillStore.getState().resetSessionState();

  vi.clearAllTimers();
  vi.useRealTimers();

  localStorage.clear();
  sessionStorage.clear();
});

function setBill(overrides: Partial<BillSession> = {}) {
  const bill = baselineBill({ id: `synthetic-${++sequence}`, ...overrides });
  useBillStore.setState({ currentBill: bill });
  return bill;
}
let acknowledgedPayload: { summary: { total: number; memberCount: number }; data: BillSession } | undefined;
function savedPayload() {
  expect(mock.upsert).toHaveBeenCalledTimes(1);
  acknowledgedPayload = mock.upsert.mock.calls[0][0] as { summary: { total: number; memberCount: number }; data: BillSession };
  return acknowledgedPayload;
}
async function save() {
  void useBillStore.getState().saveBillToCloud();
  await vi.advanceTimersByTimeAsync(800);
  return savedPayload();
}
async function share() {
  const bill = useBillStore.getState().currentBill!;
  // Capture an already acknowledged payload even when the save queue deduplicates.
  const sharing = useBillStore.getState().shareBillWithFriends(bill.id, ['synthetic-receiver']);
  await vi.advanceTimersByTimeAsync(800);
  expect(await sharing).toBe(true);
  if (mock.upsert.mock.calls.length) return savedPayload();
  expect(acknowledgedPayload?.data.id).toBe(bill.id);
  return acknowledgedPayload!;
}

describe('D3.2A actual store actions with isolated in-memory cloud boundary', () => {
  it.each(['SINGLE', 'TIMELINE'] as const)('%s autosave summary matches displayed total and preserves source data', async mode => {
    const bill = setBill({ mode, expenses: [baselineExpense()] });
    const before = JSON.stringify(bill);
    const payload = await save();
    expect(payload.summary.total).toBe(120000);
    expect(calculateBillTotals(payload.data).total).toBe(120000);
    expect(JSON.stringify(bill)).toBe(before);
  });

  it.each(['SINGLE', 'TIMELINE'] as const)('%s share summary matches the displayed total', async mode => {
    setBill({ mode, expenses: [baselineExpense()] });
    expect((await share()).summary.total).toBe(120000);
  });

  it.each(['VND', 'RUB'] as const)('%s cloud summary keeps fractions rather than currency rounding', async currency => {
    setBill({ currency, items: [baselineItem({ price: 101.25, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 });
    expect((await save()).summary.total).toBeCloseTo(171.61875, 10);
  });

  it('autosave sums multiple expenses using their own rates and ignores root total', async () => {
    setBill({ mode: 'TIMELINE', expenses: [baselineExpense(), baselineExpense({ id: 'second', payerId: 'b', items: [baselineItem({ price: 60000, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 })] });
    expect((await save()).summary.total).toBe(221700);
  });

  it('empty TIMELINE has zero summary on both autosave and share', async () => {
    setBill({ mode: 'TIMELINE', expenses: [] });
    expect((await save()).summary.total).toBe(0);
    mock.upsert.mockClear();
    expect((await share()).summary.total).toBe(0);
  });

  it('legacy missing mode uses canonical TIMELINE data on cloud save and share', async () => {
    const bill = setBill({ mode: undefined, expenses: [baselineExpense({ items: [baselineItem({ price: 10 })] })] });
    // Legacy in-memory object has no mode: raw calculateBillTotals falls back to root items.
    expect(calculateBillTotals(bill).total).toBe(120000);
    // billSaveRevision intentionally normalizes a bill with expenses to TIMELINE.
    const saved = await save();
    expect(saved.data.mode).toBe('TIMELINE');
    expect(saved.summary.total).toBeCloseTo(calculateBillTotals(saved.data).total, 10);
    expect(saved.summary.total).toBeCloseTo(12, 10);
  });

  it.each(['SINGLE', 'TIMELINE'] as const)('%s save and share both use calculateBillTotals for VAT and tip', async mode => {
    const bill = setBill({ mode, expenses: [baselineExpense()] });
    const expected = calculateBillTotals(bill).total;
    expect((await save()).summary.total).toBeCloseTo(expected, 8);
    mock.upsert.mockClear();
    expect((await share()).summary.total).toBeCloseTo(expected, 8);
  });

  it('TIMELINE summary falls back to root members when timelineMembers is empty', async () => {
    setBill({ mode: 'TIMELINE', timelineMembers: [], expenses: [baselineExpense()] });
    useBillStore.setState({ currentBill: { ...useBillStore.getState().currentBill!, members: [baselineBill().members[0], { ...baselineBill().members[0], id: 'second-member' }] } });
    expect((await save()).summary.memberCount).toBe(2);
  });

  it('local history retains raw inputs and recomputes subtotal-only VAT after reload', async () => {
    const bill = setBill();
    const historySave = useBillStore.getState().saveBillToHistory(); await vi.advanceTimersByTimeAsync(800); await historySave;
    expect(useBillStore.getState().history[0]).toEqual(bill);
    useBillStore.setState({ currentBill: null });
    await useBillStore.getState().loadBillFromHistory(bill.id);
    expect(calculateBillTotals(useBillStore.getState().currentBill!).total).toBe(120000);
  });

  it('switching to TIMELINE copies rates/payer/items, then protects existing stages from SINGLE switch', () => {
    const bill = setBill();
    useBillStore.getState().setBillMode('TIMELINE');
    const timeline = useBillStore.getState().currentBill!;
    expect(timeline.expenses![0]).toMatchObject({ payerId: bill.paidByMemberId, items: bill.items, taxPercent: 10, tipPercent: 10 });
    expect(calculateBillTotals(timeline).total).toBe(120000);
    useBillStore.getState().updateExpense(timeline.expenses![0].id, { taxPercent: 0 });
    expect(calculateBillTotals(useBillStore.getState().currentBill!).total).toBe(110000);
    // Store forbids switching back while an expense leg exists: no hidden financial legs.
    useBillStore.getState().setBillMode('SINGLE');
    expect(useBillStore.getState().currentBill!.mode).toBe('TIMELINE');
    expect(calculateBillTotals(useBillStore.getState().currentBill!).total).toBe(110000);
  });

  it('currency change relabels amounts without conversion', () => {
    setBill();
    useBillStore.getState().updateCurrency('RUB');
    expect(useBillStore.getState().currentBill!.currency).toBe('RUB');
    expect(calculateBillTotals(useBillStore.getState().currentBill!).total).toBe(120000);
  });
});
