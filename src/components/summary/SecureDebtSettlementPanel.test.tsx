// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { PERSISTENCE_TIMEOUT_MS } from '../../store/saveQueue';
import type { BillSession } from '../../types/bill';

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
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

  it('invalidates a cached ledger before reading a newly verified CAS revision', async () => {
    await act(async () => root.render(<SecureDebtSettlementPanel bill={bill('bill-a')} locale="en" freshOnMount />));
    expect(invalidateSecureLedger).toHaveBeenCalledWith('bill-a');
    expect(readSecureLedger).toHaveBeenCalledWith('bill-a', 'account-a');
    expect(invalidateSecureLedger.mock.invocationCallOrder[0]).toBeLessThan(readSecureLedger.mock.invocationCallOrder[0]);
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
  const renderAggregate = (current: BillSession, viewerMemberId = 'receiver', amount = 50000) => root.render(
    <SingleBillPresentation bill={current} members={current.members} breakdowns={[]}
      transfers={[{ ...aggregateRow('pending'), amount }]} billTotal={amount * 2} subtotal={amount * 2} tax={0} tip={0}
      viewerMemberId={viewerMemberId} readOnly={!!current.isSharedBill} labels={SINGLE_BILL_COPY.en}
      controls={null} itemList={null} ledgerAccountId={authState.user.id}
      renderSettlement={(summary, onLedgerSnapshot) => <>{summary}<SecureDebtSettlementPanel bill={current} locale="en" onLedgerSnapshot={onLedgerSnapshot} /></>}
      formatMoney={value => String(value)} formatDate={value => value} onBillTitleChange={noop}
      onTaxChange={noop} onTipChange={noop} onCategoryChange={noop} onOpenMembers={noop}
      onOpenAddItem={noop} onScanReceipt={noop} onNewBill={noop} onShare={noop} onRoulette={noop} />,
  );
  function expectAggregate(amount: number, direction: string, source: string) {
    const total = host.querySelector('.single-bill-settlement-total');
    expect(total?.getAttribute('data-direction')).toBe(direction);
    expect(total?.getAttribute('data-ledger-state')).toBe(source);
    expect(total?.querySelector('strong')?.textContent).toBe(String(amount));
    expect(host.querySelector('.single-bill-status')?.getAttribute('data-state')).toBe(amount === 0 ? 'confirmed' : 'pending');
  }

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

  it('renders the receiver balance from the authorized ledger without legacy metadata and rejects stale financial data', async () => {
    authState.user = { id: 'account-b' };
    const current = { ...aggregateBill(), isSharedBill: true, shareId: 'share' };
    readSecureLedger.mockResolvedValue([aggregateRow('confirmed')]);
    await act(async () => renderAggregate(current, 'payer'));
    expectAggregate(0, 'neutral', 'verified');
    const changed = { ...current, items: [{ ...current.items[0], price: 120000 }] };
    await act(async () => renderAggregate(changed, 'payer', 60000));
    expectAggregate(60000, 'pay', 'estimated');
    await act(async () => renderAggregate(current, 'payer'));
    expectAggregate(50000, 'pay', 'estimated');
    readSecureLedger.mockRejectedValue(new Error('offline'));
    await act(async () => buttonByText('Refresh').click());
    expectAggregate(50000, 'pay', 'estimated');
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
