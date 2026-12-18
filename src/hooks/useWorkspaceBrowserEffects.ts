import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { ActivePage } from '../components/layout/Header';

// Match Tailwind's lg breakpoint; CSS hiding alone does not stop effects.
const desktopQuery = '(min-width: 1024px)';
function isDesktopWorkspace() {
  return typeof window !== 'undefined' && (typeof window.matchMedia === 'function'
    ? window.matchMedia(desktopQuery).matches : window.innerWidth >= 1024);
}
function subscribeWorkspaceSize(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  if (typeof window.matchMedia === 'function') {
    const media = window.matchMedia(desktopQuery);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    }
  }
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

export function useDesktopWorkspace() {
  return useSyncExternalStore(subscribeWorkspaceSize, isDesktopWorkspace, () => false);
}

export function useWorkspaceBrowserEffects({ theme, activePage, userId, workspaceReady, importBillFromURL, loadBillFromHistory }: {
  theme: string;
  activePage: ActivePage;
  userId: string | undefined;
  workspaceReady: boolean;
  importBillFromURL: (encodedData: string) => boolean;
  loadBillFromHistory: (billId: string) => void | boolean | Promise<void | boolean>;
}) {
  const previousActivePageRef = useRef<ActivePage>(activePage);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0b1220' : '#f7f9fc');
  }, [theme]);

  useLayoutEffect(() => {
    const previousPage = previousActivePageRef.current;
    previousActivePageRef.current = activePage;
    if (previousPage === activePage) return;

    const resetDocumentScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    resetDocumentScroll();
    const frame = window.requestAnimationFrame(resetDocumentScroll);
    return () => window.cancelAnimationFrame(frame);
  }, [activePage]);

  useEffect(() => {
    if (!workspaceReady) return;
    const searchParams = new URLSearchParams(window.location.search);
    const billData = searchParams.get('bill');
    const shareId = searchParams.get('share');

    if (billData && importBillFromURL(billData)) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
      return;
    }

    // Link dạng ?bill=<id> hoặc ?share=<bill_shares.id> phải được tải từ cloud.
    const cloudId = shareId || billData;
    if (cloudId && userId) {
      void Promise.resolve(loadBillFromHistory(cloudId)).then(result => {
        if (result !== false) window.history.replaceState(window.history.state, '', window.location.pathname);
      });
    }
  }, [importBillFromURL, loadBillFromHistory, userId, workspaceReady]);
}
