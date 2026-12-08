import { useEffect, useState } from 'react';
import { createAdminExpansionService, type Locale, type Metrics } from '../../lib/adminExpansionService';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';

const copy = {
  vi: { title: 'Tăng trưởng & hoạt động', signup: 'Đăng ký mới', active: 'Hoạt động', previous: 'Kỳ trước', missing: 'Chưa đủ dữ liệu', partial: 'UTC · Hôm nay chưa kết thúc. Hoạt động chỉ có dữ liệu từ khi bắt đầu ghi nhận.', basis: 'Đăng ký tính tài khoản hiện còn tồn tại, không gồm khách.', loading: 'Đang tải thống kê…', error: 'Không tải được thống kê.', retry: 'Thử lại', range: 'Khoảng thời gian', days: 'ngày' },
  en: { title: 'Growth & activity', signup: 'New signups', active: 'Active users', previous: 'Previous period', missing: 'Insufficient coverage', partial: 'UTC · Today is partial. Activity coverage begins when collection starts.', basis: 'Signups count existing non-guest accounts only.', loading: 'Loading metrics…', error: 'Metrics unavailable.', retry: 'Retry', range: 'Date range', days: 'days' },
  ru: { title: 'Рост и активность', signup: 'Регистрации', active: 'Активные', previous: 'Прошлый период', missing: 'Недостаточно данных', partial: 'UTC · Сегодняшний день не завершён. Активность учитывается с начала сбора.', basis: 'Только существующие аккаунты, без гостей.', loading: 'Загрузка…', error: 'Статистика недоступна.', retry: 'Повторить', range: 'Период', days: 'дней' },
  zh: { title: '增长与活跃度', signup: '新增注册', active: '活跃用户', previous: '上一周期', missing: '数据不足', partial: 'UTC · 今天尚未结束。活跃数据从采集开始时计算。', basis: '注册仅统计现存非访客账号。', loading: '正在加载统计…', error: '统计暂不可用。', retry: '重试', range: '时间范围', days: '天' },
} satisfies Record<Locale, Record<string, string>>;
export function AdminActivityPanel({ locale, owner, refresh }: { locale: Locale; owner: string; refresh: number }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ owner: string; epoch: number; token: string | undefined; days: number; retry: number; refresh: number; data: Metrics | null } | null>(null);
  const epoch = captureIdentitySession().epoch;
  const token = useAuthStore(state => state.session?.access_token);
  const transitioning = useAuthStore(state => state.isTransitioning);
  useEffect(() => {
    const session = captureIdentitySession();
    let live = true;
    const current = () => live && session.owner === owner && session.current() && useAuthStore.getState().session?.access_token === token && !useAuthStore.getState().isTransitioning;
    const client = supabase;
    if (client && current()) {
      void createAdminExpansionService(client, current).activityMetrics(days).then(data => {
        if (current()) setResult({ owner, epoch, token, days, retry, refresh, data });
      }).catch(() => { if (current()) setResult({ owner, epoch, token, days, retry, refresh, data: null }); });
    } else if (!client && current()) {
      setResult({ owner, epoch, token, days, retry, refresh, data: null });
    }
    return () => { live = false; };
  }, [owner, epoch, token, transitioning, days, retry, refresh]);
  const labels = copy[locale];
  const ready = !transitioning && result?.owner === owner && result.epoch === epoch && result.token === token && result.days === days && result.retry === retry && result.refresh === refresh;
  const data = ready ? result?.data : null;
  const number = (n: number | null) => n === null ? '—' : new Intl.NumberFormat(locale).format(n);
  return <section className="rounded-2xl border border-line bg-surface p-4 sm:p-6 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold text-ink-1">{labels.title}</h2><div className="flex gap-1" role="group" aria-label={labels.range}>{([7,30,90] as const).map(n => <button type="button" key={n} aria-pressed={days === n} className={`rounded-lg px-3 py-2 text-xs ${days === n ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-ink-2'}`} onClick={() => setDays(n)}>{n} {labels.days}</button>)}</div></div>
    {!ready ? <p role="status" className="text-sm text-ink-3">{labels.loading}</p> : !data ? <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-ink-2">{labels.error}<button className="btn btn-secondary" onClick={() => setRetry(n => n + 1)}>{labels.retry}</button></div> : <>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{([1,7,30] as const).map((n,i) => <div key={n} className="rounded-xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{['DAU','WAU','MAU'][i]}</p><p className="mt-1 text-2xl font-bold text-ink-1">{number(data.active_windows[`${n}_current`])}</p><p className="text-xs text-ink-3">{data.active_windows[`${n}_current`] === null ? labels.missing : `${labels.previous}: ${number(data.active_windows[`${n}_previous`])}`}</p></div>)}
      {([1,7,30] as const).map(n => <div key={`s${n}`} className="rounded-xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{labels.signup} · {n} {labels.days}</p><p className="mt-1 text-2xl font-bold text-ink-1">{number(data.signup_windows[`${n}_current`])}</p><p className="text-xs text-ink-3">{labels.previous}: {number(data.signup_windows[`${n}_previous`])}</p></div>)}</div>
      <div className="grid xl:grid-cols-2 gap-3">
        {(['signups','active'] as const).map(key => {
          const peak = Math.max(1, ...data.daily.map(d => d[key] ?? 0));
          const available = data.daily.some(d => d[key] !== null);
          return <div key={key} className="min-w-0 rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold text-ink-1">{key === 'signups' ? labels.signup : labels.active}</h3>
            {!available ? <p className="h-40 flex items-center justify-center text-xs text-ink-3">{labels.missing}</p> : <div className="overflow-x-auto mt-3"><div className="flex h-40 items-end gap-1 border-b border-line" style={{ minWidth: days * 8 }} aria-hidden="true">{data.daily.map(d => <div key={d.day} className="flex flex-1 items-end h-full" title={`${d.day}: ${number(d[key])}`}><div className={`w-full rounded-t ${d[key] === null ? 'border-b-2 border-dashed border-line' : 'bg-accent'}`} style={{ height: d[key] === null ? '3px' : `${d[key] / peak * 100}%` }}/></div>)}</div></div>}
            <div className="flex justify-between gap-2 text-[10px] text-ink-3 mt-2"><span>{data.daily[0]?.day}</span><span>{data.daily.at(-1)?.day}</span></div>
          </div>;
        })}
      </div>
      <details className="text-xs text-ink-2"><summary className="cursor-pointer">{labels.signup} / {labels.active}</summary><div className="max-h-64 overflow-auto"><table className="w-full text-left"><thead><tr><th>UTC</th><th>{labels.signup}</th><th>{labels.active}</th></tr></thead><tbody>{data.daily.map(d => <tr key={d.day}><td>{d.day}</td><td>{number(d.signups)}</td><td>{number(d.active)}</td></tr>)}</tbody></table></div></details>
      <p className="text-xs text-ink-3">{labels.partial} {labels.basis}</p>
    </>}
  </section>;
}
