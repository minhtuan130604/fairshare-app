import { useMemo, useState } from 'react';
import { CheckCircle2, Dices, Pencil, Plus } from 'lucide-react';
import { useBillStore } from '../store/useBillStore';
import { t, type Locale } from '../hooks/useLocale';
import { isBillReadOnly, type BillSession } from '../types/bill';
import { exportBillToCsv } from '../utils/exportCsv';
import { buildFinancialViewModel } from '../utils/financialViewModel';
import { EmptyBillState } from './layout/EmptyBillState';
import { SingleBillWorkspace } from './singleBill/SingleBillWorkspace';
import { GroupBillsOverview } from './groupBills/GroupBillsOverview';
import { BillControls } from './layout/BillControls';
import { MemberManager } from './members/MemberManager';
import { QuickAddForm } from './items/QuickAddForm';
import { ItemList } from './items/ItemList';
import { TimelineExpenseList } from './items/TimelineExpenseList';
import { LiveReceiptCard } from './summary/LiveReceiptCard';
import { DebtSettlementFlow } from './summary/DebtSettlementFlow';
import { financialPaymentV2Actions, financialPaymentV2Preview } from '../lib/secureFinancialPayments';
import { ActionButtons } from './summary/ActionButtons';
import { VersionedBillPreview } from './singleBill/VersionedBillPreview';
import { VersionedBillCreate } from './singleBill/VersionedBillCreate';
import { VersionedBillEditor } from './singleBill/VersionedBillEditor';
import { VersionedSaveRecoveryPanel } from './singleBill/VersionedSaveRecoveryPanel';

const WORKSPACE_COPY = {
  vi: { workspace: 'WORKSPACE', billTitlePlaceholder: 'Đặt tên hóa đơn...', editTitle: 'Sửa tên hóa đơn', newBill: 'Hóa đơn mới', items: 'món', aiReady: 'AI sẵn sàng' },
  en: { workspace: 'WORKSPACE', billTitlePlaceholder: 'Name this bill...', editTitle: 'Edit bill title', newBill: 'New bill', items: 'items', aiReady: 'AI Ready' },
  ru: { workspace: 'РАБОЧЕЕ ПРОСТРАНСТВО', billTitlePlaceholder: 'Название счёта...', editTitle: 'Изменить название счёта', newBill: 'Новый счёт', items: 'позиций', aiReady: 'ИИ готов' },
  zh: { workspace: '工作区', billTitlePlaceholder: '为账单命名...', editTitle: '编辑账单名称', newBill: '新建账单', items: '个项目', aiReady: 'AI 已就绪' },
} as const;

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

export type WorkspaceTab = 'members' | 'items' | 'summary';

interface WorkspaceContentProps {
  currentBill: BillSession;
  userId: string | undefined;
  identityEpoch: number;
  locale: Locale;
  versioned: boolean;
  useNeoSingleBill: boolean;
  isTimelineViewer: boolean;
  desktopWorkspace: boolean;
  mobileTab: WorkspaceTab;
  setMobileTab: (tab: WorkspaceTab) => void;
  updateBillTitle: (title: string) => void;
  openScan: () => void;
  openShare: () => void;
  openRoulette: () => void;
  onProfile: () => void;
  handleNewBill: () => void;
}

// Owns workspace rendering only; AppContent retains session and navigation ownership.
export function WorkspaceContent({ currentBill, userId, identityEpoch, locale, versioned,
  useNeoSingleBill, isTimelineViewer, desktopWorkspace, mobileTab, setMobileTab,
  updateBillTitle, openScan, openShare, openRoulette, onProfile, handleNewBill,
}: WorkspaceContentProps) {
  const workspaceCopy = WORKSPACE_COPY[locale];
  const versionedView = useMemo(() => versioned ? buildFinancialViewModel(currentBill) : null, [versioned, currentBill]);
  return (
    <main className={`workspace-main mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8 lg:py-6${useNeoSingleBill ? ' single-bill-main' : ''}${isTimelineViewer ? ' group-bills-neo' : ''}`}>
      {import.meta.env.VITE_FINANCIAL_SAVE_V2 === 'true' && userId && (
        <VersionedBillCreate key={`${userId}:${identityEpoch}:${currentBill.id}`} bill={currentBill} owner={userId} locale={locale} />
      )}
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
          {financialPaymentV2Preview && userId && ((currentBill.user_id === userId && !currentBill.isSharedBill) || (financialPaymentV2Actions && currentBill.isSharedBill)) &&
            versionedView.kind === 'v2' && versionedView.result.status === 'complete' && <DebtSettlementFlow />}
          {versionedView.kind === 'v2' && versionedView.result.status === 'complete' && (
            <VersionedExportButton key={`${userId}:${currentBill.id}`} bill={currentBill} locale={locale} />
          )}
          <button type="button" className="btn btn-secondary mt-4" onClick={handleNewBill}>{workspaceCopy.newBill}</button>
        </>
      ) : useNeoSingleBill ? <>
        <SingleBillWorkspace key={currentBill.id} onScan={openScan} onShare={openShare}
          onRoulette={openRoulette} onProfile={onProfile} />
      </> : <>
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
            disabled={isBillReadOnly(currentBill, userId)}
            aria-label={workspaceCopy.editTitle}
            className="min-w-0 flex-1 bg-transparent text-2xl font-extrabold tracking-tight text-ink outline-none placeholder:text-ink-2 disabled:cursor-default sm:text-3xl"
          />
          <Pencil
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-ink-2 transition-colors group-focus-within:text-accent"
          />
        </div>
        {Boolean(currentBill?.isSharedBill && currentBill?.user_id && userId && currentBill.user_id !== userId) && (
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
          {isTimelineViewer && <button type="button" className="group-bills-roulette" onClick={openRoulette}>
            <Dices size={18} aria-hidden="true" /> {t('rouletteTitle', locale)}
          </button>}
          {desktopWorkspace && <DebtSettlementFlow showEmptyTimelineCard={isTimelineViewer} />}
          {!isTimelineViewer && <ActionButtons onShare={openShare} onRoulette={openRoulette} />}
        </div>
      </div>

      {/* Group Bills has a single continuous mobile flow as in the approved Figma pilot. */}
      {isTimelineViewer ? (
        <div className="group-bills-mobile-flow mt-4 space-y-4 lg:hidden">
          <TimelineExpenseList />
          <button type="button" className="group-bills-roulette" onClick={openRoulette}>
            <Dices size={18} aria-hidden="true" /> {t('rouletteTitle', locale)}
          </button>
          <div className="workspace-summary space-y-4">
            {!desktopWorkspace && <DebtSettlementFlow showEmptyTimelineCard={isTimelineViewer} />}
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
  );
}
