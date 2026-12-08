import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createAdminExpansionService, type Broadcast, type Drafts, type Locale, type DisplayType, type Translation } from '../../lib/adminExpansionService';
import type { AdminUserRow } from '../../lib/adminModels';
import { supabase } from '../../lib/supabase';
import { isValidUUID } from '../../utils/isValidUUID';
import { t } from '../../hooks/useLocale';

const languages = ['vi','en','ru','zh'] as const;
const names = {vi:'Tiếng Việt',en:'English',ru:'Русский',zh:'中文'};
const types = ['standard','announcement','important','critical'] as const;
const copy = {
  vi: ['Ngôn ngữ nguồn','Ngôn ngữ dự phòng','Kiểu hiển thị','Người nhận','Toàn hệ thống','Người được chọn','Tìm tài khoản đã tải','Dịch AI (ghi đè bản dịch khác)','Xem trước','Quay lại','Xác nhận gửi','Chưa xác nhận kết quả gửi. Thử lại cùng yêu cầu, không tạo yêu cầu mới.','Thử lại cùng yêu cầu','Dịch thất bại. Nội dung cũ được giữ.','Dùng bản dự phòng','Thông thường','Toast','Quan trọng','Khẩn cấp','Cần xác nhận đã đọc','Kiểm tra nội dung và người nhận','Đang xử lý…'],
  en: ['Source language','Fallback language','Display type','Audience','All accounts','Selected accounts','Search loaded accounts','AI translate (replace other drafts)','Preview','Back','Confirm send','Send outcome unconfirmed. Retry the same request, not a new one.','Retry same request','Translation failed. Drafts retained.','Using fallback','Standard','Toast','Important','Critical','Requires acknowledgment','Review content and recipients','Processing…'],
  ru: ['Исходный язык','Резервный язык','Тип показа','Получатели','Все аккаунты','Выбранные аккаунты','Поиск загруженных аккаунтов','Перевести ИИ (заменить переводы)','Предпросмотр','Назад','Подтвердить отправку','Отправка не подтверждена. Повторите тот же запрос.','Повторить запрос','Перевод не удался. Черновики сохранены.','Резервный текст','Обычное','Toast','Важное','Критическое','Требует подтверждения','Проверьте текст и получателей','Обработка…'],
  zh: ['源语言','备用语言','显示类型','接收对象','全部账号','选定账号','搜索已加载账号','AI 翻译（替换其他草稿）','预览','返回','确认发送','发送结果未确认，请重试同一请求。','重试同一请求','翻译失败，已保留草稿。','使用备用文本','普通','Toast','重要','紧急','需要确认','检查内容和接收对象','处理中…'],
} satisfies Record<Locale,string[]>;
const empty: Translation = {title:'',description:''};
const complete = (d: Translation | undefined) => !!d?.title.trim() && !!d.description.trim() && Array.from(d.title.trim()).length <= 200 && Array.from(d.description.trim()).length <= 4000;
const recoveryError = {
  vi: 'Không thể lưu yêu cầu gửi trong phiên này. Hãy bật bộ nhớ phiên rồi thử lại.',
  en: 'Unable to save this send request. Enable session storage and try again.',
  ru: 'Не удалось сохранить запрос. Разрешите хранилище сеанса и повторите попытку.',
  zh: '无法保存发送请求。请启用会话存储后重试。',
};

function recoverPending(key: string): Broadcast | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Broadcast | null;
    if (!value || typeof value.requestId !== 'string' || !isValidUUID(value.requestId)
      || !languages.includes(value.sourceLocale) || !languages.includes(value.fallbackLocale)
      || !types.includes(value.displayType) || !value.i18n
      || !complete(value.i18n[value.sourceLocale]) || !complete(value.i18n[value.fallbackLocale])
      || !Object.entries(value.i18n).every(([language, draft]) => languages.some(l => l === language) && complete(draft))) return null;
    if (value.scope === 'all') return value.recipientIds === null ? value : null;
    if (value.scope !== 'selected' || !Array.isArray(value.recipientIds) || !value.recipientIds.length
      || value.recipientIds.length > 1000 || !value.recipientIds.every(id => typeof id === 'string' && isValidUUID(id))) return null;
    return value;
  } catch {
    return null;
  }
}

