// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { baselineBill } from '../../test/fixtures/financialBaseline';
import { SpreadsheetExportControl } from './SpreadsheetExportControl';

const mocks = vi.hoisted(() => ({ bill: null as unknown, owner: 'owner', prepare: vi.fn(), download: vi.fn(), desktop: vi.fn(), share: vi.fn() }));
vi.mock('../../store/useBillStore', () => ({ captureBillSession: () => 1, useBillStore: { getState: () => ({ currentBill: mocks.bill }) } }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: Object.assign((select: (state: unknown) => unknown) => select({ user: { id: mocks.owner } }), { getState: () => ({ user: { id: mocks.owner } }) }) }));
vi.mock('../../utils/exportCsv', () => ({ prepareBillSpreadsheet: mocks.prepare, downloadBillSpreadsheet: mocks.download, exportBillToCsv: mocks.desktop }));
const bill = baselineBill();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const file = new File(['PK'], 'bill.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
beforeEach(() => {
  vi.clearAllMocks(); mocks.bill = bill; mocks.owner = 'owner';
  mocks.prepare.mockResolvedValue(file); mocks.share.mockResolvedValue(undefined);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone');
  Object.defineProperty(navigator, 'share', { configurable: true, value: mocks.share });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const mount = () => act(() => root.render(<SpreadsheetExportControl bill={bill} locale="en">Excel</SpreadsheetExportControl>));
const click = async (label: string) => {
  const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!;
  await act(async () => { button.click(); });
};
it('prepares an XLSX File without opening a Blob URL; shares only from second click', async () => {
  mount(); await click('Excel');
  expect(mocks.desktop).not.toHaveBeenCalled(); expect(mocks.download).not.toHaveBeenCalled(); expect(mocks.share).not.toHaveBeenCalled();
  await click('Save / share Excel');
  expect(mocks.share).toHaveBeenCalledExactlyOnceWith({ files: [file] });
});
it('does not share a prepared file after the account changes', async () => {
  mount(); await click('Excel'); mocks.owner = 'other';
  await click('Save / share Excel'); expect(mocks.share).not.toHaveBeenCalled();
});
it('shows fallback when the embedded browser cannot share a file', async () => {
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
  mount(); await click('Excel');
  expect(host.textContent).toContain('Safari'); expect(mocks.download).not.toHaveBeenCalled();
});
it('preserves direct desktop download', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Desktop'); mount(); await click('Excel');
  expect(mocks.desktop).toHaveBeenCalledOnce(); expect(mocks.prepare).not.toHaveBeenCalled();
});
