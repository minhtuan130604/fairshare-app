// @vitest-environment happy-dom
import { act } from 'react';
import { reactRootFixture } from '../../test/fixtures/reactRoot';
import { beforeEach, expect, it, vi } from 'vitest';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const payer = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const mock = vi.hoisted(() => ({ viewer: '', invoke: vi.fn(), download: vi.fn() }));
vi.mock('../../store/useAuthStore', () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: mock.viewer } }),
}));
vi.mock('../../lib/accountIdentity', () => ({
  captureIdentitySession: () => {
    const owner = mock.viewer;
    return { owner, epoch: 0, current: () => owner === mock.viewer };
  },
}));
vi.mock('../../store/saveQueue', () => ({ bounded: (promise: Promise<unknown>) => promise }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    storage: { from: () => ({
      getPublicUrl: (path: string) => ({ data: { publicUrl: 'https://example.supabase.co/storage/v1/object/public/payment-qr/' + path } }),
      download: mock.download,
    }) },
    functions: { invoke: mock.invoke },
  },
}));
import { PrivatePaymentQrImage } from './PrivatePaymentQrImage';

const reference = 'https://example.supabase.co/storage/v1/object/authenticated/payment-qr/' + owner + '/russia_qr_11111111-1111-4111-8111-111111111111.png';
const image = () => ({ data: new Blob(['synthetic'], { type: 'application/octet-stream' }), error: null });
const fixture = reactRootFixture();

function render(viewer: string, active = true) {
  mock.viewer = viewer;
  act(() => fixture.root.render(<PrivatePaymentQrImage reference={reference} ownerId={owner} billId="bill" transferKey="transfer" active={active} loadingLabel="Loading QR" errorLabel="QR failed" />));
}

beforeEach(() => {
  mock.invoke.mockReset().mockResolvedValue(image());
  mock.download.mockReset();
  let next = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:qr-' + ++next);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

it('does not reuse a revoked QR when returning to the same authorization scope', async () => {
  await act(async () => { render(payer); });
  expect(fixture.host.querySelector('img')?.src).toBe('blob:qr-1');
  expect(mock.invoke).toHaveBeenCalledWith('payment-qr', expect.objectContaining({ body: { billId: 'bill', transferKey: 'transfer', reference } }));
  mock.invoke.mockResolvedValue({ data: null, error: 'denied' });
  await act(async () => { render(other); });
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:qr-1');
  await act(async () => { render(payer); });
  expect(fixture.host.querySelector('img')).toBeNull();
  expect(mock.download).not.toHaveBeenCalled();
});

it('discards late QR responses after closing the authorization scope', async () => {
  let resolve!: (result: ReturnType<typeof image>) => void;
  mock.invoke.mockReturnValue(new Promise(done => { resolve = done; }));
  render(payer);
  await act(async () => {});
  const signal = mock.invoke.mock.calls[0][1].signal as AbortSignal;
  render(payer, false);
  expect(signal.aborted).toBe(true);
  await act(async () => { resolve(image()); });
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(fixture.host.querySelector('img')).toBeNull();
});

it('keeps a fixed loading placeholder until the private QR is ready', async () => {
  let resolve!: (result: ReturnType<typeof image>) => void;
  mock.invoke.mockReturnValue(new Promise(done => { resolve = done; }));
  render(payer);
  const placeholder = fixture.host.querySelector('[role="status"]');
  expect(placeholder?.parentElement?.className).toContain('h-48');
  expect(placeholder?.parentElement?.className).toContain('w-48');
  await act(async () => { resolve(image()); });
  expect(fixture.host.querySelector('img')?.src).toBe('blob:qr-1');
});

it('keeps the fixed QR area and reports a private QR failure', async () => {
  mock.invoke.mockResolvedValue({ data: null, error: 'denied' });
  render(payer);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(fixture.host.querySelector('[role="alert"]')).not.toBeNull();
  expect(fixture.host.querySelector('[role="alert"]')?.parentElement?.className).toContain('h-48');
});
