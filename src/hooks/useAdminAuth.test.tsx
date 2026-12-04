// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('../store/saveQueue', () => ({ bounded: (request: unknown) => request }));
vi.mock('../store/useAuthStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create<{ user: { id: string } | null; isTransitioning: boolean }>(() => ({ user: null, isTransitioning: false })) };
});
import { useAuthStore } from '../store/useAuthStore';
import { useAdminAuth } from './useAdminAuth';

let previousActEnvironment: unknown;
let root: Root;
let host: HTMLDivElement;
function Probe() {
  const result = useAdminAuth();
  return <span>{result.isAdmin ? 'allowed' : result.loading ? 'loading' : 'denied'}</span>;
}
function deferred() {
  let resolve!: (value: { data: boolean; error: null }) => void;
  const promise = new Promise<{ data: boolean; error: null }>(r => { resolve = r; });
  return { promise, resolve };
}
beforeEach(() => {
  previousActEnvironment = (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  rpc.mockReset();
  useAuthStore.setState({ user: null, isTransitioning: false });
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  if (previousActEnvironment === undefined) delete (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;
  else Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: previousActEnvironment });
});
describe('Admin authorization session', () => {
  it('does not request admin data for anonymous users', async () => {
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe('denied');
    expect(rpc).not.toHaveBeenCalled();
  });
  it('accepts only explicit true', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    useAuthStore.setState({ user: { id: 'a' } as never });
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe('allowed');
  });
  it('fails closed on errors', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    useAuthStore.setState({ user: { id: 'a' } as never });
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe('denied');
  });
  it('rejects stale admin response after account switch', async () => {
    const old = deferred();
    rpc.mockReturnValueOnce(old.promise).mockResolvedValue({ data: false, error: null });
    useAuthStore.setState({ user: { id: 'a' } as never });
    await act(async () => root.render(<Probe />));
    await act(async () => useAuthStore.setState({ user: { id: 'b' } as never }));
    await act(async () => old.resolve({ data: true, error: null }));
    expect(host.textContent).toBe('denied');
  });
  it('hides verified rights during account transition', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    useAuthStore.setState({ user: { id: 'a' } as never });
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe('allowed');
    await act(async () => useAuthStore.setState({ isTransitioning: true }));
    expect(host.textContent).toBe('loading');
  });
});
