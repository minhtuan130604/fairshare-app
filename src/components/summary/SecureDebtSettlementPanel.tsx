import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, CheckCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { paymentV2Preview, paymentV2Actions, paymentViewKey, paymentSnapshotMatches, paymentActionV2 } from '../../lib/paymentReviewV2';
import { SecurePaymentDetails } from './SecurePaymentDetails';
import { bounded, PERSISTENCE_TIMEOUT_MS } from '../../store/saveQueue';
import { useAuthStore } from '../../store/useAuthStore';
import { legacyLedgerScope, type LegacyLedgerListener } from '../singleBill/previewState';
import { getOpeningHistoryLedger } from '../../lib/historyLedgerPrefetch';
import { formatCurrency } from '../../utils/formatters';
import type { BillSession } from '../../types/bill';
import {
  invalidateSecureLedger,
  getPaymentSessionEpoch,
  subscribePaymentSession,
  readSecureLedger,
  PAYMENT_LEDGER_TIMEOUT,
  writeSecurePayment,
  type SecureTransfer,
  type PaymentAction,
} from '../../lib/securePayments';

type Locale = 'vi' | 'en' | 'ru' | 'zh';
type ProfileLookup = Record<string, unknown>;

type Props = {
  bill: BillSession;
  locale: Locale;
  profileLookup?: ProfileLookup;
  ownPaymentMissing?: boolean;
  onOpenPaymentProfile?: () => void;
  saveVersion?: number;
  saving?: boolean;
  freshOnMount?: boolean;
  onLedgerSnapshot?: LegacyLedgerListener;
};

const copy = {
  vi: {
    title: 'Chuyển khoản', subtitle: 'Xác nhận an toàn giữa các thành viên',
    refresh: 'Làm mới', loading: 'Đang đồng bộ...',
    empty: 'Không có khoản chuyển', pending: 'Chưa báo chuyển',
    reported: 'Đã báo chuyển', confirmed: 'Đã xác nhận',
    legacy_locked: 'Cần đối soát thanh toán cũ',
    report: 'Báo đã chuyển', cancel_report: 'Hủy báo chuyển',
    confirm: 'Xác nhận đã nhận', undo_confirmation: 'Hủy xác nhận',
    error: 'Không thể cập nhật thanh toán',
    readTimeout: 'Không tải được sổ chuyển khoản trong thời gian chờ. Hãy thử làm mới.',
    delayed: 'Phản hồi đang chậm, chưa rõ thao tác đã được ghi nhận chưa. Bạn có thể làm mới để kiểm tra.',
  },
  en: {
    title: 'Transfers', subtitle: 'Secure payment confirmations',
    refresh: 'Refresh', loading: 'Syncing...',
    empty: 'No transfers', pending: 'Pending',
    reported: 'Reported', confirmed: 'Confirmed',
    legacy_locked: 'Legacy payment requires review',
    report: 'Report sent', cancel_report: 'Cancel report',
    confirm: 'Confirm received', undo_confirmation: 'Undo confirmation',
    error: 'Payment update failed',
    readTimeout: 'The transfer ledger took too long to load. Try refreshing.',
    delayed: 'The response is taking longer than expected. Refresh to check whether the update was recorded.',
  },
  ru: {
    title: 'Переводы', subtitle: 'Безопасное подтверждение переводов',
    refresh: 'Обновить', loading: 'Синхронизация...',
    empty: 'Нет переводов', pending: 'Ожидается',
    reported: 'Отмечено', confirmed: 'Подтверждено',
    legacy_locked: 'Требуется сверка старого платежа',
    report: 'Отметить перевод', cancel_report: 'Отменить',
    confirm: 'Подтвердить получение', undo_confirmation: 'Отменить подтверждение',
    error: 'Не удалось обновить платёж',
    readTimeout: 'Не удалось вовремя загрузить список переводов. Попробуйте обновить его.',
    delayed: 'Ответ задерживается. Обновите список, чтобы проверить, сохранилось ли изменение.',
  },
  zh: {
    title: '转账', subtitle: '安全付款确认',
    refresh: '刷新', loading: '同步中...',
    empty: '暂无转账', pending: '待处理',
    reported: '已报告', confirmed: '已确认',
    legacy_locked: '旧付款需要核对',
    report: '报告已转账', cancel_report: '撤销报告',
    confirm: '确认收款', undo_confirmation: '撤销确认',
    error: '付款更新失败',
    readTimeout: '转账记录加载超时。请尝试刷新。',
    delayed: '响应较慢，请刷新以查看本次操作是否已记录。',
  },
} as const;

