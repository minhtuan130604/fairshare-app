// P11C.1: transport contract for SQL256–265. No UI or automatic writes.
import type { Locale } from '../i18n/locale';
export type { Locale } from '../i18n/locale';
export type Translation = { title: string; description: string };
export type Drafts = Partial<Record<Locale, Translation>>;
export type DisplayType = 'standard' | 'announcement' | 'important' | 'critical';
export type Role = 'user' | 'admin';
export type QueueType = 'support' | 'bug' | 'feedback';
export type Status = 'pending' | 'in_progress' | 'resolved' | 'closed';
export type Priority = 'low' | 'normal' | 'high' | 'critical';
export type Broadcast = { requestId: string; i18n: Drafts; sourceLocale: Locale; fallbackLocale: Locale; displayType: DisplayType } & ({ scope: 'all'; recipientIds: null } | { scope: 'selected'; recipientIds: string[] });
export type TranslationRequest = { sourceLocale: Locale; targetLocales: Locale[]; source: Translation };
export type QueueFilters = { type: QueueType; status: Status | null; priority: Priority | null; limit: number; offset: number };
export type Ticket = { id: string; user_id: string | null; user_email: string | null; user_name: string | null; type: QueueType; message: string; rating: number | null; status: Status | null; priority: Priority; admin_reply: string | null; replied_at: string | null; created_at: string | null };
export type WindowKey = `${1 | 7 | 30}_${'current' | 'previous'}`;
export type Metrics = { timezone: 'UTC'; as_of: string; collection_started_at: string; first_full_day: string; current_day_partial: true; signup_basis: 'existing_non_guest_accounts'; active_windows: Record<WindowKey, number | null>; signup_windows: Record<WindowKey, number>; daily: {day: string; active: number | null; signups: number}[] };
type Result = { data: unknown; error: unknown };
export interface AdminTransport {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Result>;
  functions: { invoke(name: string, options: { body: TranslationRequest }): PromiseLike<Result> };
}
export class AdminRequestError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const str = (v: unknown): v is string => typeof v === 'string';
const nullableStr = (v: unknown) => v === null || str(v);
const member = <T extends string>(v: unknown, values: readonly T[]): v is T => typeof v === 'string' && values.includes(v as T);
const statuses = ['pending','in_progress','resolved','closed'] as const;
const priorities = ['low','normal','high','critical'] as const;
const types = ['support','bug','feedback'] as const;
const invalid = (): never => { throw new AdminRequestError('INVALID_RESPONSE'); };
function ticket(v: unknown): Ticket {
  if (!obj(v) || !str(v.id) || !nullableStr(v.user_id) || !nullableStr(v.user_email) || !nullableStr(v.user_name) || !member(v.type, types) || !str(v.message) || !(v.rating === null || (count(v.rating) && v.rating >= 1 && v.rating <= 5)) || !(v.status === null || member(v.status,statuses)) || !member(v.priority,priorities) || !nullableStr(v.admin_reply) || !nullableStr(v.replied_at) || !nullableStr(v.created_at)) return invalid();
  return v as Ticket;
}
function metrics(v: unknown, days: number): Metrics {
  if (!obj(v) || v.timezone !== 'UTC' || v.signup_basis !== 'existing_non_guest_accounts' || v.current_day_partial !== true || !str(v.as_of) || !str(v.collection_started_at) || !str(v.first_full_day) || !obj(v.active_windows) || !obj(v.signup_windows) || !Array.isArray(v.daily) || v.daily.length !== days) return invalid();
  for (const n of [1,7,30]) for (const period of ['current','previous']) {
    const k = `${n}_${period}`;
    if (!(v.active_windows[k] === null || count(v.active_windows[k])) || !count(v.signup_windows[k])) return invalid();
  }
  if (!v.daily.every(d => obj(d) && str(d.day) && (d.active === null || count(d.active)) && count(d.signups))) return invalid();
  return v as Metrics;
}
function code(error: unknown): string {
  if (obj(error) && typeof error.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)) return error.code;
  return 'REQUEST_FAILED';
}
// Caller supplies a predicate bound to the initiating auth session, not just a user ID.
// A timeout is an uncertain write outcome; callers must refresh or reuse the same broadcast request ID.
export function createAdminExpansionService(client: AdminTransport, current: () => boolean, timeoutMs = 15000) {
  const check = () => { if (!current()) throw new AdminRequestError('STALE_SESSION'); };
  async function run(start: () => PromiseLike<Result>, ms = timeoutMs): Promise<unknown> {
    check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([Promise.resolve(start()), new Promise<never>((_, reject) => {timer = setTimeout(() => reject(new AdminRequestError('TIMEOUT')), ms);})]);
      check();
      if (result.error) throw new AdminRequestError(code(result.error));
      return result.data;
    } catch (e) { check(); throw e instanceof AdminRequestError ? e : new AdminRequestError('REQUEST_FAILED'); }
    finally { if (timer !== undefined) clearTimeout(timer); }
  }
  const rpc = (name: string, args?: Record<string, unknown>) => run(() => client.rpc(name,args));
  return {
    async broadcast(input: Broadcast) {
      const v = await rpc('fairshare_admin_broadcast_v2',{p_request_id:input.requestId,p_i18n:input.i18n,p_source_locale:input.sourceLocale,p_fallback_locale:input.fallbackLocale,p_scope:input.scope,p_recipient_ids:input.recipientIds,p_display_type:input.displayType});
      return count(v) ? v : invalid();
    },
    async translate(input: TranslationRequest): Promise<Drafts> {
      const v = await run(() => client.functions.invoke('admin-translate-notification',{body:input}),60000);
      if (!obj(v) || !obj(v.drafts) || Object.keys(v.drafts).length !== input.targetLocales.length) return invalid();
      const drafts: Drafts = {};
      for (const locale of input.targetLocales) {
        const d = v.drafts[locale];
        if (!obj(d) || Object.keys(d).length !== 2 || !str(d.title) || !str(d.description) || !d.title.trim() || !d.description.trim() || Array.from(d.title).length > 200 || Array.from(d.description).length > 4000 || /[\u0000\uD800-\uDFFF]/u.test(d.title+d.description)) return invalid();
        drafts[locale] = {title:d.title,description:d.description};
      }
      return drafts;
    },
    async setRole(id: string, expected: Role, next: Role): Promise<Role> {
      const v = await rpc('fairshare_admin_set_role',{p_target_user_id:id,p_expected_role:expected,p_new_role:next});
      return v === next ? next : invalid();
    },
    async activityMetrics(days: 7 | 30 | 90) { return metrics(await rpc('fairshare_admin_activity_metrics',{p_days:days}),days); },
    async recordActivity() { const v = await rpc('fairshare_record_activity_day'); return typeof v === 'boolean' ? v : invalid(); },
    async acknowledge(id: string) { const v = await rpc('fairshare_acknowledge_notification',{p_notification_id:id}); return str(v) && Number.isFinite(Date.parse(v)) ? v : invalid(); },
    async queue(f: QueueFilters) {
      const v = await rpc('fairshare_admin_support_queue',{p_type:f.type,p_status:f.status,p_priority:f.priority,p_limit:f.limit,p_offset:f.offset});
      if (!obj(v) || !count(v.total) || !Array.isArray(v.items) || v.items.length > f.limit || v.items.length > v.total) return invalid();
      return {total:v.total,items:v.items.map(ticket)};
    },
    async triage(id: string, expectedStatus: Status | null, expectedPriority: Priority, status: Status, priority: Priority) {
      const v = await rpc('fairshare_admin_triage_support',{p_id:id,p_expected_status:expectedStatus,p_expected_priority:expectedPriority,p_status:status,p_priority:priority});
      if (!obj(v) || v.id !== id || v.status !== status || v.priority !== priority) return invalid();
      return {id,status,priority};
    },
    async reply(id: string, expectedStatus: 'pending' | 'in_progress', reply: string) {
      const v = await rpc('fairshare_admin_reply_support',{p_id:id,p_expected_status:expectedStatus,p_reply:reply});
      if (!obj(v) || v.id !== id || v.status !== 'resolved' || !str(v.admin_reply) || !str(v.replied_at)) return invalid();
      return {id,status:'resolved' as const,admin_reply:v.admin_reply,replied_at:v.replied_at};
    },
  };
}
