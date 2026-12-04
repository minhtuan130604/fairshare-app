import { useState, useRef, useEffect } from 'react';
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

type Share = { id: string; receiver_id: string; name: string };
const PAGE = 50;

// Mounted only for the owner and keyed by owner/bill/modal lifetime by ShareModal.
export function BillShareAccess({ billId, ownerId }: { billId: string; ownerId: string }) {
  const { locale } = useLocale();
  const copy = COPY[locale];
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Share[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const pending = useRef(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const valid = (session: number) => live.current && isBillSessionCurrent(session, ownerId) &&
    useAuthStore.getState().user?.id === ownerId && useBillStore.getState().currentBill?.id === billId &&
    !useBillStore.getState().currentBill?.isSharedBill;

  const load = async (after?: string) => {
    const client = supabase;
    if (!client || pending.current) return;
    const session = captureBillSession();
    if (!valid(session)) return;
    pending.current = true; setBusy(true); setError(false);
    try {
      let query = client.from('bill_shares').select('id,receiver_id')
        .eq('bill_id', billId).eq('sender_id', ownerId).order('id').limit(PAGE + 1);
      if (after) query = query.gt('id', after);
      const { data, error } = await bounded(query);
      if (!valid(session)) return;
      if (error || !Array.isArray(data)) throw error || new Error('Invalid share list');
      const page = data.slice(0, PAGE).filter(row => typeof row.id === 'string' && typeof row.receiver_id === 'string');
      const names = new Map<string, string>();
      if (page.length) {
        const result = await bounded(client.rpc('fairshare_get_account_identities', {
          p_account_ids: page.map(row => row.receiver_id),
        }));
        if (!valid(session)) return;
        if (!result.error && Array.isArray(result.data)) for (const profile of result.data) {
          if (typeof profile?.id === 'string' && typeof profile.display_name === 'string') names.set(profile.id, profile.display_name);
        }
      }
      const next = page.map(row => ({ ...row, name: names.get(row.receiver_id) || `${copy.account} ${row.receiver_id.slice(0, 8)}` }));
      setRows(old => after ? [...old, ...next.filter(row => !old.some(item => item.id === row.id))] : next);
      setMore(data.length > PAGE);
    } catch { if (valid(session)) setError(true); }
    finally { pending.current = false; if (valid(session)) setBusy(false); }
  };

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
    } catch { if (valid(session)) setError(true); }
    finally { pending.current = false; if (valid(session)) setBusy(false); }
  };

  return <div className="rounded-xl border border-line p-3 space-y-2">
    <button type="button" className="text-sm font-semibold text-accent" disabled={busy} aria-expanded={open} onClick={() => {
      if (open) { setOpen(false); setConfirm(null); } else { setOpen(true); void load(); }
    }}>{open ? copy.close : copy.manage}</button>
    {open && <div className="space-y-2">
      {busy && <p role="status" className="text-xs text-ink-3">{copy.loading}</p>}
      {error && <p role="alert" className="text-xs text-rose-500">{copy.error}</p>}
      {!busy && !error && !rows.length && !more && <p className="text-xs text-ink-3">{copy.empty}</p>}
      {rows.map(row => <div key={row.id} className="space-y-2 rounded-lg bg-surface-2 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-sm">{row.name}</span>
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
