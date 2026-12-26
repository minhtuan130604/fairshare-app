import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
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
  loadingLabel?: string;
  errorLabel?: string;
}

export function PrivatePaymentQrImage(props: Props) {
  const viewerId = useAuthStore(state => state.user?.id);
  const { reference, ownerId, active = true, billId, transferKey, revisionToken } = props;
  const key = JSON.stringify([reference, ownerId, viewerId, active, billId, transferKey, revisionToken]);
  // Remount the image when its authorization scope changes. A revoked Blob URL
  // must not be reused even when the viewer returns to a previous scope.
  return <ScopedPaymentQrImage key={key} {...props} viewerId={viewerId} />;
}

function ScopedPaymentQrImage({ reference, ownerId, active = true, billId, transferKey, revisionToken, viewerId, loadingLabel, errorLabel, ...imageProps }: Props & { viewerId?: string }) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const objectUrlRef = useRef<string | null>(null);
  useEffect(() => {
    setLoaded(null);
    setFailed(false);
    const client = supabase;
    const path = ownerId ? paymentQrPath(reference, ownerId) : null;
    if (!active) return;
    if (!viewerId || !client || !path) {
      setFailed(true);
      return;
    }
    const session = captureIdentitySession();
    if (session.owner !== viewerId) {
      setFailed(true);
      return;
    }
    const bucket = client.storage.from(PAYMENT_QR_BUCKET);
    // Reject arbitrary origins, signed URLs and mismatched account paths.
    try {
      if (privatePaymentQrReference(bucket.getPublicUrl(path).data.publicUrl) !== reference) {
        setFailed(true);
        return;
      }
    } catch { setFailed(true); return; }
    let live = true;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    const fail = () => { if (live && session.current()) setFailed(true); };
    void (async () => {
      try {
        let blob: Blob;
        if (viewerId === ownerId) {
          const { data, error } = await bounded(bucket.download(path));
          if (error || !data) { fail(); return; }
          blob = data;
        } else {
          // Never give payers Storage SELECT or signed URL capability.
          if (!billId || !transferKey) { fail(); return; }
          const { data, error } = await bounded(client.functions.invoke<Blob>('payment-qr', {
            body: { billId, transferKey, ...(revisionToken ? { revisionToken } : {}), reference }, signal: controller.signal,
          }));
          if (error || !(data instanceof Blob)) { fail(); return; }
          const mime = path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.png') ? 'image/png' : 'image/webp';
          blob = data.slice(0, data.size, mime);
        }
        if (!live || !session.current() || !blob.size || blob.size > PAYMENT_QR_MAX_BYTES ||
            !(PAYMENT_QR_MIME as readonly string[]).includes(blob.type)) { fail(); return; }
        objectUrl = URL.createObjectURL(blob);
        objectUrlRef.current = objectUrl;
        setLoaded(objectUrl);
      } catch { if (live && session.current()) setFailed(true); }
    })();
    return () => {
      live = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (objectUrlRef.current === objectUrl) objectUrlRef.current = null;
    };
  }, [active, ownerId, reference, viewerId, billId, transferKey, revisionToken]);

  if (!active) return null;
  if (loaded && !failed) {
    return <img {...imageProps} src={loaded} referrerPolicy="no-referrer" onError={() => {
      if (objectUrlRef.current === loaded) {
        URL.revokeObjectURL(loaded);
        objectUrlRef.current = null;
      }
      setLoaded(null);
      setFailed(true);
    }} />;
  }
  if (!loadingLabel || !errorLabel) return null;

  return (
    <div className="flex h-48 w-48 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
      {failed ? (
        <span role="alert" className="px-4 text-center text-xs text-slate-600 dark:text-slate-300">{errorLabel}</span>
      ) : (
        <div role="status" aria-label={loadingLabel} className="h-full w-full animate-pulse bg-slate-200/80 dark:bg-slate-700/70" />
      )}
    </div>
  );
}
