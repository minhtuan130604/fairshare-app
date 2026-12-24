import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useBillStore } from '../../store/useBillStore';
import { useLocale } from '../../hooks/useLocale';
import { getPaymentSessionEpoch, subscribePaymentSession } from '../../lib/securePayments';
import { financialPaymentV2Actions, readFinancialPaymentLedger, writeFinancialPayment } from '../../lib/secureFinancialPayments';
import { workspacePaymentContext, type WorkspacePaymentContext } from '../../lib/financialPaymentWorkspace';
import type { FinancialPaymentAction, FinancialPaymentLedgerV2 } from '../../lib/financialPaymentV2';
import { financialMemberLabel } from '../../lib/financialMemberPresentation';
import { formatMinorUnits } from '../../utils/financialMoney';
import { FINANCIAL_RECOVERY_CHANGE_EVENT } from '../../lib/financialSaveRecovery';

const copy = {
  vi: { title: 'Thanh toán', waiting: 'Chờ dữ liệu đã được lưu và xác nhận. Chưa thể thanh toán.', refresh: 'Làm mới', loading: 'Đang tải…', error: 'Không thể xác minh trạng thái thanh toán. Hãy làm mới trước khi thử lại.', history: 'Cần đối soát khoản thanh toán trước đây.', empty: 'Không có khoản chuyển trong phiên bản này', preview: 'Chế độ chỉ xem', pending: 'Chưa báo chuyển', reported: 'Đã báo chuyển', confirmed: 'Đã xác nhận', legacy_locked: 'Cần đối soát', report: 'Báo đã chuyển', confirm: 'Xác nhận đã nhận', cancel_report: 'Hủy báo chuyển', undo_confirmation: 'Hủy xác nhận' },
  en: { title: 'Settlement', waiting: 'Waiting for an acknowledged saved bill. Payments are unavailable.', refresh: 'Refresh', loading: 'Loading…', error: 'Could not verify payment status. Refresh before trying again.', history: 'Previous payments require reconciliation.', empty: 'No transfers in this revision', preview: 'Read-only preview', pending: 'Pending', reported: 'Reported', confirmed: 'Confirmed', legacy_locked: 'Review required', report: 'Report payment', confirm: 'Confirm receipt', cancel_report: 'Cancel report', undo_confirmation: 'Undo confirmation' },
  ru: { title: 'Переводы', waiting: 'Ожидание подтверждения сохранения. Платежи недоступны.', refresh: 'Обновить', loading: 'Загрузка…', error: 'Не удалось проверить статус платежа. Обновите данные перед повтором.', history: 'Требуется сверка предыдущих платежей.', empty: 'В этой версии нет переводов', preview: 'Только просмотр', pending: 'Ожидается', reported: 'Отмечен', confirmed: 'Подтверждён', legacy_locked: 'Нужна сверка', report: 'Я перевёл', confirm: 'Я получил', cancel_report: 'Отменить отметку', undo_confirmation: 'Отменить подтверждение' },
  zh: { title: '结算', waiting: '等待账单保存确认，暂不可付款。', refresh: '刷新', loading: '加载中…', error: '无法验证付款状态，请刷新后再试。', history: '历史付款需要核对。', empty: '此版本没有转账', preview: '只读预览', pending: '待付款', reported: '已报告', confirmed: '已确认', legacy_locked: '需要核对', report: '报告已付款', confirm: '确认收款', cancel_report: '取消报告', undo_confirmation: '撤销确认' },
};
const permissions = { report: 'canReport', confirm: 'canConfirm', cancel_report: 'canCancelReport', undo_confirmation: 'canUndoConfirmation' } as const;
const actions = Object.keys(permissions) as FinancialPaymentAction[];

function outstandingRecovery(): boolean {
  const state = useBillStore.getState();
  if (!state.currentBill) return true;
  try { return Boolean(state.readVersionedSaveRecovery(state.currentBill.id)); }
  catch { return true; }
}
function subscribeRecovery(listener: () => void) {
  window.addEventListener(FINANCIAL_RECOVERY_CHANGE_EVENT, listener);
  window.addEventListener('storage', listener);
  window.addEventListener('focus', listener);
  return () => {
    window.removeEventListener(FINANCIAL_RECOVERY_CHANGE_EVENT, listener);
    window.removeEventListener('storage', listener);
    window.removeEventListener('focus', listener);
  };
}
function currentContext(): WorkspacePaymentContext | null {
  const state = useBillStore.getState();
  const actorId = useAuthStore.getState().user?.id ?? null;
  const bill = state.currentBill;
  // A retained draft from a different bill is not a failed cloud read.
  const historyReady = !state.syncError || (state.historyFetchState === 'success' &&
    state.syncError === 'Cloud refresh conflicted with unsaved local changes; local data retained.');
  return workspacePaymentContext({ actorId, bill,
    ready: state.persistenceHydration === 'ready' && state.persistenceOwner?.kind === 'account' &&
      state.persistenceOwner.id === actorId && !state.isSyncing && historyReady && !outstandingRecovery(),
    save: state.verifiedVersionedPayment,
    received: financialPaymentV2Actions ? state.verifiedReceivedPayment : null,
  });
}

