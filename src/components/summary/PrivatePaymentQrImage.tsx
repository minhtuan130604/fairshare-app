import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { bounded } from '../../store/saveQueue';
import { PAYMENT_QR_BUCKET, PAYMENT_QR_MAX_BYTES, PAYMENT_QR_MIME, paymentQrPath, privatePaymentQrReference } from '../../lib/paymentQrReference';

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  reference: string;
  ownerId: string | null | undefined;
  active?: boolean;
  billId?: string;
  transferKey?: string;
  revisionToken?: string;
}

export function PrivatePaymentQrImage({ reference, ownerId, active = true, billId, transferKey, revisionToken, ...imageProps }: Props) {
  const viewerId = useAuthStore(state => state.user?.id);
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
  const key = JSON.stringify([reference, ownerId, viewerId, active, billId, transferKey, revisionToken]);
  useEffect(() => {
    setLoaded(null);
    const client = supabase;
    const path = ownerId ? paymentQrPath(reference, ownerId) : null;
    if (!active || !viewerId || !client || !path) return;
    const session = captureIdentitySession();
    if (session.owner !== viewerId) return;
    const bucket = client.storage.from(PAYMENT_QR_BUCKET);
    // Reject arbitrary origins, signed URLs and mismatched account paths.
    try {
      if (privatePaymentQrReference(bucket.getPublicUrl(path).data.publicUrl) !== reference) return;
    } catch { return; }
    let live = true;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    void (async () => {
      try {
        let blob: Blob;
        if (viewerId === ownerId) {
          const { data, error } = await bounded(bucket.download(path));
          if (error || !data) return;
          blob = data;
        } else {
          // Never give payers Storage SELECT or signed URL capability.
          if (!billId || !transferKey || !revisionToken) return;
          const { data, error } = await bounded(client.functions.invoke<Blob>('payment-qr', {
            body: { billId, transferKey, revisionToken, reference }, signal: controller.signal,
          }));
          if (error || !(data instanceof Blob)) return;
          const mime = path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.png') ? 'image/png' : 'image/webp';
          blob = data.slice(0, data.size, mime);
        }
        if (!live || !session.current() || !blob.size || blob.size > PAYMENT_QR_MAX_BYTES ||
            !(PAYMENT_QR_MIME as readonly string[]).includes(blob.type)) return;
        objectUrl = URL.createObjectURL(blob);
        setLoaded({ key, url: objectUrl });
      } catch { /* fail closed; bank fields remain available */ }
    })();
    return () => { live = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [key, active, ownerId, reference, viewerId, billId, transferKey, revisionToken]);
  return active && loaded?.key === key ? <img {...imageProps} src={loaded.url} referrerPolicy="no-referrer" /> : null;
}
