// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), signUp: vi.fn(), signOut: vi.fn(), update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from, auth: { signUp: mocks.signUp } } }));
vi.mock('../store/saveQueue', () => ({ bounded: (request: unknown) => request }));
vi.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }), t: (key: string) => key }));
vi.mock('../store/useAuthStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create<{ user: { id: string; email: string } | null; isTransitioning: boolean; signOut: () => void }>(() => ({ user: null, isTransitioning: false, signOut: mocks.signOut })) };
});
import { useAuthStore } from '../store/useAuthStore';
import { AdminPage } from './AdminPage';

const actor = { id: 'actor', email: 'actor@example.test' };
const row = (id: string, is_admin: boolean | undefined) => ({ id, email: `${id}@example.test`, display_name: id, is_admin, role: is_admin ? 'admin' : 'user', created_at: '2026-01-01T00:00:00Z' });
const rows = [row('actor', false), row('other-admin', true), row('unknown-role', undefined), row('ordinary', false)];
const ticket = { id: 'ticket', user_id: 'ordinary', user_email: 'ordinary@example.test', user_name: 'Support fixture', type: 'support', message: 'Fixture question', status: 'pending', priority: 'normal', admin_reply: null, replied_at: null, rating: null, created_at: '2026-01-01T00:00:00Z' };
const ok = (data: unknown) => ({ data, error: null });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
let root: Root;
let host: HTMLDivElement;
let previousActEnvironment: unknown;
const button = (text: string) => {
  const element = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(text));
  if (!element) throw new Error(`Missing button: ${text}`);
  return element;
};
const click = async (text: string) => { await act(async () => button(text).click()); };
const enter = async (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const mount = async () => { await act(async () => root.render(<AdminPage />)); };
const calls = (name: string) => mocks.rpc.mock.calls.filter(call => call[0] === name);
const userRow = (id: string) => Array.from(host.querySelectorAll('tbody tr')).find(tr => tr.textContent?.includes(`${id}@example.test`));
const replyInput = () => host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Enter reply…"]')!;
const prepareReply = async () => { await mount(); await click('Support'); await enter(replyInput(), 'Fixture answer'); };
const prepareBroadcast = async () => {
  await mount(); await click('adminBroadcast');
  await enter(host.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'Fixture title');
  await enter(host.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!, 'Fixture body');
  await click('Preview');
  return host.querySelector<HTMLFormElement>('[role="dialog"] form')!;
};

beforeEach(() => {
  sessionStorage.clear();
  previousActEnvironment = (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  for (const mock of Object.values(mocks)) mock.mockReset();
  useAuthStore.setState({ user: actor as never, isTransitioning: false });
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === 'is_app_admin') return ok(useAuthStore.getState().user?.id === actor.id);
    if (name === 'get_admin_overview_stats') return ok({ total_users: rows.length });
    if (name === 'get_admin_users_list_v2') return ok(rows);
    if (name === 'admin_delete_user') return ok(null);
    if (name === 'fairshare_admin_audit_recent') return ok([]);
    if (name === 'fairshare_admin_support_queue') return ok({total:1,items:[ticket]});
    if (name === 'fairshare_admin_reply_support') return ok(null);
    throw new Error(`Unexpected RPC: ${name}`);
  });
  const mutation = { eq: mocks.eq, is: mocks.is, select: mocks.select, maybeSingle: mocks.maybeSingle };
  mocks.eq.mockReturnValue(mutation); mocks.is.mockReturnValue(mutation); mocks.select.mockReturnValue(mutation);
  mocks.update.mockReturnValue(mutation);
  mocks.maybeSingle.mockResolvedValue(ok(null));
  mocks.from.mockImplementation((table: string) => {
    if (table !== 'support_messages') throw new Error(`Unexpected table: ${table}`);
    return { select: () => ({ order: async () => ok([ticket]) }), update: mocks.update };
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  vi.restoreAllMocks();
  if (previousActEnvironment === undefined) delete (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;
  else Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: previousActEnvironment });
});

