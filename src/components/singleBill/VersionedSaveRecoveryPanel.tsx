import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale } from '../../hooks/useLocale';
import { FINANCIAL_RECOVERY_CHANGE_EVENT, type FinancialRecoveryEntry } from '../../lib/financialSaveRecovery';
import { captureBillSession, isBillSessionCurrent, useBillStore } from '../../store/useBillStore';

const COPY = {
  vi: { title: 'Đồng bộ hóa đơn', loading: 'Đang đọc trạng thái cục bộ…', none: 'Không có yêu cầu lưu cục bộ đang chờ.', pending: 'Có yêu cầu lưu chưa được xác nhận. Có thể thử lại chính yêu cầu này.', saved: 'Server đã xác nhận lưu. Cần đối chiếu bản cloud hiện tại.', conflict: 'Xung đột phiên bản. Bản cục bộ và yêu cầu lưu được giữ nguyên.', rejected: 'Yêu cầu bị từ chối. Dữ liệu cục bộ được giữ nguyên.', unreadable: 'Không đọc được yêu cầu lưu cục bộ. Không thay thế dữ liệu.', retry: 'Thử lại yêu cầu lưu', verify: 'Đối chiếu với cloud', checking: 'Đang kiểm tra…', verified: 'Bản cục bộ khớp với cloud tại lần kiểm tra này.', retained: 'Chưa thể xác nhận dữ liệu khớp. Không ghi đè hay xóa yêu cầu lưu.', retryResult: 'Đã xử lý lần thử lại. Kiểm tra trạng thái bên trên.' },
  en: { title: 'Bill sync', loading: 'Reading local state…', none: 'No outstanding local save request.', pending: 'A save is unconfirmed. You can retry the exact request.', saved: 'A save was acknowledged. Verify the current cloud document.', conflict: 'Version conflict. The local document and request are retained.', rejected: 'The request was rejected. Local data is retained.', unreadable: 'Local recovery could not be read. Data will not be replaced.', retry: 'Retry save request', verify: 'Verify against cloud', checking: 'Checking…', verified: 'Local and cloud documents matched at this check.', retained: 'A match could not be verified. No document or request was overwritten or deleted.', retryResult: 'Retry attempt finished. See its status above.' },
  ru: { title: 'Синхронизация', loading: 'Чтение локальных данных…', none: 'Нет ожидающих локальных запросов.', pending: 'Сохранение не подтверждено. Можно повторить тот же запрос.', saved: 'Сохранение подтверждено. Проверьте текущую облачную версию.', conflict: 'Конфликт версий. Локальные данные и запрос сохранены.', rejected: 'Запрос отклонён. Локальные данные сохранены.', unreadable: 'Не удалось прочитать локальный запрос. Данные не заменены.', retry: 'Повторить запрос', verify: 'Сверить с облаком', checking: 'Проверка…', verified: 'При проверке локальная и облачная версии совпали.', retained: 'Совпадение не подтверждено. Данные и запрос не удалены и не заменены.', retryResult: 'Попытка повтора завершена. Проверьте статус выше.' },
  zh: { title: '账单同步', loading: '正在读取本地状态…', none: '没有待处理的本地保存请求。', pending: '保存请求尚未确认。可以重试原请求。', saved: '保存已确认。请核对当前云端账单。', conflict: '版本冲突。本地数据和请求均已保留。', rejected: '请求被拒绝。本地数据已保留。', unreadable: '无法读取本地保存请求。不会替换数据。', retry: '重试保存请求', verify: '核对云端账单', checking: '正在检查…', verified: '本次检查中，本地与云端账单一致。', retained: '无法确认一致。未覆盖或删除账单及请求。', retryResult: '重试操作结束，请查看上方状态。' },
} satisfies Record<Locale, Record<string, string>>;

type ReadState = { kind: 'loading' | 'unreadable' } | { kind: 'ready'; entry: FinancialRecoveryEntry | null };
type Message = 'verified' | 'retained' | 'retryResult' | null;

/** Opt-in owner-only recovery. Mounting, storage events and focus never write. */
export function VersionedSaveRecoveryPanel({ ownerId, billId, locale }: { ownerId: string; billId: string; locale: Locale }) {
  const [readState, setReadState] = useState<ReadState>({ kind: 'loading' });
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const scopeRef = useRef<{ valid: () => boolean; busy: boolean } | null>(null);
  const read = useCallback(() => {
    try { setReadState({ kind: 'ready', entry: useBillStore.getState().readVersionedSaveRecovery(billId) }); }
    catch { setReadState({ kind: 'unreadable' }); }
  }, [billId]);
  useEffect(() => {
    const session = captureBillSession();
    let mounted = true;
    const valid = () => {
      const bill = useBillStore.getState().currentBill;
      return mounted && isBillSessionCurrent(session, ownerId) && bill?.id === billId &&
        bill.user_id === ownerId && !bill.isSharedBill;
    };
    const scope = { valid, busy: false };
    scopeRef.current = scope;
    setBusy(false);
    setReadState({ kind: 'loading' });
    setMessage(null);
    const refresh = () => { if (valid() && !scope.busy) { setMessage(null); read(); } };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith('fairshare_financial_outbox_v1:')) refresh();
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener(FINANCIAL_RECOVERY_CHANGE_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      mounted = false;
      scopeRef.current = null;
      window.removeEventListener('focus', refresh);
      window.removeEventListener(FINANCIAL_RECOVERY_CHANGE_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [ownerId, billId, read]);

  const entry = readState.kind === 'ready' ? readState.entry : null;
  const status = readState.kind === 'ready' ? (entry?.status ?? 'none') : readState.kind;
  const copy = COPY[locale];
  const run = async (action: 'retry' | 'verify') => {
    const scope = scopeRef.current;
    if (!scope || !scope.valid() || scope.busy || readState.kind !== 'ready') return;
    const valid = scope.valid;
    if (action === 'retry' && entry?.status !== 'pending') return;
    if (action === 'verify' && entry && entry.status !== 'saved') return;
    scope.busy = true;
    setBusy(true);
    setMessage(null);
    try {
      const store = useBillStore.getState();
      // Pass the displayed request identity, not a new token or a new ID.
      if (action === 'retry' && entry) {
        const result = await store.retryVersionedBillSave(billId, entry.request.requestId);
        if (valid()) setMessage(result ? 'retryResult' : 'retained');
      } else {
        const matched = entry ? await store.reconcileVersionedSave(billId, entry.request.requestId)
          : await store.verifyVersionedBill(billId);
        if (valid()) setMessage(matched ? 'verified' : 'retained');
      }
    } catch { if (valid()) setMessage('retained'); }
    finally {
      scope.busy = false;
      if (valid()) { read(); setBusy(false); }
    }
  };
  return <section className="card p-4 mt-3 space-y-2" aria-label={copy.title} data-financial-recovery={status}>
    <h3 className="font-semibold">{copy.title}</h3>
    <p role="status" className="text-sm text-ink-3">{copy[status]}</p>
    {status === 'pending' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { void run('retry'); }}>{busy ? copy.checking : copy.retry}</button>}
    {(status === 'saved' || status === 'none') && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { void run('verify'); }}>{busy ? copy.checking : copy.verify}</button>}
    {message && <p role="status" className="text-sm">{copy[message]}</p>}
  </section>;
}
