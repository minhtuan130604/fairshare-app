// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => {
  const actor = '10000000-0000-4000-8000-000000000001';
  const bill = { id: 'test-bill', user_id: actor, calculationVersion: 'fairshare-financial-v2.0.0',
    mode: 'SINGLE', currency: 'VND', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL',
    members: [{ id: 'a', name: 'Owner' }, { id: 'b', name: 'Friend' }],
    paidByMemberId: 'a', taxPercent: '0', tipPercent: '0',
    items: [{ id: 'i', price: '100', quantity: '1', assignedMemberIds: ['a', 'b'] }] };
  return { actor, state: { currentBill: bill, persistenceHydration: 'ready',
    persistenceOwner: { kind: 'account', id: actor }, isSyncing: false,
    historyFetchState: 'success', syncError: 'Cloud refresh conflicted with unsaved local changes; local data retained.',
    verifiedVersionedPayment: null as null | { status: string; ownerId: string; billId: string; revision: string },
    readVersionedSaveRecovery: vi.fn((): unknown => null) }, actions: false, read: vi.fn(), write: vi.fn() };
});
vi.mock('../../store/useBillStore', () => ({ useBillStore: Object.assign(() => mock.state, { getState: () => mock.state }) }));
vi.mock('../../store/useAuthStore', () => ({
  useAuthStore: Object.assign(
    (select: (s: { user: { id: string } }) => unknown) => select({ user: { id: mock.actor } }),
    { getState: () => ({ user: { id: mock.actor } }) }
  ),
}));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../../lib/securePayments', () => ({ getPaymentSessionEpoch: () => 1, subscribePaymentSession: () => () => {} }));
vi.mock('../../lib/secureFinancialPayments', () => ({
  get financialPaymentV2Actions() { return mock.actions; }, readFinancialPaymentLedger: mock.read, writeFinancialPayment: mock.write,
}));
import { FinancialPaymentPanel } from './FinancialPaymentPanel';

describe('Financial V2 payment preview gate', () => {
  it('only displays permitted actions and reloads the ledger after a write', async () => {
    mock.actions = true;
    mock.state.readVersionedSaveRecovery.mockReturnValue(null);
    mock.state.verifiedVersionedPayment = { status: 'saved', ownerId: mock.actor,
      billId: mock.state.currentBill.id, revision: JSON.stringify(mock.state.currentBill) };
    const transfer = { key: 'test-transfer', fromMemberId: 'b', toMemberId: 'a', amountMinor: 50n,
      status: 'reported', canReport: false, canConfirm: true, canCancelReport: false, canUndoConfirmation: false };
    const ledger = { currency: 'VND', revisionToken: 'revision', historicalReviewRequired: false,
      members: [{ id: 'a', name: 'Owner' }, { id: 'b', name: 'Friend' }], transfers: [transfer] };
    mock.read.mockResolvedValueOnce(ledger).mockResolvedValueOnce({
      ...ledger, transfers: [{ ...transfer, status: 'confirmed', canConfirm: false, canUndoConfirmation: true }],
    });
    mock.write.mockResolvedValueOnce({});
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<FinancialPaymentPanel />));
      await act(async () => host.querySelector('button')!.click());
      const confirm = [...host.querySelectorAll('button')].find(button => button.textContent === 'Confirm receipt');
      expect(confirm).toBeDefined();
      expect(host.textContent).not.toContain('Report payment');
      await act(async () => confirm!.click());
      expect(mock.write).toHaveBeenCalledWith(expect.any(Function), {
        action: 'confirm', key: transfer.key, amountMinor: 50n, revisionToken: 'revision',
      });
      expect(host.textContent).toContain('Undo confirmation');
      expect(host.textContent).not.toContain('Confirm receipt');
    } finally {
      await act(async () => root.unmount());
      host.remove();
      mock.actions = false; mock.state.verifiedVersionedPayment = null;
      mock.read.mockReset(); mock.write.mockReset();
    }
  });
  it('requires a verified full snapshot, shows read-only ledger, and blocks an outstanding recovery', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const render = () => act(() => root.render(<FinancialPaymentPanel />));
    try {
      render();
      expect(host.textContent).toContain('Waiting for an acknowledged saved bill');
      expect(mock.read).not.toHaveBeenCalled();
      mock.state.verifiedVersionedPayment = { status: 'saved', ownerId: mock.actor,
        billId: mock.state.currentBill.id, revision: JSON.stringify(mock.state.currentBill) };
      mock.read.mockResolvedValueOnce({ currency: 'VND', historicalReviewRequired: false,
        members: [{ id: 'a', name: 'Owner' }, { id: 'b', name: 'Friend' }],
        transfers: [{ key: 'test-transfer', fromMemberId: 'b', toMemberId: 'a',
          amountMinor: 50n, status: 'pending', canReport: true, canConfirm: true }] });
      render();
      expect(host.textContent).toContain('Read-only preview');
      await act(async () => host.querySelector('button')!.click());
      expect(host.textContent).toContain('Friend → Owner');
      expect(host.textContent).toContain('50');
      expect(host.querySelectorAll('button')).toHaveLength(1);
      expect(mock.write).not.toHaveBeenCalled();
      mock.state.readVersionedSaveRecovery.mockReturnValue({ status: 'pending' });
      await act(async () => window.dispatchEvent(new Event('storage')));
      expect(host.textContent).toContain('Waiting for an acknowledged saved bill');
      expect(host.querySelector('button')).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