type Props = {owner:string; locale:Locale; users:AdminUserRow[]; busy:boolean; begin:()=>null|(()=>boolean); finish:(current:()=>boolean)=>void; onClose:()=>void; onSent:(count:number)=>void};
export function AdminBroadcastComposer({owner,locale,users,busy,begin,finish,onClose,onSent}:Props) {
  const c = copy[locale];
  const storageKey = `fairshare_admin_broadcast_pending_v1_${owner}`;
  const [recovered] = useState(() => recoverPending(storageKey));
  const [source,setSource] = useState<Locale>(locale);
  const [fallback,setFallback] = useState<Locale>(locale);
  const [editing,setEditing] = useState<Locale>(locale);
  const [drafts,setDrafts] = useState<Drafts>({});
  const [scope,setScope] = useState<'all'|'selected'>('all');
  const [ids,setIds] = useState<string[]>([]);
  const [search,setSearch] = useState('');
  const [display,setDisplay] = useState<DisplayType>('standard');
  const [preview,setPreview] = useState<Broadcast|null>(recovered);
  const [uncertain,setUncertain] = useState(!!recovered);
  const [error,setError] = useState(recovered ? c[11] : '');
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const blockedRef = useRef(busy || uncertain);
  closeRef.current = onClose;
  blockedRef.current = busy || uncertain;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !blockedRef.current) { event.preventDefault(); closeRef.current(); }
      if (event.key !== 'Tab') return;
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])') ?? []).filter(element => element.getClientRects().length > 0);
      if (!controls.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
      else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); if (previous?.isConnected) previous.focus(); };
  }, []);
  const lock = useRef(false);
  const frozen = useRef<Broadcast|null>(recovered);
  const valid = complete(drafts[source]) && complete(drafts[fallback]) && Object.values(drafts).every(d=>!d.title.trim()&&!d.description.trim()||complete(d)) && (scope==='all'||ids.length>0&&ids.length<=1000);
  const field = (key:keyof Translation,value:string) => setDrafts(old=>({...old,[editing]:{...(old[editing]??empty),[key]:value}}));
  const translate = async () => {
    if (!supabase || lock.current || !complete(drafts[source])) return;
    const current=begin(); if (!current) return;
    lock.current=true; setError('');
    try { const result=await createAdminExpansionService(supabase,current).translate({sourceLocale:source,targetLocales:languages.filter(l=>l!==source),source:drafts[source]!}); if(current())setDrafts(old=>({...old,...result})); }
    catch {if(current())setError(c[13]);} finally {lock.current=false;finish(current);}
  };
  const submit = async (e:FormEvent) => {
    e.preventDefault(); if(lock.current||busy||!supabase) return;
    if(!preview){if(!valid)return;const base={requestId:crypto.randomUUID(),i18n:Object.fromEntries(languages.filter(l=>complete(drafts[l])).map(l=>[l,{title:drafts[l]!.title.trim(),description:drafts[l]!.description.trim()}])),sourceLocale:source,fallbackLocale:fallback,displayType:display};setPreview(scope==='all'?{...base,scope,recipientIds:null}:{...base,scope,recipientIds:[...ids].sort()});return;}
    const current=begin(); if(!current)return;
    const payload = frozen.current ?? preview;
    // Save before dispatch so a reload during an in-flight request can replay the same payload.
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      setError(recoveryError[locale]);
      finish(current);
      return;
    }
    lock.current = true;
    frozen.current = payload;
    setError('');
    try {
      const count = await createAdminExpansionService(supabase,current).broadcast(payload);
      if (current()) {
        try { sessionStorage.removeItem(storageKey); } catch { /* Replay uses the same server idempotency key. */ }
        onSent(count);
      }
    }
    catch {if(current()){setUncertain(true);setError(c[11]);}} finally {lock.current=false;finish(current);}
  };
  const selected = users.filter(u=>ids.includes(u.id));
  return <div ref={dialog} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={t('adminBroadcast',locale)}>
    <form onSubmit={submit} className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto rounded-3xl border border-line bg-surface p-4 sm:p-6 shadow-2xl space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-ink-1">{preview?c[20]:t('adminBroadcast',locale)}</h2><button type="button" disabled={busy||uncertain} onClick={onClose} aria-label={t('close',locale)}>×</button></div>
      {!preview?<fieldset disabled={busy} className="space-y-4 min-w-0">
        <div className="grid sm:grid-cols-2 gap-3"><label>{c[0]}<select className="field w-full" value={source} onChange={e=>{const l=e.target.value as Locale;setSource(l);setEditing(l);}}>{languages.map(l=><option key={l} value={l}>{names[l]}</option>)}</select></label><label>{c[1]}<select className="field w-full" value={fallback} onChange={e=>setFallback(e.target.value as Locale)}>{languages.map(l=><option key={l} value={l}>{names[l]}</option>)}</select></label></div>
        <div className="flex flex-wrap gap-2" role="tablist">{languages.map(l=><button type="button" role="tab" aria-selected={editing===l} key={l} onClick={()=>setEditing(l)} className={`btn ${editing===l?'btn-primary':'btn-secondary'}`}>{names[l]}</button>)}</div>
        <label className="block text-sm">{t('adminBroadcastTitle',locale)}<input className="field w-full" maxLength={200} value={drafts[editing]?.title??''} onChange={e=>field('title',e.target.value)}/></label>
        <label className="block text-sm">{t('adminBroadcastDescription',locale)}<textarea className="field w-full" rows={5} maxLength={4000} value={drafts[editing]?.description??''} onChange={e=>field('description',e.target.value)}/></label>
        <button type="button" className="btn btn-secondary" disabled={!complete(drafts[source])} onClick={()=>void translate()}>{c[7]}</button>
        <label className="block">{c[2]}<select className="field w-full" value={display} onChange={e=>setDisplay(e.target.value as DisplayType)}>{types.map((v,i)=><option key={v} value={v}>{c[15+i]}</option>)}</select></label>
        {display==='critical'&&<p className="text-sm font-semibold text-ink-1">{c[19]}</p>}
        <label className="block">{c[3]}<select className="field w-full" value={scope} onChange={e=>setScope(e.target.value as 'all'|'selected')}><option value="all">{c[4]}</option><option value="selected">{c[5]}</option></select></label>
        {scope==='selected'&&<div className="space-y-2"><input className="field w-full" placeholder={c[6]} value={search} onChange={e=>setSearch(e.target.value)}/><p>{ids.length} / 1000</p><div className="max-h-44 overflow-y-auto border border-line rounded-xl p-2">{users.filter(u=>u.id&&`${u.display_name} ${u.email}`.toLowerCase().includes(search.toLowerCase())).map(u=><label key={u.id} className="flex gap-2 items-center py-1 break-all"><input type="checkbox" checked={ids.includes(u.id)} disabled={!ids.includes(u.id)&&ids.length>=1000} onChange={e=>setIds(old=>e.target.checked?[...old,u.id]:old.filter(id=>id!==u.id))}/>{u.display_name} · {u.email}</label>)}</div></div>}
      </fieldset>:<div className="space-y-3"><p className="font-semibold">{preview.scope==='all'?c[4]:`${c[5]}: ${preview.recipientIds.length}`} · {c[15+types.indexOf(preview.displayType)]}</p>{preview.scope==='selected'&&<ul className="max-h-32 overflow-auto text-sm break-all">{preview.recipientIds.map(id=><li key={id}>{selected.find(u=>u.id===id)?.email||id}</li>)}</ul>}{languages.map(l=>{const d=preview.i18n[l]??preview.i18n[preview.fallbackLocale]!;return <article key={l} className="rounded-xl border border-line p-3 break-words"><p className="text-xs text-ink-3">{names[l]} {!preview.i18n[l]&&`· ${c[14]} (${names[preview.fallbackLocale]})`}</p><h3 className="font-semibold">{d.title}</h3><p className="whitespace-pre-wrap text-sm">{d.description}</p></article>;})}{!uncertain&&<button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setPreview(null)}>{c[9]}</button>}</div>}
      {error&&<p role="alert" className="text-sm text-red-500">{error}</p>}
      <button type="submit" disabled={busy||(!preview&&!valid)} className="btn btn-primary w-full">{busy?c[21]:uncertain?c[12]:preview?c[10]:c[8]}</button>
    </form>
  </div>;
}
