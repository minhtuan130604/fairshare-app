
import { lazy, Suspense, useState } from 'react';
import { HomePage } from './pages/HomePage';
import { HistoryPage } from './pages/HistoryPage';
import { GroupsPage } from './pages/GroupsPage';
import { ProfilePage } from './pages/ProfilePage';

const AdminPage = lazy(() => import('./pages/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })));
const SpendingAnalyticsDashboard = lazy(() => import('./components/analytics/SpendingAnalyticsDashboard').then(({ SpendingAnalyticsDashboard }) => ({ default: SpendingAnalyticsDashboard })));

import { useBillStore } from './store/useBillStore';
import { useAuthStore } from './store/useAuthStore';
import { LandingPage } from './components/auth/LandingPage';
import { AuthModal } from './components/auth/AuthModal';
import { GuestTrial } from './components/guest/GuestTrial';
import { LegalPage } from './pages/LegalPage';
import { ResetPasswordPage } from './components/auth/ResetPasswordPage';
import { AppShell } from './components/layout/AppShell';
import { shouldRenderNeoSingleBill } from './components/singleBill/previewState';
import './components/layout/AppShell.css';
import { Footer } from './components/layout/Footer';
import { SupportWidget } from './components/support/SupportWidget';

import { ScanReceiptModal } from './components/items/ScanReceiptModal';
import { ShareModal } from './components/summary/ShareModal';
import { LuckyRouletteModal } from './components/summary/LuckyRouletteModal';
import { useLocale, t } from './hooks/useLocale';
import { useAutoSaveBill } from './hooks/useAutoSaveBill';
import { MobileNav } from './components/layout/MobileNav';
import { useRealtimeBills } from './hooks/useRealtimeBills';
import { captureIdentitySession } from './lib/accountIdentity';
import { PublicBillPage } from './pages/PublicBillPage';
import { parsePublicBillRoute } from './lib/publicBillLinks';

import type { ActivePage } from './components/layout/Header';

import { isBillReadOnly } from './types/bill';
import { isVersionedBill } from './utils/billFinancialLifecycle';
import './components/layout/Workspace.css';
import './components/groupBills/GroupBillsScreen.css';

import { WorkspaceContent, type WorkspaceTab } from './components/WorkspaceContent';
import { WorkspaceLoading, WorkspaceInitError } from './components/layout/WorkspaceStartup';
import { WorkspaceSaveStatus } from './components/layout/WorkspaceSaveStatus';
import { useOwnedBillRealtime } from './hooks/useOwnedBillRealtime';
import { useWorkspaceBootstrap } from './hooks/useWorkspaceBootstrap';
import { useDesktopWorkspace, useWorkspaceBrowserEffects } from './hooks/useWorkspaceBrowserEffects';

function AppContent() {
  useRealtimeBills();
  const desktopWorkspace = useDesktopWorkspace();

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
  const { status: saveStatus } = useAutoSaveBill();

  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isRouletteOpen, setIsRouletteOpen] = useState(false);
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<WorkspaceTab>('items');
  const [activePage, setActivePage] = useState<ActivePage>('workspace');
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isSwitchAccountOpen, setIsSwitchAccountOpen] = useState(false);
  const [guestTrialOpen, setGuestTrialOpen] = useState(false);
  const [isResetPasswordRoute, setIsResetPasswordRoute] = useState(
    () => new URLSearchParams(window.location.search).get('reset-password') === '1',
  );

  useOwnedBillRealtime(currentBill, userId);
  const { isAdminAccount, adminUserId, adminEpoch, bootstrapError, retryBootstrap } = useWorkspaceBootstrap(userId, identityEpoch, initializeNewBill);

  useWorkspaceBrowserEffects({ theme, activePage, userId, importBillFromURL, loadBillFromHistory });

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
      return <WorkspaceLoading locale={locale} />;
    }
    if (guestTrialOpen) return <GuestTrial onExit={() => setGuestTrialOpen(false)} />;
    return <LandingPage onTryGuest={() => setGuestTrialOpen(true)} />;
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

      <WorkspaceSaveStatus saveStatus={saveStatus} isSyncing={isSyncing} locale={locale} />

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
