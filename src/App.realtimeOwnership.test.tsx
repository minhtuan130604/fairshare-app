// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { baselineBill } from './test/fixtures/financialBaseline';
import { calculateMemberBreakdowns, calculateSettlements } from './utils/calculations';
import { settledSettlementKeys, settlementKey } from './utils/settlementKeys';

const realtime = vi.hoisted(() => {
  const channels: any[] = [];
  const auth = {
    authChange: undefined as undefined | ((event: string, session: unknown) => void),
    unsubscribe: vi.fn(),
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange(callback: (event: string, session: unknown) => void) {
      auth.authChange = callback;
      return { data: { subscription: { unsubscribe: auth.unsubscribe } } };
    },
  };
  const supabase = {
    auth,
    channel(name: string) {
      const record: any = { name, handlers: [], removed: false, subscribed: false };
      const channel = {
        on(type: string, filter: unknown, callback: (payload: unknown) => void) {
          record.handlers.push({ type, filter, callback }); return channel;
        },
        subscribe() { record.subscribed = true; return channel; },
      };
      record.channel = channel; channels.push(record); return channel;
    },
    removeChannel: vi.fn((channel: unknown) => {
      const record = channels.find(candidate => candidate.channel === channel);
      if (record) record.removed = true;
      return Promise.resolve();
    }),
    from: vi.fn(() => { throw new Error('Unexpected Supabase request in realtime ownership test'); }),
    rpc: vi.fn(() => { throw new Error('Unexpected Supabase RPC in realtime ownership test'); }),
  };
  return { channels, supabase };
});

