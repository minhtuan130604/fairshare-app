// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillShareAccess } from './BillShareAccess';
import { useBillStore } from '../../store/useBillStore';
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('../../store/saveQueue', () => ({ bounded: <T,>(request: PromiseLike<T>) => Promise.resolve(request) }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: { getState: () => ({ user: { id: 'owner' } }) } }));
vi.mock('../../store/useBillStore', async () => {
  const { create } = await import('zustand');
  return { useBillStore: create(() => ({ shareAccessRevision: 0, currentBill: { id: 'bill' } })),
    captureBillSession: () => 1, isBillSessionCurrent: () => true };
});
const row = { id: 'share-1', receiver_id: 'recipient-1', display_name: 'Alice', avatar_url: 'https://example.test/avatar.png' };
let root: Root; let host: HTMLDivElement;
const button = (text: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.includes(text))!;
const click = async (target: HTMLButtonElement) => { await act(async () => { target.click(); }); };
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  useBillStore.setState({ shareAccessRevision: 0 });
  mocks.rpc.mockReset().mockResolvedValue({ data: [row], error: null });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => root.render(<BillShareAccess billId="bill" ownerId="owner" />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
describe('P4 share access cache', () => {
  it('loads one scoped list, displays avatar and reuses rows on collapse/reopen', async () => {
    expect(mocks.rpc).not.toHaveBeenCalled();
    await click(button('Manage access'));
    expect(mocks.rpc).toHaveBeenCalledWith('fairshare_list_bill_share_access', { p_bill_id: 'bill', p_after: null });
    expect(host.querySelector('img')?.getAttribute('src')).toBe(row.avatar_url);
    await click(button('Manage access')); await click(button('Manage access'));
    expect(host.textContent).toContain('Alice'); expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it('refreshes after a successful share mutation and removes a revoked row without another list read', async () => {
    await click(button('Manage access'));
    mocks.rpc.mockResolvedValueOnce({ data: [row, { id: 'share-2', receiver_id: 'recipient-2', display_name: 'Bob' }], error: null });
    await act(async () => useBillStore.setState({ shareAccessRevision: 1 }));
    expect(host.textContent).toContain('Bob');
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    await click(button('Revoke'));
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const confirmation = [...host.querySelectorAll('button')].find(item => item.textContent === 'Revoke' && item.className.includes('font-semibold'))!;
    await click(confirmation);
    expect(host.textContent).not.toContain('Alice'); expect(host.textContent).toContain('Bob');
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
    expect(mocks.rpc).toHaveBeenLastCalledWith('fairshare_remove_bill_share', { p_share_id: 'share-1' });
  });
});
