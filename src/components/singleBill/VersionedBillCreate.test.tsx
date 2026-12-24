// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { VersionedBillCreate } from './VersionedBillCreate';
import type { BillSession } from '../../types/bill';

const mock = vi.hoisted(() => ({ current: null as BillSession | null, create: vi.fn() }));
vi.mock('../../store/useBillStore', () => ({ useBillStore: { getState: () => ({ currentBill: mock.current, createVersionedBill: mock.create }) } }));
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: { getState: () => ({ profile: null }) } }));

vi.mock('../../lib/supabase', () => ({ supabase: null }));

vi.mock('../../lib/accountIdentity', () => ({
  captureIdentitySession: vi.fn(),
  getAccountIdentities: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../lib/socialCache', () => ({
  getCachedFriendProfiles: vi.fn().mockResolvedValue([]),
  getCachedFriendships: vi.fn().mockResolvedValue([]),
}));

it('does not convert the current V1 bill or submit until a complete new draft is explicitly saved', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const owner = '10000000-0000-4000-8000-000000000001';
  const bill = { id: 'legacy', mode: 'SINGLE', currency: 'RUB', title: 'Old' } as BillSession;
  mock.current = bill;
  mock.create.mockResolvedValue(null);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<VersionedBillCreate bill={bill} owner={owner} locale="en" />));
    expect(mock.create).not.toHaveBeenCalled();
    await act(async () => host.querySelector('button')!.click());
    const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit.disabled).toBe(true);
    const change = async (label: string, value: string) => {
      const field = [...host.querySelectorAll('label')].find(el => el.textContent === label)!.querySelector('input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await change('Bill title', 'New dinner');
    await change('Item name', 'Meal');
    await change('Unit price', '1.25');
    expect(submit.disabled).toBe(false);
    expect(mock.create).not.toHaveBeenCalled();
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(mock.create).toHaveBeenCalledTimes(1);
    expect(mock.create.mock.calls[0][0]).toBe(bill);
    expect(mock.create.mock.calls[0][1].expenses[0].items[0].price).toBe('1.25');
    expect(bill.title).toBe('Old');
    expect(bill.calculationVersion).toBeUndefined();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