function actionFor(row: SecureTransfer, viewerUserId: string | null): PaymentAction | null {
  if (!viewerUserId || row.status === 'legacy_locked') return null;
  const canConfirm = row.canConfirm && row.receiverUserId === viewerUserId && row.payerUserId !== viewerUserId;
  const canReport = row.canReport && row.payerUserId === viewerUserId &&
    !!row.receiverUserId && row.receiverUserId !== viewerUserId;
  if (row.status === 'pending') {
    if (canConfirm) return 'confirm';
    if (canReport) return 'report';
  }
  if (row.status === 'reported') {
    if (canConfirm) return 'confirm';
    if (canReport) return 'cancel_report';
  }
  if (row.status === 'confirmed' && canConfirm) return 'undo_confirmation';
  return null;
}

function TransferAvatar({ name, image, color }: {
  name: string;
  image?: string;
  color?: string;
}) {
  const [broken, setBroken] = useState(false);
  const initials = name.trim().split(/\s+/).slice(-2)
    .map(part => part.charAt(0)).join('').toUpperCase();

  return (
    <span
      className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-600/10 text-xs font-bold text-blue-600 ring-1 ring-blue-500/15 dark:bg-blue-400/15 dark:text-blue-200"
      style={color?.startsWith('#') ? { backgroundColor: color } : undefined}
    >
      {image && !broken
        ? <img
            src={image}
            alt=""
            className="h-full w-full object-cover"
            onError={() => setBroken(true)}
          />
        : initials || '?'}
    </span>
  );
}

// Desktop and mobile panels share one transport subscription per bill/session.
type PaymentChannel = ReturnType<NonNullable<typeof supabase>['channel']>;
type PaymentSubscription = {
  channel: PaymentChannel;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  active: boolean;
};
const paymentSubscriptions = new Map<string, PaymentSubscription>();
function subscribeToPaymentHints(billId: string, epoch: number, listener: () => void) {
  const client = supabase;
  if (!client) return null;
  const key = JSON.stringify([epoch, billId]);
  let entry = paymentSubscriptions.get(key);
  if (!entry) {
    const channel = client.channel(`fairshare-payment-${billId}`);
    const created: PaymentSubscription = { channel, listeners: new Set(), timer: null, active: true };
    paymentSubscriptions.set(key, created);
    entry = created;
    channel.on('broadcast', { event: 'payment_status_changed' }, ({ payload }) => {
      if (!created.active || getPaymentSessionEpoch() !== epoch || payload?.billId !== billId || created.timer !== null) return;
      created.timer = setTimeout(() => {
        created.timer = null;
        if (!created.active || getPaymentSessionEpoch() !== epoch) return;
        invalidateSecureLedger(billId);
        created.listeners.forEach(callback => callback());
      }, 280);
    }).subscribe();
  }
  const owned = entry;
  owned.listeners.add(listener);
  return { channel: owned.channel, release: () => {
    owned.listeners.delete(listener);
    if (owned.listeners.size) return;
    owned.active = false;
    if (owned.timer !== null) clearTimeout(owned.timer);
    if (paymentSubscriptions.get(key) === owned) paymentSubscriptions.delete(key);
    void client.removeChannel(owned.channel);
  } };
}

export function SecureDebtSettlementPanel(props: Props) {
  const viewerUserId = useAuthStore(s => s.user?.id ?? null);
  const epoch = useSyncExternalStore(subscribePaymentSession, getPaymentSessionEpoch);
  return <PaymentPanel key={JSON.stringify([viewerUserId, props.bill.id, epoch])}
    {...props} viewerUserId={viewerUserId} epoch={epoch} />;
}

