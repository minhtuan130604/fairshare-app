import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, ChevronDown, CloudDownload, CloudOff, CopyPlus, Download, RefreshCw, ShieldCheck, X, GitMerge } from 'lucide-react';
import './LegacyRecoveryPanel.css';
import type { Locale } from '../../hooks/useLocale';
import { acceptActiveLegacyCloudVersion, copyActiveLegacyDraft, readActiveLegacyCloudPreview, readActiveLegacyMutationRecovery, previewActiveLegacyMerge, mergeActiveLegacyDraft, useBillStore, type BillSaveState } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isVersionedBill } from '../../utils/billFinancialLifecycle';
import { calculateBillTotals } from '../../utils/calculations';
import { formatCurrency } from '../../utils/formatters';
import type { BillSession } from '../../types/bill';

const messages = {
  vi: { title: 'Thay đổi chưa đồng bộ', conflict: 'Hóa đơn đã thay đổi', offline: 'Đang ngoại tuyến. Thay đổi của bạn được giữ trên thiết bị.', pending: 'Thay đổi của bạn được giữ trên thiết bị. Chúng sẽ được thử đồng bộ khi có mạng.', changed: 'Hóa đơn đã được cập nhật ở nơi khác. Hãy xem hai phiên bản trước khi chọn cách xử lý.', rejected: 'Yêu cầu lưu đã bị từ chối. Bản nháp của bạn vẫn được giữ lại.', newer: 'Lần lưu trước đã xong. Hãy lưu những thay đổi còn lại.', retry: 'Thử lại đồng bộ', saveNewer: 'Lưu thay đổi mới', download: 'Xuất bản nháp', failed: 'Chưa thể hoàn tất. Bản nháp vẫn được giữ lại.', preview: 'Xem bản trên đám mây', missing: 'Không tìm thấy hóa đơn trên đám mây.', local: 'Bản nháp của bạn', cloud: 'Bản trên đám mây', fork: 'Lưu thành hóa đơn mới', forkConfirm: 'Tạo hóa đơn độc lập, có thể tính thêm vào báo cáo. Bản nháp cũ vẫn được giữ lại; trạng thái thanh toán không được sao chép.', useCloud: 'Dùng bản đám mây', discard: 'Thay thế bản nháp trên thiết bị này bằng bản đám mây? Hãy xuất bản nháp nếu muốn giữ một bản sao.', confirm: 'Xác nhận', cancel: 'Hủy' },
  en: { title: 'Draft not synchronized', conflict: 'Bill has changed', offline: 'You are offline. Your draft is retained; reconnect to retry.', pending: 'Your changes are kept on this device. We will try to sync when you reconnect.', changed: 'The bill was updated elsewhere. Review both versions before choosing what to keep.', rejected: 'The save request was rejected. Your draft is retained.', newer: 'The previous save was confirmed. Save your newer changes next.', retry: 'Retry saved request', saveNewer: 'Save newer changes', download: 'Export draft', failed: 'Could not complete the action. Your draft is retained.', preview: 'View cloud version', missing: 'No cloud bill was found.', local: 'Your draft', cloud: 'Cloud version', fork: 'Save as a new bill', forkConfirm: 'Create a separate bill that may count again in reports. The original draft is retained; payment status is not copied.', useCloud: 'Use cloud version', discard: 'Replace this local draft with the cloud version? Export the draft first if you want to keep a copy.', confirm: 'Confirm', cancel: 'Cancel' },
  ru: { title: 'Черновик не синхронизирован', conflict: 'Счёт изменён', offline: 'Нет подключения к сети. Черновик сохранён; восстановите связь для повторного сохранения.', pending: 'Ваши изменения сохранены на устройстве. После подключения мы попробуем синхронизировать их.', changed: 'Счёт обновлён на другом устройстве. Сравните версии перед выбором.', rejected: 'Запрос сохранения отклонён. Ваш черновик сохранён.', newer: 'Предыдущее сохранение подтверждено. Сохраните новые изменения.', retry: 'Повторить сохранение', saveNewer: 'Сохранить новые изменения', download: 'Экспорт черновика', failed: 'Не удалось завершить действие. Черновик сохранён.', preview: 'Посмотреть облачную версию', missing: 'Счёт в облаке не найден.', local: 'Ваш черновик', cloud: 'Облачная версия', fork: 'Сохранить как новый счёт', forkConfirm: 'Создать отдельный счёт, который может повторно учитываться в отчётах. Исходный черновик сохранится; статус оплаты не копируется.', useCloud: 'Использовать облачную версию', discard: 'Заменить локальный черновик облачной версией? Экспортируйте черновик, если хотите сохранить копию.', confirm: 'Подтвердить', cancel: 'Отмена' },
  zh: { title: '草稿尚未同步', conflict: '账单已更改', offline: '网络已断开，草稿已保留。请重新联网后重试。', pending: '修改已保留在设备上。重新联网后将尝试同步。', changed: '账单已在其他设备更新。请选择前先比较两个版本。', rejected: '保存请求已被拒绝。本地草稿已保留。', newer: '上次保存已确认，请继续保存新的修改。', retry: '重试保存', saveNewer: '保存新的修改', download: '导出草稿', failed: '暂时无法完成操作，草稿已保留。', preview: '查看云端版本', missing: '未找到云端账单。', local: '您的草稿', cloud: '云端版本', fork: '另存为新账单', forkConfirm: '创建独立账单，可能会在报表中重复计入。原草稿将保留，不复制付款状态。', useCloud: '使用云端版本', discard: '用云端版本替换本地草稿？如需保留副本，请先导出草稿。', confirm: '确认', cancel: '取消' },
};

