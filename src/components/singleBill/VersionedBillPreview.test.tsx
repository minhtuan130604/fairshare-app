// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BillSession } from '../../types/bill';
import { CALCULATION_VERSION_V2 } from '../../utils/financialEngineV2';
import { buildFinancialViewModel } from '../../utils/financialViewModel';
import { formatMinorUnits } from '../../utils/financialMoney';
import { VersionedBillPreview } from './VersionedBillPreview';

const state = vi.hoisted(() => ({ currentBill: null as BillSession | null }));
vi.mock('../../store/useBillStore', () => ({ useBillStore: () => state }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: () => ({ user: null }) }));
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: () => ({ profile: null }) }));
vi.mock('../../lib/supabase', () => ({ supabase: null }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
import { DebtSettlementFlow } from '../summary/DebtSettlementFlow';
import { LocaleProvider } from '../../hooks/useLocale';

const bill = (overrides: Record<string, unknown> = {}) => ({
  id: 'b', title: 'Test', date: '2026-12-04', currency: 'VND', mode: 'SINGLE',
  calculationVersion: CALCULATION_VERSION_V2, taxBase: 'SUBTOTAL', splitMode: 'ITEMIZED',
  members: ['a','b','c'].map(id => ({ id, name: id, avatarColor: '' })),
  paidByMemberId: 'a', taxPercent: 0, tipPercent: 0,
  items: [{ id: 'i', name: 'Food', price: 100, quantity: 1, assignedMemberIds: ['a','b','c'] }], ...overrides,
} as unknown as BillSession);
function render(source: BillSession) {
  const view = buildFinancialViewModel(source);
  if (view.kind !== 'v2' && view.kind !== 'invalid') throw new Error('Expected versioned view');
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(<VersionedBillPreview bill={source} view={view} locale="en" />);
  return host;
}
describe('P6.3B versioned read-only preview', () => {
  it('displays exact allocated shares and no payment actions', () => {
    const host = render(bill());
    expect(host.querySelector('[data-financial-amount="total"]')?.textContent).toBe(formatMinorUnits(100n, 'VND', 'en'));
    expect(host.querySelector('[data-member-share="a"] strong')?.textContent).toBe(formatMinorUnits(34n, 'VND', 'en'));
    expect(host.querySelectorAll('[data-calculated-transfer]')).toHaveLength(2);
    expect(host.querySelectorAll('button,input,a')).toHaveLength(0);
  });
  it('does not present a shared owner placeholder as the viewer or expose the generated ID label', () => {
    const owner = '10000000-0000-4000-8000-000000000001';
    const friend = '20000000-0000-4000-8000-000000000002';
    const source = bill({ user_id: owner, isSharedBill: true, members: [
      { id: owner, name: 'Me' }, { id: friend, name: friend.slice(0, 8) },
    ], paidByMemberId: owner, items: [{ id: 'i', price: 100, quantity: 1, assignedMemberIds: [owner, friend] }] });
    const host = render(source);
    expect(host.querySelector('[data-calculated-transfer]')?.textContent).toContain('Member → Bill owner');
    expect(source.members[1].name).toBe(friend.slice(0, 8));
  });
  it('preserves one kopek without legacy tolerance', () => {
    const host = render(bill({ currency: 'RUB', items: [{ id:'i', price: '0.02', quantity:1, assignedMemberIds:['a','b'] }] }));
    expect(host.querySelector('[data-calculated-transfer] strong')?.textContent).toBe(formatMinorUnits(1n,'RUB','en'));
  });
  it('withholds incomplete shares and transfers without suggesting no debt', () => {
    const host = render(bill({ items:[{id:'i',price:100,quantity:1,assignedMemberIds:[]}] }));
    expect(host.querySelector('[data-financial-incomplete]')).not.toBeNull();
    expect(host.querySelector('[data-financial-amount="total"]')?.textContent).toBe(formatMinorUnits(100n,'VND','en'));
    expect(host.querySelectorAll('[data-member-share],[data-calculated-transfer]')).toHaveLength(0);
    expect(host.textContent).not.toContain('No transfers required');
  });
  it('does not present malformed amounts as zero', () => {
    expect(render(bill({items:[{id:'i',price:'bad',quantity:1,assignedMemberIds:['a']}]})).querySelector('[data-financial-amount="total"]')?.textContent).toBe('—');
  });
  it('rejects unknown calculation versions without legacy fallback', () => {
    const host = render(bill({ calculationVersion:'future' }));
    expect(host.textContent).toContain('Unsupported version');
    expect(host.querySelector('[data-financial-amount]')).toBeNull();
  });
  it('guards standalone settlement before the legacy component can run', () => {
    localStorage.setItem('app-locale','en');
    state.currentBill = bill();
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<LocaleProvider><DebtSettlementFlow workspaceSummary={<span>Legacy summary</span>} /></LocaleProvider>);
    expect(host.textContent).toContain('Payments are not available');
    expect(host.textContent).not.toContain('Legacy summary');
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });
});
