// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { PERSISTENCE_TIMEOUT_MS } from '../../store/saveQueue';
import type { BillSession, SettlementTransaction } from '../../types/bill';
import { deferred } from '../../test/fixtures/persistence';

const { readSecureLedger, writeSecurePayment, invalidateSecureLedger, authState, transport } = vi.hoisted(() => ({
  readSecureLedger: vi.fn(), writeSecurePayment: vi.fn(), invalidateSecureLedger: vi.fn(),
  authState: { user: { id: 'account-a' } },
  transport: { channel: vi.fn(), removeChannel: vi.fn(), callbacks: [] as Array<(event: { payload: { billId: string } }) => void>, send: vi.fn() },
}));
vi.mock('../../lib/securePayments', () => ({
  PAYMENT_LEDGER_TIMEOUT: new Error('Payment ledger request timed out'),
  readSecureLedger, writeSecurePayment, invalidateSecureLedger,
  getPaymentSessionEpoch: () => 0, subscribePaymentSession: () => () => {},
}));
vi.mock('../../store/useAuthStore', () => ({
  useAuthStore: Object.assign(
    (selector: (state: typeof authState) => unknown) => selector(authState),
    { getState: () => authState },
  ),
}));
vi.mock('../../lib/supabase', () => ({ supabase: transport }));
vi.mock('./SecurePaymentDetails', () => ({ SecurePaymentDetails: () => null }));

vi.mock('../ui/Avatar', () => ({ Avatar: () => null }));
vi.mock('../bill/CategoryPickerSheet', () => ({ CategoryPickerTrigger: () => null }));

import { SecureDebtSettlementPanel } from './SecureDebtSettlementPanel';
import { SingleBillPresentation } from '../singleBill/SingleBillPresentation';
import { SINGLE_BILL_COPY } from '../singleBill/singleBillCopy';
import type { PaymentStatus } from '../../lib/securePayments';
import { bindOpeningHistoryLedger, clearHistoryLedgers, rememberHistoryLedger } from '../../lib/historyLedgerPrefetch';

const bill = (id: string): BillSession => ({
  id, title: 'Dinner', date: '2026-01-01', currency: 'VND', members: [
    { id: 'payer', name: 'Payer', avatarColor: '#111' },
    { id: 'receiver', name: 'Receiver', avatarColor: '#222' },
  ], items: [], paidByMemberId: 'payer', taxPercent: 0, tipPercent: 0,
  splitMode: 'EQUAL',
});
const transfer = (status: 'pending' | 'confirmed' = 'pending') => ({
  key: 'transfer-1', fromMemberId: 'payer', toMemberId: 'receiver', amount: 100,
  payerUserId: status === 'pending' ? 'account-a' : 'account-b', receiverUserId: status === 'pending' ? 'account-b' : 'account-a', status,
  canReport: status === 'pending', canConfirm: status === 'confirmed',
});

let host: HTMLDivElement;
let root: Root;
const renderPanel = (currentBill: BillSession, locale: 'en' | 'vi' | 'ru' | 'zh' = 'en') =>
  act(() => root.render(<SecureDebtSettlementPanel bill={currentBill} locale={locale} />));
const text = () => host.textContent ?? '';

function buttonByText(value: string): HTMLButtonElement {
  const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes(value));
  if (!(button instanceof HTMLButtonElement)) throw new Error(`Missing button: ${value}`);
  return button;
}

