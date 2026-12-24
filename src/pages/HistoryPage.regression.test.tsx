// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillSession } from '../types/bill';
import type { HistorySecurePayment } from '../store/billStoreTypes';
import { settlementKey } from '../utils/settlementKeys';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';

const storeState = vi.hoisted(() => ({
  history: [] as BillSession[], recordedHistory: [] as BillSession[], localHistory: [] as BillSession[], sharedBills: [] as BillSession[], cloudSaves: {}, historySecurePayments: {} as Record<string, HistorySecurePayment>, historyFetchState: 'success', isSyncing: false, syncError: null as string | null,
  loadBillFromHistory: vi.fn(), deleteBillFromHistory: vi.fn(), deleteSharedBill: vi.fn(), initializeNewBill: vi.fn(), syncHistory: vi.fn(), fetchUserBills: vi.fn(),
}));
vi.mock('../store/useBillStore', () => ({ hasLegacyHistoryRecovery: () => false, hasVersionedHistoryRecovery: () => false, useBillStore: Object.assign((selector: (state: typeof storeState) => unknown) => selector(storeState), { getState: () => storeState }) }));
vi.mock('../store/useAuthStore', () => ({ useAuthStore: () => ({ user: { id: 'owner' } }) }));
vi.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key }));
import { HistoryPage } from './HistoryPage';

function bill(id: string, amount: number, settled: string[] = []): BillSession {
  return { id, title: id, date: '2026-12-10T12:00:00.000Z', currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxPercent: 0, tipPercent: 0, paidByMemberId: 'a', members: [{ id: 'a', name: 'Owner', avatarColor: '' }, { id: 'b', name: 'Payer', avatarColor: '' }], items: [{ id: 'item', name: 'Item', price: amount, quantity: 1, assignedMemberIds: ['a', 'b'] }], settled_transfers: settled, transfer_confirmations: {} };
}
function v2Bill(id: string, currency: 'VND' | 'RUB' = 'VND', amount = currency === 'RUB' ? '1.23' : '100'): BillSession {
  return { id, title: id, date: '2026-12-10T12:00:00.000Z', currency, mode: 'SINGLE', splitMode: 'ITEMIZED', calculationVersion: CALCULATION_VERSION_V2, taxBase: 'SUBTOTAL', taxPercent: 0, tipPercent: 0, paidByMemberId: 'a', members: [{ id: 'a', name: 'Owner', avatarColor: '' }, { id: 'b', name: 'Payer', avatarColor: '' }], items: [{ id: 'item', name: 'Item', price: amount as unknown as number, quantity: 1, assignedMemberIds: ['a', 'b'] }], settled_transfers: [], transfer_confirmations: {} };
}

