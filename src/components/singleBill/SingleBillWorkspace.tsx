import { useShallow } from 'zustand/react/shallow';

import { useEffect, useMemo, useState } from 'react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { useLocale } from '../../hooks/useLocale';
import { BillControls } from '../layout/BillControls';
import { buildFinancialViewModel } from '../../utils/financialViewModel';
import { VersionedBillPreview } from './VersionedBillPreview';
import {
  formatCurrency,
  formatShortDate,
} from '../../utils/formatters';
import { isBillReadOnly } from '../../types/bill';
import { Modal } from '../ui/Modal';
import { MemberManager } from '../members/MemberManager';
import { ItemFormSheet } from '../items/ItemFormSheet';
import { DebtSettlementFlow } from '../summary/DebtSettlementFlow';
import { SingleBillPresentation } from './SingleBillPresentation';
import { ItemList } from '../items/ItemList';
import { resolvePreviewViewer } from './previewState';
import { SINGLE_BILL_COPY } from './singleBillCopy';
import { supabase } from '../../lib/supabase';
import { paymentV2Preview } from '../../lib/paymentReviewV2';

interface SingleBillWorkspaceProps {
  onScan: () => void;
  onShare: () => void;
  onRoulette: () => void;
  onProfile: () => void;
}

export function SingleBillWorkspace({
  onScan,
  onShare,
  onRoulette,
  onProfile,
}: SingleBillWorkspaceProps) {
  const store = useBillStore(useShallow(state => ({ currentBill: state.currentBill, updateBillTitle: state.updateBillTitle, updateTax: state.updateTax, updateTip: state.updateTip, updateBillCategory: state.updateBillCategory, createFreshBill: state.createFreshBill })));
  const { currentBill } = store;
  const { user } = useAuthStore();
  const profile = useProfileStore(state => state.profile);
  const { locale } = useLocale();

  const [dialog, setDialog] = useState<
    'members' | 'add' | null
  >(null);

  const [isMobile, setIsMobile] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 767.98px)').matches
  );

  useEffect(() => {
    const query = window.matchMedia('(max-width: 767.98px)');

    const update = () => setIsMobile(query.matches);

    update();
    query.addEventListener('change', update);

    return () => query.removeEventListener('change', update);
  }, []);

  const copy = SINGLE_BILL_COPY[locale];

  const financial = useMemo(() => buildFinancialViewModel(currentBill), [currentBill]);
  if (!currentBill || financial.kind === 'empty') return null;
  if (financial.kind !== 'legacy') {
    return <VersionedBillPreview bill={currentBill} view={financial} locale={locale} />;
  }
  const { totals, memberBreakdowns: breakdowns, settlements: transfers } = financial;

  const billMembers = Array.isArray(currentBill.members)
    ? currentBill.members
    : [];

  const readOnly = isBillReadOnly(
    currentBill,
    user?.id
  );

  const viewerMemberId = resolvePreviewViewer(
    billMembers,
    user ?? undefined
  );

  const displayMembers = billMembers.map(member =>
    member.id === viewerMemberId &&
    profile?.id === user?.id &&
    profile?.display_name
      ? {
          ...member,
          name: profile.display_name,
          avatar_url:
            profile.avatar_url || member.avatar_url,
        }
      : member
  );

  const money = (amount: number) =>
    formatCurrency(
      amount,
      currentBill.currency,
      locale
    );

  const clampPercent = (value: number) =>
    Number.isFinite(value)
      ? Math.max(0, Math.min(100, value))
      : 0;

  const closeDialog = () => setDialog(null);

  return (
    <>
      <SingleBillPresentation
        key={JSON.stringify([user?.id, currentBill.id, currentBill.shareId])}
        bill={currentBill}
        members={displayMembers}
        breakdowns={breakdowns}
        transfers={transfers}
        billTotal={totals.total}
        subtotal={totals.subtotal}
        tax={totals.tax}
        tip={totals.tip}
        viewerMemberId={viewerMemberId}
        readOnly={readOnly}
        labels={copy}
        controls={<BillControls compact />}
        itemList={
          <ItemList
            workspace
            workspaceMembers={displayMembers}
          />
        }
        ledgerAccountId={supabase && !paymentV2Preview ? user?.id ?? null : null}
        renderSettlement={(summary, onLedgerSnapshot) => (
          <DebtSettlementFlow
            workspaceSummary={summary}
            onLedgerSnapshot={onLedgerSnapshot}
            onNavigate={page => {
              if (page === 'profile') onProfile();
            }}
          />
        )}
        formatMoney={money}
        formatDate={date =>
          formatShortDate(date, locale)
        }
        onBillTitleChange={title => {
          if (!readOnly) {
            store.updateBillTitle(title);
          }
        }}
        onTaxChange={value => {
          if (!readOnly) {
            store.updateTax(clampPercent(value));
          }
        }}
        onTipChange={value => {
          if (!readOnly) {
            store.updateTip(clampPercent(value));
          }
        }}
        onCategoryChange={category => {
          if (!readOnly) store.updateBillCategory(category);
        }}
        onOpenMembers={() => setDialog('members')}
        onOpenAddItem={() => {
          if (!readOnly) {
            setDialog('add');
          }
        }}
        onScanReceipt={onScan}
        onNewBill={() => {
          void store.createFreshBill('SINGLE').then(result => {
            if (['error', 'cancelled', 'superseded'].includes(result.status)) {
              window.alert(({ vi: 'Không lưu được hóa đơn cũ. Vui lòng thử lại.', en: 'Previous bill could not be saved.', ru: 'Не удалось сохранить предыдущий счёт.', zh: '无法保存旧账单。' } as const)[locale]);
            }
          });
        }}
        onShare={onShare}
        onRoulette={onRoulette}
      />

      {/* Manage Members — giữ nguyên cách hiển thị */}
      {isMobile ? (
        dialog === 'members' && (
          <div className="member-mobile-overlay">
            <MemberManager
              mobilePresentation
              onClose={closeDialog}
            />
          </div>
        )
      ) : (
        
<Modal
  isOpen={dialog === 'members'}
  onClose={closeDialog}
  title={copy.manageMembers}
  maxWidth="max-w-3xl"
>
  <MemberManager
    desktopPresentation
    onClose={closeDialog}
  />
</Modal>

      )}

      {/* P3B — Add Item sử dụng Bottom Sheet mới */}
      {dialog === 'add' && !readOnly && (
        <ItemFormSheet
          key={currentBill.id}
          mode="add"
          members={displayMembers}
          onClose={closeDialog}
        />
      )}
    </>
  );
}
