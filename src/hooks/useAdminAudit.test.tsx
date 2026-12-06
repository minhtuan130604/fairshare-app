// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';

const mocks = vi.hoisted(() => ({ readRecentAdminAudit: vi.fn(), captureIdentitySession: vi.fn(), rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('../lib/adminAuditService', () => ({ auditRequestError: (error: unknown) => error, readRecentAdminAudit: mocks.readRecentAdminAudit }));
vi.mock('../lib/accountIdentity', () => ({ captureIdentitySession: mocks.captureIdentitySession }));
vi.mock('../store/useAuthStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create<{ user: { id: string } | null; session: { access_token: string } | null; isTransitioning: boolean }>(() => ({ user: null, session: null, isTransitioning: false })) };
});
import { useAdminAudit } from './useAdminAudit';
import { useAuthStore } from '../store/useAuthStore';

const event = { id: 'event-1', occurred_at: '2026-01-01T00:00:00Z', actor_id: 'actor', action: 'broadcast_sent', target_id: null, recipient_count: 1 };
function user(id: string): User { return { id, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-01-01T00:00:00Z' }; }
function session(userValue: User, accessToken: string): Session { return { access_token: accessToken, refresh_token: `refresh-${accessToken}`, expires_in: 3600, token_type: 'bearer', user: userValue }; }
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void };
function deferred<T>(): Deferred<T> { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void; const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; }
let epoch = 0;
let result!: ReturnType<typeof useAdminAudit>;
let root: Root;
let host: HTMLDivElement;
function Probe({ authorized, owner }: { authorized: boolean; owner: string | undefined }) { result = useAdminAudit(authorized, owner); return <output>{JSON.stringify({ events: result.events, error: result.error?.kind ?? null, loading: result.loading })}</output>; }
async function mount(authorized: boolean, owner: string | undefined) { await act(async () => root.render(<Probe authorized={authorized} owner={owner} />)); }
async function settle() { await act(async () => { await Promise.resolve(); }); }
function output() { return JSON.parse(host.querySelector('output')!.textContent!); }

beforeEach(() => {
  epoch = 0;
  mocks.readRecentAdminAudit.mockReset();
  mocks.captureIdentitySession.mockImplementation(() => { const owner = useAuthStore.getState().user?.id; return { owner, epoch, current: () => useAuthStore.getState().user?.id === owner }; });
  useAuthStore.setState({ user: user('account-a'), session: session(user('account-a'), 'token-a'), isTransitioning: false });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('useAdminAudit', () => {
  it('does not request before authorization', async () => {
    await mount(false, 'account-a');
    expect(mocks.readRecentAdminAudit).not.toHaveBeenCalled();
    expect(output()).toEqual({ events: [], error: null, loading: false });
  });

  it('loads the new account and hides previous account records', async () => {
    const first = deferred<typeof event[]>(); const second = deferred<typeof event[]>();
    mocks.readRecentAdminAudit.mockImplementationOnce((_client: unknown, current: () => boolean) => first.promise.then(value => current() ? value : null));
    await mount(true, 'account-a');
    await act(async () => useAuthStore.setState({ user: user('account-b'), session: session(user('account-b'), 'token-b') }));
    mocks.readRecentAdminAudit.mockImplementationOnce((_client: unknown, current: () => boolean) => second.promise.then(value => current() ? value : null));
    await mount(true, 'account-b');
    expect(output().events).toEqual([]);
    first.resolve([event]); second.resolve([{ ...event, id: 'event-b' }]); await settle();
    expect(output().events).toEqual([{ ...event, id: 'event-b' }]);
  });

  it('invalidates the old request on same-account token refresh and starts one new request', async () => {
    const oldRequest = deferred<typeof event[]>(); const newRequest = deferred<typeof event[]>();
    mocks.readRecentAdminAudit.mockImplementationOnce((_client: unknown, current: () => boolean) => oldRequest.promise.then(value => current() ? value : null));
    await mount(true, 'account-a');
    mocks.readRecentAdminAudit.mockImplementationOnce((_client: unknown, current: () => boolean) => newRequest.promise.then(value => current() ? value : null));
    await act(async () => useAuthStore.setState({ session: session(user('account-a'), 'token-b') }));
    await settle();
    expect(mocks.readRecentAdminAudit).toHaveBeenCalledTimes(2);
    oldRequest.resolve([event]); newRequest.resolve([{ ...event, id: 'new-token-event' }]); await settle();
    expect(output().events).toEqual([{ ...event, id: 'new-token-event' }]);
  });


  it('clears records and loading immediately when authorization is lost', async () => {
    const pending = deferred<typeof event[]>();
    mocks.readRecentAdminAudit.mockImplementation((_client: unknown, current: () => boolean) => pending.promise.then(value => current() ? value : null));
    await mount(true, 'account-a'); expect(output().loading).toBe(true);
    await act(async () => useAuthStore.setState({ user: null, session: null })); await mount(false, undefined);
    expect(output()).toEqual({ events: [], error: null, loading: false }); pending.resolve([event]); await settle(); expect(output().events).toEqual([]);
  });

  it('ignores stale successful and rejected responses and resets loading', async () => {
    const first = deferred<typeof event[]>();
    mocks.readRecentAdminAudit.mockImplementationOnce((_client: unknown, current: () => boolean) => first.promise.then(value => current() ? value : null));
    await mount(true, 'account-a');
    await act(async () => useAuthStore.setState({ user: user('account-b'), session: session(user('account-b'), 'token-b') })); await mount(false, undefined);
    first.resolve([event]); await settle(); expect(output()).toEqual({ events: [], error: null, loading: false });
    const rejected = deferred<typeof event[]>();
    mocks.readRecentAdminAudit.mockImplementationOnce(() => rejected.promise);
    await mount(true, 'account-b'); await act(async () => useAuthStore.setState({ user: null, session: null })); await mount(false, undefined);
    rejected.reject(new Error('stale failure')); await settle(); expect(output()).toEqual({ events: [], error: null, loading: false });
  });

  it('deduplicates duplicate refresh calls while a request is pending', async () => {
    const pending = deferred<typeof event[]>();
    mocks.readRecentAdminAudit.mockImplementation((_client: unknown, current: () => boolean) => pending.promise.then(value => current() ? value : null));
    await mount(true, 'account-a'); const first = result.refresh(); const second = result.refresh();
    expect(mocks.readRecentAdminAudit).toHaveBeenCalledTimes(1);
    pending.resolve([event]); await act(async () => { await Promise.all([first, second]); });
    expect(output().events).toEqual([event]); expect(output().loading).toBe(false);
  });
});