vi.mock('./lib/supabase', () => ({ supabase: realtime.supabase, isSupabaseConfigured: true }));
vi.mock('./hooks/useRealtimeBills', () => ({ useRealtimeBills: () => undefined }));
vi.mock('./hooks/useAutoSaveBill', () => ({ useAutoSaveBill: () => ({ status: 'idle' }) }));
vi.mock('./hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key }));
vi.mock('./appInitialization', () => ({
  checkAdminAccountWithQuery: vi.fn(),
  createBootstrapController: () => ({ start: async () => ({ status: 'ready', isAdmin: false }), invalidate: vi.fn() }),
}));

vi.mock('./components/layout/EmptyBillState', () => ({ EmptyBillState: () => null }));
vi.mock('./components/layout/AppShell', () => ({
  AppShell: ({ children, onNavigate }: any) => <>
    <button onClick={() => onNavigate('profile')}>Open profile</button>
    <button onClick={() => onNavigate('workspace')}>test workspace</button>
    <button onClick={() => onNavigate('analytics')}>Open reports</button>
    {children}
  </>,
}));
vi.mock('./components/layout/Footer', () => ({ Footer: () => null }));
vi.mock('./components/analytics/SpendingAnalyticsDashboard', () => ({
  SpendingAnalyticsDashboard: () => <div data-testid="reports-dashboard" />,
}));
vi.mock('./components/guide/PipGuide', () => ({
  FirstSignInGuide: ({ kind }: { kind: string }) => <div data-guide-kind={kind} />,
}));
vi.mock('./components/layout/SupportWidget', () => ({ SupportWidget: () => null }));
vi.mock('./components/layout/BillControls', () => ({ BillControls: () => null }));
vi.mock('./components/layout/MobileNav', () => ({ MobileNav: () => null }));
vi.mock('./components/auth/LandingPage', () => ({ LandingPage: () => null }));
vi.mock('./components/auth/AuthModal', () => ({ AuthModal: () => null }));
vi.mock('./components/auth/ResetPasswordPage', () => ({ ResetPasswordPage: () => null }));
vi.mock('./components/guest/GuestTrial', () => ({ GuestTrial: () => null }));
vi.mock('./components/items/QuickAddForm', () => ({ QuickAddForm: () => null }));
vi.mock('./components/items/ItemList', () => ({ ItemList: () => null }));
vi.mock('./components/items/TimelineExpenseList', () => ({ TimelineExpenseList: () => null }));
vi.mock('./components/items/ScanReceiptModal', () => ({ ScanReceiptModal: () => null }));
vi.mock('./components/members/MemberManager', () => ({ MemberManager: () => null }));
vi.mock('./components/singleBill/SingleBillWorkspace', () => ({ SingleBillWorkspace: () => null }));
vi.mock('./components/groupBills/GroupBillsOverview', () => ({ GroupBillsOverview: () => null }));
vi.mock('./components/summary/LiveReceiptCard', () => ({ LiveReceiptCard: () => null }));
vi.mock('./components/summary/ActionButtons', () => ({ ActionButtons: () => null }));
vi.mock('./components/summary/ShareModal', () => ({ ShareModal: () => null }));
vi.mock('./components/summary/LuckyRouletteModal', () => ({ LuckyRouletteModal: () => null }));
vi.mock('./components/summary/SecureDebtSettlementPanel', () => ({ SecureDebtSettlementPanel: () => null }));
vi.mock('./components/summary/PrivateBillQrArchive', () => ({ PrivateBillQrArchive: () => null }));
vi.mock('./pages/HomePage', () => ({ HomePage: () => <div data-testid="account-home" /> }));
vi.mock('./pages/HistoryPage', () => ({ HistoryPage: () => null }));
vi.mock('./pages/GroupsPage', () => ({ GroupsPage: () => null }));
vi.mock('./pages/ProfilePage', () => ({ ProfilePage: () => <div data-testid="account-profile" /> }));
vi.mock('./pages/LegalPage', () => ({ LegalPage: () => null }));

import App from './App';
import { DebtSettlementFlow } from './components/summary/DebtSettlementFlow';
import { useAuthStore } from './store/useAuthStore';
import { applyRemoteBillUpdate, useBillStore } from './store/useBillStore';

const owner = { id: 'realtime-owner', email: 'owner@example.test', user_metadata: {} };
let root: Root | undefined;
let host: HTMLDivElement | undefined;

function activeBillUpdateHandlers() {
  return realtime.channels.flatMap(channel => channel.removed || !channel.subscribed ? [] : channel.handlers)
    .filter(({ type, filter }: any) => type === 'postgres_changes' && filter?.event === 'UPDATE' &&
      filter?.schema === 'public' && filter?.table === 'bills' && typeof filter?.filter === 'string' &&
      filter.filter.startsWith('id=eq.'));
}
function handlerFor(billId: string) {
  return activeBillUpdateHandlers().find(({ filter }: any) => filter.filter === `id=eq.${billId}`)?.callback as
    ((payload: unknown) => void) | undefined;
}
function setSession(bill: ReturnType<typeof baselineBill>) {
  useAuthStore.setState({ user: owner as never, isTransitioning: false });
  applyRemoteBillUpdate(() => ({ currentBill: bill, history: [bill], sharedBills: [] }));
}

// Keep the same authenticated session and actual React mount for both
// payment-state and version-boundary tests.
async function mountBillApp(bill: ReturnType<typeof baselineBill>) {
  setSession(bill);
  const mountedHost = document.createElement('div');
  host = mountedHost;
  document.body.append(mountedHost);
  root = createRoot(mountedHost);
  await act(async () => { root!.render(<App />); });
  return mountedHost;
}

function billUpdateRow(
  bill: ReturnType<typeof baselineBill>,
  transferConfirmations: NonNullable<typeof bill.transfer_confirmations>,
  settledTransfers: string[],
) {
  return {
    id: bill.id,
    user_id: owner.id,
    title: bill.title,
    created_at: '2026-11-10T12:00:00.000Z',
    updated_at: '2026-11-10T12:05:00.000Z',
    data: {
      ...bill,
      transfer_confirmations: transferConfirmations,
      settled_transfers: settledTransfers,
    },
    transfer_confirmations: transferConfirmations,
    settled_transfers: settledTransfers,
  };
}

beforeEach(() => {
  realtime.channels.length = 0;
  useBillStore.getState().resetSessionState();
  useAuthStore.setState({ user: owner as never, isTransitioning: false });
  localStorage.clear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});
afterEach(async () => {
  if (root) { await act(async () => root!.unmount()); root = undefined; }
  host?.remove(); host = undefined;
  useBillStore.getState().resetSessionState();
  useAuthStore.setState({ user: null, isTransitioning: false });
  vi.clearAllMocks();
});


describe('P3.0C-A.1 realtime ownership', () => {
  it('keeps exactly one active bill UPDATE listener when App and two real settlement views mount', async () => {
    const bill = baselineBill({ id: 'ownership-bill', user_id: owner.id });
    setSession(bill);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<><App /><DebtSettlementFlow /><DebtSettlementFlow /></>);
      await Promise.resolve();
    });

    expect(activeBillUpdateHandlers()).toHaveLength(1);
    expect(activeBillUpdateHandlers()[0].filter.filter).toBe(`id=eq.${bill.id}`);
    expect(realtime.channels.flatMap(channel => channel.handlers).filter(
      (handler: any) => handler.type === 'broadcast' &&
        handler.filter?.event === 'transfer_confirmation_updated'
    )).toHaveLength(0);
  });

  it('rejects legacy payment mutations in an authenticated workspace', async () => {
    useBillStore.getState().activatePersistenceOwner(owner.id);
    expect(useBillStore.getState().persistenceHydration).toBe('ready');
    const bill = baselineBill({ id: 'legacy-cloud-write', user_id: owner.id,
      transfer_confirmations: {}, settled_transfers: [] });
    setSession(bill);
    const before = useBillStore.getState().currentBill;
    realtime.supabase.from.mockClear();
    realtime.supabase.rpc.mockClear();
    const channelsBefore = realtime.channels.length;

    await useBillStore.getState().updateTransferConfirmation('a>b:100', 'payer');
    await useBillStore.getState().updateTransferConfirmation('a>b:100', 'receiver');
    useBillStore.getState().toggleTransferSettled('a>b:100');

    expect(useBillStore.getState().currentBill).toEqual(before);
    expect(useBillStore.getState().history).toEqual([bill]);
    expect(realtime.supabase.from).not.toHaveBeenCalled();
    expect(realtime.supabase.rpc).not.toHaveBeenCalled();
    expect(realtime.channels).toHaveLength(channelsBefore);
  });

  it('keeps guest payment marks local and rejects foreign or shared bills', async () => {
    useAuthStore.setState({ user: null, isTransitioning: false });
    useBillStore.getState().resetSessionState();
    localStorage.clear();
    useBillStore.getState().activatePersistenceOwner();
    expect(useBillStore.getState().persistenceHydration).toBe('ready');
    const bill = baselineBill({ id: 'local-guest-payment', user_id: undefined,
      isSharedBill: false, transfer_confirmations: {}, settled_transfers: [] });
    applyRemoteBillUpdate(() => ({ currentBill: bill, history: [bill] }));
    realtime.supabase.from.mockClear();
    realtime.supabase.rpc.mockClear();
    const channelsBefore = realtime.channels.length;
    const key = 'a>b:100';
    await useBillStore.getState().updateTransferConfirmation(key, 'payer');
    expect(useBillStore.getState().currentBill?.transfer_confirmations?.[key])
      .toEqual({ payerConfirmed: true, receiverConfirmed: false });
    await useBillStore.getState().updateTransferConfirmation(key, 'receiver');
    expect(useBillStore.getState().currentBill?.settled_transfers).toEqual([key]);
    useBillStore.getState().toggleTransferSettled(key);
    expect(useBillStore.getState().currentBill?.settled_transfers).toEqual([]);

    for (const foreign of [
      { ...bill, user_id: owner.id },
      { ...bill, isSharedBill: true },
    ]) {
      applyRemoteBillUpdate(() => ({ currentBill: foreign, history: [foreign] }));
      await useBillStore.getState().updateTransferConfirmation(key, 'payer');
      useBillStore.getState().toggleTransferSettled(key);
      expect(useBillStore.getState().currentBill).toEqual(foreign);
    }
    expect(realtime.supabase.from).not.toHaveBeenCalled();
    expect(realtime.supabase.rpc).not.toHaveBeenCalled();
    expect(realtime.channels).toHaveLength(channelsBefore);
  });

  it('applies actual App updates and rejects stale bill, logout, and unmount callbacks', async () => {
    const billA = baselineBill({ id: 'callback-bill-a', user_id: owner.id });
    const billB = baselineBill({
  id: 'callback-bill-b',
  user_id: owner.id,
  title: 'Bill B',
  transfer_confirmations: {
    existingTransfer: {
      payerConfirmed: true,
      receiverConfirmed: true,
    },
  },
  settled_transfers: ['existingTransfer'],
});
    const billC = baselineBill({
      id: billB.id,
      user_id: owner.id,
      title: 'Bill C after same-bill relogin',
      transfer_confirmations: {
        currentSession: { payerConfirmed: false, receiverConfirmed: true },
      },
      settled_transfers: ['current-session-transfer'],
    });
    setSession(billA);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<App />);
      await Promise.resolve();
    });
    const callbackA = handlerFor(billA.id);
    expect(callbackA).toBeTypeOf('function');
    const confirmationsA = { 'a>b:100': { payerConfirmed: true, receiverConfirmed: false } };
    const settledA = ['a>b:100'];
    await act(async () => callbackA!({ new: billUpdateRow(billA, confirmationsA, settledA) }));
    expect(useBillStore.getState().currentBill).toMatchObject({
      id: billA.id, transfer_confirmations: confirmationsA, settled_transfers: settledA,
    });

    await act(async () => applyRemoteBillUpdate(() => ({ currentBill: billB, history: [billB] })));
    expect(activeBillUpdateHandlers()).toHaveLength(1);
    const callbackB = handlerFor(billB.id);
    expect(callbackB).toBeTypeOf('function');
    const staleConfirmations = { stale: { payerConfirmed: false, receiverConfirmed: true } };
    const staleSettled = ['stale-transfer'];
    await act(async () => callbackA!({ new: billUpdateRow(billA, staleConfirmations, staleSettled) }));
    expect(useBillStore.getState().currentBill).toMatchObject({
      id: billB.id,
      title: billB.title,
      settled_transfers: billB.settled_transfers,
    });
    expect(useBillStore.getState().currentBill?.transfer_confirmations).toEqual(billB.transfer_confirmations);
    expect(realtime.supabase.removeChannel).toHaveBeenCalledTimes(1);

    const confirmationsB = { 'b>c:200': { payerConfirmed: true, receiverConfirmed: true } };
    await act(async () => callbackB!({
      new: billUpdateRow(billB, confirmationsB, ['b>c:200']),
    }));
    expect(useBillStore.getState().currentBill).toMatchObject({
      id: billB.id, transfer_confirmations: confirmationsB, settled_transfers: ['b>c:200'],
    });
    expect(useBillStore.getState().history).toEqual([
      expect.objectContaining({
        id: billB.id,
        transfer_confirmations: confirmationsB,
        settled_transfers: ['b>c:200'],
      }),
    ]);

    await act(async () => {
      useBillStore.getState().resetSessionState();
      useAuthStore.setState({ user: null, isTransitioning: false });
    });
    expect(activeBillUpdateHandlers()).toHaveLength(0);
    expect(realtime.supabase.removeChannel).toHaveBeenCalledTimes(2);
    await act(async () => {
      useAuthStore.setState({ user: owner as never, isTransitioning: false });
      applyRemoteBillUpdate(() => ({ currentBill: billC, history: [billC] }));
    });
    const callbackC = handlerFor(billC.id);
    expect(callbackC).toBeTypeOf('function');
    await act(async () => {
      const oldSessionConfirmations = { oldSession: { payerConfirmed: true, receiverConfirmed: false } };
      const oldSessionSettled = ['old-session-transfer'];
      callbackA!({ new: billUpdateRow(billA, oldSessionConfirmations, oldSessionSettled) });
      callbackB!({ new: billUpdateRow(billB, oldSessionConfirmations, oldSessionSettled) });
    });
    expect(useBillStore.getState().currentBill).toMatchObject({
      id: billC.id,
      title: billC.title,
      transfer_confirmations: billC.transfer_confirmations,
      settled_transfers: billC.settled_transfers,
    });
    expect(useBillStore.getState().history).toEqual([
      expect.objectContaining({
        id: billC.id,
        transfer_confirmations: billC.transfer_confirmations,
        settled_transfers: billC.settled_transfers,
      }),
    ]);

    await act(async () => root!.unmount());
    root = undefined;
    expect(activeBillUpdateHandlers()).toHaveLength(0);
    expect(realtime.supabase.removeChannel).toHaveBeenCalledTimes(3);
    const afterUnmountConfirmations = { afterUnmount: { payerConfirmed: true, receiverConfirmed: true } };
    const afterUnmountSettled = ['after-unmount-transfer'];
    await act(async () => callbackC!({
      new: billUpdateRow(billC, afterUnmountConfirmations, afterUnmountSettled),
    }));
    expect(useBillStore.getState().currentBill).toMatchObject({
      id: billC.id,
      title: billC.title,
      transfer_confirmations: billC.transfer_confirmations,
      settled_transfers: billC.settled_transfers,
    });
    expect(useBillStore.getState().history).toEqual([
      expect.objectContaining({
        id: billC.id,
        transfer_confirmations: billC.transfer_confirmations,
        settled_transfers: billC.settled_transfers,
      }),
    ]);
  });

  it('propagates confirmed payment state into the active aggregate and history snapshots', async () => {
    const bill = baselineBill({ id: 'confirmed-aggregate', user_id: owner.id, settled_transfers: [], transfer_confirmations: {} });
    await mountBillApp(bill);
    const callback = handlerFor(bill.id);
    expect(callback).toBeTypeOf('function');
    const key = 'b>a:60000';
    const transferConfirmations = { [key]: { payerConfirmed: true, receiverConfirmed: true } };
    const settledTransfers = [key];

    await act(async () => callback!({ new: billUpdateRow(bill, transferConfirmations, settledTransfers) }));

    expect(useBillStore.getState().currentBill).toMatchObject({ transfer_confirmations: transferConfirmations, settled_transfers: settledTransfers });
    expect(useBillStore.getState().history[0]).toMatchObject({ transfer_confirmations: transferConfirmations, settled_transfers: settledTransfers });
    const transfers = calculateSettlements(calculateMemberBreakdowns(useBillStore.getState().currentBill!));
    const confirmedKeys = settledSettlementKeys(transfers, useBillStore.getState().currentBill!.settled_transfers ?? []);
    expect(transfers.filter(transfer => !confirmedKeys.has(settlementKey(transfer)))).toHaveLength(0);
    expect(Object.values(useBillStore.getState().currentBill!.transfer_confirmations ?? {})[0]).toEqual({ payerConfirmed: true, receiverConfirmed: true });
  });
});

 it('ignores legacy payment handshakes for a versioned active bill and renders only the financial preview', async () => {
   const bill = { ...baselineBill({ id: 'versioned-active', user_id: owner.id }), calculationVersion: 'fairshare-financial-v2.0.0', taxBase: 'SUBTOTAL' as const };
   const mountedHost = await mountBillApp(bill);
   await act(async () => [...mountedHost.querySelectorAll('button')].find(button => button.textContent === 'test workspace')!.click());
   expect(mountedHost.querySelector('[data-financial-preview="v2"]')).not.toBeNull();
   const callback = handlerFor(bill.id);
   expect(callback).toBeTypeOf('function');
   await act(async () => callback!({ new: billUpdateRow(bill, { stale: { payerConfirmed: true, receiverConfirmed: true } }, ['stale']) }));
   expect(useBillStore.getState().currentBill).toEqual(bill);
 });

 it('does not apply a versioned remote handshake to a legacy active snapshot', async () => {
   const bill = baselineBill({ id: 'version-boundary', user_id: owner.id });
   await mountBillApp(bill);
   const callback = handlerFor(bill.id);
   expect(callback).toBeTypeOf('function');
   const remote = { ...bill, calculationVersion: 'future' };
   await act(async () => callback!({ new: billUpdateRow(remote, { stale: { payerConfirmed: true, receiverConfirmed: true } }, ['stale']) }));
   expect(useBillStore.getState().currentBill).toEqual(bill);
 });

 it('blocks guest legacy marks for declared versions including null', async () => {
   useAuthStore.setState({ user: null, isTransitioning: false });
   useBillStore.getState().resetSessionState(); localStorage.clear();
   useBillStore.getState().activatePersistenceOwner();
   for (const calculationVersion of ['fairshare-financial-v2.0.0', null, 'future']) {
     const bill = { ...baselineBill({ user_id: undefined, isSharedBill: false }), calculationVersion };
     applyRemoteBillUpdate(() => ({ currentBill: bill, history: [bill] }));
     await useBillStore.getState().updateTransferConfirmation('a>b:100', 'payer');
     useBillStore.getState().toggleTransferSettled('a>b:100');
     expect(useBillStore.getState().currentBill).toEqual(bill);
   }
 });