export function FinancialPaymentPanel() {
  // Subscribe to changes in the source of truth, never to an optimistic ledger.
  useBillStore();
  useAuthStore(s => s.user?.id);
  const epoch = useSyncExternalStore(subscribePaymentSession, getPaymentSessionEpoch);
  useSyncExternalStore(subscribeRecovery, outstandingRecovery, () => true);
  const context = currentContext();
  const { locale } = useLocale();
  const tr = copy[locale];
  if (!context) return <section className="card p-4" role="status">{tr.waiting}
    {financialPaymentV2Actions && useBillStore.getState().currentBill?.isSharedBill &&
      <button type="button" className="btn btn-secondary" onClick={() => {
        const bill = useBillStore.getState().currentBill;
        if (bill?.isSharedBill) void useBillStore.getState().loadBillFromHistory(bill.shareId || bill.id);
      }}>{tr.refresh}</button>}
  </section>;
  return <PaymentPanel key={JSON.stringify([context.actorId, context.billId, epoch, context.snapshotRevision])} context={context} epoch={epoch} />;
}

function PaymentPanel({ context, epoch }: { context: WorkspacePaymentContext; epoch: number }) {
  const { locale } = useLocale();
  const tr = copy[locale];
  const [ledger, setLedger] = useState<FinancialPaymentLedgerV2 | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [shareResult, setShareResult] = useState<boolean | null>(null);
  const active = useRef(false);
  const operation = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const getContext = () => {
    if (!active.current || getPaymentSessionEpoch() !== epoch) return null;
    const latest = currentContext();
    return latest && latest.actorId === context.actorId && latest.billId === context.billId &&
      latest.snapshotRevision === context.snapshotRevision ? latest : null;
  };
  async function run(action?: FinancialPaymentAction, row?: FinancialPaymentLedgerV2['transfers'][number]) {
    if (operation.current || !getContext()) return;
    if (action && (!financialPaymentV2Actions || !ledger || !row || ledger.historicalReviewRequired || row.locked || !row[permissions[action]])) return;
    operation.current = true;
    setBusy(true); setError(false); setLedger(null);
    try {
      if (action && row && ledger) await writeFinancialPayment(getContext, { action, key: row.key, amountMinor: row.amountMinor, revisionToken: ledger.revisionToken });
      const refreshed = await readFinancialPaymentLedger(getContext);
      if (getContext()) setLedger(refreshed);
    } catch { if (getContext()) setError(true); }
    finally { operation.current = false; if (getContext()) setBusy(false); }
  }
  const linked = context.isOwner && useBillStore.getState().currentBill?.members.some(member => member.userId && member.userId !== context.actorId);
  const shareCopy = {
    vi: ['Gửi hóa đơn cho thành viên liên kết', 'Đã gửi hóa đơn', 'Chưa thể xác nhận chia sẻ. Hãy kiểm tra và thử lại.'],
    en: ['Share bill with linked members', 'Bill shared', 'Sharing not confirmed. Check and retry.'],
    ru: ['Отправить счёт связанным участникам', 'Счёт отправлен', 'Отправка не подтверждена. Проверьте и повторите.'],
    zh: ['向已关联成员分享账单', '账单已分享', '分享尚未确认，请检查后重试。'],
  }[locale];
  async function share() {
    if (!financialPaymentV2Actions || !linked || operation.current || !getContext()) return;
    operation.current = true; setBusy(true); setError(false); setShareResult(null); setLedger(null);
    try {
      const ok = await useBillStore.getState().shareVersionedParticipants(context.billId);
      if (getContext()) setShareResult(ok);
      if (ok && getContext()) {
        try {
          const refreshed = await readFinancialPaymentLedger(getContext);
          if (getContext()) setLedger(refreshed);
        } catch { if (getContext()) setError(true); }
      }
    } catch { if (getContext()) setShareResult(false); }
    finally { operation.current = false; if (getContext()) setBusy(false); }
  }
  const name = (id: string, accountId: string | null) => financialMemberLabel(
    id, ledger?.members.find(m => m.id === id)?.name, locale, {
      self: accountId === context.actorId,
      owner: Boolean(accountId && accountId === useBillStore.getState().currentBill?.user_id),
      shared: !context.isOwner,
    },
  );
  return <section className="card p-4 space-y-3" aria-busy={busy}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">{tr.title}</h3>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run()}>{busy ? tr.loading : tr.refresh}</button>
    </div>
    {financialPaymentV2Actions && linked && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void share()}>{shareCopy[0]}</button>}
    {shareResult !== null && <p role="status">{shareCopy[shareResult ? 1 : 2]}</p>}
    {!financialPaymentV2Actions && <p role="status">{tr.preview}</p>}
    {error && <p role="alert">{tr.error}</p>}
    {ledger?.historicalReviewRequired && <p role="alert">{tr.history}</p>}
    {ledger && !ledger.historicalReviewRequired && ledger.transfers.length === 0 && <p>{tr.empty}</p>}
    {ledger?.transfers.map(row => <div key={row.key} className="rounded-lg border border-current/10 p-3 space-y-2">
      <div className="flex flex-wrap justify-between gap-2"><span>{name(row.fromMemberId, row.payerUserId)} → {name(row.toMemberId, row.receiverUserId)}</span><strong>{formatMinorUnits(row.amountMinor, ledger.currency, locale)}</strong></div>
      <p>{tr[row.status]}</p>
      {row.locked && !ledger.historicalReviewRequired && <p role="status">{tr.history}</p>}
      {financialPaymentV2Actions && !ledger.historicalReviewRequired && !row.locked && <div className="flex flex-wrap gap-2">
        {actions.filter(action => row[permissions[action]]).map(action => <button key={action} type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(action, row)}>{tr[action]}</button>)}
      </div>}
    </div>)}
  </section>;
}
