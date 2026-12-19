import { useActivityRecording } from './hooks/useActivityRecording';
import { useShallow } from 'zustand/react/shallow';

import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useBillStore } from './store/useBillStore';
import { useAuthStore } from './store/useAuthStore';
import { AuthModal } from './components/auth/AuthModal';
import { AppShell } from './components/layout/AppShell';
import { shouldRenderNeoSingleBill } from './components/singleBill/previewState';
import './components/layout/AppShell.css';
import { Footer } from './components/layout/Footer';
import { SupportWidget } from './components/support/SupportWidget';

import { DeferredScanReceiptModal, DeferredShareModal, DeferredLuckyRouletteModal } from './components/layout/DeferredWorkspaceModals';
import { useLocale, t } from './hooks/useLocale';
import { useAutoSaveBill } from './hooks/useAutoSaveBill';
import { MobileNav } from './components/layout/MobileNav';
import { useRealtimeBills } from './hooks/useRealtimeBills';
import { captureIdentitySession } from './lib/accountIdentity';
import { parsePublicBillRoute } from './lib/publicBillLinks';

import type { ActivePage } from './components/layout/Header';

import { isBillReadOnly } from './types/bill';
import { isVersionedBill } from './utils/billFinancialLifecycle';
import './components/layout/Workspace.css';
import './components/groupBills/GroupBillsScreen.css';

import { WorkspaceContent, type WorkspaceTab } from './components/WorkspaceContent';
import { WorkspaceLoading, WorkspaceInitError } from './components/layout/WorkspaceStartup';
import { FirstSignInGuide } from './components/guide/PipGuide';
import { guideSessionId, prefetchGuideEligibility } from './components/guide/guideEligibility';
import { LegacyRecoveryPanel } from './components/layout/LegacyRecoveryPanel';
import { useOwnedBillRealtime } from './hooks/useOwnedBillRealtime';
import { useWorkspaceBootstrap } from './hooks/useWorkspaceBootstrap';
import { useDesktopWorkspace, useWorkspaceBrowserEffects } from './hooks/useWorkspaceBrowserEffects';