describe('SecureDebtSettlementPanel lifecycle', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    readSecureLedger.mockReset(); writeSecurePayment.mockReset(); invalidateSecureLedger.mockReset();
    authState.user = { id: 'account-a' };
    transport.callbacks.length = 0;
    transport.channel.mockReset(); transport.removeChannel.mockReset(); transport.send.mockReset();
    transport.send.mockResolvedValue('ok');
    transport.channel.mockImplementation(() => {
      const channel = { on: vi.fn((_type, _filter, callback) => { transport.callbacks.push(callback); return channel; }), subscribe: vi.fn(() => channel), send: transport.send };
      return channel;
    });
    readSecureLedger.mockResolvedValue([transfer()]);
    writeSecurePayment.mockResolvedValue(undefined);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); clearHistoryLedgers(); vi.useRealTimers(); });

  it('invalidates a cached ledger before reading a newly verified CAS revision', async () => {
    await act(async () => root.render(<SecureDebtSettlementPanel bill={bill('bill-a')} locale="en" freshOnMount />));
    expect(invalidateSecureLedger).toHaveBeenCalledWith('bill-a');
    expect(readSecureLedger).toHaveBeenCalledWith('bill-a', 'account-a');
    expect(invalidateSecureLedger.mock.invocationCallOrder[0]).toBeLessThan(readSecureLedger.mock.invocationCallOrder[0]);
  });

  it('shows a setup hint for the authenticated receiver even when the payer is not linked', async () => {
    const openProfile = vi.fn();
    readSecureLedger.mockResolvedValue([{ ...transfer(), payerUserId: null, receiverUserId: 'account-a', canReport: false }]);
    await act(async () => root.render(<SecureDebtSettlementPanel bill={bill('bill-a')} locale="en"
      ownPaymentMissing onOpenPaymentProfile={openProfile} />));
    expect(text()).toContain('You have not set up payment details');
    act(() => buttonByText('Add payment details').click());
    expect(openProfile).toHaveBeenCalledOnce();
    await act(async () => root.render(<SecureDebtSettlementPanel bill={bill('bill-a')} locale="en" ownPaymentMissing={false} />));
    expect(text()).not.toContain('You have not set up payment details');
  });

  it.each([null, 'account-b'])('allows the recipient to confirm without a payer report (payer %s)', async payerUserId => {
    const pending = { ...transfer(), payerUserId, receiverUserId: 'account-a',
      canReport: false, canConfirm: true };
    readSecureLedger.mockResolvedValue([pending]);
    await act(async () => renderPanel(bill('bill-a')));
    expect(text()).not.toContain('Report sent');
    readSecureLedger.mockResolvedValue([{ ...pending, status: 'confirmed' }]);
    await act(async () => buttonByText('Confirm received').click());
    expect(writeSecurePayment).toHaveBeenLastCalledWith('bill-a', pending.key, 'confirm', 'account-a');
    readSecureLedger.mockResolvedValue([pending]);
    await act(async () => buttonByText('Undo confirmation').click());
    expect(writeSecurePayment).toHaveBeenLastCalledWith('bill-a', pending.key, 'undo_confirmation', 'account-a');
    expect(text()).toContain('Confirm received');
  });

  it('does not let the bill viewer confirm a transfer for another receiver', async () => {
    readSecureLedger.mockResolvedValue([{ ...transfer(), payerUserId: null, receiverUserId: 'account-b', canReport: false, canConfirm: true }]);
    await act(async () => renderPanel(bill('bill-a')));
    expect(text()).not.toContain('Confirm received');
    expect(writeSecurePayment).not.toHaveBeenCalled();
  });

  it('clears old rows when the bill changes and ignores the old response', async () => {
    let resolveOld!: (rows: ReturnType<typeof transfer>[]) => void;
    readSecureLedger.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    renderPanel(bill('bill-a'));
    await act(async () => { renderPanel(bill('bill-b')); });
    expect(text()).toContain('Pending');
    resolveOld([transfer('confirmed')]);
    await act(async () => { await Promise.resolve(); });
    expect(readSecureLedger).toHaveBeenLastCalledWith('bill-b', 'account-a');
    expect(text()).toContain('Pending');
    expect(text()).not.toContain('Your transfers are confirmed!');
  });

  it('keeps completion wording scoped to the receiver ledger', async () => {
    readSecureLedger.mockResolvedValue([transfer('confirmed')]);
    renderPanel(bill('bill-a'));
    await act(async () => { await Promise.resolve(); });
    expect(text()).toContain('Your transfers are confirmed!');
    expect(text()).not.toContain('All payments confirmed!');
  });

  it('coalesces broadcast bursts and ignores callbacks from removed channels', async () => {
    vi.useFakeTimers();
    await act(async () => { renderPanel(bill('bill-a')); });
    const callback = transport.callbacks[0];
    const event = { payload: { billId: 'bill-a' } };
    await act(async () => {
      callback(event);
      await vi.advanceTimersByTimeAsync(200);
      callback(event);
      await vi.advanceTimersByTimeAsync(80);
    });
    expect(readSecureLedger).toHaveBeenCalledTimes(2);
    await act(async () => { renderPanel(bill('bill-b')); });
    const reads = readSecureLedger.mock.calls.length;
    await act(async () => { callback(event); await vi.advanceTimersByTimeAsync(1000); });
    expect(readSecureLedger).toHaveBeenCalledTimes(reads);
    expect(transport.removeChannel).toHaveBeenCalledTimes(1);
  });

  it('lets the user refresh while a delayed write remains locked and reconciles its late response', async () => {
    vi.useFakeTimers();
    let resolveMutation!: () => void;
    writeSecurePayment.mockImplementationOnce(() => new Promise<void>(resolve => { resolveMutation = resolve; }));
    await renderPanel(bill('bill-a'));

    await act(async () => buttonByText('Report sent').click());
    expect(buttonByText('Refresh').disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(PERSISTENCE_TIMEOUT_MS));
    expect(text()).toContain('The response is taking longer than expected');
    expect(buttonByText('Refresh').disabled).toBe(false);
    expect(buttonByText('Report sent').disabled).toBe(true);

    await act(async () => buttonByText('Refresh').click());
    expect(text()).toContain('The response is taking longer than expected');
    expect(writeSecurePayment).toHaveBeenCalledTimes(1);
    expect(transport.send).not.toHaveBeenCalled();

    readSecureLedger.mockResolvedValue([transfer('confirmed')]);
    await act(async () => resolveMutation());
    expect(text()).not.toContain('The response is taking longer than expected');
    expect(text()).toContain('Your transfers are confirmed!');
    expect(transport.send).toHaveBeenCalledTimes(1);
  });

  // The actual SINGLE presentation consumes the same rows as the secure panel.
  const aggregateBill = (): BillSession => ({
    ...bill('aggregate'), mode: 'SINGLE', splitMode: 'ITEMIZED', user_id: 'account-a',
    paidByMemberId: 'receiver',
    members: [{ id: 'payer', name: 'Payer', avatarColor: '#111', userId: 'account-b' },
      { id: 'receiver', name: 'Receiver', avatarColor: '#222', userId: 'account-a' }],
    items: [{ id: 'item', name: 'Dinner', price: 100000, quantity: 1, assignedMemberIds: ['payer', 'receiver'] }],
  });
  const aggregateRow = (status: PaymentStatus) => ({
    ...transfer(), amount: 50000, status, payerUserId: 'account-b', receiverUserId: 'account-a',
    canReport: false, canConfirm: status === 'reported' || status === 'confirmed',
  });
  const noop = () => undefined;
  const renderAggregate = (current: BillSession, viewerMemberId = 'receiver', amount = 50000,
    transfers: SettlementTransaction[] = [{ fromMemberId: 'payer', toMemberId: 'receiver', amount }]) => root.render(
    <SingleBillPresentation bill={current} members={current.members} breakdowns={[]}
      transfers={transfers} billTotal={amount * current.members.length} subtotal={amount * current.members.length} tax={0} tip={0}
      viewerMemberId={viewerMemberId} readOnly={!!current.isSharedBill} labels={SINGLE_BILL_COPY.en}
      controls={null} itemList={null} ledgerAccountId={authState.user.id}
      renderSettlement={(summary, onLedgerSnapshot) => <>{summary}<SecureDebtSettlementPanel bill={current} locale="en" onLedgerSnapshot={onLedgerSnapshot} /></>}
      formatMoney={value => String(value)} formatDate={value => value} onBillTitleChange={noop}
      onTaxChange={noop} onTipChange={noop} onCategoryChange={noop} onOpenMembers={noop}
      onOpenAddItem={noop} onScanReceipt={noop} onNewBill={noop} onShare={noop} onRoulette={noop} />,
  );
  function expectAggregate(amount: number | null, direction: string, source: string,
    status = amount === null ? 'unverified' : amount === 0 ? 'confirmed' : 'pending') {
    const total = host.querySelector('.single-bill-settlement-total');
    expect(total?.getAttribute('data-direction')).toBe(direction);
    expect(total?.getAttribute('data-ledger-state')).toBe(source);
    expect(total?.querySelector('strong')?.textContent).toBe(amount === null ? '—' : String(amount));
    expect(host.querySelector('.single-bill-status')?.getAttribute('data-state')).toBe(status);
  }

  it('renders a matching prefetched balance immediately, but disables writes until the fresh ledger arrives', async () => {
    const current = aggregateBill();
    const revision = 'a'.repeat(32);
    rememberHistoryLedger('account-a', current.id, [{ ...aggregateRow('confirmed'), financialRevision: revision }], Date.now() + 5000);
    bindOpeningHistoryLedger(current, 'account-a', revision);
    const fresh = deferred<ReturnType<typeof aggregateRow>[]>();
    readSecureLedger.mockReturnValueOnce(fresh.promise);
    await act(async () => renderAggregate(current));
    expectAggregate(0, 'neutral', 'verified');
    expect(buttonByText('Undo confirmation').disabled).toBe(true);
    expect(invalidateSecureLedger).toHaveBeenCalledWith(current.id);
    expect(readSecureLedger).toHaveBeenCalledWith(current.id, 'account-a');
    await act(async () => fresh.resolve([aggregateRow('reported')]));
    expectAggregate(50000, 'receive', 'verified');
    expect(buttonByText('Confirm received').disabled).toBe(false);
  });

  it('never flashes the original debt while opening a settled bill or changing bills', async () => {
    const current = aggregateBill();
    const first = deferred<ReturnType<typeof aggregateRow>[]>();
    readSecureLedger.mockReturnValueOnce(first.promise);
    await act(async () => renderAggregate(current));
    expectAggregate(null, 'neutral', 'unverified');
    expect(host.querySelector('.single-bill-status')?.textContent?.trim()).toBe('Unverified');
    await act(async () => first.resolve([aggregateRow('confirmed')]));
    expectAggregate(0, 'neutral', 'verified');

    const second = deferred<ReturnType<typeof aggregateRow>[]>();
    readSecureLedger.mockReturnValueOnce(second.promise);
    await act(async () => renderAggregate({ ...current, id: 'another-bill' }));
    expectAggregate(null, 'neutral', 'unverified');
    await act(async () => second.resolve([aggregateRow('pending')]));
    expectAggregate(50000, 'receive', 'verified');
  });

  it('shows a verified personal balance without claiming all shared transfers are confirmed', async () => {
    authState.user = { id: 'account-b' };
    const current = { ...aggregateBill(), isSharedBill: true, shareId: 'share' };
    current.members.push({ id: 'other', name: 'Other payer', avatarColor: '#333', userId: 'account-c' });
    current.items[0].price = 150000;
    current.items[0].assignedMemberIds.push('other');
    const row = aggregateRow('confirmed');
    readSecureLedger.mockResolvedValue([row]);
    await act(async () => renderAggregate(current, 'payer', 50000, [
      row, { fromMemberId: 'other', toMemberId: 'receiver', amount: 50000 },
    ]));
    expectAggregate(0, 'neutral', 'verified', 'unverified');
  });

  it('updates the rendered owner balance from pending to confirmed and back after undo', async () => {
    const current = aggregateBill();
    readSecureLedger.mockResolvedValue([aggregateRow('pending')]);
    await act(async () => renderAggregate(current));
    expectAggregate(50000, 'receive', 'verified');
    readSecureLedger.mockResolvedValue([aggregateRow('reported')]);
    await act(async () => buttonByText('Refresh').click());
    expectAggregate(50000, 'receive', 'verified');
    readSecureLedger.mockResolvedValue([aggregateRow('confirmed')]);
    await act(async () => buttonByText('Confirm received').click());
    expectAggregate(0, 'neutral', 'verified');
    readSecureLedger.mockResolvedValue([aggregateRow('reported')]);
    await act(async () => buttonByText('Undo confirmation').click());
    expectAggregate(50000, 'receive', 'verified');
    expect(readSecureLedger).toHaveBeenCalledTimes(4);
  });

  it('retains the last verified balance during a second confirmation, undo and manual refresh', async () => {
    const current = aggregateBill();
    current.members.push({ id: 'payer-2', name: 'Second payer', avatarColor: '#333', userId: 'account-c' });
    current.items[0].price = 150000;
    current.items[0].assignedMemberIds.push('payer-2');
    const first = aggregateRow('confirmed');
    const second = { ...aggregateRow('reported'), key: 'transfer-2', fromMemberId: 'payer-2', payerUserId: 'account-c' };
    const confirmedSecond = { ...second, status: 'confirmed' as const };
    const undoneFirst = { ...first, status: 'reported' as const };
    readSecureLedger.mockResolvedValue([first, second]);
    await act(async () => renderAggregate(current, 'receiver', 50000, [first, second]));
    expectAggregate(50000, 'receive', 'verified');

    for (const [action, before, after, nextRows] of [
      ['Confirm received', 50000, 0, [first, confirmedSecond]],
      ['Undo confirmation', 0, 50000, [undoneFirst, confirmedSecond]],
    ] as const) {
      const write = deferred<void>();
      const read = deferred<typeof first[]>();
      writeSecurePayment.mockReturnValueOnce(write.promise);
      readSecureLedger.mockReturnValueOnce(read.promise);
      await act(async () => buttonByText(action).click());
      expectAggregate(before, before ? 'receive' : 'neutral', 'verified');
      await act(async () => write.resolve(undefined));
      expect(readSecureLedger).toHaveBeenLastCalledWith(current.id, 'account-a');
      expectAggregate(before, before ? 'receive' : 'neutral', 'verified');
      await act(async () => read.resolve([...nextRows]));
      expectAggregate(after, after ? 'receive' : 'neutral', 'verified');
    }

    const refresh = deferred<typeof first[]>();
    readSecureLedger.mockReturnValueOnce(refresh.promise);
    await act(async () => buttonByText('Refresh').click());
    expectAggregate(50000, 'receive', 'verified');
    await act(async () => refresh.resolve([undoneFirst, confirmedSecond]));
    expectAggregate(50000, 'receive', 'verified');
  });

  it('renders the receiver balance from the authorized ledger without legacy metadata and rejects stale financial data', async () => {
    authState.user = { id: 'account-b' };
    const current = { ...aggregateBill(), isSharedBill: true, shareId: 'share' };
    readSecureLedger.mockResolvedValue([aggregateRow('confirmed')]);
    await act(async () => renderAggregate(current, 'payer'));
    expectAggregate(0, 'neutral', 'verified');
    const changed = { ...current, items: [{ ...current.items[0], price: 120000 }] };
    await act(async () => renderAggregate(changed, 'payer', 60000));
    expectAggregate(null, 'neutral', 'unverified');
    await act(async () => renderAggregate(current, 'payer'));
    expectAggregate(null, 'neutral', 'unverified');
    readSecureLedger.mockRejectedValue(new Error('offline'));
    await act(async () => buttonByText('Refresh').click());
    expectAggregate(null, 'neutral', 'unverified');
  });

  it('ignores late mutation completion after the account changes', async () => {
    let resolveMutation!: () => void;
    writeSecurePayment.mockImplementation(() => new Promise<void>(resolve => { resolveMutation = resolve; }));
    renderPanel(bill('bill-a'));
    await act(async () => { await Promise.resolve(); });
    const button = buttonByText('Report sent');
    await act(async () => { button.click(); });
    authState.user = { id: 'account-b' };
    await act(async () => { renderPanel(bill('bill-a')); });
    const reads = readSecureLedger.mock.calls.length;
    resolveMutation();
    await act(async () => { await Promise.resolve(); });
    expect(readSecureLedger).toHaveBeenLastCalledWith('bill-a', 'account-b');
    expect(readSecureLedger).toHaveBeenCalledTimes(reads);
    expect(transport.send).not.toHaveBeenCalled();
  });
});