function PaymentPanel({ bill, locale, profileLookup = {}, viewerUserId, epoch, ownPaymentMissing, onOpenPaymentProfile, saveVersion, saving = false, freshOnMount = false, onLedgerSnapshot }: Props & {
  viewerUserId: string | null; epoch: number;
}) {
  const tr = copy[locale] ?? copy.vi;
  const [seed] = useState(() => ({
    bill, rows: !paymentV2Preview && !saving ? getOpeningHistoryLedger(bill, viewerUserId) : null,
  }));
  const [rows, setRows] = useState<SecureTransfer[] | null>(seed.rows);
  // Only publish rows fetched for this exact authenticated financial document.
  // A new scope token also prevents an edit-then-revert from reviving old rows.
  const scope = onLedgerSnapshot && !paymentV2Preview
    ? legacyLedgerScope(bill, viewerUserId, epoch, paymentViewKey(bill)) : null;
  const scopeKey = JSON.stringify([scope, saveVersion, saving]);
  const scopeRef = useRef({ key: scopeKey });
  useLayoutEffect(() => {
    scopeRef.current = { key: scopeKey };
  }, [scopeKey]);
  const [readScope, setReadScope] = useState<typeof scopeRef.current | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [writeDelayed, setWriteDelayed] = useState(false);
  const viewKey = paymentV2Preview ? paymentViewKey(bill) : null;
  const currentView = useRef({ viewKey, saving });
  currentView.current = { viewKey, saving };
  const currentRows = useRef(rows);
  currentRows.current = rows;
  const refreshMarker = useRef({ viewKey, saveVersion });
  const refreshNeeded = useRef(false);
  const hint = ({
    vi: { preview: 'Chế độ kiểm thử. Chưa bật thao tác thanh toán.', changed: 'Đang chờ dữ liệu đã lưu. Vui lòng làm mới nếu cần.', history: 'Hóa đơn đã thay đổi sau khi ghi nhận thanh toán. Cần đối soát trước khi chuyển thêm.', previous: 'Khoản thanh toán trước đây, chỉ xem.' },
    en: { preview: 'Test mode. Payment actions are disabled.', changed: 'Waiting for saved bill data. Refresh if needed.', history: 'This bill changed after a payment was recorded. Review previous payments before paying again.', previous: 'Previously recorded payment, read only.' },
    ru: { preview: 'Тестовый режим. Действия недоступны.', changed: 'Ожидание сохранённых данных. При необходимости обновите.', history: 'Счёт изменился после записи платежа. Нужна сверка перед новым переводом.', previous: 'Ранее учтённый платёж, только просмотр.' },
    zh: { preview: '测试模式，暂不可操作付款。', changed: '等待已保存的数据，必要时请刷新。', history: '记录付款后账单发生变化，再次付款前请核对。', previous: '历史付款记录，仅供查看。' },
  })[locale];
  const generation = useRef(0);
  const lastFetch = useRef(0);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const mountedRef = useRef(false);
  const actionLock = useRef(false);
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const owns = useCallback(() => mountedRef.current &&
    getPaymentSessionEpoch() === epoch &&
    (useAuthStore.getState().user?.id ?? null) === viewerUserId, [epoch, viewerUserId]);

  const refresh = useCallback(async (force = false) => {
    if (!owns()) return;
    if (!viewerUserId) { setRows(null); setLoading(false); return; }
    if (!force && Date.now() - lastFetch.current < 650) return;
    lastFetch.current = Date.now();
    const id = ++generation.current;
    const requestScope = scopeRef.current;
    const valid = () => owns() && id === generation.current;
    setLoading(true);
    setError('');
    try {
      const result = await readSecureLedger(bill.id, viewerUserId);
      if (valid()) { setRows(result); setReadScope(requestScope); }
    } catch (err) {
      if (valid()) {
        setRows(null);
        const message = copy[localeRef.current];
        setError(err === PAYMENT_LEDGER_TIMEOUT ? message.readTimeout
          : paymentV2Preview ? message.error : (err instanceof Error ? err.message : message.error));
      }
    } finally {
      if (valid()) setLoading(false);
    }
  }, [bill.id, viewerUserId, owns]);

  useEffect(() => {
    mountedRef.current = true;
    if (freshOnMount || seed.rows) invalidateSecureLedger(bill.id);
    void refresh(true);
    return () => { mountedRef.current = false; generation.current++; };
  }, [refresh, bill.id, freshOnMount, seed.rows]);

  useEffect(() => {
    if (!viewerUserId) return;
    const subscription = subscribeToPaymentHints(bill.id, epoch, () => {
      if (owns()) void refresh(true);
    });
    if (!subscription) return;
    channelRef.current = subscription.channel;
    return () => {
      channelRef.current = null;
      subscription.release();
    };
  }, [bill.id, viewerUserId, epoch, refresh, owns]);

  useEffect(() => {
    let lastCheck = Date.now();
    const onResume = () => {
      if (!owns() || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - Math.max(lastCheck, lastFetch.current) < 60_000) return;
      lastCheck = now;
      invalidateSecureLedger(bill.id);
      void refresh(true);
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [bill.id, refresh, owns]);
  // Observe financial content and save acknowledgements, not bill object references.
  // An old snapshot remains read-only until it matches the visible bill.
  useEffect(() => {
    if (!paymentV2Preview) return;
    const previous = refreshMarker.current;
    const changed = previous.viewKey !== viewKey;
    const saved = saveVersion !== undefined && previous.saveVersion !== saveVersion;
    refreshMarker.current = { viewKey, saveVersion };
    if (changed) refreshNeeded.current = true;
    if (saved && (!currentRows.current?.length || currentRows.current.some(row => !paymentSnapshotMatches(row, viewKey)))) {
      refreshNeeded.current = true;
    }
    if (!refreshNeeded.current || saving) return;
    const timer = setTimeout(() => {
      if (!owns()) return;
      refreshNeeded.current = false;
      invalidateSecureLedger(bill.id);
      void refresh(true);
    }, saved ? 0 : bill.isSharedBill ? 200 : 1400);
    return () => clearTimeout(timer);
  }, [bill.id, bill.isSharedBill, viewKey, saveVersion, saving, refresh, owns]);

  const members = [...(bill.members ?? []), ...(bill.timelineMembers ?? [])];

  const identity = (memberId: string) => {
    const member = members.find(m => m.id === memberId);
    const raw = (member ?? {}) as Record<string, unknown>;
    const accountId = String(raw.userId ?? raw.user_id ?? memberId);
    const profile = (profileLookup[accountId] ?? {}) as Record<string, unknown>;
    const avatar = profile.avatar_url ?? raw.avatarUrl ?? raw.avatar_url;

    return {
      name: member?.name ?? String(profile.display_name ?? memberId),
      image: typeof avatar === 'string' && /^https:\/\//.test(avatar)
        ? avatar : undefined,
      color: typeof raw.avatarColor === 'string' ? raw.avatarColor : undefined,
    };
  };

  async function act(row: SecureTransfer, action: PaymentAction) {
    if (actionLock.current || loading || !viewerUserId || !owns()) return;
    if (!paymentV2Preview && (!currentRows.current?.includes(row) || actionFor(row, viewerUserId) !== action)) return;
    if (paymentV2Preview && (!paymentV2Actions || currentView.current.saving ||
        !currentRows.current?.includes(row) || !paymentSnapshotMatches(row, currentView.current.viewKey) ||
        paymentActionV2(row, viewerUserId) !== action)) return;
    actionLock.current = true;
    setActing(true);
    setError('');
    const channel = channelRef.current;
    let failure = '';
    try {
      if (paymentV2Preview) {
        await writeSecurePayment(bill.id, row.key, action, viewerUserId, row.server?.revisionToken);
      } else {
        const completion = writeSecurePayment(bill.id, row.key, action, viewerUserId);
        const deadline = new Error('Payment response deadline exceeded');
        try {
          await bounded(completion, PERSISTENCE_TIMEOUT_MS, deadline);
        } catch (error) {
          if (error !== deadline) throw error;
          if (owns()) setWriteDelayed(true);
          // Keep writes disabled, but let the user reload the ledger while this
          // transport settles. Reconcile from the server on late completion.
          await completion;
        }
      }
      if (!owns()) return;
      if (channel && channelRef.current === channel) {
        void Promise.resolve(channel.send({
          type: 'broadcast', event: 'payment_status_changed', payload: { billId: bill.id },
        })).catch(err => console.warn('Payment notification broadcast failed', err));
      }
    } catch (err) {
      failure = paymentV2Preview ? copy[localeRef.current].error : (err instanceof Error ? err.message : copy[localeRef.current].error);
    } finally {
      if (owns()) {
        await refresh(true);
        if (owns()) {
          if (failure) setError(failure);
          setWriteDelayed(false);
          setActing(false);
        }
      }
      actionLock.current = false;
    }
  }

  // Clear the published snapshot when the panel actually leaves, not on
  // every transient loading/action state change.
  useLayoutEffect(() => () => onLedgerSnapshot?.(null), [onLedgerSnapshot]);

  useLayoutEffect(() => {
    if (!onLedgerSnapshot) return;
    const openingSeed = seed.bill === bill && seed.rows === rows;
    if (!scope || !rows || (readScope !== scopeRef.current && !openingSeed) || error || saving) {
      onLedgerSnapshot(null);
      return;
    }
    if (!owns() && !openingSeed) {
      onLedgerSnapshot(null);
      return;
    }
    // While an RPC is pending, retain the last server-verified balance for
    // this exact scope. Never publish optimistic or intermediate write rows.
    if (!acting && (!loading || openingSeed)) onLedgerSnapshot({ scope, rows });
  }, [onLedgerSnapshot, scope, scopeKey, rows, readScope, loading, error, saving, acting, owns, seed, bill]);

  const missingPayment = ({
    vi: { title: 'Bạn chưa có thông tin chuyển khoản', hint: 'Thêm ngân hàng hoặc mã QR trong Hồ sơ để người trả biết cách chuyển tiền.', open: 'Thêm thông tin thanh toán', unlinked: 'Chưa có thông tin chuyển khoản được chia sẻ. Hãy hỏi người nhận.' },
    en: { title: 'You have not set up payment details', hint: 'Add your bank or QR details in Profile so payers know how to transfer money.', open: 'Add payment details', unlinked: 'No shared payment details. Ask the recipient.' },
    ru: { title: 'Вы не указали реквизиты', hint: 'Добавьте реквизиты или QR-код в профиле.', open: 'Добавить реквизиты', unlinked: 'Нет доступных реквизитов. Уточните у получателя.' },
    zh: { title: '您尚未设置收款信息', hint: '请在个人资料中添加银行信息或二维码，以便付款人转账。', open: '添加收款信息', unlinked: '没有共享的收款信息，请联系收款人。' },
  })[locale];
  const showOwnMissing = ownPaymentMissing && !loading && !error &&
    rows?.some(row => row.receiverUserId === viewerUserId && row.status !== 'confirmed');
  const guestPending = { vi: 'Chưa xác nhận', en: 'Not confirmed', ru: 'Не подтверждено', zh: '未确认' }[locale];
  const confirmedCount = rows?.filter(row => row.status === 'confirmed').length ?? 0;
  const showingOpeningSeed = loading && seed.bill === bill && !!seed.rows && rows === seed.rows && !saving;
  const receiverTransfersConfirmed = (!loading || showingOpeningSeed) && !error && rows !== null && rows.length > 0 &&
    rows.every(row => row.status === 'confirmed' && !row.server?.historical && (!paymentV2Preview || paymentSnapshotMatches(row, viewKey)));
  const confirmationProgress = locale === 'vi'
    ? `Đã xác nhận ${confirmedCount}/${rows?.length ?? 0} chuyển khoản`
    : locale === 'ru'
    ? `Подтверждено переводов: ${confirmedCount}/${rows?.length ?? 0}`
    : locale === 'zh'
    ? `已确认 ${confirmedCount}/${rows?.length ?? 0} 笔转账`
    : `${confirmedCount}/${rows?.length ?? 0} transfers confirmed`;
  const settledWords = locale === 'vi'
    ? { title: 'Khoản chuyển đã được xác nhận!', subtitle: 'Các khoản chuyển hiển thị trong sổ thanh toán của bạn đã được xác nhận.' }
    : locale === 'ru'
    ? { title: 'Переводы подтверждены!', subtitle: 'Переводы в вашем журнале платежей подтверждены.' }
    : locale === 'zh'
    ? { title: '转账已确认！', subtitle: '您的付款记录中显示的转账均已确认。' }
    : { title: 'Your transfers are confirmed!', subtitle: 'The transfers shown in your payment ledger are confirmed.' };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-5">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
            <ShieldCheck size={21} />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">{tr.title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr.subtitle}</p>
            {(!loading || showingOpeningSeed) && !error && rows && rows.length > 0 && (
              <p className="mt-1 text-[11px] font-semibold text-blue-700 dark:text-blue-200" aria-live="polite">{confirmationProgress}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={loading || (acting && !writeDelayed)}
          onClick={() => { invalidateSecureLedger(bill.id); lastFetch.current = 0; void refresh(true); }}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          {tr.refresh}
        </button>
      </header>

      {paymentV2Preview && !paymentV2Actions && <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{hint.preview}</p>}
      {paymentV2Preview && (saving || rows?.some(row => !paymentSnapshotMatches(row, viewKey))) &&
        <p role="status" className="mb-3 text-xs text-amber-700 dark:text-amber-300">{hint.changed}</p>}
      {showOwnMissing && (
        <div role="status" className="mb-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-300">
          <p className="font-semibold">{missingPayment.title}</p>
          <p className="mt-1 text-xs">{missingPayment.hint}</p>
          {onOpenPaymentProfile && <button type="button" className="mt-2 text-xs font-semibold underline" onClick={onOpenPaymentProfile}>{missingPayment.open}</button>}
        </div>
      )}
      {receiverTransfersConfirmed && (
        <div role="status" aria-live="polite" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 dark:bg-emerald-400/10 sm:flex-nowrap">
          <span className="relative grid h-[104px] w-[104px] shrink-0 place-items-center text-emerald-700 dark:text-emerald-200" aria-hidden="true">
            <CheckCheck size={38} />
            <img src="/mascots/pip-settled-light.png" alt="" className="absolute inset-0 h-full w-full object-contain dark:hidden" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
            <img src="/mascots/pip-settled-dark.png" alt="" className="absolute inset-0 hidden h-full w-full object-contain dark:block" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">{settledWords.title}</p>
            <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{settledWords.subtitle}</p>
          </div>
        </div>
      )}
      {writeDelayed && (
        <p role="status" className="mb-3 rounded-xl bg-pending-background p-3 text-sm text-pending-text">
          {tr.delayed}
        </p>
      )}
      {error && (
        <div role="alert" className="mb-3 rounded-xl border border-red-400/30 bg-red-500/5 p-3 text-sm text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && (!rows || showingOpeningSeed) && (
        <p role="status" className="py-6 text-center text-sm text-slate-500">{tr.loading}</p>
      )}

      {!loading && rows?.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-500">{tr.empty}</p>
      )}

      <div className="space-y-3">
        {rows?.map(row => {
          const localFrom = identity(row.fromMemberId);
          const localTo = identity(row.toMemberId);
          const from = row.server ? { ...localFrom, name: row.server.fromName } : localFrom;
          const to = row.server ? { ...localTo, name: row.server.toName } : localTo;
          const currency = row.server?.currency ?? bill.currency;
          const usable = !paymentV2Preview || (paymentV2Actions && !saving && paymentSnapshotMatches(row, viewKey));
          const action = usable ? (paymentV2Preview ? paymentActionV2(row, viewerUserId) : actionFor(row, viewerUserId)) : null;
          const permissionOnly = Boolean(row.server && (row.server.locked || row.status === 'confirmed'));
          const showDetails = !loading && !acting && usable && (!paymentV2Preview || Boolean(
            row.server?.ready && (!permissionOnly || row.receiverUserId === viewerUserId)));
          const done = row.status === 'confirmed';
          const reported = row.status === 'reported';

          return (
            <article
              key={row.key}
              className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 transition-colors dark:border-slate-700 dark:bg-slate-800/40 sm:p-4"
            >
              <div className="flex items-center gap-2">
                <TransferAvatar name={from.name} image={from.image} color={from.color} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{from.name}</p>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    <ArrowUpRight size={12} className="mr-1 inline" />
                    {to.name}
                  </span>
                </div>
                <ArrowDownLeft size={17} className="shrink-0 text-blue-500" />
                <TransferAvatar name={to.name} image={to.image} color={to.color} />
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                <strong className="text-lg font-bold tabular-nums tracking-tight text-slate-950 dark:text-white">
                  {formatCurrency(row.amount, currency)}
                </strong>
                <span className={
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ' +
                  (done
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : reported
                    ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'bg-slate-200/70 text-slate-600 dark:bg-slate-700 dark:text-slate-300')
                }>
                  {done ? <CheckCheck size={13} /> : reported ? <Check size={13} /> : null}
                  {!paymentV2Preview && !row.payerUserId && row.status === 'pending' ? guestPending : tr[row.status]}
                </span>
              </div>

              {row.server?.historical && <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">{hint.history}</p>}
              {row.server?.locked && !row.server.historical && row.status !== 'confirmed' &&
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{hint.previous}</p>}
              {!done && !loading && viewerUserId === row.payerUserId && !row.receiverUserId &&
                <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{missingPayment.unlinked}</p>}
              {showDetails && <SecurePaymentDetails
                key={JSON.stringify([row.key, row.payerUserId, row.receiverUserId, currency, row.server?.revisionToken, viewerUserId])}
                billId={bill.id}
                transferKey={row.key}
                payerName={from.name}
                receiverUserId={row.receiverUserId}
                payerUserId={row.payerUserId}
                viewerUserId={viewerUserId}
                amount={row.amount}
                currency={currency}
                billTitle={row.server?.title ?? (bill.title || 'FairShare')}
                revisionToken={row.server?.revisionToken}
                permissionOnly={permissionOnly}
                locale={locale}
              />}
              {action && (
                <button
                  type="button"
                  disabled={acting || loading}
                  onClick={() => void act(row, action)}
                  className={
                    'mt-3 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ' +
                    (action === 'report' || action === 'confirm'
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20 hover:bg-blue-700'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200')
                  }
                >
                  {tr[action]}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}