/** Staging-only recovery surface. Never implicitly merge or rebase a draft. */
export function LegacyRecoveryPanel({ locale }: { locale: Locale }) {
  const bill = useBillStore(state => state.currentBill);
  const syncError = useBillStore(state => state.syncError);
  const save = useBillStore(state => state.cloudSave);
  const owner = useAuthStore(state => state.user?.id);
  if (!owner || !bill || bill.isSharedBill || isVersionedBill(bill) || (bill.user_id && bill.user_id !== owner)) return null;
  let entry: ReturnType<typeof readActiveLegacyMutationRecovery> = null;
  let corrupt = false;
  try { entry = readActiveLegacyMutationRecovery(bill.id); } catch { corrupt = true; }
  const relevantError = (save?.ownerId === owner && save.billId === bill.id && save.status === 'error') ||
    syncError === 'Cloud bill has changed; local draft retained.' ||
    syncError === 'Previous cloud operation unresolved; local draft retained. Use History sync to retry the same save.';
  if (!entry && !corrupt && !relevantError) return null;
  return <RecoveryNotice locale={locale} bill={bill} owner={owner} syncError={syncError} save={save} entry={entry} corrupt={corrupt}/>;
}
function RecoveryDialog({ id, close, children }: { id: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className="fs-recovery__dialog" aria-labelledby={id} onCancel={event => { event.preventDefault(); close(); }}>{children}</dialog>;
}
function RecoveryNotice({ locale, bill, owner, syncError, save, entry, corrupt }: {
  locale: Locale; bill: BillSession; owner: string; syncError: string | null; save: BillSaveState | null;
  entry: ReturnType<typeof readActiveLegacyMutationRecovery>; corrupt: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<{ source: BillSession; cloud: BillSession | null } | null>(null);
  const [confirm, setConfirm] = useState<{ source: BillSession; action: 'cloud' | 'copy' | 'merge' } | null>(null);
  const copy = messages[locale];
  const ui = {
    vi: { resolve: 'Xử lý', safe: 'Bản nháp được bảo toàn', pending: 'Lần lưu trước chưa được xác nhận', conflict: 'Một thiết bị khác đã lưu thay đổi', compare: 'Đối chiếu hai phiên bản', busy: 'Đang xử lý…', offline: 'Chờ kết nối mạng', other: 'Lựa chọn khác' },
    en: { resolve: 'Resolve', safe: 'Draft protected', pending: 'Previous save not confirmed', conflict: 'Another device saved changes', compare: 'Compare versions', busy: 'Working…', offline: 'Waiting for connection', other: 'Other options' },
    ru: { resolve: 'Решить', safe: 'Черновик сохранён', pending: 'Сохранение не подтверждено', conflict: 'Счёт изменён на другом устройстве', compare: 'Сравнить версии', busy: 'Обработка…', offline: 'Ожидание сети', other: 'Другие варианты' },
    zh: { resolve: '处理', safe: '草稿已保留', pending: '上次保存尚未确认', conflict: '另一台设备已保存修改', compare: '比较版本', busy: '处理中…', offline: '等待网络连接', other: '其他选项' },
  }[locale];
  const retained = entry ? JSON.parse(entry.request.body) : null;
  const newer = !entry && syncError === 'Previous save confirmed; newer local changes retained. Save again.';
  const historical = entry?.status === 'acknowledged' && syncError === 'Previous save acknowledged but cloud revision differs. Local changes retained.';
  const conflicted = entry?.status === 'conflict' || historical || syncError === 'Cloud bill has changed; local draft retained.';
  const retryable = !corrupt && !conflicted && (!entry || ((entry.status === 'pending' || entry.status === 'acknowledged') && retained?.p_action === 'save'));
  const offline = !online;
  const canAcceptCloud = !corrupt && (!entry || entry.status === 'conflict' || entry.status === 'rejected');
  const working = busy || (save?.ownerId === owner && save.billId === bill.id && ['queued', 'saving'].includes(save.status));
  const current = () => useAuthStore.getState().user?.id === owner && useBillStore.getState().currentBill === bill;
  const run = async (action: () => Promise<boolean>) => {
    if (!current() || working) return;
    setBusy(true); setFailed(false);
    try { const success = await action(); setFailed(!success); if (!success) setPreview(null); } catch { setFailed(true); setPreview(null); }
    finally { setBusy(false); }
  };
  const exportDraft = () => {
    try {
      if (!current()) return;
      const payload = JSON.stringify({ draft: bill, retainedOperation: retained }, null, 2);
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'fairshare-draft.json';
        link.click();
      } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch { setFailed(true); }
  };
  const total = (value: BillSession) => formatCurrency(calculateBillTotals(value).total, value.currency, locale);
  const viewed = preview?.source === bill ? preview.cloud : undefined;
  const merged = viewed ? previewActiveLegacyMerge(bill, viewed) : null;
  const confirmed = confirm?.source === bill ? confirm.action : null;
  const reason = corrupt ? copy.failed : newer ? copy.newer : conflicted ? copy.changed : entry?.status === 'rejected' ? copy.rejected : offline ? copy.offline : entry?.status === 'pending' || entry?.status === 'acknowledged' ? copy.pending : copy.changed;
  const retry = () => void run(async () => {
    const result = await useBillStore.getState().saveBillToCloud(bill, true);
    return result.status === 'saved' || result.error === 'Previous save confirmed; newer local changes retained. Save again.' ||
      result.error === 'Cloud revision conflict. Local changes retained.';
  });
  const previewCloud = () => void run(async () => {
    const cloud = await readActiveLegacyCloudPreview(bill);
    if (!current()) return false;
    setPreview({ source: bill, cloud }); return true;
  });
  const lines = (value: BillSession) => value.mode === 'TIMELINE' ? (value.expenses || []).map(expense => ({ id: expense.id, name: expense.title, amount: null })) : value.items.map(item => ({ id: item.id, name: item.name, amount: item.price * item.quantity }));
  const later = { vi: 'Xử lý sau', en: 'Later', ru: 'Позже', zh: '稍后处理' }[locale];
  const mergeCopy = {
    vi: { action: 'Kết hợp các món mới', result: 'Tổng sau khi kết hợp', confirm: 'Giữ các món đã thêm trên cả hai thiết bị trong cùng hóa đơn? Kiểm tra tổng tiền trước khi lưu.' },
    en: { action: 'Combine added items', result: 'Combined total', confirm: 'Keep items added on both devices in the same bill? Review the total before saving.' },
    ru: { action: 'Объединить новые позиции', result: 'Итого после объединения', confirm: 'Сохранить новые позиции с обоих устройств в одном счёте? Проверьте сумму перед сохранением.' },
    zh: { action: '合并新增项目', result: '合并后的总额', confirm: '将两台设备新增的项目保留在同一账单中？保存前请确认总额。' },
  }[locale];
  const close = () => { setExpanded(false); setConfirm(null); };
  const open = () => { setExpanded(true); if (conflicted && online && !viewed) previewCloud(); };
  const renderVersion = (value: BillSession) => <><strong>{total(value)}</strong><ul>{lines(value).map(line => <li key={line.id}><span>{line.name}</span>{line.amount !== null && <span>{formatCurrency(line.amount, value.currency, locale)}</span>}</li>)}</ul></>;
  const actionButton = (label: string, icon: ReactNode, onClick: () => void, className?: string) => (
    <button type="button" disabled={working || offline} className={className} onClick={onClick}>{icon}{label}</button>
  );
  const chooseCloud = () => setConfirm({ source: bill, action: 'cloud' });
  return <section className="fs-recovery" aria-label={conflicted ? copy.conflict : copy.title}>
    <div className="fs-recovery__head">
      <span className="fs-recovery__icon" aria-hidden="true">{conflicted ? <AlertCircle size={21}/> : <CloudOff size={21}/>}</span>
      <div className="fs-recovery__heading" role="status">
        <h2>{conflicted ? copy.conflict : copy.title}</h2>
        <p>{conflicted ? ui.conflict : offline ? ui.offline : working ? ui.busy : newer ? copy.newer : ui.pending}</p>
      </div>
      <button type="button" className="fs-recovery__toggle" aria-haspopup="dialog" aria-expanded={expanded} onClick={open}>
        {ui.resolve}<ChevronDown size={16}/>
      </button>
    </div>
    <div className="fs-recovery__summary"><span><ShieldCheck size={14}/>{ui.safe}</span><strong>{total(bill)}</strong></div>
    {expanded && <RecoveryDialog id={detailId} close={close}>
      <div className="fs-recovery__sheet">
        <div className="fs-recovery__dialog-head"><span className="fs-recovery__icon">{conflicted ? <AlertCircle size={23}/> : <CloudOff size={23}/>}</span><button type="button" className="fs-recovery__close" aria-label={later} onClick={close}><X size={20}/></button></div>
        <h2 id={detailId}>{conflicted ? copy.conflict : copy.title}</h2>
        <p className="fs-recovery__reason">{reason}</p>
      {viewed !== undefined && <div className="fs-recovery__compare">
        <h3>{ui.compare}</h3>
        <div className="fs-recovery__versions">
          <div className="fs-recovery__version"><small>{copy.local}</small>{renderVersion(bill)}</div>
          <div className="fs-recovery__version is-cloud"><small>{copy.cloud}</small>{viewed === null ? <p>{copy.missing}</p> : renderVersion(viewed)}</div>
        </div>
      </div>}
      {failed && <p className="fs-recovery__failed" role="alert">{copy.failed}</p>}
      {merged && <div className="fs-recovery__merge"><span>{mergeCopy.result}</span><strong>{total(merged)}</strong></div>}
      {working && <p role="status" className="fs-recovery__working"><RefreshCw size={14}/>{ui.busy}</p>}
      {confirmed ? <div className="fs-recovery__confirmation">
        <p>{confirmed === 'merge' ? mergeCopy.confirm : confirmed === 'cloud' ? copy.discard : copy.forkConfirm}</p>
        <button type="button" disabled={working || offline} className="fs-recovery__primary" onClick={() => {
          setConfirm(null);
          void run(() => confirmed === 'merge' ? (viewed ? mergeActiveLegacyDraft(bill, viewed) : Promise.resolve(false)) : confirmed === 'cloud' ? acceptActiveLegacyCloudVersion(bill, viewed ?? undefined) : copyActiveLegacyDraft(bill));
        }}>{copy.confirm}</button>
        <button type="button" disabled={working} className="fs-recovery__text" onClick={() => setConfirm(null)}>{copy.cancel}</button>
      </div> : <div className="fs-recovery__actions">
        {merged ? actionButton(mergeCopy.action, <GitMerge size={17}/>, () => setConfirm({ source: bill, action: 'merge' }), 'fs-recovery__primary')
          : retryable ? actionButton(newer ? copy.saveNewer : copy.retry, <RefreshCw size={17}/>, retry, 'fs-recovery__primary')
          : canAcceptCloud && viewed ? actionButton(copy.useCloud, <CloudDownload size={17}/>, chooseCloud, 'fs-recovery__primary')
          : actionButton(copy.preview, <CloudDownload size={17}/>, previewCloud, 'fs-recovery__primary')}
        {merged && canAcceptCloud && viewed && actionButton(copy.useCloud, <CloudDownload size={17}/>, chooseCloud, 'fs-recovery__outline')}
        <details className="fs-recovery__more"><summary>{ui.other}</summary><div className="fs-recovery__secondary">
          {retryable && actionButton(copy.preview, <CloudDownload size={17}/>, previewCloud)}
          {retryable && canAcceptCloud && viewed && actionButton(copy.useCloud, <CloudDownload size={17}/>, chooseCloud)}
          {!retryable && canAcceptCloud && viewed && actionButton(copy.preview, <RefreshCw size={17}/>, previewCloud)}
          {actionButton(copy.fork, <CopyPlus size={17}/>, () => setConfirm({ source: bill, action: 'copy' }))}
          <button type="button" disabled={working} onClick={exportDraft}><Download size={17}/>{copy.download}</button>
        </div></details>
      </div>}
      <button type="button" className="fs-recovery__text" onClick={close}>{later}</button>
    </div></RecoveryDialog>}
  </section>;
}
