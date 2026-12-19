// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  owner: 'payer', read: vi.fn(), permissions: vi.fn(), set: vi.fn(),
}));
vi.mock('../../lib/paymentPrivacy', () => ({
  readPaymentDetails: mock.read, readPaymentPermissions: mock.permissions,
  setPaymentPermission: mock.set,
}));
vi.mock('../../lib/accountIdentity', () => ({
  captureIdentitySession: () => {
    const owner = mock.owner;
    return { owner, epoch: 0, current: () => owner === mock.owner };
  },
}));
import { SecurePaymentDetails } from './SecurePaymentDetails';

let host: HTMLDivElement;
let root: Root;
function render(viewer: string) {
  mock.owner = viewer;
  act(() => root.render(<SecurePaymentDetails
    billId="bill-a" transferKey="transfer-a" payerName="Payer"
    receiverUserId="recipient" payerUserId="payer" viewerUserId={viewer}
    amount={100} currency="VND" billTitle="Test" locale="en"
  />));
}
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label);
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => { button.click(); });
}

describe('payment details consent UI', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mock.read.mockReset().mockResolvedValue(null);
    mock.permissions.mockReset().mockResolvedValue([]);
    mock.set.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('confirm', vi.fn(() => true));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(() => {
  if (root) {
    act(() => root.unmount());
  }

  host?.remove();

  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

  it('does not request or show payment details for an unrelated viewer', () => {
    render('outsider');
    expect(host.querySelector('button')).toBeNull();
    expect(mock.read).not.toHaveBeenCalled();
  });

  it('does not load payer details until explicitly requested, and handles a denied result', async () => {
    render('payer');
    expect(mock.read).not.toHaveBeenCalled();
    await click('View payment details');
    expect(mock.read).toHaveBeenCalledWith('bill-a', 'transfer-a');
    expect(host.textContent).toContain('Payment details unavailable or not shared');
    expect(mock.set).not.toHaveBeenCalled();
  });

  it.each([
    ['payer', 'Recipient has no payment details', 'You have not set up payment details'],
    ['recipient', 'You have not set up payment details', 'Recipient has no payment details'],
  ])('uses the correct viewer wording for empty details (%s)', async (viewer, expected, other) => {
    mock.read.mockResolvedValue({});
    render(viewer);
    await click('View payment details');
    expect(host.textContent).toContain(expected);
    expect(host.textContent).not.toContain(other);
    expect(host.textContent).not.toContain('Payment details unavailable or not shared');
  });

  it('lets the recipient grant and revoke only the displayed payer permission', async () => {
    render('recipient');
    await click('View payment details');
    mock.permissions.mockResolvedValue(['payer']);
    await click('Allow sharing');
    expect(mock.set).not.toHaveBeenCalled();
    await click('Allow');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(mock.set).toHaveBeenLastCalledWith('bill-a', 'payer', true);
    mock.permissions.mockResolvedValue([]);
    await click('Revoke access');
    expect(mock.set).toHaveBeenLastCalledWith('bill-a', 'payer', false);
    expect(mock.read).toHaveBeenCalledTimes(1);
    expect(mock.permissions).toHaveBeenCalledTimes(1);
  });

  it('discards a delayed payment response after the window loses focus', async () => {
    let resolve!: (value: Record<string, string>) => void;
    mock.read.mockReturnValue(new Promise(done => { resolve = done; }));
    render('payer');
    await click('View payment details');
    act(() => window.dispatchEvent(new Event('blur')));
    await act(async () => { resolve({ bank_name: 'test-bank', account_number: 'hidden-secret' }); });
    expect(host.textContent).not.toContain('hidden-secret');
  });
});