describe('HistoryPage settlement status', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); Object.assign(storeState, { history: [], recordedHistory: [], localHistory: [], sharedBills: [], historySecurePayments: {}, historyFetchState: 'success', syncError: null }); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllEnvs(); });
  function render(bills: BillSession[]) { storeState.history = bills; storeState.recordedHistory = bills; storeState.localHistory = bills; act(() => root.render(<HistoryPage onBack={vi.fn()} onOpenBill={vi.fn()} />)); }
  function statusText(title: string) { return [...host.querySelectorAll('.fs-history__entry')].find(entry => entry.textContent?.includes(title))?.textContent ?? ''; }
  it('uses verified secure confirmations only for the matching cloud History row', () => {
    const paid = bill('secure-paid', 100);
    const pending = bill('secure-pending', 100);
    const changed = bill('secure-changed', 200);
    storeState.historySecurePayments = {
      [paid.id]: { bill: paid, keys: ['b>a:50'] },
      [pending.id]: { bill: pending, keys: [] },
      [changed.id]: { bill: bill(changed.id, 100), keys: ['b>a:50'] },
    };
    render([paid, pending, changed]);
    expect(statusText(paid.id)).toContain('Paid');
    expect(statusText(pending.id)).toContain('Pending');
    expect(statusText(changed.id)).toContain('Unconfirmed');
    expect(paid.settled_transfers).toEqual([]);
  });
  it('uses the server status for fractional transfers without trusting legacy rounded keys or stale rows', () => {
    const paid = bill('fraction-paid', 9999999);
    paid.members.push(...['c', 'd', 'e', 'f'].map(id => ({ id, name: id, avatarColor: '' })));
    paid.items[0].assignedMemberIds = paid.members.map(member => member.id);
    const pending = bill('fraction-pending', 9999999);
    const changed = bill('fraction-changed', 9999999);
    const unknown = bill('fraction-unknown', 9999999);
    storeState.historySecurePayments = {
      [paid.id]: { bill: paid, keys: ['b', 'c', 'd', 'e', 'f'].map(id => id + '>a:1666667'), status: 'PAID' },
      [pending.id]: { bill: pending, keys: [], status: 'PENDING' },
      [changed.id]: { bill: bill(changed.id, 100), keys: ['b>a:50'], status: 'PAID' },
      [unknown.id]: { bill: unknown, keys: null, status: 'UNKNOWN' },
    };
    render([paid, pending, changed, unknown]);
    expect(statusText(paid.id)).toContain('Paid');
    expect(statusText(pending.id)).toContain('Pending');
    expect(statusText(changed.id)).toContain('Unconfirmed');
    expect(statusText(unknown.id)).toContain('Unconfirmed');
  });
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
  it('renders exact V2 totals, sorts mixed V1/V2 amounts, and keeps V2 payment status neutral', () => {
    const v2Small = v2Bill('v2-small', 'RUB', '0.03');
    const v2Large = v2Bill('v2-large', 'RUB', '200');
    const legacy = bill('legacy-middle', 100);
    storeState.historySecurePayments = { [v2Large.id]: { bill: v2Large, keys: ['b>a:100'], status: 'PAID' } };
    render([v2Small, v2Large, legacy]);
    expect(statusText('v2-small')).toContain('0.03');
    expect(statusText('v2-large')).toContain('Unconfirmed');
    const sort = host.querySelector<HTMLSelectElement>('#history-sort')!;
    act(() => { sort.value = 'AMOUNT_DESC'; sort.dispatchEvent(new Event('change', { bubbles: true })); });
    const titles = [...host.querySelectorAll('.fs-history__entry')].map(entry => entry.textContent || '');
    expect(titles[0]).toContain('v2-large');
    expect(titles[1]).toContain('legacy-middle');
    expect(titles[2]).toContain('v2-small');
    const paid = [...host.querySelectorAll('button')].find(button => button.textContent === 'Paid')!;
    act(() => paid.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.textContent).not.toContain('v2-large');
  });
  it('uses only fresh owned V2 status from the separate server field when preview is enabled', () => {
    const paid = v2Bill('v2-paid');
    const pending = v2Bill('v2-pending');
    const none = v2Bill('v2-none');
    const stale = v2Bill('v2-stale');
    const invalid = v2Bill('v2-invalid');
    invalid.items[0].price = 'bad' as unknown as number;
    storeState.historySecurePayments = {
      [paid.id]: { bill: paid, keys: null, financialV2Status: 'PAID' },
      [pending.id]: { bill: pending, keys: null, financialV2Status: 'PENDING' },
      [none.id]: { bill: none, keys: null, financialV2Status: 'NONE' },
      [stale.id]: { bill: { ...stale }, keys: null, financialV2Status: 'PAID' },
      [invalid.id]: { bill: invalid, keys: null, financialV2Status: 'PAID' },
    };
    const rows = [paid, pending, none, stale, invalid];
    vi.stubEnv('VITE_FINANCIAL_PAYMENT_V2_PREVIEW', 'false');
    render(rows);
    expect(statusText(paid.id)).toContain('Unconfirmed');
    vi.stubEnv('VITE_FINANCIAL_PAYMENT_V2_PREVIEW', 'true');
    render(rows);
    expect(statusText(paid.id)).toContain('Paid');
    expect(statusText(pending.id)).toContain('Pending');
    expect(statusText(none.id)).toContain('No transfers yet');
    expect(statusText(stale.id)).toContain('Unconfirmed');
    expect(statusText(invalid.id)).toContain('Unconfirmed');
    storeState.historyFetchState = 'error';
    render(rows);
    expect(statusText(paid.id)).toContain('Unconfirmed');
    storeState.historyFetchState = 'success';
    render(rows);
    const filter = [...host.querySelectorAll('button')].find(button => button.textContent === 'Paid')!;
    act(() => filter.click());
    expect(statusText(paid.id)).toContain('Paid');
    expect(statusText(pending.id)).toBe('');
    expect(statusText(none.id)).toBe('');
    expect(statusText(stale.id)).toBe('');
    expect(statusText(invalid.id)).toBe('');
  });
  it('does not count the rejected local V2 alongside recorded V1 and V2 rows', () => {
    const legacy = { ...bill('recorded-v1', 130), currency: 'VND' as const };
    const saved = v2Bill('recorded-v2', 'VND', '132');
    const rejected = v2Bill('rejected-draft', 'VND', '130');
    for (const row of [legacy, saved, rejected]) row.date = new Date().toISOString();
    storeState.history = [legacy, saved, rejected];
    storeState.recordedHistory = [legacy, saved];
    storeState.syncError = 'Cloud refresh conflicted with unsaved local changes; local data retained.';
    act(() => root.render(<HistoryPage onBack={vi.fn()} onOpenBill={vi.fn()} />));
    const totals = host.querySelector('.fs-history__month');
    expect(totals?.textContent).toContain('132');
    expect(totals?.textContent).not.toContain('262');
    expect(totals?.querySelector('small')?.textContent).toMatch(/^2 /);
    expect(host.querySelector('.fs-history__drafts')?.textContent).toContain('rejected-draft');
    expect(statusText('rejected-draft')).toBe('');
    expect(host.querySelector('.fs-history__error')).toBeNull();
  });
  it('keeps malformed V2 discoverable with unavailable amount and no paid or delete actions', () => {
    const invalid = v2Bill('invalid'); invalid.items[0].price = 'bad' as unknown as number;
    const paid = bill('legacy-paid', 100, [settlementKey({ fromMemberId: 'b', toMemberId: 'a', amount: 50 })]);
    render([invalid, paid]);
    expect(host.textContent).toContain('invalid');
    expect(statusText('invalid')).toContain('Data unavailable');
    expect(statusText('invalid')).toContain('Unconfirmed');
    expect(statusText('invalid')).toContain('—');
    expect([...host.querySelectorAll('.fs-history__entry')].find(entry => entry.textContent?.includes('invalid'))?.querySelector('.fs-history__delete')).toBeNull();
    expect(statusText('legacy-paid')).toContain('Paid');
  });
});
