import { supabase } from './supabase';
import { PAYMENT_QR_BUCKET, PAYMENT_QR_MIME, privatePaymentQrReference } from './paymentQrReference';
import { captureIdentitySession } from './accountIdentity';
import { useAuthStore } from '../store/useAuthStore';

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

/** Avatar/group images remain public; SBP QR uses private Storage. */
export async function uploadProfileImage(file: File, path: string): Promise<string | null> {
  if (!supabase) throw new Error('Supabase chưa được cấu hình.');
  if (!(PAYMENT_QR_MIME as readonly string[]).includes(file.type) || file.size === 0) {
    throw new Error('Vui lòng chọn ảnh JPEG, PNG hoặc WebP hợp lệ.');
  }
  if (file.size > MAX_IMAGE_SIZE) throw new Error('Kích thước ảnh quá lớn. Vui lòng chọn ảnh dưới 2MB.');

  // Capture before the first await: getUser() may resolve after an account switch.
  const session = captureIdentitySession();
  const userId = session.owner;
  if (!userId) throw new Error('Vui lòng đăng nhập để tải ảnh lên.');
  const assertCurrent = () => {
    if (!session.current() || useAuthStore.getState().isTransitioning) throw new Error('Account changed');
  };
  assertCurrent();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  assertCurrent();
  if (authError || user?.id !== userId) throw new Error('Account changed');

  const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';

  if (path === 'russia_qr') {
    const client = supabase;
    const objectPath = `${userId}/russia_qr_${crypto.randomUUID()}.${extension}`;
    const bucket = client.storage.from(PAYMENT_QR_BUCKET);
    const { error } = await bucket.upload(objectPath, file, { upsert: false, contentType: file.type, cacheControl: '0' });
    if (error) throw error;
    assertCurrent();
    return privatePaymentQrReference(bucket.getPublicUrl(objectPath).data.publicUrl);
  }

  // Only the two public image purposes used by the app are supported.
  const safePath = path.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  if (safePath !== 'avatar' && !/^group_[a-z0-9_-]+$/.test(safePath)) {
    throw new Error('Unsupported image purpose');
  }
  const filePath = `${userId}/${safePath}_${crypto.randomUUID()}.${extension}`;

  const { error } = await supabase.storage.from('avatars').upload(filePath, file, {
    upsert: false,
    contentType: file.type,
  });
  if (error) throw error;
  assertCurrent();

  const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
  return data.publicUrl || null;
}
