// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceBrowserEffects } from './useWorkspaceBrowserEffects';

function Harness({ ready, load }: { ready: boolean; load: (id: string) => Promise<void | boolean> }) {
  useWorkspaceBrowserEffects({
    theme: 'light', activePage: 'workspace', userId: 'receiver', workspaceReady: ready,
    importBillFromURL: () => false, loadBillFromHistory: load,
  });
  return null;
}

describe('shared bill URL bootstrap ordering', () => {
  let host: HTMLDivElement;
  let root: Root;
  let originalUrl: string;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    originalUrl = window.location.href;
    window.history.replaceState({}, '', '/?share=share-id');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.history.replaceState({}, '', new URL(originalUrl).pathname + new URL(originalUrl).search + new URL(originalUrl).hash);
  });

  it('waits for auth bootstrap and local persistence hydration before loading a share', async () => {
    const load = vi.fn(async () => {});
    await act(async () => { root.render(<Harness ready={false} load={load} />); });
    expect(load).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?share=share-id');

    await act(async () => { root.render(<Harness ready load={load} />); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('share-id');
    await act(async () => { await Promise.resolve(); });
    expect(window.location.search).toBe('');
  });

  it('keeps an unavailable share deep link available for retry', async () => {
    const load = vi.fn(async () => false);
    await act(async () => { root.render(<Harness ready load={load} />); });
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledWith('share-id');
    expect(window.location.search).toBe('?share=share-id');
  });
});
