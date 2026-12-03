import { QrCode, Copy, Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { readPaymentDetails, readPaymentPermissions, setPaymentPermission } from '../../lib/paymentPrivacy';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { formatCurrency } from '../../utils/formatters';

type Locale = 'vi' | 'en' | 'ru' | 'zh';

interface Props {
  receiverUserId: string | null;
  viewerUserId: string | null;
  payerUserId: string | null;
  billId: string;
  transferKey: string;
  payerName: string;
  amount: number;
  currency: string;
  billTitle: string;
  locale: Locale;
}

function CopyButton({ value, locale }: { value: string; locale: Locale }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={locale === 'vi' ? 'Sao chép' : locale === 'ru' ? 'Копировать' : locale === 'zh' ? '复制' : 'Copy'}
      title={locale === 'vi' ? 'Sao chép' : locale === 'ru' ? 'Копировать' : locale === 'zh' ? '复制' : 'Copy'}
      className="inline-flex shrink-0 items-center justify-center rounded-lg border border-blue-500/15 p-1.5 text-blue-600 hover:bg-blue-500/10 dark:text-blue-300"
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function safeImage(value: unknown): string {
  const url = readText(value);
  return /^https:\/\//i.test(url) ? url : '';
}

const labels = {
  vi: {
    details: 'Thông tin chuyển khoản',
    account: 'Số tài khoản',
    holder: 'Chủ tài khoản',
    bank: 'Ngân hàng',
    phone: 'Số điện thoại СБП',
    amount: 'Số tiền',
    missing: 'Người nhận chưa có thông tin thanh toán',
    check: 'Kiểm tra thông tin người nhận trước khi chuyển tiền',
  },
  en: {
    details: 'Payment details',
    account: 'Account number',
    holder: 'Account holder',
    bank: 'Bank',
    phone: 'SBP phone number',
    amount: 'Amount',
    missing: 'Recipient has no payment details',
    check: 'Verify recipient details before paying',
  },
  ru: {
    details: 'Реквизиты для перевода',
    account: 'Номер счёта',
    holder: 'Получатель',
    bank: 'Банк',
    phone: 'Телефон СБП',
    amount: 'Сумма',
    missing: 'Получатель не указал реквизиты',
    check: 'Проверьте реквизиты перед переводом',
  },
  zh: {
    details: '转账信息',
    account: '银行账号',
    holder: '收款人',
    bank: '银行',
    phone: 'SBP手机号',
    amount: '金额',
    missing: '收款人尚未填写付款信息',
    check: '转账前请核对收款信息',
  },
} as const;

export function SecurePaymentDetails({
  receiverUserId,
  viewerUserId,
  payerUserId,
  billId,
  transferKey,
  payerName,
  amount,
  currency,
  billTitle,
  locale,
}: Props) {
  const [info, setInfo] = useState<Record<string, unknown> | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const recipient = viewerUserId === receiverUserId;
  const eligible = Boolean(receiverUserId && payerUserId && viewerUserId &&
    receiverUserId !== payerUserId && (recipient || viewerUserId === payerUserId));
  const words = ({
    vi: { read: 'Xem thông tin chuyển khoản', grant: 'Cho phép chia sẻ', revoke: 'Thu hồi quyền', unavailable: 'Chưa có quyền hoặc thông tin thanh toán', error: 'Không thể tải hoặc cập nhật quyền. Thử lại.', consent: 'Cho phép người trả xem thông tin nhận tiền của bạn trong hóa đơn này?' },
    en: { read: 'View payment details', grant: 'Allow sharing', revoke: 'Revoke access', unavailable: 'Payment details unavailable or not shared', error: 'Unable to load or update permission. Try again.', consent: 'Allow this payer to view your payment details for this bill?' },
    ru: { read: 'Показать реквизиты', grant: 'Разрешить доступ', revoke: 'Отозвать доступ', unavailable: 'Реквизиты недоступны или не предоставлены', error: 'Не удалось загрузить или изменить доступ. Повторите попытку.', consent: 'Разрешить плательщику видеть ваши реквизиты для этого счёта?' },
    zh: { read: '查看转账信息', grant: '允许共享', revoke: '撤销权限', unavailable: '付款信息不可用或未共享', error: '无法加载或更新权限，请重试。', consent: '允许此付款人查看本账单的收款信息？' },
  })[locale];

  useEffect(() => {
    const invalidate = () => { generation.current++; lock.current = false; setInfo(null); setAllowed(null); setBusy(false); };
    const onVisibility = () => { if (document.visibilityState !== 'visible') invalidate(); };
    window.addEventListener('blur', invalidate);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { generation.current++; lock.current = false; window.removeEventListener('blur', invalidate); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  async function request(change?: boolean) {
    if (!eligible || !viewerUserId || !payerUserId || lock.current || (change !== undefined && !recipient)) return;
    const session = captureIdentitySession();
    if (session.owner !== viewerUserId) return;
    const id = ++generation.current;
    const valid = () => id === generation.current && session.current();
    lock.current = true; setBusy(true); setFailed(false); setInfo(null); setAllowed(null);
    try {
      if (change !== undefined) await setPaymentPermission(billId, payerUserId, change);
      if (!valid()) return;
      if (recipient) {
        const permissions = await readPaymentPermissions(billId);
        if (valid()) setAllowed(permissions.includes(payerUserId));
      }
      if (!valid()) return;
      const details = await readPaymentDetails(billId, transferKey);
      if (valid()) setInfo(details ?? {});
    } catch { if (valid()) { setFailed(true); setInfo(null); setAllowed(null); } }
    finally { if (valid()) { lock.current = false; setBusy(false); } }
  }
  if (!eligible) return null;
  const t = labels[locale] ?? labels.vi;
  const controls = <div className="mt-3 space-y-2">
    <button type="button" disabled={busy} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold disabled:opacity-50" onClick={() => void request()}>{words.read}</button>
    {recipient && allowed !== null && <div className="space-y-1">
      <p className="text-xs text-ink-2">{payerName}: {words.consent}</p>
      <button type="button" disabled={busy} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold disabled:opacity-50" onClick={() => { if (allowed || window.confirm(words.consent)) void request(!allowed); }}>{allowed ? words.revoke : words.grant}</button>
    </div>}
    {failed && <p role="alert" className="text-xs text-danger">{words.error}</p>}
  </div>;
  if (!info) return controls;

  const bank = readText(info.bank_name);
  const account = readText(info.account_number);
  const holder = readText(info.account_holder);
  const phone = readText(info.phone_number);
  const russianBank = readText(info.russia_bank);
  const russianHolder = readText(info.russia_account_holder);

  const customQR = '';
  const russianQR = safeImage(info.russia_qr_url);

  const isRub = currency === 'RUB';
  const isVnd = currency === 'VND';

  const hasVietQr = isVnd && Boolean(bank && account);
  const hasSbp = isRub && Boolean(phone || russianQR);
  const hasCustomQr = Boolean(customQR);

  if (!hasVietQr && !hasSbp && !hasCustomQr) {
    return (
      <>{controls}<p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{words.unavailable}</p></>
    );
  }

  const vietQrUrl = hasVietQr
    ? `https://img.vietqr.io/image/${encodeURIComponent(bank)}-${encodeURIComponent(account)}-compact2.png?amount=${Math.round(amount)}&addInfo=${encodeURIComponent(billTitle.slice(0, 25))}&accountName=${encodeURIComponent(holder)}`
    : '';

  const image = isRub
    ? russianQR || customQR
    : hasVietQr
      ? vietQrUrl
      : customQR;

  return (
    <>{controls}<details className="mt-3 rounded-xl border border-blue-500/15 bg-blue-500/[0.04] dark:bg-blue-400/[0.06]">
      <summary className="flex cursor-pointer items-center gap-2 p-3 text-sm font-semibold text-blue-700 dark:text-blue-300">
        <QrCode size={17} />
        {t.details}
      </summary>

      <div className="space-y-3 border-t border-blue-500/10 p-3">
        {image && (
          <div className="flex justify-center">
            <div className="rounded-xl bg-white p-3">
              <img
                src={image}
                alt="Payment QR"
                className="h-48 w-48 object-contain"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>
        )}

        {isRub ? (
          <>
            {phone && (
              <div className="text-sm text-slate-700 dark:text-slate-200">
                <span className="block text-xs text-slate-500">{t.phone}</span>
                <span className="flex items-center gap-2"><span className="font-semibold">{phone}</span><CopyButton value={phone} locale={locale} /></span>
              </div>
            )}
            {russianBank && (
              <div className="text-sm text-slate-700 dark:text-slate-200">
                <span className="block text-xs text-slate-500">{t.bank}</span>
                <span className="font-semibold">{russianBank}</span>
              </div>
            )}
            {russianHolder && (
              <div className="text-sm text-slate-700 dark:text-slate-200">
                <span className="block text-xs text-slate-500">{t.holder}</span>
                <span className="font-semibold">{russianHolder}</span>
              </div>
            )}
          </>
        ) : hasVietQr ? (
          <>
            <div className="text-sm text-slate-700 dark:text-slate-200">
              <span className="block text-xs text-slate-500">{t.bank}</span>
              <span className="font-semibold">{bank}</span>
            </div>
            <div className="text-sm text-slate-700 dark:text-slate-200">
              <span className="block text-xs text-slate-500">{t.account}</span>
              <span className="flex items-center gap-2"><span className="break-all font-semibold">{account}</span><CopyButton value={account} locale={locale} /></span>
            </div>
            {holder && (
              <div className="text-sm text-slate-700 dark:text-slate-200">
                <span className="block text-xs text-slate-500">{t.holder}</span>
                <span className="font-semibold">{holder}</span>
              </div>
            )}
          </>
        ) : null}

        <div className="flex justify-between gap-3 border-t border-blue-500/10 pt-3">
          <span className="text-xs text-slate-500">{t.amount}</span>
          <span className="flex items-center gap-2">
            <strong className="text-sm tabular-nums text-slate-900 dark:text-white">
              {formatCurrency(amount, currency)}
            </strong>
            <CopyButton value={String(amount)} locale={locale} />
          </span>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t.check}
        </p>
      </div>
    </details></>
  );
}