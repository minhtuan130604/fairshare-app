import { useEffect, useRef, useState } from 'react';
import { createAdminExpansionService, type Locale, type Ticket, type QueueType, type Status, type Priority } from '../../lib/adminExpansionService';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';

const types = ['support', 'bug', 'feedback'] as const;
const statuses = ['pending', 'in_progress', 'resolved', 'closed'] as const;
const priorities = ['low', 'normal', 'high', 'critical'] as const;
const limit = 30;
const copy = {
  vi: { queues: ['Hỗ trợ','Báo lỗi','Đánh giá'], statuses: ['Chờ phản hồi','Đang xử lý','Đã xử lý','Đã đóng'], priorities: ['Thấp','Bình thường','Cao','Khẩn cấp'], all:'Tất cả', status:'Trạng thái', priority:'Ưu tiên', search:'Tìm trên trang này', refresh:'Làm mới hàng đợi', loading:'Đang tải…', error:'Không tải được hàng đợi.', uncertain:'Thao tác chưa được xác nhận. Làm mới trước khi thử lại.', empty:'Không có yêu cầu phù hợp.', save:'Lưu phân loại', reply:'Gửi trả lời', placeholder:'Nhập phản hồi…', previous:'Trước', next:'Sau', total:'Tổng số', guest:'Khách', unknown:'Chưa xác định' },
  en: { queues: ['Support','Bugs','Reviews'], statuses: ['Pending','In progress','Resolved','Closed'], priorities: ['Low','Normal','High','Critical'], all:'All', status:'Status', priority:'Priority', search:'Search this page', refresh:'Refresh queue', loading:'Loading…', error:'Queue unavailable.', uncertain:'Change not confirmed. Refresh before trying again.', empty:'No matching tickets.', save:'Save triage', reply:'Send reply', placeholder:'Enter reply…', previous:'Previous', next:'Next', total:'Total', guest:'Guest', unknown:'Unknown' },
  ru: { queues: ['Поддержка','Ошибки','Отзывы'], statuses: ['Ожидает','В работе','Решено','Закрыто'], priorities: ['Низкий','Обычный','Высокий','Критический'], all:'Все', status:'Статус', priority:'Приоритет', search:'Поиск на странице', refresh:'Обновить очередь', loading:'Загрузка…', error:'Очередь недоступна.', uncertain:'Изменение не подтверждено. Обновите данные.', empty:'Нет обращений.', save:'Сохранить', reply:'Ответить', placeholder:'Введите ответ…', previous:'Назад', next:'Далее', total:'Всего', guest:'Гость', unknown:'Неизвестно' },
  zh: { queues: ['支持','错误报告','评价'], statuses: ['待处理','处理中','已解决','已关闭'], priorities: ['低','普通','高','紧急'], all:'全部', status:'状态', priority:'优先级', search:'搜索当前页', refresh:'刷新队列', loading:'加载中…', error:'无法加载队列。', uncertain:'操作尚未确认，请先刷新。', empty:'没有匹配请求。', save:'保存分类', reply:'发送回复', placeholder:'输入回复…', previous:'上一页', next:'下一页', total:'总数', guest:'访客', unknown:'未知' },
} satisfies Record<Locale, Record<string, string | string[]>>;

