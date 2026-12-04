import { useState, useRef, useEffect, useCallback } from 'react';
import { ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { bounded } from '../../store/saveQueue';
import { captureBillSession, isBillSessionCurrent, useBillStore } from '../../store/useBillStore';
import { useLocale } from '../../hooks/useLocale';
import { useAuthStore } from '../../store/useAuthStore';

const COPY = {
  vi: { manage: 'Quản lý quyền truy cập', close: 'Thu gọn', empty: 'Chưa chia sẻ trực tiếp cho ai.', remove: 'Thu hồi', confirm: 'Thu hồi quyền xem của người này?', cancel: 'Hủy', loading: 'Đang tải…', error: 'Không thể cập nhật quyền truy cập. Vui lòng thử lại.', more: 'Xem thêm', account: 'Tài khoản' },
  en: { manage: 'Manage access', close: 'Collapse', empty: 'No direct recipients yet.', remove: 'Revoke', confirm: 'Revoke access for this recipient?', cancel: 'Cancel', loading: 'Loading…', error: 'Could not update access. Please retry.', more: 'Show more', account: 'Account' },
  ru: { manage: 'Управление доступом', close: 'Свернуть', empty: 'Получателей пока нет.', remove: 'Отозвать', confirm: 'Отозвать доступ получателя?', cancel: 'Отмена', loading: 'Загрузка…', error: 'Не удалось обновить доступ. Повторите попытку.', more: 'Показать ещё', account: 'Аккаунт' },
  zh: { manage: '管理访问权限', close: '收起', empty: '暂无直接接收者。', remove: '撤销', confirm: '撤销此接收者的访问权限？', cancel: '取消', loading: '加载中…', error: '无法更新访问权限，请重试。', more: '显示更多', account: '账号' },
} as const;

type Share = { id: string; receiver_id: string; name: string; avatar?: string };
const PAGE = 50;

// Mounted only for the owner and keyed by owner/bill/modal lifetime by ShareModal.
export function BillShareAccess({ billId, ownerId }: { billId: string; ownerId: string }) {
  const { locale } = useLocale();
  const copy = COPY[locale];
  const revision = useBillStore(state => state.shareAccessRevision);
  const loaded = useRef<{ revision: number; time: number } | null>(null);
  const attempted = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Share[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const pending = useRef(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const valid = useCallback((session: number) => live.current && isBillSessionCurrent(session, ownerId) &&
    useAuthStore.getState().user?.id === ownerId && useBillStore.getState().currentBill?.id === billId &&
    !useBillStore.getState().currentBill?.isSharedBill, [ownerId, billId]);

  const load = useCallback(async (after?: string) => {
    const client = supabase;
    if (!client || pending.current) return;
    const session = captureBillSession();
    if (!valid(session)) return;
    const requestRevision = useBillStore.getState().shareAccessRevision;
    attempted.current = requestRevision;
    pending.current = true; setBusy(true); setError(false);
    try {
      const { data, error } = await bounded(client.rpc('fairshare_list_bill_share_access', {
        p_bill_id: billId, p_after: after ?? null,
      }));
      if (!valid(session)) return;
      if (error || !Array.isArray(data)) throw error || new Error('Invalid share list');
      const page = data.slice(0, PAGE).filter(row => typeof row?.id === 'string' && typeof row.receiver_id === 'string');
      if (requestRevision !== useBillStore.getState().shareAccessRevision) return;
      const next: Share[] = page.map(row => ({
        id: row.id, receiver_id: row.receiver_id,
        name: typeof row.display_name === 'string' && row.display_name.trim() ? row.display_name : `${copy.account} ${row.receiver_id.slice(0, 8)}`,
        avatar: typeof row.avatar_url === 'string' && /^https:\/\//i.test(row.avatar_url) ? row.avatar_url : undefined,
      }));
      loaded.current = { revision: requestRevision, time: Date.now() };
      setRows(old => after ? [...old, ...next.filter(row => !old.some(item => item.id === row.id))] : next);
      setMore(data.length > PAGE);
    } catch { if (valid(session)) setError(true); }
    finally { pending.current = false; if (valid(session)) setBusy(false); }
  }, [billId, copy.account, valid]);

  // Keep the loaded rows while collapsed. Refresh on a successful share mutation
  // or after a short freshness window, never on every toggle.
  useEffect(() => {
    if (open && !busy && attempted.current !== revision) void load();
  }, [open, revision, busy, load]);

  const revoke = async (id: string) => {
    const client = supabase;
    if (!client || pending.current) return;
    const session = captureBillSession();
    if (!valid(session)) return;
    pending.current = true; setBusy(true); setError(false);
    try {
      const { data, error } = await bounded(client.rpc('fairshare_remove_bill_share', { p_share_id: id }));
      if (!valid(session)) return;
      if (error || typeof data !== 'boolean') throw error || new Error('Invalid revoke response');
      setRows(old => old.filter(row => row.id !== id)); setConfirm(null);
      if (loaded.current) loaded.current.time = Date.now();
    } catch { if (valid(session)) setError(true); }
    finally { pending.current = false; if (valid(session)) setBusy(false); }
  };

  return <div className="rounded-xl border border-line p-3 space-y-2">
    <button type="button" className="flex min-h-10 w-full items-center gap-2 text-left text-sm font-semibold text-accent" disabled={busy} aria-expanded={open} onClick={() => {
      if (open) { setOpen(false); setConfirm(null); } else {
        if (!loaded.current || loaded.current.revision !== revision || Date.now() - loaded.current.time > 30_000 || error) attempted.current = null;
        setOpen(true);
      }
    }}><ShieldCheck size={18} className="shrink-0" /><span className="min-w-0 flex-1">{copy.manage}</span>{open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
    {open && <div className="space-y-2">
      {busy && !rows.length && <p role="status" className="text-xs text-ink-3">{copy.loading}</p>}
      {error && <p role="alert" className="text-xs text-rose-500">{copy.error}</p>}
      {!busy && !error && !rows.length && !more && <p className="text-xs text-ink-3">{copy.empty}</p>}
      {rows.map(row => <div key={row.id} className="space-y-2 rounded-lg bg-surface-2 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/15 text-xs font-semibold text-accent">
            {row.name.trim().slice(0, 1).toUpperCase() || "?"}
            {row.avatar && <img key={row.avatar} src={row.avatar} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={event => { event.currentTarget.style.display = "none"; }} />}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm">{row.name}</span>
          {confirm !== row.id && <button type="button" className="shrink-0 text-xs text-rose-500" disabled={busy} onClick={() => setConfirm(row.id)}>{copy.remove}</button>}
        </div>
        {confirm === row.id && <div className="space-y-2 text-xs"><p>{copy.confirm}</p><div className="flex justify-end gap-3">
          <button type="button" disabled={busy} onClick={() => setConfirm(null)}>{copy.cancel}</button>
          <button type="button" className="font-semibold text-rose-500" disabled={busy} onClick={() => void revoke(row.id)}>{copy.remove}</button>
        </div></div>}
      </div>)}
      {more && <button type="button" disabled={busy} className="text-xs font-semibold text-accent" onClick={() => void load(rows[rows.length - 1]?.id)}>{copy.more}</button>}
    </div>}
  </div>;
}
