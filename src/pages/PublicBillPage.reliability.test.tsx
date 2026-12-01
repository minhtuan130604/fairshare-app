// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cloud = vi.hoisted(() => ({ bill: vi.fn(), profile: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (table: string) => {
  const query: any = {};
  for (const method of ['select', 'eq', 'in']) query[method] = vi.fn(() => query);
  query.maybeSingle = vi.fn(() => cloud.bill());
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => (table === 'bills' ? cloud.bill() : cloud.profile()).then(resolve, reject);
  return query;
} } }));
vi.mock('../store/saveQueue', () => ({ bounded: (request: PromiseLike<unknown>, timeoutMs = 5) => Promise.race([
  Promise.resolve(request), new Promise((_, reject) => setTimeout(() => reject(new Error('bounded timeout')), timeoutMs)),
]) }));
vi.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key === 'public_bill_error' ? 'Unable to load bill' : key }));
vi.mock('../utils/calculations', () => ({ calculateBillTotals: () => ({ total: 0 }), calculateMemberBreakdowns: () => [], calculateSettlements: () => [] }));
import { PublicBillPage } from './PublicBillPage';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

const renderPage = async () => act(async () => root.render(<PublicBillPage billId="bill-1" />));

describe('P3.0B.1-B public bill read reliability', () => {
  it('shows a bounded error when bill read hangs without cached data', async () => {
    cloud.bill.mockReturnValue(new Promise(() => undefined));
    await renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(6); });
    expect(host.textContent).toContain('Unable to load bill');
  });

  it('falls back to cached bill when bill read hangs', async () => {
    localStorage.setItem('fairshare_public_bill_cache_bill-1', JSON.stringify({ bill: { id: 'bill-1', title: 'Cached bill', currency: 'VND', members: [], items: [] }, profile: null }));
    cloud.bill.mockReturnValue(new Promise(() => undefined));
    await renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(6); });
    expect(host.textContent).toContain('Cached bill');
  });

  it('completes with bounded error when public profile read hangs', async () => {
    cloud.bill.mockResolvedValue({ data: { id: 'bill-1', title: 'Bill', currency: 'VND', members: [{ id: '11111111-1111-4111-8111-111111111111' }], items: [] }, error: null });
    cloud.profile.mockReturnValue(new Promise(() => undefined));
    await renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(6); });
    expect(host.textContent).toContain('Unable to load bill');
  });
});
