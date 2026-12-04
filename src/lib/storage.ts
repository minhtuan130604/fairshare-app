import { supabase } from './supabase';
import { PAYMENT_QR_BUCKET, PAYMENT_QR_MIME, privatePaymentQrReference } from './paymentQrReference';
import { useAuthStore } from '../store/useAuthStore';

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

/** Avatar/group images remain public; SBP QR uses private Storage. */
export async function uploadProfileImage(file: File, path: string): Promise<string | null> {
  if (!supabase) throw new Error('Supabase chưa được cấu hình.');
  if (!file.type.startsWith('image/')) throw new Error('Vui lòng chọn một tệp ảnh hợp lệ.');
  if (file.size > MAX_IMAGE_SIZE) throw new Error('Kích thước ảnh quá lớn. Vui lòng chọn ảnh dưới 2MB.');

  const { data: { user } } = await supabase.auth.getUser();
  const userId = user?.id;
  if (!userId) throw new Error('Vui lòng đăng nhập để tải ảnh lên.');

  if (path === 'russia_qr') {
    const client = supabase;
    if (!(PAYMENT_QR_MIME as readonly string[]).includes(file.type) || file.size === 0) throw new Error('Unsupported QR image');
    if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed');
    const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
    const objectPath = `${userId}/russia_qr_${crypto.randomUUID()}.${ext}`;
    const bucket = client.storage.from(PAYMENT_QR_BUCKET);
    const { error } = await bucket.upload(objectPath, file, { upsert: false, contentType: file.type, cacheControl: '0' });
    if (error) throw error;
    if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed');
    return privatePaymentQrReference(bucket.getPublicUrl(objectPath).data.publicUrl);
  }

  const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') ||
    file.type.split('/')[1]?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const safePath = path.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const filePath = `${userId}/${safePath}_${Date.now()}.${extension}`;

  const { error } = await supabase.storage.from('avatars').upload(filePath, file, {
    upsert: true,
    contentType: file.type,
  });
  if (error) throw error;

  const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
  return data.publicUrl || null;
}
