import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, vi } from 'vitest';

// Give each test an isolated React root and restore mocks after unmounting.
export function reactRootFixture() {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    try {
      act(() => root.unmount());
    } finally {
      host.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  return {
    get host() { return host; },
    get root() { return root; },
  };
}
