// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  owner: '11111111-1111-4111-8111-111111111111' as string | undefined,
  generation: 0,
  transitioning: false,
  getUser: vi.fn(),
  from: vi.fn(),
  upload: vi.fn(),
  publicUrl: vi.fn(),
}));
vi.mock('./supabase', () => ({ supabase: {
  auth: { getUser: boundary.getUser },
  storage: { from: boundary.from },
} }));
vi.mock('../store/useAuthStore', () => ({ useAuthStore: {
  getState: () => ({ user: boundary.owner ? { id: boundary.owner } : null, isTransitioning: boundary.transitioning }),
} }));
// Exercise the service with a generation-aware session boundary. The canonical
// accountIdentity module has its own regression suite.
vi.mock('./accountIdentity', () => ({ captureIdentitySession: () => {
  const owner = boundary.owner;
  const generation = boundary.generation;
  return { owner, current: () => owner === boundary.owner && generation === boundary.generation };
} }));
import { uploadProfileImage } from './storage';
import { isPrivatePaymentQrReference } from './paymentQrReference';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const id = '33333333-3333-4333-8333-333333333333';
const image = (type = 'image/png', size = 8, name = 'photo.exe') => new File([new Uint8Array(size)], name, { type });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};
const switchOwner = (next: string | undefined) => { boundary.owner = next; boundary.generation += 1; };
const urlFor = (bucket: string, path: string) => `https://example.supabase.co/storage/v1/object/public/${bucket}/${path}`;

beforeEach(() => {
  vi.resetAllMocks();
  boundary.owner = owner;
  boundary.generation = 0;
  boundary.transitioning = false;
  boundary.getUser.mockResolvedValue({ data: { user: { id: owner } }, error: null });
  boundary.upload.mockResolvedValue({ error: null });
  boundary.from.mockImplementation((bucket: string) => ({
    upload: boundary.upload,
    getPublicUrl: (path: string) => { boundary.publicUrl(bucket, path); return { data: { publicUrl: urlFor(bucket, path) } }; },
  }));
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(id);
});
afterEach(() => vi.restoreAllMocks());

describe('P5.3 upload validation and identity guards', () => {
  it.each(['image/svg+xml', 'image/gif', 'text/html', ''] as const)('rejects unsupported MIME %s before any request', async type => {
    await expect(uploadProfileImage(image(type), 'avatar')).rejects.toThrow();
    expect(boundary.getUser).not.toHaveBeenCalled();
    expect(boundary.upload).not.toHaveBeenCalled();
  });
  it.each([0, 2 * 1024 * 1024 + 1])('rejects invalid byte count %s before any request', async size => {
    await expect(uploadProfileImage(image('image/png', size), 'avatar')).rejects.toThrow();
    expect(boundary.getUser).not.toHaveBeenCalled();
  });
  it.each([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']])('uploads %s using the MIME extension and no overwrite', async (mime, extension) => {
    const file = image(mime, 2 * 1024 * 1024);
    const path = `${owner}/avatar_${id}.${extension}`;
    await expect(uploadProfileImage(file, 'avatar')).resolves.toBe(urlFor('avatars', path));
    expect(boundary.upload).toHaveBeenCalledWith(path, file, { upsert: false, contentType: mime });
  });
  it('generates distinct object names for two uploads of the same file', async () => {
    vi.mocked(crypto.randomUUID).mockReturnValueOnce(id).mockReturnValueOnce('44444444-4444-4444-8444-444444444444');
    const file = image();
    const first = await uploadProfileImage(file, 'avatar');
    const second = await uploadProfileImage(file, 'avatar');
    expect(first).not.toBe(second);
    expect(boundary.upload).toHaveBeenCalledTimes(2);
  });
  it('keeps group images in the owner namespace', async () => {
    const file = image();
    const path = `${owner}/group_test-123_${id}.png`;
    await expect(uploadProfileImage(file, 'group_TEST-123')).resolves.toBe(urlFor('avatars', path));
    expect(boundary.from).toHaveBeenCalledWith('avatars');
  });
  it('rejects an unsupported public image purpose', async () => {
    await expect(uploadProfileImage(image(), 'custom_qr')).rejects.toThrow('Unsupported image purpose');
    expect(boundary.upload).not.toHaveBeenCalled();
  });
  it('retains the private QR reference and no-cache upload options', async () => {
    const file = image();
    const path = `${owner}/russia_qr_${id}.png`;
    const result = await uploadProfileImage(file, 'russia_qr');
    expect(boundary.from).toHaveBeenCalledTimes(1);
    expect(boundary.from).toHaveBeenCalledWith('payment-qr');
    expect(boundary.upload).toHaveBeenCalledWith(path, file, { upsert: false, contentType: 'image/png', cacheControl: '0' });
    expect(isPrivatePaymentQrReference(result ?? '')).toBe(true);
    expect(result).toBe(urlFor('payment-qr', path).replace('/object/public/', '/object/authenticated/'));
  });
  it('rejects when signed out before authentication starts', async () => {
    switchOwner(undefined);
    await expect(uploadProfileImage(image(), 'avatar')).rejects.toThrow();
    expect(boundary.getUser).not.toHaveBeenCalled();
  });
  it('does not upload after an authentication error', async () => {
    boundary.getUser.mockResolvedValue({ data: { user: null }, error: new Error('Auth unavailable') });
    await expect(uploadProfileImage(image(), 'avatar')).rejects.toThrow('Account changed');
    expect(boundary.upload).not.toHaveBeenCalled();
  });
  it('rejects when authentication returns a different account', async () => {
    boundary.getUser.mockResolvedValue({ data: { user: { id: other } }, error: null });
    await expect(uploadProfileImage(image(), 'avatar')).rejects.toThrow('Account changed');
    expect(boundary.upload).not.toHaveBeenCalled();
  });
  it('rejects if the account switches while getUser is pending, including A-B-A', async () => {
    const pending = deferred<{ data: { user: { id: string } }; error: null }>();
    boundary.getUser.mockReturnValue(pending.promise);
    const result = uploadProfileImage(image(), 'avatar');
    const rejected = expect(result).rejects.toThrow('Account changed');
    switchOwner(other); switchOwner(owner);
    pending.resolve({ data: { user: { id: owner } }, error: null });
    await rejected;
    expect(boundary.upload).not.toHaveBeenCalled();
  });
  it.each(['avatar', 'group_test', 'russia_qr'])('does not publish a completed %s upload after logout', async purpose => {
    const pending = deferred<{ error: null }>();
    const started = deferred<void>();
    boundary.upload.mockImplementation(() => { started.resolve(); return pending.promise; });
    const result = uploadProfileImage(image(), purpose);
    const rejected = expect(result).rejects.toThrow('Account changed');
    await started.promise;
    switchOwner(undefined);
    pending.resolve({ error: null });
    await rejected;
    expect(boundary.publicUrl).not.toHaveBeenCalled();
  });
  it('does not start while an account transition is in progress', async () => {
    boundary.transitioning = true;
    await expect(uploadProfileImage(image(), 'avatar')).rejects.toThrow('Account changed');
    expect(boundary.getUser).not.toHaveBeenCalled();
  });
  it('propagates storage errors without returning an image reference', async () => {
    const error = new Error('Storage unavailable');
    boundary.upload.mockResolvedValue({ error });
    await expect(uploadProfileImage(image(), 'avatar')).rejects.toBe(error);
    expect(boundary.publicUrl).not.toHaveBeenCalled();
  });
});
