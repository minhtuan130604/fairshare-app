// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillSession } from '../../types/bill';
import { FINANCIAL_RECOVERY_CHANGE_EVENT } from '../../lib/financialSaveRecovery';
import { freshEditorDraft, writeEditorDraft } from '../../lib/financialEditorDraft';
import { VersionedBillEditor } from './VersionedBillEditor';

const mock = vi.hoisted(() => ({
  session: 0, owner: '', bill: null as BillSession | null, read: vi.fn(), edit: vi.fn(),
}));
vi.mock('../../store/useBillStore', () => ({
  captureBillSession: () => mock.session,
  isBillSessionCurrent: (session: number, owner: string) => mock.session === session && mock.owner === owner,
  useBillStore: { getState: () => ({ currentBill: mock.bill, readVersionedSaveRecovery: mock.read, editVersionedBill: mock.edit }) },
}));
const owner = '10000000-0000-4000-8000-000000000001';
const fixture = () => ({ id: 'bill', user_id: owner, title: 'Test', date: '2026-12-05', calculationVersion: 'fairshare-financial-v2.0.0', currency: 'RUB', mode: 'SINGLE', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', paidByMemberId: 'a', taxPercent: '0', tipPercent: '0', members: [{ id: 'a', name: 'A', userId: owner }], items: [{ id: 'i', name: 'Food', price: '1.25', quantity: '1', assignedMemberIds: ['a'] }] } as unknown as BillSession);
let host: HTMLDivElement;
let root: Root;
const mount = async () => { await act(async () => root.render(<VersionedBillEditor bill={mock.bill!} ownerId={owner} locale="en" />)); };
const submit = () => act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
const saveButton = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  mock.session = 0; mock.owner = owner; mock.bill = fixture();
  mock.read.mockReset(); mock.read.mockReturnValue(null); mock.edit.mockReset(); mock.edit.mockResolvedValue(null);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('versioned explicit edit controls', () => {
  it('restores an unsent draft without sending a cloud request on mount', async () => {
    const draft = freshEditorDraft(mock.bill!);
    writeEditorDraft(sessionStorage, owner, mock.bill!, { ...draft, title: 'Recovered' });
    await mount();
    expect(host.querySelector('input')?.value).toBe('Recovered');
    expect(mock.edit).not.toHaveBeenCalled();
  });
  it('blocks restored stale drafts before invoking the store', async () => {
    const draft = freshEditorDraft(mock.bill!);
    writeEditorDraft(sessionStorage, owner, mock.bill!, { ...draft, title: 'Recovered' });
    mock.bill = { ...mock.bill!, title: 'Remote' };
    await mount(); await submit();
    expect(host.querySelector('input')?.value).toBe('Recovered');
    expect(saveButton().disabled).toBe(true);
    expect(mock.edit).not.toHaveBeenCalled();
  });
  it('uses decimal text fields and never writes on mount or focus', async () => {
    await mount();
    expect(Array.from(host.querySelectorAll('input')).map(input => input.value)).toEqual(['Test','1.25','1']);
    expect(saveButton().disabled).toBe(false);
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(mock.edit).not.toHaveBeenCalled();
  });
  it('submits the exact displayed bill and string amounts on explicit save', async () => {
    await mount(); await submit();
    expect(mock.edit).toHaveBeenCalledExactlyOnceWith(mock.bill, { title: 'Test', lines: [{ expenseId: null, itemId: 'i', price: '1.25', quantity: '1', label: 'Food', expenseLabel: '' }] });
    expect(host.textContent).toContain('No new changes');
  });
  it('blocks outstanding or unreadable recovery and refreshes in the same tab', async () => {
    await mount();
    mock.read.mockReturnValue({ status: 'pending' });
    await act(async () => window.dispatchEvent(new Event(FINANCIAL_RECOVERY_CHANGE_EVENT)));
    expect(saveButton().disabled).toBe(true); await submit(); expect(mock.edit).not.toHaveBeenCalled();
    mock.read.mockImplementation(() => { throw new Error('unreadable'); });
    await act(async () => window.dispatchEvent(new Event(FINANCIAL_RECOVERY_CHANGE_EVENT)));
    expect(saveButton().disabled).toBe(true);
    mock.read.mockReturnValue(null);
    await act(async () => window.dispatchEvent(new Event(FINANCIAL_RECOVERY_CHANGE_EVENT)));
    expect(saveButton().disabled).toBe(false);
  });
  it('rejects stale snapshot and account submissions before invoking the store', async () => {
    await mount(); mock.bill = { ...mock.bill!, title: 'Remote' }; await submit();
    expect(mock.edit).not.toHaveBeenCalled();
    await mount(); mock.session++; mock.owner = 'other'; await submit();
    expect(mock.edit).not.toHaveBeenCalled();
  });
  it('ignores a late result from a departed session', async () => {
    let finish!: (value: unknown) => void;
    mock.edit.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await mount(); await submit(); expect(saveButton().disabled).toBe(true);
    mock.session++; mock.owner = 'other';
    await act(async () => finish({ status: 'saved' }));
    expect(host.textContent).not.toContain('Server acknowledged the save');
  });
});