type Page = { items: Ticket[]; total: number };
type Edit = { status: Status; priority: Priority };
export function AdminSupportQueue({ locale, owner, refresh, onMutation }: { locale: Locale; owner: string; refresh: number; onMutation: () => void }) {
  const c = copy[locale];
  const [type, setType] = useState<QueueType>('support');
  const [status, setStatus] = useState<Status | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState<{ key: string; data: Page | null } | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  const epoch = captureIdentitySession().epoch;
  const token = useAuthStore(s => s.session?.access_token);
  const transitioning = useAuthStore(s => s.isTransitioning);
  const key = JSON.stringify([owner, epoch, token, type, status, priority, offset, revision, refresh]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const session = captureIdentitySession();
    let live = true;
    const current = () => live && session.owner === owner && session.current() && useAuthStore.getState().session?.access_token === token && !useAuthStore.getState().isTransitioning;
    if (!current()) return;
    const client = supabase;
    if (!client) { setPage({ key, data: null }); return; }
    void createAdminExpansionService(client, current).queue({ type, status, priority, limit, offset }).then(data => {
      if (!current()) return;
      if (offset > 0 && offset >= data.total) { setOffset(Math.max(0, Math.floor((data.total - 1) / limit) * limit)); return; }
      setPage({ key, data }); setEdits({}); if (!lock.current) setUncertain(false);
    }).catch(() => { if (current()) setPage({ key, data: null }); });
    return () => { live = false; };
  }, [key, owner, type, status, priority, offset, token, transitioning]);
  const data = !transitioning && page?.key === key ? page.data : undefined;
  const reload = () => setRevision(n => n + 1);
  const mutate = async (ticket: Ticket, kind: 'triage' | 'reply') => {
    if (!supabase || lock.current || uncertain || !data?.items.some(row => row.id === ticket.id)) return;
    const edit = edits[ticket.id];
    const text = drafts[ticket.id]?.trim();
    if (kind === 'triage' && !edit) return;
    if (kind === 'reply' && (!text || text.length > 4000 || ticket.admin_reply || (ticket.status !== 'pending' && ticket.status !== 'in_progress'))) return;
    const session = captureIdentitySession();
    const current = () => mounted.current && session.owner === owner && session.current() && useAuthStore.getState().session?.access_token === token && !useAuthStore.getState().isTransitioning;
    if (!current()) return;
    lock.current = true; setBusy(true);
    try {
      const service = createAdminExpansionService(supabase, current);
      if (kind === 'triage' && edit) await service.triage(ticket.id, ticket.status, ticket.priority, edit.status, edit.priority);
      if (kind === 'reply' && text && (ticket.status === 'pending' || ticket.status === 'in_progress')) {
        const result = await service.reply(ticket.id, ticket.status, text);
        if (result.admin_reply !== text) throw new Error('Unconfirmed reply');
        if (current()) setDrafts(prev => ({ ...prev, [ticket.id]: '' }));
      }
      if (current()) { reload(); onMutation(); }
    } catch { if (current()) setUncertain(true); }
    finally { lock.current = false; if (mounted.current && session.current()) { setBusy(false); if (!current()) { setUncertain(true); reload(); } } }
  };
  const query = search.trim().toLocaleLowerCase(locale);
  const visible = data?.items.filter(row => [row.user_name,row.user_email,row.message,row.id].some(value => (value ?? '').toLocaleLowerCase(locale).includes(query))) ?? [];
  const matchLabel = { vi: 'Khớp trên trang này', en: 'Matches on this page', ru: 'Совпадения на странице', zh: '本页匹配数' }[locale];
  const date = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(locale) : '—';
  return <section className="space-y-4 min-w-0">
    <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-surface p-2" role="group" aria-label={c.queues.join(' / ')}>{types.map((value,i) => <button key={value} type="button" disabled={busy} aria-pressed={type===value} onClick={() => {setType(value);setOffset(0);setSearch('');}} className={`rounded-xl px-2 py-3 text-xs sm:text-sm font-semibold ${type===value?'bg-accent-soft text-accent':'text-ink-2'}`}>{c.queues[i]}</button>)}</div>
    <div className="rounded-2xl border border-line bg-surface p-4 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2"><h2 className="font-bold text-ink-1">{c.queues[types.indexOf(type)]}</h2><button className="btn btn-secondary text-xs" disabled={busy} onClick={reload}>{c.refresh}</button></div>
      <input className="field w-full text-sm" aria-label={c.search} placeholder={c.search} value={search} onChange={e=>setSearch(e.target.value)}/>
      <div className="grid grid-cols-2 gap-2"><label className="text-xs text-ink-3">{c.status}<select className="field w-full mt-1" disabled={busy} value={status??''} onChange={e=>{setStatus(e.target.value as Status || null);setOffset(0);}}><option value="">{c.all}</option>{statuses.map((s,i)=><option key={s} value={s}>{c.statuses[i]}</option>)}</select></label><label className="text-xs text-ink-3">{c.priority}<select className="field w-full mt-1" disabled={busy} value={priority??''} onChange={e=>{setPriority(e.target.value as Priority || null);setOffset(0);}}><option value="">{c.all}</option>{priorities.map((p,i)=><option key={p} value={p}>{c.priorities[i]}</option>)}</select></label></div>
      {data && <p role="status" className="text-xs text-ink-3">{query && <>{matchLabel}: {visible.length} · </>}{c.total}: {data.total} · {data.total ? offset+1 : 0}–{Math.min(offset+limit,data.total)}</p>}
    </div>
    {uncertain && <p role="alert" className="text-sm text-rose-500">{c.uncertain}</p>}
    {data===undefined ? <p role="status">{c.loading}</p> : data===null ? <p role="alert">{c.error}</p> : visible.length===0 ? <p className="p-6 text-center text-ink-3">{c.empty}</p> : visible.map(row => {
      const edit = edits[row.id] ?? {status:row.status??'pending',priority:row.priority};
      const disabled = busy || uncertain;
      return <article key={row.id} className="rounded-2xl border border-line bg-surface p-4 space-y-3 min-w-0">
        <div className="flex items-start gap-3"><div className="w-10 h-10 shrink-0 rounded-full bg-accent-soft text-accent grid place-items-center font-semibold">{(row.user_name||row.user_email||c.guest).slice(0,1).toUpperCase()}</div><div className="min-w-0 flex-1"><h3 className="font-semibold text-ink-1 break-words">{row.user_name||c.guest}</h3><p className="text-xs text-ink-3 break-all">{row.user_email??'—'} · {date(row.created_at)}</p></div><div className="text-right shrink-0 text-xs"><p className="font-semibold text-ink-1">{row.status?c.statuses[statuses.indexOf(row.status)]:c.unknown}</p><p className={row.priority==='critical'||row.priority==='high'?'text-rose-500':'text-ink-3'}>{c.priorities[priorities.indexOf(row.priority)]}</p></div></div>
        {row.rating!==null && <p className="text-sm text-amber-500">★ {row.rating}/5</p>}
        <p className="rounded-xl bg-surface-2 p-3 text-sm whitespace-pre-wrap break-words">{row.message}</p>
        <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] items-end gap-2"><label className="text-xs text-ink-3">{c.status}<select className="field w-full mt-1" disabled={disabled} value={edit.status} onChange={e=>setEdits(prev=>({...prev,[row.id]:{...edit,status:e.target.value as Status}}))}>{statuses.map((s,i)=><option key={s} value={s}>{c.statuses[i]}</option>)}</select></label><label className="text-xs text-ink-3">{c.priority}<select className="field w-full mt-1" disabled={disabled} value={edit.priority} onChange={e=>setEdits(prev=>({...prev,[row.id]:{...edit,priority:e.target.value as Priority}}))}>{priorities.map((p,i)=><option key={p} value={p}>{c.priorities[i]}</option>)}</select></label><button className="btn btn-secondary text-xs col-span-2 sm:col-span-1" disabled={disabled || (edit.status===row.status&&edit.priority===row.priority) || !edits[row.id]} onClick={()=>void mutate(row,'triage')}>{c.save}</button></div>
        {row.admin_reply ? <div className="rounded-xl bg-surface-2 p-3"><p className="text-xs text-ink-3">{date(row.replied_at)}</p><p className="text-sm whitespace-pre-wrap break-words">{row.admin_reply}</p></div> : (row.status==='pending'||row.status==='in_progress') && <div className="space-y-2"><textarea rows={3} className="field w-full text-sm" aria-label={c.placeholder} placeholder={c.placeholder} disabled={busy} maxLength={4000} value={drafts[row.id]??''} onChange={e=>setDrafts(prev=>({...prev,[row.id]:e.target.value}))}/><button className="btn btn-primary text-xs" disabled={disabled||!drafts[row.id]?.trim()} onClick={()=>void mutate(row,'reply')}>{c.reply}</button></div>}
      </article>;
    })}
    {data && <div className="flex justify-between gap-2"><button className="btn btn-secondary text-xs" disabled={busy||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-limit))}>{c.previous}</button><button className="btn btn-secondary text-xs" disabled={busy||offset+limit>=data.total||offset+limit>100000} onClick={()=>setOffset(n=>n+limit)}>{c.next}</button></div>}
  </section>;
}
