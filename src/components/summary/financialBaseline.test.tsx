// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BillSession } from '../../types/bill';
import { baselineBill, baselineExpense, baselineItem } from '../../test/fixtures/financialBaseline';
import { formatCurrency } from '../../utils/formatters';
import { financialSaveRevision } from '../../utils/billFinancialLifecycle';
import { calculateMemberBreakdowns, calculateSettlements } from '../../utils/calculations';
import { settledSettlementKeys, settlementKey, unresolvedSettlementKeys } from '../../utils/settlementKeys';

const state = vi.hoisted(() => ({ currentBill: null as BillSession | null, revision: undefined as string | undefined,
  user: null as { id: string } | null, cloud: false }));
vi.mock('../../store/useBillStore', () => ({
  useBillStore: () => state,
  verifiedOwnedLegacyLedgerRevision: () => state.revision,
}));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: () => ({ user: state.user }) }));
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: () => ({ profile: null }) }));
vi.mock('../../lib/supabase', () => ({ get supabase() { return state.cloud ? {} : null; } }));
vi.mock('./SecureDebtSettlementPanel', () => ({ SecureDebtSettlementPanel: () => <div>Server ledger mounted</div> }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
import { LocaleProvider } from '../../hooks/useLocale';
import { LiveReceiptCard } from './LiveReceiptCard';
import { DebtSettlementFlow } from './DebtSettlementFlow';

beforeEach(() => {
  localStorage.setItem('app-locale', 'en');
  state.user = null; state.cloud = false; state.revision = undefined;
});
afterEach(() => vi.unstubAllEnvs());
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

  it('confirmed legacy transfers clear aggregate outstanding and report fully paid status', () => {
    const bill = baselineBill();
    const breakdowns = calculateMemberBreakdowns(bill);
    const settlements = calculateSettlements(breakdowns);
    expect(settlements).toHaveLength(1);
    const transferKey = settlementKey(settlements[0]);
    const confirmedBill = { ...bill, settled_transfers: [transferKey] };
    const settled = settledSettlementKeys(settlements, confirmedBill.settled_transfers ?? []);
    const unresolved = unresolvedSettlementKeys(settlements, confirmedBill.settled_transfers ?? []);
    expect(settled.has(settlementKey(settlements[0]))).toBe(true);
    expect(unresolved.size).toBe(0);
    expect(settlements.filter(transfer => !settled.has(settlementKey(transfer))).reduce((sum, transfer) => sum + transfer.amount, 0)).toBe(0);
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

it.each(['financial-staging', 'production'])('mounts the legacy server ledger only for the verified owned revision (%s)', mode => {
  vi.stubEnv('MODE', mode);
  vi.stubEnv('VITE_LEGACY_CAS_R22', mode === 'financial-staging' ? 'true' : 'false');
  vi.stubEnv('VITE_FINANCIAL_SAVE_V2', 'false');
  state.user = { id: 'owner' };
  state.cloud = true;
  const draft = baselineBill({ user_id: 'owner' });
  state.currentBill = draft;
  const ledger = 'Server ledger mounted';
  expect(text('settlement')).not.toContain(ledger);
  state.revision = financialSaveRevision(draft);
  expect(text('settlement')).toContain(ledger);
  state.currentBill = { ...draft, items: [baselineItem({ price: 200000 })] };
  expect(text('settlement')).not.toContain(ledger);
  state.revision = financialSaveRevision(state.currentBill);
  expect(text('settlement')).toContain(ledger);
  state.currentBill = { ...draft, isSharedBill: true, user_id: 'other' };
  state.revision = undefined;
  expect(text('settlement')).toContain(ledger);
});
