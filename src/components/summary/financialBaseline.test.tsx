// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BillSession } from '../../types/bill';
import { baselineBill, baselineExpense, baselineItem } from '../../test/fixtures/financialBaseline';
import { formatCurrency } from '../../utils/formatters';

const state = vi.hoisted(() => ({ currentBill: null as BillSession | null }));
vi.mock('../../store/useBillStore', () => ({ useBillStore: () => state }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: () => ({ user: null }) }));
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: () => ({ profile: null }) }));
vi.mock('../../lib/supabase', () => ({ supabase: null }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
import { LocaleProvider } from '../../hooks/useLocale';
import { LiveReceiptCard } from './LiveReceiptCard';
import { DebtSettlementFlow } from './DebtSettlementFlow';

beforeEach(() => { localStorage.setItem('app-locale', 'en'); });
function text(component: 'receipt' | 'settlement') {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(<LocaleProvider>{component === 'receipt' ? <LiveReceiptCard /> : <DebtSettlementFlow />}</LocaleProvider>);
  return host.textContent!;
}

describe('D3.2A rendered financial consumers (no effects or payment interactions)', () => {
  it.each(['SINGLE', 'TIMELINE'] as const)('%s receipt renders 120000 and settlement renders 60000', mode => {
    state.currentBill = baselineBill({ mode, expenses: [baselineExpense()] });
    expect(text('receipt')).toContain(formatCurrency(120000, 'VND'));
    expect(text('receipt')).not.toContain(formatCurrency(121000, 'VND'));
    expect(text('settlement')).toContain(formatCurrency(60000, 'VND'));
    expect(text('settlement')).not.toContain(formatCurrency(60500, 'VND'));
  });

  it('RUB settlement displays kopecks from raw unrounded debt', () => {
    state.currentBill = baselineBill({ currency: 'RUB', items: [baselineItem({ price: 101.25, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 });
    expect(text('receipt')).toContain(formatCurrency(171.61875, 'RUB'));
    expect(text('settlement')).toContain(formatCurrency(85.809375, 'RUB'));
  });

  it('SINGLE unassigned item leaves a nonzero receipt without settlement amount', () => {
    state.currentBill = baselineBill({ items: [baselineItem({ assignedMemberIds: [] })] });
    expect(text('receipt')).toContain(formatCurrency(120000, 'VND'));
    expect(text('settlement')).not.toContain(formatCurrency(60000, 'VND'));
  });
});


it('renders one direct QR action in the embedded transfer flow', () => {
  const bill = baselineBill();
  state.currentBill = { ...bill, members: bill.members.map(member => member.id === bill.paidByMemberId ? { ...member, bank_name: 'VCB', account_number: '123456', account_holder: 'Fixture' } : member) };
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(<LocaleProvider><DebtSettlementFlow workspaceSummary={<span>Embedded balance</span>} /></LocaleProvider>);
  expect(host.querySelectorAll('.settlement-workspace')).toHaveLength(1);
  expect(host.textContent).toContain('Embedded balance');
  expect(Array.from(host.querySelectorAll('button')).some(button => button.textContent?.includes('VietQR'))).toBe(true);
});
