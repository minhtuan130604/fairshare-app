import { useEffect, useRef, useState } from 'react';
import { QrCode } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { BillSession } from '../../types/bill';

type Locale = 'vi' | 'en' | 'ru' | 'zh';
type QrEntry = { index: number; name: string };

const copy = {
  vi: {
    title: 'QR lưu trong hóa đơn cũ', view: 'Xem QR',
    note: 'Ảnh QR cũ chưa được xác minh thuộc về người nhận nào. Hãy xác nhận người nhận trước khi chuyển tiền.',
    loading: 'Đang xác minh quyền xem QR...', failed: 'Không thể tải QR. Hãy kiểm tra quyền truy cập hoặc thử lại.',
    expired: 'Đường dẫn QR đã hết hạn. Bấm xem lại để làm mới.',
  },
  en: {
    title: 'QR archived in this bill', view: 'View QR',
    note: 'This legacy QR has not been verified as belonging to any particular recipient. Confirm the recipient before paying.',
    loading: 'Checking QR access...', failed: 'Could not load QR. Check access or try again.',
    expired: 'QR link expired. View it again to refresh.',
  },
  ru: {
    title: 'QR из старого счёта', view: 'Показать QR',
    note: 'Владелец этого старого QR не подтверждён. Перед переводом проверьте получателя.',
    loading: 'Проверяем доступ к QR...', failed: 'Не удалось загрузить QR. Проверьте права или повторите попытку.',
    expired: 'Срок действия ссылки истёк. Откройте QR повторно.',
  },
  zh: {
    title: '账单中的旧二维码', view: '查看二维码',
    note: '此旧二维码尚未验证收款人身份。转账前请确认收款人。',
    loading: '正在验证二维码访问权限...', failed: '无法加载二维码，请检查权限或重试。',
    expired: '二维码链接已过期，请重新查看。',
  },
} as const;

const isLegacyQr = (value: unknown) =>
  typeof value === 'string' &&
  (/^data:image\/jpeg;base64,/i.test(value) || /^payment-qr:[a-f0-9]{64}$/.test(value));

export function PrivateBillQrArchive({ bill, locale }: { bill: BillSession; locale: Locale }) {
  const tr = copy[locale] ?? copy.vi;
  const [selected, setSelected] = useState<number | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expiry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);

  const members: QrEntry[] = (Array.isArray(bill.members) ? bill.members : [])
    .flatMap((member, index) => isLegacyQr(member.custom_qr_url)
      ? [{ index, name: typeof member.name === 'string' ? member.name : '' }]
      : []);

  useEffect(() => () => {
    generation.current += 1;
    if (expiry.current) clearTimeout(expiry.current);
  }, []);

  if (members.length === 0) return null;

  const load = async (index: number) => {
    if (!supabase || busy) return;
    const requestId = ++generation.current;
    if (expiry.current) clearTimeout(expiry.current);
    expiry.current = null;
    setSelected(index);
    setImageUrl('');
    setError('');
    setBusy(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke(
        'fairshare-private-qr', { body: { billId: bill.id, memberIndex: index } },
      );
      if (requestId !== generation.current) return;
      if (fnError || typeof data?.url !== 'string' || !/^https:\/\//i.test(data.url)) {
        throw new Error('QR unavailable');
      }
      setImageUrl(data.url);
      // Signed URLs expire after 60s. Hide the image before expiry, never reuse stale links.
      expiry.current = setTimeout(() => {
        if (requestId === generation.current) {
          setImageUrl('');
          setError(tr.expired);
        }
      }, 50_000);
    } catch {
      if (requestId === generation.current) setError(tr.failed);
    } finally {
      if (requestId === generation.current) setBusy(false);
    }
  };

  return (
    <details className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-3">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
        <QrCode size={17} /> {tr.title}
      </summary>
      <p className="my-3 text-xs text-amber-800 dark:text-amber-200">{tr.note}</p>
      <div className="flex flex-wrap gap-2">
        {members.map(({ index, name }) => (
          <button key={index} type="button" disabled={busy}
            onClick={() => void load(index)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
            {tr.view} · {name || `#${index + 1}`}
          </button>
        ))}
      </div>
      {selected !== null && busy && <p role="status" className="mt-3 text-xs">{tr.loading}</p>}
      {error && <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-300">{error}</p>}
      {imageUrl && (
        <div className="mt-3 flex justify-center rounded-xl bg-white p-3">
          <img src={imageUrl} alt="Archived payment QR" className="h-52 w-52 object-contain"
            referrerPolicy="no-referrer" onError={() => { setImageUrl(''); setError(tr.failed); }} />
        </div>
      )}
    </details>
  );
}