describe('P5.5C AdminPage security', () => {
  it('does not request privileged data while authorization is pending or denied', async () => {
    const auth = deferred<ReturnType<typeof ok>>();
    mocks.rpc.mockReturnValueOnce(auth.promise);
    await mount();
    expect(host.textContent).toBe('loading');
    expect(calls('get_admin_users_list_v2')).toHaveLength(0);
    await act(async () => auth.resolve(ok(false)));
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(calls('get_admin_overview_stats')).toHaveLength(0);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it('protects other admins and missing membership information', async () => {
    await mount(); await click('Users');
    expect(userRow('other-admin')).toBeDefined();
    expect(userRow('unknown-role')).toBeDefined();
    expect(userRow('other-admin')?.querySelector('button[aria-label="Delete account"]')).toBeNull();
    expect(userRow('unknown-role')?.querySelector('button[aria-label="Delete account"]')).toBeNull();
    expect(userRow('ordinary')?.querySelector('button[aria-label="Delete account"]')).not.toBeNull();
  });
  it('protects the current account even if its row says ordinary user', async () => {
    await mount(); await click('Users');
    expect(userRow('actor')).toBeDefined();
    expect(userRow('actor')?.querySelector('button[aria-label="Delete account"]')).toBeNull();
    expect(calls('admin_delete_user')).toHaveLength(0);
  });
  it('shows details but does not let an ordinary admin grant roles', async () => {
    await mount(); await click('Users');
    await click('ordinary');
    expect(host.querySelector('aside[aria-label="Account details"]')?.textContent).toContain('ordinary@example.test');
    expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent === 'Grant Admin')).toBe(false);
    expect(calls('fairshare_admin_set_role')).toHaveLength(0);
  });
  it('requires explicit confirmation and sends the expected role for a super admin', async () => {
    let targetRole = 'user';
    const fallback = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation(async (name: string, args: unknown) => {
      if (name === 'get_admin_users_list_v2') return ok(rows.map(r => r.id === actor.id ? {...r, role:'super_admin', is_admin:true} : r.id === 'ordinary' ? {...r, role:targetRole,is_admin:targetRole === 'admin'} : r));
      if (name === 'fairshare_admin_set_role') { targetRole='admin'; return ok('admin'); }
      return fallback(name,args);
    });
    await mount(); await click('Users'); await click('ordinary'); await click('Grant Admin');
    expect(calls('fairshare_admin_set_role')).toHaveLength(0);
    await click('Confirm role change');
    expect(calls('fairshare_admin_set_role')).toEqual([['fairshare_admin_set_role',{p_target_user_id:'ordinary',p_expected_role:'user',p_new_role:'admin'}]]);
    expect(userRow('ordinary')?.querySelector('button[aria-label="Delete account"]')).toBeNull();
  });
  it('locks role changes after uncertain response until refresh', async () => {
    const fallback = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation(async (name: string, args: unknown) => {
      if (name === 'get_admin_users_list_v2') return ok(rows.map(r => r.id === actor.id ? {...r, role:'super_admin', is_admin:true} : r));
      if (name === 'fairshare_admin_set_role') return {data:null,error:{code:'40001'}};
      return fallback(name,args);
    });
    await mount(); await click('Users'); await click('ordinary'); await click('Grant Admin'); await click('Confirm role change');
    expect(host.textContent).toContain('Role change not confirmed');
    expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent === 'Grant Admin')).toBe(false);
    await click('Refresh accounts');
    expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent === 'Grant Admin')).toBe(true);
  });
  it('keeps reply draft and pending ticket when no update row is returned', async () => {
    await prepareReply(); await click('Send reply');
    expect(calls('fairshare_admin_reply_support')).toEqual([['fairshare_admin_reply_support',{p_id:ticket.id,p_expected_status:'pending',p_reply:'Fixture answer'}]]);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Change not confirmed');
    expect(replyInput().value).toBe('Fixture answer');
    expect(button('Send reply').disabled).toBe(true);
    await click('Refresh queue');
    expect(replyInput().value).toBe('Fixture answer');
    expect(button('Send reply').disabled).toBe(false);
  });
  it('accepts a confirmed reply and removes the pending reply input', async () => {
    let updated = false;
    const result = { ...ticket,status:'resolved',admin_reply:'Fixture answer',replied_at:'2026-01-02T00:00:00Z' };
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation(async (name: string,args: unknown) => {
      if (name==='fairshare_admin_reply_support') {updated=true;return ok(result);}
      if (name==='fairshare_admin_support_queue') return ok({total:1,items:[updated?result:ticket]});
      return original(name,args);
    });
    await prepareReply(); await click('Send reply');
    expect(replyInput()).toBeNull();
    expect(host.textContent).toContain('Fixture answer');
    expect(host.textContent).toContain('Resolved');
  });
  it('requests separate server queues and pages rather than filtering all tickets locally', async () => {
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation(async (name:string,args:unknown) => name==='fairshare_admin_support_queue' ? ok({total:61,items:[]}) : original(name,args));
    await mount(); await click('Support'); await click('Bugs'); await click('Next');
    expect(calls('fairshare_admin_support_queue').at(-1)).toEqual(['fairshare_admin_support_queue',{p_type:'bug',p_status:null,p_priority:null,p_limit:30,p_offset:30}]);
    await click('Reviews');
    expect(calls('fairshare_admin_support_queue').at(-1)).toEqual(['fairshare_admin_support_queue',{p_type:'feedback',p_status:null,p_priority:null,p_limit:30,p_offset:0}]);
  });
  it('triages using both expected status and priority', async () => {
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation(async (name:string,args:unknown) => name==='fairshare_admin_triage_support' ? ok({id:ticket.id,status:'in_progress',priority:'high'}) : original(name,args));
    await mount(); await click('Support');
    const selects=host.querySelectorAll<HTMLSelectElement>('article select');
    await act(async()=>{selects[0].value='in_progress';selects[0].dispatchEvent(new Event('change',{bubbles:true}));});
    await act(async()=>{selects[1].value='high';selects[1].dispatchEvent(new Event('change',{bubbles:true}));});
    await click('Save triage');
    expect(calls('fairshare_admin_triage_support')).toEqual([['fairshare_admin_triage_support',{p_id:ticket.id,p_expected_status:'pending',p_expected_priority:'normal',p_status:'in_progress',p_priority:'high'}]]);
  });
  it('serializes duplicate broadcast submissions before the request completes', async () => {
    const pending = deferred<ReturnType<typeof ok>>();
    const form = await prepareBroadcast();
    mocks.rpc.mockImplementationOnce(() => pending.promise);
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(calls('fairshare_admin_broadcast_v2')).toHaveLength(1);
    await act(async () => pending.resolve(ok(2)));
    expect(host.textContent).toContain('adminBroadcastSuccess');
  });
  it('previews all locales and retries the exact same broadcast after an uncertain result', async () => {
    const form = await prepareBroadcast();
    expect(calls('fairshare_admin_broadcast_v2')).toHaveLength(0);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Using fallback');
    mocks.rpc.mockResolvedValueOnce({data:null,error:{code:'NETWORK'}});
    await act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    const first = calls('fairshare_admin_broadcast_v2')[0];
    expect(first?.[1]).toMatchObject({p_source_locale:'en',p_fallback_locale:'en',p_scope:'all',p_recipient_ids:null,p_display_type:'standard',p_i18n:{en:{title:'Fixture title',description:'Fixture body'}}});
    expect(button('Retry same request')).toBeDefined();
    expect(host.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="close"]')?.disabled).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    await click('adminBroadcast');
    expect(calls('fairshare_admin_broadcast_v2')).toEqual([first]);
    expect(button('Retry same request')).toBeDefined();
    mocks.rpc.mockResolvedValueOnce(ok(2));
    await click('Retry same request');
    expect(calls('fairshare_admin_broadcast_v2')).toEqual([first,first]);
    expect(sessionStorage.getItem('fairshare_admin_broadcast_pending_v1_actor')).toBeNull();
  });
  it('never sends an empty selected audience as an all-account broadcast', async () => {
    await mount(); await click('adminBroadcast');
    await enter(host.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'Fixture title');
    await enter(host.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!, 'Fixture body');
    const select=Array.from(host.querySelectorAll<HTMLSelectElement>('[role="dialog"] select')).find(s=>Array.from(s.options).some(o=>o.value==='selected'))!;
    await act(async()=>{select.value='selected';select.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(button('Preview').disabled).toBe(true);
    expect(calls('fairshare_admin_broadcast_v2')).toHaveLength(0);
    const checkbox=host.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!;
    await act(async()=>checkbox.click()); await click('Preview');
    mocks.rpc.mockResolvedValueOnce(ok(1)); await click('Confirm send');
    expect(calls('fairshare_admin_broadcast_v2')[0]?.[1]).toMatchObject({p_scope:'selected',p_recipient_ids:['actor']});
  });
  it('discards an old users response after switching to an ordinary account', async () => {
    const pending = deferred<ReturnType<typeof ok>>();
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name: string) => name === 'get_admin_users_list_v2' ? pending.promise : original(name));
    await mount();
    expect(calls('get_admin_users_list_v2')).toHaveLength(1);
    await act(async () => useAuthStore.setState({ user: { id: 'ordinary', email: 'ordinary@example.test' } as never }));
    await act(async () => pending.resolve(ok(rows)));
    expect(host.querySelector('tbody')).toBeNull();
    expect(host.textContent).not.toContain('other-admin@example.test');
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it('loads real activity metrics on the analytics tab and shows incomplete coverage', async () => {
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name: string, args: { p_days?: number } = {}) => {
      if (name !== 'fairshare_admin_activity_metrics') return original(name);
      return Promise.resolve(ok({ timezone: 'UTC', as_of: '2026-12-08T12:00:00Z', collection_started_at: '2026-12-08T00:00:00Z', first_full_day: '2026-12-09', current_day_partial: true, signup_basis: 'existing_non_guest_accounts', active_windows: { '1_current': null, '1_previous': null, '7_current': null, '7_previous': null, '30_current': null, '30_previous': null }, signup_windows: { '1_current': 2, '1_previous': 1, '7_current': 3, '7_previous': 2, '30_current': 8, '30_previous': 4 }, daily: Array.from({length: args.p_days ?? 30}, (_, i) => ({day: new Date(Date.UTC(2026, 11, 8 - (args.p_days ?? 30) + i + 1)).toISOString().slice(0,10), active: null, signups: i === 0 ? 2 : 0})) }));
    });
    await mount();
    expect(calls('fairshare_admin_activity_metrics')).toHaveLength(0);
    await click('Analytics');
    expect(calls('fairshare_admin_activity_metrics')[0]?.[1]).toEqual({p_days:30});
    expect(host.textContent).toContain('Insufficient coverage');
    expect(host.textContent).toContain('DAU');
    await click('7 days');
    expect(calls('fairshare_admin_activity_metrics').at(-1)?.[1]).toEqual({p_days:7});
    expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toBe('7 days');
  });
  it('shows a retryable metrics error instead of fabricated counts', async () => {
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name: string) => name === 'fairshare_admin_activity_metrics' ? Promise.resolve({data:null,error:{code:'42501'}}) : original(name));
    await mount(); await click('Analytics');
    expect(host.textContent).toContain('Metrics unavailable.');
    expect(host.textContent).not.toContain('DAU');
    await click('Retry');
    expect(calls('fairshare_admin_activity_metrics')).toHaveLength(2);
  });
  it('does not expose the old account creation form or call signUp', async () => {
    await mount(); await click('Users');
    expect(host.textContent).toContain('Admin account creation is temporarily unavailable');
    expect(host.querySelector('input[type="password"]')).toBeNull();
    expect(host.querySelector('form')).toBeNull();
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
});
