import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, CheckCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { SecurePaymentDetails } from './SecurePaymentDetails';
import { useAuthStore } from '../../store/useAuthStore';
import { formatCurrency } from '../../utils/formatters';
import type { BillSession } from '../../types/bill';
import {
  invalidateSecureLedger,
  getPaymentSessionEpoch,
  subscribePaymentSession,
  readSecureLedger,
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
  },
} as const;

function actionFor(row: SecureTransfer): PaymentAction | null {
  if (row.status === 'legacy_locked') return null;
  if (row.status === 'pending' && row.canReport) return 'report';
  if (row.status === 'reported') {
    if (row.canConfirm) return 'confirm';
    if (row.canReport) return 'cancel_report';
  }
  if (row.status === 'confirmed' && row.canConfirm) {
    return 'undo_confirmation';
  }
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

function PaymentPanel({ bill, locale, profileLookup = {}, viewerUserId, epoch }: Props & {
  viewerUserId: string | null; epoch: number;
}) {
  const tr = copy[locale] ?? copy.vi;
  const [rows, setRows] = useState<SecureTransfer[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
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
    const valid = () => owns() && id === generation.current;
    setLoading(true);
    setError('');
    try {
      const result = await readSecureLedger(bill.id, viewerUserId);
      if (valid()) setRows(result);
    } catch (err) {
      if (valid()) {
        setRows(null);
        setError(err instanceof Error ? err.message : copy[localeRef.current].error);
      }
    } finally {
      if (valid()) setLoading(false);
    }
  }, [bill.id, viewerUserId, owns]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh(true);
    return () => { mountedRef.current = false; generation.current++; };
  }, [refresh]);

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
    actionLock.current = true;
    setActing(true);
    setError('');
    const channel = channelRef.current;
    let failure = '';
    try {
      await writeSecurePayment(bill.id, row.key, action, viewerUserId);
      if (!owns()) return;
      if (channel && channelRef.current === channel) {
        void Promise.resolve(channel.send({
          type: 'broadcast', event: 'payment_status_changed', payload: { billId: bill.id },
        })).catch(err => console.warn('Payment notification broadcast failed', err));
      }
    } catch (err) {
      failure = err instanceof Error ? err.message : copy[localeRef.current].error;
    } finally {
      if (owns()) {
        await refresh(true);
        if (owns()) {
          if (failure) setError(failure);
          setActing(false);
        }
      }
      actionLock.current = false;
    }
  }

  const confirmedCount = rows?.filter(row => row.status === 'confirmed').length ?? 0;
  const receiverTransfersConfirmed = !loading && !error && rows !== null && rows.length > 0 &&
    rows.every(row => row.status === 'confirmed');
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
            {!loading && !error && rows && rows.length > 0 && (
              <p className="mt-1 text-[11px] font-semibold text-blue-700 dark:text-blue-200" aria-live="polite">{confirmationProgress}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={loading || acting}
          onClick={() => { invalidateSecureLedger(bill.id); lastFetch.current = 0; void refresh(true); }}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          {tr.refresh}
        </button>
      </header>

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
      {error && (
        <div role="alert" className="mb-3 rounded-xl border border-red-400/30 bg-red-500/5 p-3 text-sm text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && !rows && (
        <p role="status" className="py-6 text-center text-sm text-slate-500">{tr.loading}</p>
      )}

      {!loading && rows?.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-500">{tr.empty}</p>
      )}

      <div className="space-y-3">
        {rows?.map(row => {
          const from = identity(row.fromMemberId);
          const to = identity(row.toMemberId);
          const action = actionFor(row);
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
                  {formatCurrency(row.amount, bill.currency)}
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
                  {tr[row.status]}
                </span>
              </div>

              {!loading && <SecurePaymentDetails
                key={JSON.stringify([row.key, row.payerUserId, row.receiverUserId, bill.currency])}
                billId={bill.id}
                transferKey={row.key}
                payerName={from.name}
                receiverUserId={row.receiverUserId}
                payerUserId={row.payerUserId}
                viewerUserId={viewerUserId}
                amount={row.amount}
                currency={bill.currency}
                billTitle={bill.title || 'FairShare'}
                locale={locale}
              />}
              {action && (
                <button
                  type="button"
                  disabled={acting || loading}
                  onClick={() => void act(row, action)}
                  className={
                    'mt-3 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ' +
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