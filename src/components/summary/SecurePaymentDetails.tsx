import { QrCode, Copy, Check, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isPayerBillAccessDenied, isViewerBillAccessDenied, readPaymentDetails, readPaymentPermissions, setPaymentPermission } from '../../lib/paymentPrivacy';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { paymentV2Preview } from '../../lib/paymentReviewV2';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { formatCurrency } from '../../utils/formatters';
import { PrivatePaymentQrImage } from './PrivatePaymentQrImage';
import { isPrivatePaymentQrReference } from '../../lib/paymentQrReference';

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
  revisionToken?: string;
  permissionOnly?: boolean;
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
    qrLoading: 'Đang tải mã QR…',
    qrError: 'Không thể tải mã QR. Vui lòng dùng thông tin chuyển khoản bên dưới.',
    accessDenied: 'Bạn chưa được chia sẻ hóa đơn này. Hãy yêu cầu chủ hóa đơn chia sẻ hóa đơn trước khi xem thông tin thanh toán.',
    payerAccessDenied: 'Người trả tiền chưa có quyền truy cập hóa đơn. Hãy chia sẻ hóa đơn cho họ trước.',
    missing: 'Người nhận chưa có thông tin thanh toán',
    ownMissing: 'Bạn chưa có thông tin chuyển khoản',
    check: 'Kiểm tra thông tin người nhận trước khi chuyển tiền',
  },
  en: {
    details: 'Payment details',
    account: 'Account number',
    holder: 'Account holder',
    bank: 'Bank',
    phone: 'SBP phone number',
    amount: 'Amount',
    qrLoading: 'Loading QR code…',
    qrError: 'Could not load the QR code. Use the payment details below.',
    accessDenied: 'This bill has not been shared with you. Ask the bill owner to share it before viewing payment details.',
    payerAccessDenied: 'The payer does not have access to this bill. Share the bill with them first.',
    missing: 'Recipient has no payment details',
    ownMissing: 'You have not set up payment details',
    check: 'Verify recipient details before paying',
  },
  ru: {
    details: 'Реквизиты для перевода',
    account: 'Номер счёта',
    holder: 'Получатель',
    bank: 'Банк',
    phone: 'Телефон СБП',
    amount: 'Сумма',
    qrLoading: 'Загрузка QR-кода…',
    qrError: 'Не удалось загрузить QR-код. Используйте реквизиты ниже.',
    accessDenied: 'Этот счёт вам не предоставлен. Попросите владельца поделиться счётом, чтобы просмотреть платёжные данные.',
    payerAccessDenied: 'У плательщика нет доступа к счёту. Сначала поделитесь счётом с ним.',
    missing: 'Получатель не указал реквизиты',
    ownMissing: 'Вы не указали реквизиты для перевода',
    check: 'Проверьте реквизиты перед переводом',
  },
  zh: {
    details: '转账信息',
    account: '银行账号',
    holder: '收款人',
    bank: '银行',
    phone: 'SBP手机号',
    amount: '金额',
    qrLoading: '正在加载二维码…',
    qrError: '二维码加载失败，请使用下方转账信息。',
    accessDenied: '您尚未获得此账单的访问权限。请先让账单所有者共享账单，再查看付款信息。',
    payerAccessDenied: '付款人尚无此账单的访问权限。请先与其共享账单。',
    missing: '收款人尚未填写付款信息',
    ownMissing: '您尚未设置收款信息',
    check: '转账前请核对收款信息',
  },
} as const;

export function SecurePaymentDetails(props: Props) {
  const accountId = useAuthStore(state => state.user?.id);
  if (!accountId || accountId !== props.viewerUserId) return null;
  const scope = JSON.stringify([accountId, props.billId, props.transferKey, props.payerUserId,
    props.receiverUserId, props.currency, props.revisionToken, props.permissionOnly]);
  return <ScopedPaymentDetails key={scope} {...props} />;
}