const HomePage = lazy(() => import('./pages/HomePage').then(({ HomePage }) => ({ default: HomePage })));
const HistoryPage = lazy(() => import('./pages/HistoryPage').then(({ HistoryPage }) => ({ default: HistoryPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(({ ProfilePage }) => ({ default: ProfilePage })));
const GroupsPage = lazy(() => import('./pages/GroupsPage').then(({ GroupsPage }) => ({ default: GroupsPage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })));
const SpendingAnalyticsDashboard = lazy(() => import('./components/analytics/SpendingAnalyticsDashboard').then(({ SpendingAnalyticsDashboard }) => ({ default: SpendingAnalyticsDashboard })));
const LandingPage = lazy(() => import('./components/auth/LandingPage').then(({ LandingPage }) => ({ default: LandingPage })));
const GuestTrial = lazy(() => import('./components/guest/GuestTrial').then(({ GuestTrial }) => ({ default: GuestTrial })));
const LegalPage = lazy(() => import('./pages/LegalPage').then(({ LegalPage }) => ({ default: LegalPage })));
const ResetPasswordPage = lazy(() => import('./components/auth/ResetPasswordPage').then(({ ResetPasswordPage }) => ({ default: ResetPasswordPage })));
const PublicBillPage = lazy(() => import('./pages/PublicBillPage').then(({ PublicBillPage }) => ({ default: PublicBillPage })));

function signInPage(): ActivePage {
  const params = new URLSearchParams(window.location.search);
  return params.has('bill') || params.has('share') ? 'workspace' : 'home';
}

function AppContent() {
  useRealtimeBills();
  useActivityRecording();
  const desktopWorkspace = useDesktopWorkspace();

  const {
    currentBill,
    persistenceHydration,
    theme,
    importBillFromURL,
    loadBillFromHistory,
    initializeNewBill,
    createFreshBill,
    updateBillTitle,
  } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    persistenceHydration: state.persistenceHydration,
    theme: state.theme,
    importBillFromURL: state.importBillFromURL,
    loadBillFromHistory: state.loadBillFromHistory,
    initializeNewBill: state.initializeNewBill,
    createFreshBill: state.createFreshBill,
    updateBillTitle: state.updateBillTitle,
  })));

  const { user, session, isTransitioning } = useAuthStore();
  const userId = user?.id;
  const identityEpoch = captureIdentitySession().epoch;
  const pipSessionId = session?.user.id === userId ? guideSessionId(session?.access_token) : undefined;
  useLayoutEffect(() => {
    void prefetchGuideEligibility(userId, identityEpoch, pipSessionId);
  }, [userId, identityEpoch, pipSessionId]);
  const { locale } = useLocale();
  useAutoSaveBill();

  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isRouletteOpen, setIsRouletteOpen] = useState(false);
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<WorkspaceTab>('items');
  const initialSignInPage = useRef<ActivePage>(signInPage());
  const [activePage, setActivePage] = useState<ActivePage>(initialSignInPage.current);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isSwitchAccountOpen, setIsSwitchAccountOpen] = useState(false);
  const [guestTrialOpen, setGuestTrialOpen] = useState(false);
  const [isResetPasswordRoute, setIsResetPasswordRoute] = useState(
    () => new URLSearchParams(window.location.search).get('reset-password') === '1',
  );

  const resetSignInNavigation = useCallback(() => {
    setActivePage(initialSignInPage.current);
    setMobileTab('items');
    setIsSwitchAccountOpen(false);
    setIsScanOpen(false);
    setIsShareOpen(false);
    setIsRouletteOpen(false);
    setIsFeedbackOpen(false);
    setGuestTrialOpen(false);
  }, []);
  useLayoutEffect(() => {
    if (userId) resetSignInNavigation();
  }, [userId, identityEpoch, resetSignInNavigation]);

  useOwnedBillRealtime(currentBill, userId);
  const { isAdminAccount, adminUserId, adminEpoch, bootstrapError, retryBootstrap } = useWorkspaceBootstrap(userId, identityEpoch, initializeNewBill);

  useWorkspaceBrowserEffects({ theme, activePage, userId, workspaceReady: Boolean(user && !isTransitioning && persistenceHydration === 'ready' && !bootstrapError && isAdminAccount === false && adminUserId === userId && adminEpoch === identityEpoch), importBillFromURL, loadBillFromHistory });

  const finishPasswordReset = () => {
    window.history.replaceState({}, '', window.location.pathname);
    setIsResetPasswordRoute(false);
  };

  if (isResetPasswordRoute) {
    return <Suspense fallback={<WorkspaceLoading locale={locale} />}><ResetPasswordPage onComplete={finishPasswordReset} /></Suspense>;
  }

  if (!user) {
    // Keep an active guest bill mounted while the sign-in form is submitting.
    // Otherwise an unsuccessful login unmounts GuestTrial and loses local items.
    if (isTransitioning && !guestTrialOpen) {
      return <WorkspaceLoading locale={locale} />;
    }
    if (guestTrialOpen) return <Suspense fallback={<WorkspaceLoading locale={locale} />}><GuestTrial onExit={() => setGuestTrialOpen(false)} /></Suspense>;
    return <Suspense fallback={<WorkspaceLoading locale={locale} />}><LandingPage onTryGuest={() => setGuestTrialOpen(true)} /></Suspense>;
  }

  if (bootstrapError) {
    return <WorkspaceInitError locale={locale} onRetry={retryBootstrap} />;
  }

  if (isTransitioning || persistenceHydration === 'pending' || isAdminAccount === null || adminUserId !== userId || adminEpoch !== identityEpoch) {
    return <WorkspaceLoading locale={locale} />;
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
    return <WorkspaceInitError locale={locale} onRetry={retryBootstrap} />;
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

  return (
    <>
      <AppShell activePage={activePage} onNavigate={handleNavigate} neoSingleBill={activePage === 'workspace' && (useNeoSingleBill || isTimelineViewer)} onShare={openShare} onNewBill={() => { void handleNewBill(); }}>

      {activePage === 'workspace' && session?.user.id === userId && !versioned &&
        !isBillReadOnly(currentBill, userId) && !isScanOpen && !isShareOpen && !isRouletteOpen && (
          <FirstSignInGuide key={`${userId}:${identityEpoch}:${pipSessionId}:${isTimelineViewer}`} sessionId={pipSessionId} kind={isTimelineViewer ? 'group' : 'single'} />
        )}
      {activePage === 'analytics' && session?.user.id === userId && (
        <FirstSignInGuide key={`${userId}:${identityEpoch}:${pipSessionId}:reports`} sessionId={pipSessionId} kind="reports" />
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

      <div className="workspace-content flex-1">
        <Suspense fallback={<p role="status" className="py-12 text-center text-ink-2">{t('loading', locale)}</p>}>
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
          <main className="mx-auto max-w-7xl px-4 pt-6 lg:pb-6 sm:px-6 lg:px-8">
            <Suspense fallback={<p className="py-12 text-center text-ink-2">{t('loading', locale)}</p>}>
              <SpendingAnalyticsDashboard />
            </Suspense>
          </main>
        )}

        {activePage === 'profile' && (
          <ProfilePage onBack={() => setActivePage('workspace')} onOpenSupport={() => setIsFeedbackOpen(true)} onSwitchAccount={() => setIsSwitchAccountOpen(true)} />
        )}

        </Suspense>

        {activePage === 'workspace' && import.meta.env.MODE === 'financial-staging' && import.meta.env.VITE_LEGACY_CAS_R22 === 'true' &&
          <LegacyRecoveryPanel key={`${userId}:${currentBill.id}`} locale={locale} />}
        {activePage === 'workspace' && (
          <WorkspaceContent currentBill={currentBill} userId={userId} identityEpoch={identityEpoch}
            locale={locale} versioned={versioned} useNeoSingleBill={useNeoSingleBill}
            isTimelineViewer={isTimelineViewer} desktopWorkspace={desktopWorkspace}
            mobileTab={mobileTab} setMobileTab={setMobileTab} updateBillTitle={updateBillTitle}
            openScan={openScan} openShare={openShare} openRoulette={openRoulette}
            onProfile={() => handleNavigate('profile')} handleNewBill={handleNewBill} />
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
        <DeferredScanReceiptModal isOpen={isScanOpen} onClose={() => setIsScanOpen(false)} />
        <DeferredShareModal isOpen={isShareOpen} onClose={() => setIsShareOpen(false)} />
        <DeferredLuckyRouletteModal isOpen={isRouletteOpen} onClose={() => setIsRouletteOpen(false)} />
      </>}
      </AppShell>
      <AuthModal
        isOpen={isSwitchAccountOpen}
        onClose={() => setIsSwitchAccountOpen(false)}
        onSignIn={resetSignInNavigation}
        initialMode="login"
        switchAccountMode
      />
    </>
  );
}

export function App() {
  const { locale } = useLocale();
  const publicRoute = parsePublicBillRoute(window.location.pathname, window.location.hash);
  if (publicRoute) {
    return <Suspense fallback={<WorkspaceLoading locale={locale} />}><PublicBillPage key={`${publicRoute.billId}:${publicRoute.token}`} {...publicRoute} /></Suspense>;
  }
  const legalPath = window.location.pathname.replace(/\/+$/, '');
  if (legalPath === '/privacy' || legalPath === '/terms') {
    return <Suspense fallback={<WorkspaceLoading locale={locale} />}><LegalPage kind={legalPath === '/privacy' ? 'privacy' : 'terms'} /></Suspense>;
  }
  return <AppContent />;
}

export default App;