it('returns to Home when switching accounts from Profile', async () => {
  const nextOwner = { id: 'another-owner', email: 'another@example.test', user_metadata: {} };
  setSession(baselineBill({ id: 'before-switch', user_id: owner.id }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<App />));
  await act(async () => [...host!.querySelectorAll('button')].find(button => button.textContent === 'Open profile')!.click());
  expect(host.querySelector('[data-testid="account-profile"]')).not.toBeNull();

  await act(async () => {
    useAuthStore.setState({ user: nextOwner as never });
    applyRemoteBillUpdate(() => ({ currentBill: baselineBill({ id: 'after-switch', user_id: nextOwner.id }) }));
  });

  expect(host.querySelector('[data-testid="account-home"]')).not.toBeNull();
  expect(host.querySelector('[data-testid="account-profile"]')).toBeNull();
});

it('mounts the reports guide on the spending dashboard and removes it when leaving', async () => {
  setSession(baselineBill({ id: 'report-guide-bill', user_id: owner.id }));
  useAuthStore.setState({ session: { user: owner } as never });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  try {
    await act(async () => root!.render(<App />));
    expect(host.querySelector('[data-guide-kind="reports"]')).toBeNull();

    await act(async () => [...host!.querySelectorAll('button')].find(button => button.textContent === 'Open reports')!.click());
    expect(host.querySelector('[data-testid="reports-dashboard"]')).not.toBeNull();
    expect(host.querySelector('[data-guide-kind="reports"]')).not.toBeNull();

    await act(async () => [...host!.querySelectorAll('button')].find(button => button.textContent === 'Open profile')!.click());
    expect(host.querySelector('[data-guide-kind="reports"]')).toBeNull();
  } finally {
    await act(async () => useAuthStore.setState({ session: null }));
  }
});