function ScopedPaymentDetails({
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
  revisionToken,
  permissionOnly = false,
}: Props) {
  const [info, setInfo] = useState<Record<string, unknown> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'generic' | 'viewer-access' | 'payer-access' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [confirmGrant, setConfirmGrant] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const recipient = viewerUserId === receiverUserId;
  // Own profile is already authenticated by the parent; never use local profile
  // data for a payer or a versioned transfer, or retain it in async state.
  const legacyOwn = recipient && !paymentV2Preview && !revisionToken && !permissionOnly;
  const ownProfile = useProfileStore(state =>
    legacyOwn && state.profile?.id === viewerUserId ? state.profile : null);
  const displayInfo = ownProfile ?? info;
  const eligible = Boolean(receiverUserId && payerUserId && viewerUserId &&
    receiverUserId !== payerUserId && (recipient || viewerUserId === payerUserId));
  const words = ({
    vi: { read: 'Xem thông tin chuyển khoản', grant: 'Cho phép chia sẻ', revoke: 'Thu hồi quyền', unavailable: 'Chưa có quyền hoặc thông tin thanh toán', error: 'Không thể tải hoặc cập nhật quyền. Thử lại.', consent: 'Cho phép người trả xem thông tin nhận tiền của bạn trong hóa đơn này?' },
    en: { read: 'View payment details', grant: 'Allow sharing', revoke: 'Revoke access', unavailable: 'Payment details unavailable or not shared', error: 'Unable to load or update permission. Try again.', consent: 'Allow this payer to view your payment details for this bill?' },
    ru: { read: 'Показать реквизиты', grant: 'Разрешить доступ', revoke: 'Отозвать доступ', unavailable: 'Реквизиты недоступны или не предоставлены', error: 'Не удалось загрузить или изменить доступ. Повторите попытку.', consent: 'Разрешить плательщику видеть ваши реквизиты для этого счёта?' },
    zh: { read: '查看转账信息', grant: '允许共享', revoke: '撤销权限', unavailable: '付款信息不可用或未共享', error: '无法加载或更新权限，请重试。', consent: '允许此付款人查看本账单的收款信息？' },
  })[locale];
  const ui = ({
    vi: { hide: 'Ẩn thông tin chuyển khoản', manage: 'Quản lý quyền chia sẻ', cancel: 'Hủy', allow: 'Cho phép', title: 'Chia sẻ thông tin thanh toán?', on: 'Đã cấp quyền', off: 'Chưa cấp quyền', only: 'Chỉ người chuyển khoản này có thể xem.' },
    en: { hide: 'Hide payment details', manage: 'Manage sharing', cancel: 'Cancel', allow: 'Allow', title: 'Share payment details?', on: 'Access granted', off: 'Access not granted', only: 'Only this payer can view the details.' },
    ru: { hide: 'Скрыть реквизиты', manage: 'Управление доступом', cancel: 'Отмена', allow: 'Разрешить', title: 'Поделиться реквизитами?', on: 'Доступ открыт', off: 'Доступ закрыт', only: 'Реквизиты доступны только этому плательщику.' },
    zh: { hide: '隐藏转账信息', manage: '管理共享权限', cancel: '取消', allow: '允许', title: '共享收款信息？', on: '已授权', off: '未授权', only: '仅此付款人可以查看。' },
  })[locale];

  useEffect(() => {
    if (!confirmGrant || !dialog.current) return;
    const modal = dialog.current;
    if (typeof modal.showModal === 'function' && !modal.open) modal.showModal();
    else modal.setAttribute('open', '');
    return () => { if (modal.open && typeof modal.close === 'function') modal.close(); };
  }, [confirmGrant]);

  useEffect(() => {
    const invalidate = () => { generation.current++; setInfo(null); setAllowed(null); setBusy(false); setExpanded(false); setConfirmGrant(false); };
    const onVisibility = () => { if (document.visibilityState !== 'visible') invalidate(); };
    window.addEventListener('blur', invalidate);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { generation.current++; window.removeEventListener('blur', invalidate); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  function closeDetails() {
    generation.current++;
    setInfo(null); setAllowed(null); setBusy(false); setFailed(null);
    setExpanded(false); setConfirmGrant(false);
  }

  async function request() {
    if (!eligible || !viewerUserId || !payerUserId || lock.current) return;
    const session = captureIdentitySession();
    if (session.owner !== viewerUserId) return;
    const id = ++generation.current;
    const valid = () => id === generation.current && session.current();
    lock.current = true; setExpanded(true); setBusy(true); setFailed(null); setInfo(null); setUnavailable(false); setAllowed(null);
    try {
      const permissions = recipient
        ? (revisionToken ? readPaymentPermissions(billId, revisionToken) : readPaymentPermissions(billId))
        : Promise.resolve([]);
      const details = permissionOnly || ownProfile ? Promise.resolve(null)
        : (revisionToken ? readPaymentDetails(billId, transferKey, revisionToken) : readPaymentDetails(billId, transferKey));
      const [grants, data] = await Promise.all([permissions, details]);
      if (valid()) {
        if (recipient) setAllowed(grants.includes(payerUserId));
        if (!permissionOnly) { setInfo(data); setUnavailable(data === null); }
      }
    } catch (error) { if (valid()) { setFailed(isViewerBillAccessDenied(error) ? 'viewer-access' : 'generic'); setInfo(null); setAllowed(null); } }
    finally { lock.current = false; if (valid()) setBusy(false); }
  }

  async function changePermission(next: boolean) {
    if (!eligible || !recipient || !viewerUserId || !payerUserId || lock.current ||
        allowed === null || allowed === next || (permissionOnly && next)) return;
    const session = captureIdentitySession();
    if (session.owner !== viewerUserId) return;
    const id = ++generation.current;
    const valid = () => id === generation.current && session.current();
    lock.current = true; setBusy(true); setFailed(null); setConfirmGrant(false);
    try {
      if (revisionToken) await setPaymentPermission(billId, payerUserId, next, revisionToken);
      else await setPaymentPermission(billId, payerUserId, next);
      if (valid()) setAllowed(next);
    } catch (error) {
      if (valid()) {
        const payerDenied = next && isPayerBillAccessDenied(error);
        setFailed(payerDenied ? 'payer-access' : 'generic');
        setAllowed(payerDenied ? false : null);
        setInfo(null);
      }
    }
    finally { lock.current = false; if (valid()) setBusy(false); }
  }

  if (!eligible || (permissionOnly && !recipient)) return null;
  const t = labels[locale] ?? labels.vi;
  const controls = <div className="mt-3 space-y-2">
    <button type="button" disabled={busy} aria-expanded={expanded}
      className="flex w-full items-center gap-2 rounded-xl border border-blue-500/15 bg-blue-500/[0.04] px-3 py-2.5 text-left text-xs font-semibold text-blue-700 disabled:opacity-50 dark:bg-blue-400/[0.06] dark:text-blue-300"
      onClick={() => expanded ? closeDetails() : void request()}>
      <QrCode size={16} className="shrink-0" />
      <span className="min-w-0 flex-1">{permissionOnly ? ui.manage : expanded ? ui.hide : words.read}</span>
      {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
    </button>
    {expanded && recipient && allowed !== null && <div className="rounded-xl border border-line p-3">
      <div className="flex items-center gap-2">
        <ShieldCheck size={17} className="shrink-0 text-blue-500" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-ink">{payerName}</p>
          <p className="text-[11px] text-ink-3">{allowed ? ui.on : ui.off}</p>
        </div>
        {(!permissionOnly || allowed) && <button type="button" aria-pressed={allowed} disabled={busy}
          className="shrink-0 rounded-lg border border-line px-2.5 py-2 text-xs font-semibold disabled:opacity-50"
          onClick={() => allowed ? void changePermission(false) : setConfirmGrant(true)}>{allowed ? words.revoke : words.grant}</button>}
      </div>
    </div>}
    {failed && <p role="alert" className="text-xs text-danger">{failed === 'payer-access' ? t.payerAccessDenied : failed === 'viewer-access' ? t.accessDenied : words.error}</p>}
    {confirmGrant && <dialog ref={dialog} aria-label={ui.title}
      onCancel={event => { event.preventDefault(); setConfirmGrant(false); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-black/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <h3 className="text-base font-bold">{ui.title}</h3>
      <p className="mt-2 text-sm leading-5 text-slate-600 dark:text-slate-300">{payerName}: {words.consent}</p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{ui.only}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" autoFocus className="rounded-xl border border-line px-3 py-2.5 text-sm font-semibold" onClick={() => setConfirmGrant(false)}>{ui.cancel}</button>
        <button type="button" className="rounded-xl bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white" onClick={() => void changePermission(true)}>{ui.allow}</button>
      </div>
    </dialog>}
  </div>;
  if (expanded && !permissionOnly && !displayInfo && unavailable && !busy && !failed) {
    return <>{controls}<p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{words.unavailable}</p></>;
  }
  if (!expanded || permissionOnly || !displayInfo) return controls;

  const bank = readText(displayInfo.bank_name);
  const account = readText(displayInfo.account_number);
  const holder = readText(displayInfo.account_holder);
  const phone = readText(displayInfo.phone_number);
  const russianBank = readText(displayInfo.russia_bank);
  const russianHolder = readText(displayInfo.russia_account_holder);

  const customQR = '';
  const russianQR = safeImage(displayInfo.russia_qr_url);

  const isRub = currency === 'RUB';
  const isVnd = currency === 'VND';

  const hasVietQr = isVnd && Boolean(bank && account);
  const hasSbp = isRub && Boolean(phone || russianQR);
  const hasCustomQr = Boolean(customQR);

  if (!hasVietQr && !hasSbp && !hasCustomQr) {
    return (
      <>{controls}<p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{recipient ? t.ownMissing : t.missing}</p></>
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
    <>{controls}<div className="mt-3 space-y-3 rounded-xl border border-blue-500/15 bg-blue-500/[0.04] p-3 dark:bg-blue-400/[0.06]">
        {image && (
          <div className="flex justify-center">
            <div className="rounded-xl bg-white p-3">
              {isRub && isPrivatePaymentQrReference(image) ? (
                <PrivatePaymentQrImage reference={image} ownerId={receiverUserId} billId={billId} transferKey={transferKey} revisionToken={revisionToken} loadingLabel={t.qrLoading} errorLabel={t.qrError} alt="Payment QR" className="h-48 w-48 object-contain" />
              ) : (
                <img src={image} alt="Payment QR" className="h-48 w-48 object-contain" loading="lazy" referrerPolicy="no-referrer" />
              )}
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
    </div></>
  );
}
