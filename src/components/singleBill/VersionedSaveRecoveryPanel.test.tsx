// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialRecoveryEntry } from '../../lib/financialSaveRecovery';
import { createFinancialSaveRequest } from '../../lib/financialSaveClient';
import { VersionedSaveRecoveryPanel } from './VersionedSaveRecoveryPanel';

const mock = vi.hoisted(() => ({
  session: 0, owner: '', bill: null as { id: string; user_id: string; isSharedBill?: boolean } | null,
  read: vi.fn(), retry: vi.fn(), reconcile: vi.fn(), verify: vi.fn(),
}));
vi.mock('../../store/useBillStore', () => ({
  captureBillSession: () => mock.session,
  isBillSessionCurrent: (session: number, owner: string) => mock.session === session && mock.owner === owner,
  useBillStore: { getState: () => ({ currentBill: mock.bill, readVersionedSaveRecovery: mock.read,
    retryVersionedBillSave: mock.retry, reconcileVersionedSave: mock.reconcile, verifyVersionedBill: mock.verify }) },
}));
const owner = '10000000-0000-4000-8000-000000000001';
const requestId = '10000000-0000-4000-8000-000000000003';
const request = createFinancialSaveRequest(owner, { id: 'bill', user_id: owner, title: 'Test',
  calculationVersion: 'fairshare-financial-v2.0.0', currency: 'RUB', mode: 'SINGLE',
  splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', paidByMemberId: 'a', taxPercent: '0', tipPercent: '0',
  members: [{ id: 'a', name: 'A', userId: owner }],
  items: [{ id: 'i', name: 'Item', price: '1.25', quantity: '1', assignedMemberIds: ['a'] }] }, null, requestId);
let entry: FinancialRecoveryEntry | null;
let root: Root;
let host: HTMLDivElement;
const status = () => host.querySelector('[data-financial-recovery]')?.getAttribute('data-financial-recovery');
const click = () => act(async () => { host.querySelector('button')!.click(); });
async function mount() {
  await act(async () => root.render(<VersionedSaveRecoveryPanel ownerId={owner} billId="bill" locale="en" />));
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mock.session = 0; mock.owner = owner; mock.bill = { id: 'bill', user_id: owner };
  mock.read.mockReset(); mock.retry.mockReset(); mock.reconcile.mockReset(); mock.verify.mockReset();
  entry = null; mock.read.mockImplementation(() => entry);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('owner-only save recovery panel', () => {
  it('does not replay on mount or focus; retries exactly the displayed request on click', async () => {
    entry = { status: 'pending', request };
    mock.retry.mockImplementation(async () => { entry = { status: 'saved', request }; return { status: 'saved' }; });
    await mount();
    expect(status()).toBe('pending');
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(mock.retry).not.toHaveBeenCalled();
    await click();
    expect(mock.retry).toHaveBeenCalledExactlyOnceWith('bill', requestId);
    expect(mock.reconcile).not.toHaveBeenCalled();
    expect(status()).toBe('saved');
    expect(host.querySelector('button')?.textContent).toBe('Verify against cloud');
  });
  it('reconciles an acknowledged request only after an explicit verification', async () => {
    entry = { status: 'saved', request };
    mock.reconcile.mockImplementation(async () => { entry = null; return true; });
    await mount(); await click();
    expect(mock.reconcile).toHaveBeenCalledExactlyOnceWith('bill', requestId);
    expect(mock.retry).not.toHaveBeenCalled();
    expect(status()).toBe('none');
    expect(host.textContent).toContain('matched at this check');
  });
  it('retains a saved request if the fresh cloud check does not match', async () => {
    entry = { status: 'saved', request }; mock.reconcile.mockResolvedValue(false);
    await mount(); await click();
    expect(status()).toBe('saved');
    expect(host.textContent).toContain('could not be verified');
  });
  it.each(['conflict', 'rejected'] as const)('does not expose destructive or retry actions for %s', async state => {
    entry = { status: state, request }; await mount();
    expect(status()).toBe(state); expect(host.querySelector('button')).toBeNull();
  });
  it('fails closed on unreadable recovery', async () => {
    mock.read.mockImplementation(() => { throw new Error('corrupt'); }); await mount();
    expect(status()).toBe('unreadable'); expect(host.querySelector('button')).toBeNull();
    expect(mock.retry).not.toHaveBeenCalled();
  });
  it('uses a read-only verification when no request exists', async () => {
    mock.verify.mockResolvedValue(true); await mount(); await click();
    expect(mock.verify).toHaveBeenCalledExactlyOnceWith('bill');
    expect(mock.reconcile).not.toHaveBeenCalled(); expect(mock.retry).not.toHaveBeenCalled();
  });
  it('does not act after the account or active bill changes', async () => {
    entry = { status: 'pending', request }; await mount();
    mock.session++; mock.owner = 'other'; await click();
    expect(mock.retry).not.toHaveBeenCalled();
  });
  it('ignores a late response from a departed session', async () => {
    entry = { status: 'pending', request };
    let finish!: (value: unknown) => void;
    mock.retry.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await mount(); await click();
    mock.session++; mock.owner = 'other';
    await act(async () => { entry = { status: 'saved', request }; finish({ status: 'saved' }); });
    expect(host.textContent).not.toContain('Retry attempt finished');
  });
});
