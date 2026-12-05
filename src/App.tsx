
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CheckCircle2, Dices, Pencil, Plus } from 'lucide-react';
import { HomePage } from './pages/HomePage';
import { HistoryPage } from './pages/HistoryPage';
import { GroupsPage } from './pages/GroupsPage';
import { ProfilePage } from './pages/ProfilePage';

const AdminPage = lazy(() => import('./pages/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })));
const SpendingAnalyticsDashboard = lazy(() => import('./components/analytics/SpendingAnalyticsDashboard').then(({ SpendingAnalyticsDashboard }) => ({ default: SpendingAnalyticsDashboard })));

import { OnboardingGuide } from './components/layout/OnboardingGuide';
import { EmptyBillState } from './components/layout/EmptyBillState';
import { useBillStore, captureBillHydrationGuard, applyRemoteBillUpdate, captureBillSession, isBillSessionCurrent } from './store/useBillStore';
import { useAuthStore } from './store/useAuthStore';
import { LandingPage } from './components/auth/LandingPage';
import { AuthModal } from './components/auth/AuthModal';
import { GuestTrial } from './components/guest/GuestTrial';
import { LegalPage } from './pages/LegalPage';
import { ResetPasswordPage } from './components/auth/ResetPasswordPage';
import { AppShell } from './components/layout/AppShell';
import { SingleBillWorkspace } from './components/singleBill/SingleBillWorkspace';
import { GroupBillsOverview } from './components/groupBills/GroupBillsOverview';
import { shouldRenderNeoSingleBill } from './components/singleBill/previewState';
import './components/layout/AppShell.css';
import { Footer } from './components/layout/Footer';
import { SupportWidget } from './components/support/SupportWidget';
import { BillControls } from './components/layout/BillControls';
import { MemberManager } from './components/members/MemberManager';
import { QuickAddForm } from './components/items/QuickAddForm';
import { ItemList } from './components/items/ItemList';
import { TimelineExpenseList } from './components/items/TimelineExpenseList';

import { ScanReceiptModal } from './components/items/ScanReceiptModal';
import { LiveReceiptCard } from './components/summary/LiveReceiptCard';
import { DebtSettlementFlow } from './components/summary/DebtSettlementFlow';
import { ActionButtons } from './components/summary/ActionButtons';
import { ShareModal } from './components/summary/ShareModal';
import { LuckyRouletteModal } from './components/summary/LuckyRouletteModal';
import { useLocale, t } from './hooks/useLocale';
import { useAutoSaveBill } from './hooks/useAutoSaveBill';
import { MobileNav } from './components/layout/MobileNav';
import { useRealtimeBills } from './hooks/useRealtimeBills';
import { supabase } from './lib/supabase';
import { captureIdentitySession } from './lib/accountIdentity';
import { checkAdminAccountWithQuery, createBootstrapController } from './appInitialization';
import { PublicBillPage } from './pages/PublicBillPage';
import { parsePublicBillRoute } from './lib/publicBillLinks';

import type { ActivePage } from './components/layout/Header';

import { isBillReadOnly, type BillSession } from './types/bill';
import { exportBillToCsv } from './utils/exportCsv';
import { isVersionedBill } from './utils/billFinancialLifecycle';
import { buildFinancialViewModel } from './utils/financialViewModel';
import { VersionedBillPreview } from './components/singleBill/VersionedBillPreview';
import { VersionedBillEditor } from './components/singleBill/VersionedBillEditor';
import { VersionedSaveRecoveryPanel } from './components/singleBill/VersionedSaveRecoveryPanel';
import './components/layout/Workspace.css';
import './components/groupBills/GroupBillsScreen.css';

type Tab = 'members' | 'items' | 'summary';

const WORKSPACE_COPY = {
  vi: { workspace: 'WORKSPACE', billTitlePlaceholder: 'Đặt tên hóa đơn...', editTitle: 'Sửa tên hóa đơn', newBill: 'Hóa đơn mới', items: 'món', aiReady: 'AI sẵn sàng' },
  en: { workspace: 'WORKSPACE', billTitlePlaceholder: 'Name this bill...', editTitle: 'Edit bill title', newBill: 'New bill', items: 'items', aiReady: 'AI Ready' },
  ru: { workspace: 'РАБОЧЕЕ ПРОСТРАНСТВО', billTitlePlaceholder: 'Название счёта...', editTitle: 'Изменить название счёта', newBill: 'Новый счёт', items: 'позиций', aiReady: 'ИИ готов' },
  zh: { workspace: '工作区', billTitlePlaceholder: '为账单命名...', editTitle: '编辑账单名称', newBill: '新建账单', items: '个项目', aiReady: 'AI 已就绪' },
} as const;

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

function VersionedExportButton({ bill, locale }: { bill: BillSession; locale: keyof typeof WORKSPACE_COPY }) {
  const [failed, setFailed] = useState(false);
  const copy = {
    vi: { action: 'Xuất Excel', error: 'Không thể xuất hóa đơn. Vui lòng thử lại.' },
    en: { action: 'Export Excel', error: 'Unable to export the bill. Please retry.' },
    ru: { action: 'Экспорт Excel', error: 'Не удалось экспортировать счёт. Повторите попытку.' },
    zh: { action: '导出 Excel', error: '无法导出账单，请重试。' },
  }[locale];
  return <>
    <button type="button" className="btn btn-secondary mt-4 mr-2" onClick={() => {
      if (useBillStore.getState().currentBill !== bill) return;
      try { exportBillToCsv(bill, locale); setFailed(false); }
      catch { setFailed(true); }
    }}>{copy.action}</button>
    {failed && <p role="alert" className="mt-2 text-sm text-rose-500">{copy.error}</p>}
  </>;
}

function AppContent() {
  useRealtimeBills();
  const desktopWorkspace = useSyncExternalStore(subscribeWorkspaceSize, isDesktopWorkspace, () => false);

  const {
    currentBill,
    persistenceHydration,
    theme,
    isSyncing,
    importBillFromURL,
    loadBillFromHistory,
    initializeNewBill,
    createFreshBill,
    updateBillTitle,
  } = useBillStore();

  const { user, isTransitioning } = useAuthStore();
  const userId = user?.id;
  const identityEpoch = captureIdentitySession().epoch;
  const { locale } = useLocale();
  const workspaceCopy = WORKSPACE_COPY[locale];
  const { status: saveStatus } = useAutoSaveBill();


  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isRouletteOpen, setIsRouletteOpen] = useState(false);
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<Tab>('items');
  const [activePage, setActivePage] = useState<ActivePage>('workspace');
  const previousActivePageRef = useRef<ActivePage>(activePage);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isSwitchAccountOpen, setIsSwitchAccountOpen] = useState(false);
  const [guestTrialOpen, setGuestTrialOpen] = useState(false);
  const [isAdminAccount, setIsAdminAccount] = useState<boolean | null>(null);
  const [adminUserId, setAdminUserId] = useState<string | undefined>();
  const [adminEpoch, setAdminEpoch] = useState<number | undefined>();
  const [bootstrapError, setBootstrapError] = useState(false);
  const bootstrapControllerRef = useRef<ReturnType<typeof createBootstrapController> | null>(null);

  const [isResetPasswordRoute, setIsResetPasswordRoute] = useState(
    () => new URLSearchParams(window.location.search).get('reset-password') === '1',
  );

  // Lắng nghe Realtime trực tiếp cho hóa đơn đang mở
  const currentBillId = currentBill?.id;
  const activeOwnedBill = Boolean(currentBill && !currentBill.isSharedBill && currentBill.user_id === userId);
  // Keep the mutation guard fresh without tearing down Realtime on every edit.
  const hydrationGuardRef = useRef(captureBillHydrationGuard());
  hydrationGuardRef.current = captureBillHydrationGuard();
  useEffect(() => {
    if (!currentBillId || !userId || !supabase || !activeOwnedBill) return;

    const client = supabase;
    let active = true;
    const session = captureBillSession();
    const channel = client
      .channel(`bill-transfer-${currentBillId}`)
      // Never hydrate financial state from client-originated broadcast payloads.
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bills',
          filter: `id=eq.${currentBillId}`,
        },
        (payload: any) => {
          if (!active || !isBillSessionCurrent(session, userId) || !hydrationGuardRef.current()) return;
          if (payload.new?.id !== currentBillId || payload.new?.user_id !== userId) return;
          const raw = payload.new?.data || payload.new || {};
          // Versioned documents cannot consume legacy payment handshakes.
          if (isVersionedBill(raw) || isVersionedBill(useBillStore.getState().currentBill)) return;
          const newConfirmations =
            raw.transfer_confirmations || payload.new?.transfer_confirmations;
          const newSettled = Array.isArray(raw.settled_transfers)
            ? raw.settled_transfers
            : payload.new?.settled_transfers;


          if (newConfirmations !== undefined || newSettled !== undefined) {
            applyRemoteBillUpdate((state) => {
              if (!state.currentBill || state.currentBill.id !== currentBillId || state.currentBill.isSharedBill || state.currentBill.user_id !== userId) return state;
              const nextBill = {
                ...state.currentBill,
                transfer_confirmations: newConfirmations ?? state.currentBill.transfer_confirmations,
                settled_transfers: newSettled ?? state.currentBill.settled_transfers,
              };
              return {
                currentBill: nextBill,
                history: state.history.map((bill) => bill.id === currentBillId ? nextBill : bill),
                sharedBills: state.sharedBills.map((bill) => bill.id === currentBillId ? { ...bill, ...nextBill } : bill),
              };
            });
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [currentBillId, userId, activeOwnedBill]);


  // Admin is optional for the standard workspace and must fail closed.
  useEffect(() => {
    if (!userId) {
      bootstrapControllerRef.current?.invalidate();
      return;
    }

    const session = captureIdentitySession();
    setIsAdminAccount(null);
    setAdminUserId(undefined);
    const controller = createBootstrapController({
      checkAdmin: (accountId) => checkAdminAccountWithQuery(
        (adminUserId) => supabase
          ? supabase.from('app_admins').select('role').eq('user_id', adminUserId).maybeSingle()
          : Promise.resolve({ data: null }),
        accountId,
      ),
      initializeBill: () => initializeNewBill(),
      getCurrentUserId: () => useAuthStore.getState().user?.id,
    });
    bootstrapControllerRef.current = controller;
    setBootstrapError(false);

    void controller.start(userId).then((result) => {
      if (result.status === 'stale' || !session.current() || useAuthStore.getState().user?.id !== userId) return;
      if (result.status === 'error') {
        setBootstrapError(true);
        return;
      }
      setIsAdminAccount(result.isAdmin);
      setAdminUserId(userId);
      setAdminEpoch(session.epoch);
    });

    return () => controller.invalidate();
  }, [initializeNewBill, userId, identityEpoch]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0b1220' : '#f7f9fc');
  }, [theme]);

  useLayoutEffect(() => {
    const wasHistory = previousActivePageRef.current === 'history';
    previousActivePageRef.current = activePage;
    if (!wasHistory || activePage !== 'workspace') return;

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
    const searchParams = new URLSearchParams(window.location.search);
    const billData = searchParams.get('bill');
    const shareId = searchParams.get('share');

    if (billData && importBillFromURL(billData)) {
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    // Link dạng ?bill=<id> hoặc ?share=<bill_shares.id> phải được tải từ cloud.
    const cloudId = shareId || billData;
    if (cloudId && userId) {
      void Promise.resolve(loadBillFromHistory(cloudId)).then(() => {
        window.history.replaceState({}, '', window.location.pathname);
      });
    }
  }, [importBillFromURL, loadBillFromHistory, userId]);


  const finishPasswordReset = () => {
    window.history.replaceState({}, '', window.location.pathname);
    setIsResetPasswordRoute(false);
  };

  if (isResetPasswordRoute) {
    return <ResetPasswordPage onComplete={finishPasswordReset} />;
  }

  if (!user) {
    // Keep an active guest bill mounted while the sign-in form is submitting.
    // Otherwise an unsuccessful login unmounts GuestTrial and loses local items.
    if (isTransitioning && !guestTrialOpen) {
      return (
        <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center gap-5">
          <div className="relative flex h-16 w-16 items-center justify-center">
            <div className="absolute inset-0 rounded-full border-4 border-line border-t-accent animate-spin" />
            <span className="text-xl font-bold">FS</span>
          </div>
          <div className="text-center space-y-2">
            <h2 className="text-lg font-semibold animate-pulse">{t('welcomeTitle', locale)}</h2>
            <p className="text-sm text-ink-2">{t('welcomePreparing', locale)}</p>
          </div>
        </div>
      );
    }
    if (guestTrialOpen) return <GuestTrial onExit={() => setGuestTrialOpen(false)} />;
    return <LandingPage onTryGuest={() => setGuestTrialOpen(true)} />;
  }

  if (bootstrapError) {
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center gap-4 px-6 text-center">
        <h2 className="text-lg font-semibold">{t('workspaceInitFailed', locale)}</h2>
        <p className="text-sm text-ink-2">{t('workspaceInitRetry', locale)}</p>
        <button type="button" className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white" onClick={() => {
          setBootstrapError(false);
          setIsAdminAccount(null);
          bootstrapControllerRef.current?.invalidate();
          const session = captureIdentitySession();
          if (userId) void bootstrapControllerRef.current?.start(userId).then((result) => {
            if (!session.current() || session.owner !== userId) return;
            if (result.status === 'error') setBootstrapError(true);
            else if (result.status === 'ready') {
              setIsAdminAccount(result.isAdmin);
              setAdminUserId(userId);
              setAdminEpoch(session.epoch);
            }
          });
        }}>{t('retry', locale)}</button>
      </div>
    );
  }


  if (isTransitioning || persistenceHydration === 'pending' || isAdminAccount === null || adminUserId !== userId || adminEpoch !== identityEpoch) {
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center gap-5">
        <div className="relative flex h-16 w-16 items-center justify-center">
          <div className="absolute inset-0 rounded-full border-4 border-line border-t-accent animate-spin" />
          <span className="text-xl font-bold">FS</span>
        </div>
        <div className="text-center space-y-2">
          <h2 className="text-lg font-semibold animate-pulse">
            {t('welcomeTitle', locale)}
          </h2>
          <p className="text-sm text-ink-2">{t('welcomePreparing', locale)}</p>
        </div>
      </div>
    );
  }

  if (isAdminAccount) {
    return (
      <>
        <div className="min-h-screen bg-canvas text-ink flex flex-col">
          <Suspense fallback={<p className="p-6 text-center text-ink-2">{t('loading', locale)}</p>}><AdminPage key={userId} /></Suspense>
        </div>
      </>
    );
  }

  if (!currentBill) {
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center gap-4 px-6 text-center">
        <h2 className="text-lg font-semibold">{t('workspaceInitFailed', locale)}</h2>
        <p className="text-sm text-ink-2">{t('workspaceInitRetry', locale)}</p>
        <button type="button" className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white" onClick={() => {
          if (!userId || !bootstrapControllerRef.current) return;
          setBootstrapError(false);
          bootstrapControllerRef.current.invalidate();
          const session = captureIdentitySession();
          void bootstrapControllerRef.current.start(userId).then((result) => {
            if (!session.current() || session.owner !== userId) return;
            if (result.status === 'error') setBootstrapError(true);
            else if (result.status === 'ready') {
              setIsAdminAccount(result.isAdmin);
              setAdminUserId(userId);
              setAdminEpoch(session.epoch);
            }
          });
        }}>{t('retry', locale)}</button>
      </div>
    );
  }

  const versioned = isVersionedBill(currentBill);
  const openShare = () => { if (!versioned) setIsShareOpen(true); };
  const openRoulette = () => { if (!versioned) setIsRouletteOpen(true); };
  const openScan = () => { if (!versioned) setIsScanOpen(true); };
  const handleNavigate = (page: ActivePage) => setActivePage(page);
  const handleNewBill = () => {
    // createFreshBill commits the new workspace synchronously; remote save is deferred.
    // Do not await cloud I/O (or even a Promise microtask) before updating navigation.
    const navigation = createFreshBill();
    setMobileTab('items');
    handleNavigate('workspace');
    void navigation.catch(() => {
      window.alert(locale === 'vi' ? 'Không tạo được hóa đơn mới. Hãy kiểm tra History và thử lại.' :
        locale === 'ru' ? 'Не удалось создать новый счёт. Проверьте историю.' :
        locale === 'zh' ? '无法创建新账单，请检查历史记录。' :
        'Could not create a new bill. Check History and try again.');
    });
  };
  // Neo Blue is shared between owners and read-only viewers; backend rights remain separate.
  // Explicit legacy fallback remains available with ?neo-blue=0.
  const useNeoSingleBill = !versioned && shouldRenderNeoSingleBill(currentBill, user?.id, new URLSearchParams(window.location.search).get('neo-blue'));
  const isTimelineViewer = currentBill.mode === 'TIMELINE' || (!versioned && Boolean(currentBill.expenses?.length));
  const versionedView = versioned && activePage === 'workspace' ? buildFinancialViewModel(currentBill) : null;

  return (
    <>
      <AppShell activePage={activePage} onNavigate={handleNavigate} neoSingleBill={activePage === 'workspace' && (useNeoSingleBill || isTimelineViewer)} onShare={openShare} onNewBill={() => { void handleNewBill(); }}>

      {/* Trạng thái lưu cloud */}
      {(saveStatus !== 'idle' || isSyncing) && (
        <div className="workspace-save-status fixed bottom-6 left-6 z-40 max-w-[calc(100%-3rem)] bg-surface/95 backdrop-blur border border-line text-xs px-3.5 py-2 rounded-full shadow-sm flex items-center gap-2 text-ink-2 pointer-events-none animate-fadeIn">
          {(saveStatus === 'saving' || (saveStatus === 'idle' && isSyncing)) && (
            <>
              <span className="inline-block w-2 h-2 rounded-full bg-accent animate-ping" />
              <span>{t('savingToCloud', locale)}</span>
            </>
          )}
          {saveStatus === 'saved' && !isSyncing && (
            <>
              <span className="text-accent font-bold">✓</span>
              <span>{t('savedToCloud', locale)}</span>
            </>
          )}
          {(saveStatus === 'unsaved' || saveStatus === 'queued' || saveStatus === 'superseded' || saveStatus === 'cancelled') && !isSyncing && (
            <>
              <span className="inline-block w-2 h-2 shrink-0 rounded-full bg-warn" />
              <span>{t('unsavedChanges', locale)}</span>
            </>
          )}
          {saveStatus === 'error' && (
            <>
              <span className="text-danger font-bold">✕</span>
              <span>{t('saveError', locale)}</span>
            </>
          )}
        </div>
      )}

      <MobileNav
        activeTab={mobileTab}
        showWorkspaceSections={!versioned && !useNeoSingleBill && !isTimelineViewer}
        onTabChange={(tab) => { setActivePage('workspace'); setMobileTab(tab); }}
        onShareClick={openShare}
        onOpenProfile={() => handleNavigate('profile')}
        activePage={activePage}
        onNavigate={(page) => { handleNavigate(page); if (page === 'workspace') setMobileTab('items'); }}
      />

      <div className="workspace-content flex-1 pb-24 lg:pb-8">
        {activePage === 'home' && <HomePage onNavigate={handleNavigate} onScan={() => { if (currentBill.isSharedBill || isBillReadOnly(currentBill, user?.id)) initializeNewBill(); handleNavigate('workspace'); openScan(); }} onNewBill={() => { void handleNewBill(); }} />}

        {activePage === 'history' && (
          <HistoryPage
            onBack={() => setActivePage('workspace')}
            onOpenBill={() => setActivePage('workspace')}
            onReports={() => setActivePage('analytics')}
          />
        )}

        {activePage === 'groups' && (
          <GroupsPage onBack={() => setActivePage('workspace')} />
        )}

        {activePage === 'analytics' && (
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            <Suspense fallback={<p className="py-12 text-center text-ink-2">{t('loading', locale)}</p>}><SpendingAnalyticsDashboard /></Suspense>
          </main>
        )}

        {activePage === 'profile' && (
          <ProfilePage onBack={() => setActivePage('workspace')} onOpenSupport={() => setIsFeedbackOpen(true)} onSwitchAccount={() => setIsSwitchAccountOpen(true)} />
        )}

        {activePage === 'workspace' && (
          <main className={`workspace-main mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8 lg:py-6${useNeoSingleBill ? ' single-bill-main' : ''}${isTimelineViewer ? ' group-bills-neo' : ''}`}>
            {versionedView?.kind === 'v2' || versionedView?.kind === 'invalid' ? (
              <>
                <VersionedBillPreview bill={currentBill} view={versionedView} locale={locale} />
                {import.meta.env.VITE_FINANCIAL_EDIT_V2 === 'true' && import.meta.env.VITE_FINANCIAL_SAVE_V2 === 'true' &&
                  userId && currentBill.user_id === userId && !currentBill.isSharedBill &&
                  versionedView.kind === 'v2' && versionedView.result.status === 'complete' && (
                    <VersionedBillEditor key={`${userId}:${identityEpoch}:${currentBill.id}`} bill={currentBill} ownerId={userId} locale={locale} />
                  )}
                {import.meta.env.VITE_FINANCIAL_SAVE_V2 === 'true' && userId && currentBill.user_id === userId && !currentBill.isSharedBill && (
                  <VersionedSaveRecoveryPanel key={`${userId}:${identityEpoch}:${currentBill.id}`} ownerId={userId} billId={currentBill.id} locale={locale} />
                )}
                {versionedView.kind === 'v2' && versionedView.result.status === 'complete' && (
                  <VersionedExportButton key={`${userId}:${currentBill.id}`} bill={currentBill} locale={locale} />
                )}
                <button type="button" className="btn btn-secondary mt-4" onClick={handleNewBill}>{workspaceCopy.newBill}</button>
              </>
            ) : useNeoSingleBill ? <>
              <SingleBillWorkspace key={currentBill.id} onScan={openScan} onShare={openShare}
                onRoulette={openRoulette} onProfile={() => handleNavigate('profile')} />
            </> : <>
            {!isTimelineViewer && <OnboardingGuide />}
            {!isTimelineViewer && <section className="mb-3 mt-4">
              <p className="text-[10px] font-bold tracking-[0.16em] text-accent">
                {workspaceCopy.workspace}
              </p>
              <div className="group mt-1 flex items-center gap-2 rounded-xl border border-transparent px-2 py-1.5 -mx-2 transition-colors focus-within:border-accent/40 focus-within:bg-surface">
                <input
                  type="text"
                  value={currentBill.title}
                  onChange={(event) => updateBillTitle(event.target.value)}
                  placeholder={t('billTitlePlaceholder', locale)}
                  disabled={isBillReadOnly(currentBill, user?.id)}
                  aria-label={workspaceCopy.editTitle}
                  className="min-w-0 flex-1 bg-transparent text-2xl font-extrabold tracking-tight text-ink outline-none placeholder:text-ink-2 disabled:cursor-default sm:text-3xl"
                />
                <Pencil
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-ink-2 transition-colors group-focus-within:text-accent"
                />
              </div>
              {Boolean(currentBill?.isSharedBill && currentBill?.user_id && user?.id && currentBill.user_id !== user.id) && (
                <p className="mt-2 text-xs text-warn">{t('readOnlyBillNotice', locale)}</p>
              )}
            </section>}

            {isTimelineViewer ? (
              <div className="group-bills-toolbar">
                <BillControls compact />
              </div>
            ) : (
              <div className="mt-3"><BillControls /></div>
            )}
            {isTimelineViewer && <GroupBillsOverview onNewBill={() => { void handleNewBill(); }} />}

            {/* GIAO DIỆN DESKTOP (lg:grid) */}
            <div className="workspace-columns mt-4 hidden items-start gap-4 lg:grid">
              <div className="workspace-entry min-w-0 space-y-4">
                {isTimelineViewer ? (
                  <>
                    <TimelineExpenseList />
                    <button type="button" className="group-bills-roulette" onClick={openRoulette}>
                      <Dices size={18} aria-hidden="true" /> {t('rouletteTitle', locale)}
                    </button>
                  </>
                ) : (
                  <>
                    <details open className="workspace-members group rounded-2xl border border-line bg-surface">
                      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">
                        {t('membersNav', locale)}
                      </summary>
                      <MemberManager />
                    </details>
                    {currentBill.items.length === 0 && (
                      <EmptyBillState
                        onScan={openScan}
                        onSelectItemsTab={() => setMobileTab('items')}
                      />
                    )}
                    <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                      <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">
                          {currentBill.title || workspaceCopy.billTitlePlaceholder}
                        </p>
                        <p className="mt-1 text-xs text-ink-2">
                          {currentBill.items.length} {workspaceCopy.items}{' '}
                          <span aria-hidden="true">•</span> {workspaceCopy.aiReady}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => { void handleNewBill(); }}
                        className="inline-flex min-h-11 max-w-[50%] shrink-0 items-center gap-1.5 rounded-xl border border-accent/15 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition hover:border-accent/40 cursor-pointer"
                      >
                        <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                        {workspaceCopy.newBill}
                      </button>
                    </div>

                    {/* 1. Form thêm món ăn */}
                    <QuickAddForm onScan={openScan} />

                    {/* 2. Danh sách món ăn */}
                    <ItemList />
                  </>
                )}
              </div>

              {/* Timeline: settlement remains visible; full receipt and breakdown live in Share & Export. */}
              <div className="workspace-summary min-w-0 space-y-4">
                {!isTimelineViewer && <LiveReceiptCard />}
                {desktopWorkspace && <DebtSettlementFlow showEmptyTimelineCard={isTimelineViewer} />}
                {!isTimelineViewer && <ActionButtons onShare={openShare} onRoulette={openRoulette} />}
              </div>
            </div>

            {/* Group Bills has a single continuous mobile flow as in the approved Figma pilot. */}
            {isTimelineViewer ? (
              <div className="group-bills-mobile-flow mt-4 space-y-4 lg:hidden">
                <TimelineExpenseList />
                <div className="workspace-summary space-y-4">
                  {!desktopWorkspace && <DebtSettlementFlow />}
                  <button type="button" className="group-bills-roulette" onClick={openRoulette}>
                    <Dices size={18} aria-hidden="true" /> {t('rouletteTitle', locale)}
                  </button>
                </div>
              </div>
            ) : (
            <div className="mt-4 space-y-4 lg:hidden">
              {mobileTab === 'items' &&
                currentBill.mode === 'SINGLE' &&
                currentBill.items.length === 0 && (
                  <EmptyBillState
                    onScan={openScan}
                    onSelectItemsTab={() => setMobileTab('items')}
                  />
                )}

              {mobileTab === 'members' && (
                <div className="space-y-4">
                  <MemberManager />
                </div>
              )}

              {mobileTab === 'items' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                    <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {currentBill.title || workspaceCopy.billTitlePlaceholder}
                      </p>
                      <p className="mt-1 text-xs text-ink-2">
                        {currentBill.items.length} {workspaceCopy.items}{' '}
                        <span aria-hidden="true">•</span> {workspaceCopy.aiReady}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { void handleNewBill(); }}
                      className="inline-flex min-h-11 max-w-[50%] shrink-0 items-center gap-1.5 rounded-xl border border-accent/15 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition hover:border-accent/40 cursor-pointer"
                    >
                      <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      {workspaceCopy.newBill}
                    </button>
                  </div>

                  <QuickAddForm onScan={openScan} />
                  <ItemList />
                </div>
              )}

              {mobileTab === 'summary' && (
                <div className="workspace-summary space-y-4">
                  <LiveReceiptCard />
                  {!desktopWorkspace && <DebtSettlementFlow />}
                  <ActionButtons onShare={openShare} onRoulette={openRoulette} />
                </div>
              )}
            </div>
            )}
            </>}
          </main>
        )}
      </div>

      {/* Ẩn Footer trên mobile để không bị MobileNav che khuất; chỉ hiện trên Desktop */}
      <div className={activePage === 'workspace' && (useNeoSingleBill || isTimelineViewer) ? 'hidden' : 'hidden lg:block'}>
        <Footer onOpenFeedback={() => setIsFeedbackOpen(true)} />
      </div>

      <SupportWidget
        isOpenExternal={isFeedbackOpen}
        onCloseExternal={() => setIsFeedbackOpen(false)}
      />

      {!versioned && <>
        <ScanReceiptModal isOpen={isScanOpen} onClose={() => setIsScanOpen(false)} />
        <ShareModal isOpen={isShareOpen} onClose={() => setIsShareOpen(false)} />
        <LuckyRouletteModal isOpen={isRouletteOpen} onClose={() => setIsRouletteOpen(false)} />
      </>}
      </AppShell>
      <AuthModal
        isOpen={isSwitchAccountOpen}
        onClose={() => setIsSwitchAccountOpen(false)}
        initialMode="login"
        switchAccountMode
      />
    </>
  );
}

export function App() {
  const publicRoute = parsePublicBillRoute(window.location.pathname, window.location.hash);
  if (publicRoute) {
    return <PublicBillPage key={`${publicRoute.billId}:${publicRoute.token}`} {...publicRoute} />;
  }
  const legalPath = window.location.pathname.replace(/\/+$/, '');
  if (legalPath === '/privacy' || legalPath === '/terms') {
    return <LegalPage kind={legalPath === '/privacy' ? 'privacy' : 'terms'} />;
  }
  return <AppContent />;
}

export default App;
