export const PAYMENT_QR_BUCKET = 'payment-qr';
export const PAYMENT_QR_MAX_BYTES = 2 * 1024 * 1024;
export const PAYMENT_QR_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
const pathPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/russia_qr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)$/;

export function paymentQrPath(reference: string, owner: string): string | null {
  try {
    const url = new URL(reference);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    const prefix = '/storage/v1/object/authenticated/payment-qr/';
    if (!url.pathname.startsWith(prefix)) return null;
    const path = url.pathname.slice(prefix.length);
    return pathPattern.test(path) && path.split('/')[0] === owner ? path : null;
  } catch { return null; }
}

export function privatePaymentQrReference(publicUrl: string): string {
  const url = new URL(publicUrl);
  if (url.protocol !== 'https:' || !url.pathname.startsWith('/storage/v1/object/public/payment-qr/') || url.search || url.hash) {
    throw new Error('Invalid payment QR storage reference');
  }
  url.pathname = url.pathname.replace('/object/public/payment-qr/', '/object/authenticated/payment-qr/');
  return url.href;
}

export function isPrivatePaymentQrReference(value: string): boolean {
  return value.includes('/storage/v1/object/authenticated/payment-qr/') || value.includes('/storage/v1/object/public/payment-qr/') || value.includes('/storage/v1/object/sign/payment-qr/');
}
