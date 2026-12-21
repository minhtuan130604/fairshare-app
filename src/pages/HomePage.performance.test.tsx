// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillSession, MemberGroup } from '../types/bill';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';

const metrics = vi.hoisted(() => ({
  calculateBillTotals: vi.fn((bill: BillSession) => ({ itemCount: bill.items.length, total: bill.items[0]?.price || 0 })),
  calculateMemberBreakdowns: vi.fn(() => [{ memberId: 'owner', netBalance: 25 }]),
}));
const storeState = vi.hoisted(() => ({ bill: null as BillSession | null, history: [] as BillSession[], groups: [] as MemberGroup[] }));

vi.mock('../utils/calculations', () => metrics);
vi.mock('../store/useBillStore', () => ({
  useBillStore: (selector: (state: object) => unknown) => selector({
    currentBill: storeState.bill, recordedHistory: storeState.history, history: storeState.history, savedGroups: storeState.groups,
  }),
}));
vi.mock('../store/useAuthStore', () => ({ useAuthStore: () => ({ user: { id: 'owner', email: 'owner@example.com' } }) }));
vi.mock('../store/useProfileStore', () => ({ useProfileStore: () => ({ profile: { display_name: 'Owner' } }) }));
vi.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));

import { HomePage } from './HomePage';

const historyBill: BillSession = {
  id: 'bill-1', title: 'Dinner', date: '2026-12-10T12:00:00.000Z', currency: 'RUB',
  members: [
    { id: 'owner', name: 'Owner', avatarColor: '', email: 'owner@example.com' },
    { id: 'friend', name: 'Friend', avatarColor: '' },
  ],
  items: [{ id: 'item-1', name: 'Meal', price: 100, quantity: 1, assignedMemberIds: ['owner', 'friend'] }],
  paidByMemberId: 'owner', taxPercent: 0, tipPercent: 0, splitMode: 'ITEMIZED',
};
const group: MemberGroup = {
  id: 'group-1', name: 'Friends', createdAt: '2026-01-01',
  members: [{ name: 'Owner', avatarColor: '', email: 'owner@example.com' }, { name: 'Friend', avatarColor: '' }],
};
const v2HomeBill: BillSession = { ...historyBill, id: 'v2-home', currency: 'VND', mode: 'SINGLE', splitMode: 'ITEMIZED', calculationVersion: CALCULATION_VERSION_V2, taxBase: 'SUBTOTAL', taxPercent: '0' as unknown as number, tipPercent: '0' as unknown as number, paidByMemberId: 'owner', members: [{ id: 'owner', name: 'Owner', avatarColor: '' }, { id: 'friend', name: 'Friend', avatarColor: '' }], expenses: [], items: [{ id: 'v2-item', name: 'Meal', price: '132' as unknown as number, quantity: '1' as unknown as number, assignedMemberIds: ['owner', 'friend'] }] };

describe('HomePage derived calculations', () => {
  let host: HTMLDivElement;
  let root: Root;
  const renderPage = () => act(() => root.render(<HomePage onNavigate={vi.fn()} onScan={vi.fn()} onNewBill={vi.fn()} />));

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    storeState.bill = null;
    storeState.history = [historyBill];
    storeState.groups = [group];
    metrics.calculateBillTotals.mockClear();
    metrics.calculateMemberBreakdowns.mockClear();
  });

  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('reuses history and group balance calculations across unrelated rerenders', () => {
    const render = renderPage;
    render();
    const totalsAfterInitialRender = metrics.calculateBillTotals.mock.calls.length;
    expect(totalsAfterInitialRender).toBeGreaterThan(0);
    const breakdownsAfterInitialRender = metrics.calculateMemberBreakdowns.mock.calls.length;

    render();

    expect(metrics.calculateBillTotals).toHaveBeenCalledTimes(totalsAfterInitialRender);
    expect(metrics.calculateMemberBreakdowns.mock.calls.length).toBe(breakdownsAfterInitialRender);
  });

  it('uses current bill totals when its ID matches a saved history entry', () => {
    storeState.bill = { ...historyBill, items: [{ ...historyBill.items[0], price: 250 }] };

    renderPage();

    expect(host.textContent).toContain('250');
  });
  it('renders a V2 recent bill from its versioned exact total', () => {
    storeState.history = [v2HomeBill];
    (storeState as { history: BillSession[]; recordedHistory?: BillSession[] }).recordedHistory = storeState.history;
    renderPage();
    expect(host.textContent).toContain('132');
    expect(host.textContent).not.toContain('100');
  });
});
