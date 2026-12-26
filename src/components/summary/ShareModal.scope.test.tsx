// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { reactRootFixture } from '../../test/fixtures/reactRoot';
import { beforeEach, expect, it, vi } from 'vitest';
import { baselineBill } from '../../test/fixtures/financialBaseline';
import type { BillSession } from '../../types/bill';

const mock = vi.hoisted(() => ({ bill: null as BillSession | null, owner: 'owner', rpc: vi.fn(), toPng: vi.fn() }));
vi.mock('../../store/useBillStore', () => {
  const snapshot = () => ({
    currentBill: mock.bill, savedGroups: [],
    saveBillToCloud: async (bill: BillSession) => ({ status: 'saved', billId: bill.id, ownerId: mock.owner, revision: 'revision' }),
  });
  return { useBillStore: Object.assign(snapshot, { getState: snapshot }), captureBillSession: () => 1,
    isBillSessionCurrent: () => true, billSaveRevision: () => 'revision' };
});
vi.mock('../../store/useAuthStore', () => {
  const snapshot = () => ({ user: { id: mock.owner } });
  return { useAuthStore: Object.assign((select: (state: ReturnType<typeof snapshot>) => unknown) => select(snapshot()), { getState: snapshot }) };
});
vi.mock('../../store/useProfileStore', () => ({ useProfileStore: () => null }));
vi.mock('../../store/saveQueue', () => ({ bounded: (promise: Promise<unknown>) => promise }));
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mock.rpc } }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key }));
vi.mock('../ui/Modal', () => ({ Modal: ({ isOpen, children }: { isOpen: boolean; children: ReactNode }) => isOpen ? children : null }));
vi.mock('./ShareRecipientPicker', () => ({ ShareRecipientPicker: () => null }));
vi.mock('./BillShareAccess', () => ({ BillShareAccess: () => null }));
vi.mock('./SpreadsheetExportControl', () => ({ SpreadsheetExportControl: () => null }));
vi.mock('./PrivatePaymentQrImage', () => ({ PrivatePaymentQrImage: () => null }));
vi.mock('./TimelineAssignmentRepair', () => ({ TimelineAssignmentRepair: () => null }));
vi.mock('html-to-image', () => ({ toPng: mock.toPng }));
import { ShareModal } from './ShareModal';

const fixture = reactRootFixture();
function render(isOpen = true) { act(() => fixture.root.render(<ShareModal isOpen={isOpen} onClose={() => {}} />)); }
function button(text: string) {
  const match = [...fixture.host.querySelectorAll('button')].find(el => el.textContent?.includes(text));
  if (!match) throw Error('Missing button: ' + text);
  return match;
}

beforeEach(() => {
  mock.bill = baselineBill();
  mock.owner = 'owner';
  mock.rpc.mockReset().mockResolvedValue({ data: 'a'.repeat(64), error: null });
  mock.toPng.mockReset();
});

it('preserves the link across close/reopen but drops it on bill or account changes', async () => {
  const first = mock.bill;
  render();
  await act(async () => { button('Create share link').click(); });
  expect(fixture.host.textContent).toContain('Link created in this session');
  render(false);
  render();
  expect(fixture.host.textContent).toContain('Link created in this session');
  mock.bill = baselineBill({ id: 'another-bill' });
  render();
  mock.bill = first;
  render();
  expect(fixture.host.textContent).not.toContain('Link created in this session');
  await act(async () => { button('Create share link').click(); });
  mock.owner = 'another-owner';
  render();
  expect(fixture.host.textContent).not.toContain('Link created in this session');
});

it('does not let a previous bill PNG completion clear the current export state', async () => {
  let first!: (url: string) => void;
  let second!: (url: string) => void;
  mock.toPng.mockImplementationOnce(() => new Promise(resolve => { first = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { second = resolve; }));
  render();
  await act(async () => { button('Receipt image').click(); });
  expect(first).toBeTypeOf('function');
  mock.bill = baselineBill({ id: 'new-bill' });
  render();
  await act(async () => { button('Receipt image').click(); });
  expect(second).toBeTypeOf('function');
  await act(async () => { first('data:image/png;base64,AA=='); });
  expect(button('exporting').disabled).toBe(true);
  render(false);
  await act(async () => { second('data:image/png;base64,AA=='); });
  expect(fixture.host.querySelector('.fs-share-png-preview')).toBeNull();
});
