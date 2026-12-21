// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillSession } from '../../types/bill';
import { CALCULATION_VERSION_V2 } from '../../utils/financialEngineV2';

const state = vi.hoisted(() => ({ history: [] as BillSession[] }));
vi.mock('../../store/useBillStore', () => ({ useBillStore: () => ({ recordedHistory: state.history, history: state.history, savedGroups: [] }) }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: () => ({ user: { id: 'owner', email: 'owner@example.com' } }) }));
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: () => ({ profile: { display_name: 'Owner' } }) }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../../lib/supabase', () => ({ supabase: null }));
vi.mock('../../lib/socialCache', () => ({ getCachedFriendProfiles: vi.fn() }));
import { SpendingAnalyticsDashboard } from './SpendingAnalyticsDashboard';

function v2(id: string, currency: 'VND' | 'RUB', price: string, assigned = ['owner']): BillSession {
  return { id, title: id, date: new Date().toISOString(), currency, mode: 'SINGLE', splitMode: 'ITEMIZED', calculationVersion: CALCULATION_VERSION_V2, taxBase: 'SUBTOTAL', taxPercent: 0, tipPercent: 0, paidByMemberId: 'owner', members: [{ id: 'owner', name: 'Owner', avatarColor: '', userId: 'owner' }, { id: 'friend', name: 'Friend', avatarColor: '' }], items: [{ id: 'i', name: 'Item', price: price as unknown as number, quantity: 1, assignedMemberIds: assigned }] };
}

describe('SpendingAnalyticsDashboard V2 reads', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); state.history = []; });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  it('uses V2 total and personal share without mixing currencies', () => {
    state.history = [v2('vnd', 'VND', '132'), v2('rub', 'RUB', '0.03')];
    act(() => root.render(<SpendingAnalyticsDashboard />));
    expect(host.textContent).toContain('132');
    const rub = [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'RUB');
    expect(rub).toBeTruthy();
    act(() => rub!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.textContent).toMatch(/0[,.]03/);
  });
  it('excludes invalid V2 instead of using the legacy calculation fallback', () => {
    state.history = [v2('valid', 'VND', '132'), v2('invalid', 'VND', '999')];
    state.history[1].items[0].price = 'bad' as unknown as number;
    act(() => root.render(<SpendingAnalyticsDashboard />));
    expect(host.textContent).toContain('132');
    expect(host.textContent).not.toContain('999');
  });
});
