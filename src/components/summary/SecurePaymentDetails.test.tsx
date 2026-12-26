// @vitest-environment happy-dom
import { act, type ComponentProps } from 'react';
import type { UserProfile } from '../../store/useProfileStore';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  owner: 'payer', profile: null as UserProfile | null, read: vi.fn(), permissions: vi.fn(), set: vi.fn(), rpc: vi.fn(), download: vi.fn(),
}));
vi.mock('../../lib/paymentPrivacy', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/paymentPrivacy')>(),
  readPaymentDetails: mock.read, readPaymentPermissions: mock.permissions,
  setPaymentPermission: mock.set,
}));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: mock.rpc,
    storage: { from: () => ({
      download: mock.download,
      getPublicUrl: (path: string) => ({ data: { publicUrl: 'https://test.supabase.co/storage/v1/object/public/payment-qr/' + path } }),
    }) },
  },
}));
vi.mock('../../store/useAuthStore', () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: mock.owner } }),
}));
vi.mock('../../store/useProfileStore', () => ({
  useProfileStore: (select: (state: { profile: UserProfile | null }) => unknown) => select({ profile: mock.profile }),
}));
vi.mock('../../lib/accountIdentity', () => ({
  captureIdentitySession: () => {
    const owner = mock.owner;
    return { owner, epoch: 0, current: () => owner === mock.owner };
  },
}));
import { SecurePaymentDetails } from './SecurePaymentDetails';

const ownProfile: UserProfile = {
  id: 'recipient', display_name: 'Synthetic owner',
  bank_name: 'VCB', account_number: 'synthetic-vnd', account_holder: 'Synthetic holder',
  phone_number: 'synthetic-sbp', russia_bank: 'Synthetic bank', russia_account_holder: 'Synthetic RUB holder',
};
let host: HTMLDivElement;
let root: Root;
function render(viewer: string, props: Partial<ComponentProps<typeof SecurePaymentDetails>> = {}, authenticatedId = viewer) {
  mock.owner = authenticatedId;
  act(() => root.render(<SecurePaymentDetails
    billId="bill-a" transferKey="transfer-a" payerName="Payer"
    receiverUserId="recipient" payerUserId="payer" viewerUserId={viewer}
    amount={100} currency="VND" billTitle="Test" locale="en" {...props}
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
    mock.profile = null;
    mock.rpc.mockReset();
    mock.download.mockReset();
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

  it.each([['VND', 'synthetic-vnd'], ['RUB', 'synthetic-sbp']])(
    'shows own %s details before sharing and after grant/revoke', async (currency, field) => {
      mock.profile = ownProfile;
      render('recipient', { currency });
      await click('View payment details');
      expect(host.textContent).toContain(field);
      expect(host.textContent).toContain('Access not granted');
      expect(mock.read).not.toHaveBeenCalled();
      await click('Allow sharing');
      await click('Allow');
      expect(host.textContent).toContain(field);
      await click('Revoke access');
      expect(host.textContent).toContain(field);
      expect(mock.set).toHaveBeenLastCalledWith('bill-a', 'payer', false);
    });

  it('loads the owner private SBP QR using owner storage before sharing the bill', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const path = id + '/russia_qr_22222222-2222-4222-8222-222222222222.png';
    mock.profile = { ...ownProfile, id, russia_qr_url: 'https://test.supabase.co/storage/v1/object/authenticated/payment-qr/' + path };
    mock.download.mockResolvedValue({ data: new Blob(['test'], { type: 'image/png' }), error: null });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:own-payment');
    render(id, { receiverUserId: id, currency: 'RUB' });
    await click('View payment details');
    expect(mock.download).toHaveBeenCalledExactlyOnceWith(path);
    expect(host.querySelector('img')?.src).toBe('blob:own-payment');
    expect(mock.read).not.toHaveBeenCalled();
  });

  it('keeps own details while explaining a failed grant before bill sharing', async () => {
    mock.profile = ownProfile;
    mock.set.mockRejectedValue({ code: '42501', message: 'Payer has no bill access' });
    render('recipient');
    await click('View payment details');
    await click('Allow sharing');
    await click('Allow');
    expect(host.textContent).toContain('Share the bill with them first');
    expect(host.textContent).toContain('synthetic-vnd');
    expect(host.textContent).toContain('Access not granted');
  });

  it('never exposes a foreign profile or uses own details for a payer', async () => {
    mock.profile = { ...ownProfile, id: 'payer' };
    render('recipient');
    await click('View payment details');
    expect(host.textContent).not.toContain('synthetic-vnd');
    mock.profile = ownProfile;
    render('payer');
    await click('View payment details');
    expect(host.textContent).not.toContain('synthetic-vnd');
    expect(mock.read).toHaveBeenCalledWith('bill-a', 'transfer-a');
  });

  it('clears the panel across account and bill changes even when profile is retained', async () => {
    mock.profile = ownProfile;
    render('recipient');
    await click('View payment details');
    expect(host.textContent).toContain('synthetic-vnd');
    render('recipient', { billId: 'bill-b' });
    expect(host.textContent).not.toContain('synthetic-vnd');
    await click('View payment details');
    expect(host.textContent).toContain('synthetic-vnd');
    render('recipient', { billId: 'bill-b' }, 'other');
    expect(host.querySelector('button')).toBeNull();
    render('recipient', { billId: 'bill-b' });
    expect(host.textContent).not.toContain('synthetic-vnd');
  });

  it('keeps the existing RPC path for a versioned or permission-only transfer', async () => {
    mock.profile = ownProfile;
    render('recipient', { revisionToken: 'revision' });
    await click('View payment details');
    expect(mock.read).toHaveBeenCalledWith('bill-a', 'transfer-a', 'revision');
    expect(host.textContent).not.toContain('synthetic-vnd');
    render('recipient', { permissionOnly: true });
    await click('Manage sharing');
    expect(host.textContent).not.toContain('synthetic-vnd');
  });

  it('preserves only known access-denial reasons from the RPC', async () => {
    const { setPaymentPermission, isPayerBillAccessDenied } =
      await vi.importActual<typeof import('../../lib/paymentPrivacy')>('../../lib/paymentPrivacy');
    mock.owner = 'recipient';
    mock.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Payer has no bill access' } });
    await expect(setPaymentPermission('bill-a', 'payer', true)).rejects.toMatchObject({
      code: '42501', message: 'Payer has no bill access',
    });
    mock.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'No matching transfer' } });
    try {
      await setPaymentPermission('bill-a', 'payer', true);
      throw Error('Missing rejection');
    } catch (error) {
      expect(error).toMatchObject({ code: '42501', message: 'Payment request failed' });
      expect(isPayerBillAccessDenied(error)).toBe(false);
    }
  });

  it('explains that the bill must be shared after a payer access denial', async () => {
    mock.read.mockRejectedValue({ code: '42501', message: 'No access to this bill' });
    render('payer');
    await click('View payment details');
    expect(host.textContent).toContain('This bill has not been shared with you');
    expect(host.textContent).toContain('Ask the bill owner to share it');
  });
});
