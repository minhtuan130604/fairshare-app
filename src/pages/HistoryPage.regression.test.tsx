// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillSession } from '../types/bill';
import { settlementKey } from '../utils/settlementKeys';

const storeState = vi.hoisted(() => ({
  history: [] as BillSession[], recordedHistory: [] as BillSession[], localHistory: [] as BillSession[], sharedBills: [] as BillSession[], cloudSaves: {}, historyFetchState: 'success', isSyncing: false, syncError: null as string | null,
  loadBillFromHistory: vi.fn(), deleteBillFromHistory: vi.fn(), deleteSharedBill: vi.fn(), initializeNewBill: vi.fn(), syncHistory: vi.fn(), fetchUserBills: vi.fn(),
}));
vi.mock('../store/useBillStore', () => ({ hasLegacyHistoryRecovery: () => false, useBillStore: (selector: (state: typeof storeState) => unknown) => selector(storeState) }));
vi.mock('../store/useAuthStore', () => ({ useAuthStore: () => ({ user: { id: 'owner' } }) }));
vi.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key }));
import { HistoryPage } from './HistoryPage';

function bill(id: string, amount: number, settled: string[] = []): BillSession {
  return { id, title: id, date: '2026-12-10T12:00:00.000Z', currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxPercent: 0, tipPercent: 0, paidByMemberId: 'a', members: [{ id: 'a', name: 'Owner', avatarColor: '' }, { id: 'b', name: 'Payer', avatarColor: '' }], items: [{ id: 'item', name: 'Item', price: amount, quantity: 1, assignedMemberIds: ['a', 'b'] }], settled_transfers: settled, transfer_confirmations: {} };
}

describe('HistoryPage settlement status', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); Object.assign(storeState, { history: [], recordedHistory: [], localHistory: [], sharedBills: [], historyFetchState: 'success', syncError: null }); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  function render(bills: BillSession[]) { storeState.history = bills; storeState.recordedHistory = bills; storeState.localHistory = bills; act(() => root.render(<HistoryPage onBack={vi.fn()} onOpenBill={vi.fn()} />)); }
  function statusText(title: string) { return [...host.querySelectorAll('.fs-history__entry')].find(entry => entry.textContent?.includes(title))?.textContent ?? ''; }
  it('shows canonical paid, unresolved legacy and unpaid statuses, and filters only canonical PAID', () => {
    const canonical = bill('canonical-paid', 100.4, [settlementKey({ fromMemberId: 'b', toMemberId: 'a', amount: 50.2 })]);
    const unresolved = bill('legacy-100', 100.4, ['b>a:50']);
    const unpaid = bill('unpaid', 100.4);
    render([canonical, unresolved, unpaid]);
    expect(statusText('canonical-paid')).toContain('Paid');
    expect(statusText('legacy-100')).toContain('Unconfirmed');
    expect(statusText('unpaid')).toContain('Pending');
    const paidFilter = [...host.querySelectorAll('button')].find(button => button.textContent === 'Paid');
    expect(paidFilter).toBeTruthy();
    act(() => paidFilter!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.textContent).toContain('canonical-paid');
    expect(host.textContent).not.toContain('legacy-100');
    expect(host.textContent).not.toContain('unpaid');
  });
});
