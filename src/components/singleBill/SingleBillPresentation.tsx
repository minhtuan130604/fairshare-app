
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  ChevronDown,
  Dices,
  Pencil,
  Plus,
  ScanLine,
  Users,
} from 'lucide-react';

import type {
  BillSession,
  Member,
  MemberBreakdown,
  SettlementTransaction,
} from '../../types/bill';

import { Avatar } from '../ui/Avatar';
import { CategoryPickerTrigger } from '../bill/CategoryPickerSheet';
import { isPreviewReady, legacyLedgerScope, remainingPreviewTransfers, type LegacyLedgerListener, type LegacyLedgerSnapshot } from './previewState';
import { paymentViewKey } from '../../lib/paymentReviewV2';
import { getOpeningHistoryLedger } from '../../lib/historyLedgerPrefetch';
import { getPaymentSessionEpoch, subscribePaymentSession } from '../../lib/securePayments';
import { SingleBillFees } from './SingleBillFees';
import { useLocale, t } from '../../hooks/useLocale';

interface SingleBillPresentationProps {
  bill: BillSession;
  members: Member[];
  breakdowns: MemberBreakdown[];
  transfers: SettlementTransaction[];
  billTotal: number;
  subtotal: number;
  tax: number;
  tip: number;
  viewerMemberId?: string;
  readOnly: boolean;
  labels: Record<string, string>;
  controls: ReactNode;
  itemList: ReactNode;
  ledgerAccountId?: string | null;
  renderSettlement: (summary: ReactNode, onLedgerSnapshot?: LegacyLedgerListener) => ReactNode;
  formatMoney: (amount: number) => string;
  formatDate: (date: string) => string;
  onBillTitleChange: (title: string) => void;
  onTaxChange: (percent: number) => void;
  onTipChange: (percent: number) => void;
  onCategoryChange: (category: string) => void;
  onOpenMembers: () => void;
  onOpenAddItem: () => void;
  onScanReceipt: () => void;
  onNewBill: () => void;
  onShare: () => void;
  onRoulette: () => void;
}

export function SingleBillPresentation(
  props: SingleBillPresentationProps
) {
  const {
    bill,
    members,
    breakdowns,
    transfers,
    billTotal,
    subtotal,
    tax,
    tip,
    viewerMemberId,
    readOnly,
    labels,
    controls,
    itemList,
    renderSettlement,
    ledgerAccountId = null,
    formatMoney,
    formatDate,
    onBillTitleChange,
    onTaxChange,
    onTipChange,
    onCategoryChange,
    onOpenMembers,
    onOpenAddItem,
    onScanReceipt,
    onNewBill,
    onRoulette,
  } = props;

  const { locale } = useLocale();
  const ready = isPreviewReady(bill);
  const itemsSectionId = useId();

  const [itemsExpanded, setItemsExpanded] = useState(true);
  const previousItemCount = useRef(bill.items?.length ?? 0);

  useEffect(() => {
    const itemCount = bill.items?.length ?? 0;

    if (itemCount > previousItemCount.current) {
      setItemsExpanded(true);
    }

    previousItemCount.current = itemCount;
  }, [bill.items?.length]);

  const payer = members.find(
    member => member.id === bill.paidByMemberId
  );

  const paymentEpoch = useSyncExternalStore(subscribePaymentSession, getPaymentSessionEpoch, getPaymentSessionEpoch);
  const scope = legacyLedgerScope(bill, ledgerAccountId, paymentEpoch, ledgerAccountId ? paymentViewKey(bill) : null);
  const [ledgerSnapshot, setLedgerSnapshot] = useState<LegacyLedgerSnapshot | null>(() => {
    const rows = getOpeningHistoryLedger(bill, ledgerAccountId);
    return scope && rows ? { scope, rows } : null;
  });
  const { remaining, verified } = remainingPreviewTransfers(bill, transfers, ledgerAccountId, scope, ledgerSnapshot);
  // A shared ledger may expose only the viewer's transfers. Verify the
  // personal balance independently without claiming that the whole bill is settled.
  const balanceVerified = verified || Boolean(viewerMemberId && remainingPreviewTransfers(
    bill, transfers.filter(transfer => transfer.fromMemberId === viewerMemberId || transfer.toMemberId === viewerMemberId),
    ledgerAccountId, scope, ledgerSnapshot,
  ).verified);
  const statusUnverified = Boolean(ledgerAccountId && transfers.length && !verified);
  const balanceUnverified = Boolean(ledgerAccountId && transfers.length && !balanceVerified);

  const incoming = remaining
    .filter(transfer => transfer.toMemberId === viewerMemberId)
    .reduce((sum, transfer) => sum + transfer.amount, 0);

  const outgoing = remaining
    .filter(transfer => transfer.fromMemberId === viewerMemberId)
    .reduce((sum, transfer) => sum + transfer.amount, 0);

  const balance = incoming - outgoing;

  const groupRemaining = remaining.reduce(
    (sum, transfer) => sum + transfer.amount,
    0
  );

  const status = !ready
    ? 'incomplete'
    : transfers.length === 0
      ? 'neutral'
      : statusUnverified
        ? 'unverified'
        : remaining.length === 0
          ? 'confirmed'
          : 'pending';

  const summary = (
    <div
      className="single-bill-settlement-total"
      data-ledger-state={ledgerAccountId ? (balanceUnverified ? 'unverified' : transfers.length ? 'verified' : 'not-required') : 'local'}
      aria-live="polite"
      data-direction={
        balanceUnverified || !viewerMemberId
          ? 'neutral'
          : balance > 0.01
            ? 'receive'
            : balance < -0.01
              ? 'pay'
              : 'neutral'
      }
    >
      <span>
        {!viewerMemberId
          ? labels.groupRemaining
          : balanceUnverified
            ? labels.netBalance
            : balance > 0.01
              ? labels.youReceive
              : balance < -0.01
                ? labels.youPay
                : labels.netBalance}
      </span>

      <strong>
        {balanceUnverified ? '—' : formatMoney(
          viewerMemberId ? Math.abs(balance) : groupRemaining
        )}
      </strong>

      <p className="single-bill-payment-note">
        {balanceUnverified ? labels.ledgerPending : labels.paymentNote}
      </p>
    </div>
  );

  return (
    <div className="single-bill-screen single-bill-screen--unified">
      {/* ==========================================
          BILL MODE TOOLBAR
      ========================================== */}

      {!readOnly ? (
        <div className="single-bill-toolbar">
          <div className="single-bill-toolbar-controls">{controls}</div>
        </div>
      ) : (
        <div className="single-bill-viewer-notice" role="status">
          {locale === 'vi' ? 'Hóa đơn được chia sẻ · Chỉ xem' : locale === 'ru' ? 'Общий счёт · Только просмотр' : locale === 'zh' ? '共享账单 · 仅查看' : 'Shared bill · Read only'}
        </div>
      )}

      {/* ==========================================
          BILL SUMMARY
      ========================================== */}

      <section
        className="single-bill-summary"
        aria-label={labels.billSummary}
      >
        <div className="single-bill-summary-top">
          <div className="single-bill-summary-title">
            <div className="single-bill-title-line">
              <input
                id="single-bill-title"
                aria-label={labels.billName}
                value={bill.title}
                onChange={event =>
                  onBillTitleChange(event.target.value)
                }
                placeholder={labels.untitled}
                disabled={readOnly}
              />

              {!readOnly && (
                <Pencil size={15} aria-hidden="true" />
              )}
            </div>
          </div>

          <span
            className="single-bill-status"
            data-state={status}
          >
            {!ready
              ? labels.incomplete
              : transfers.length === 0
                ? labels.noTransfers
                : statusUnverified
                  ? labels.ledgerUnverified
                  : remaining.length === 0
                    ? labels.confirmed
                    : labels.unsettled}
          </span>
          <button type="button" className="single-bill-new" onClick={onNewBill}
            title={({ vi: 'Hóa đơn mới', en: 'New bill', ru: 'Новый счёт', zh: '新建账单' } as const)[locale]}
            aria-label={({ vi: 'Hóa đơn mới', en: 'New bill', ru: 'Новый счёт', zh: '新建账单' } as const)[locale]}>
            <Plus size={15} aria-hidden="true" />
            <span>{({ vi: 'Hóa đơn mới', en: 'New bill', ru: 'Новый счёт', zh: '新建账单' } as const)[locale]}</span>
          </button>
        </div>

        <div className="single-bill-summary-middle">
          <strong className="single-bill-total">
            {formatMoney(billTotal)}
          </strong>

          <div className="single-bill-summary-meta-row">
            <span className="single-bill-meta">
              {payer?.name || labels.noPayer}
              {' · '}
              {formatDate(bill.date)}
            </span>
            <CategoryPickerTrigger
              appearance="hero"
              value={bill.category}
              onChange={onCategoryChange}
              disabled={readOnly}
              className="single-bill-category-trigger"
            />
          </div>
        </div>

        <div className="single-bill-card-controls">
          <button
            type="button"
            className="single-bill-link"
            onClick={onOpenMembers}
            data-pip-guide="single-members"
            disabled={readOnly}
          >
            <Users size={14} aria-hidden="true" />
            {labels.manageMembers}
          </button>

          <div
            className="single-bill-avatar-stack"
            aria-label={`${members.length} ${labels.members}`}
          >
            {members.slice(0, 4).map(member => (
              <Avatar
                key={member.id}
                member={member}
                size="sm"
                className="single-bill-avatar"
              />
            ))}

            {members.length > 4 && (
              <span className="single-bill-avatar-more">
                +{members.length - 4}
              </span>
            )}
          </div>
        </div>

        <SingleBillFees
          taxPercent={bill.taxPercent} tipPercent={bill.tipPercent} subtotal={subtotal}
          tax={tax} tip={tip} labels={labels} locale={locale} formatMoney={formatMoney}
          readOnly={readOnly} onTaxChange={onTaxChange} onTipChange={onTipChange}
        />

        {ready && (
          <details className="single-bill-member-breakdown">
            <summary>
              {t('eachPersonPays', locale)}
              <ChevronDown size={16} aria-hidden="true" />
            </summary>

            {breakdowns.map(entry => {
              const member = members.find(
                m => m.id === entry.memberId
              );

              return (
                <div key={entry.memberId}>
                  <Avatar member={member} size="sm" />
                  <span>
                    {member?.name || labels.member}
                  </span>
                  <b>{formatMoney(entry.totalOwed)}</b>
                </div>
              );
            })}
          </details>
        )}
      </section>

      {/* ==========================================
          DESKTOP PARTICIPANTS
      ========================================== */}

      <section
        className="single-bill-participants card"
        aria-label={labels.participants}
      >
        <div className="single-bill-section-head">
          <div>
            <h2>{labels.participants}</h2>
            <p>
              {members.length} {labels.members}
            </p>
          </div>

          <button
            type="button"
            className="single-bill-link"
            onClick={onOpenMembers}
            disabled={readOnly}
          >
            <Users size={14} aria-hidden="true" />
            {labels.manageMembers}
          </button>
        </div>

        {members.length > 0 ? (
          <div className="single-bill-participant-list">
            {members.map(member => (
              <div
                className="single-bill-participant"
                key={member.id}
              >
                <Avatar member={member} size="md" />

                <span title={member.name}>
                  {member.name}
                </span>

                {member.id === bill.paidByMemberId && (
                  <small>{labels.payer}</small>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="single-bill-empty">
            {labels.noMembers}
          </p>
        )}
      </section>

      {/* ==========================================
          ITEMS + ACTION BAR
      ========================================== */}

      <section
        className="single-bill-items"
        aria-labelledby={`${itemsSectionId}-heading`}
      >
        <div className="single-bill-section-head single-bill-items-head">
          <h2 id={`${itemsSectionId}-heading`}>
            {labels.items} · {bill.items?.length ?? 0}
          </h2>

          <div
            className="single-bill-item-actions"
            aria-label={labels.itemActions}
          >
            {!readOnly && (
              <>
                <button
                  type="button"
                  className="btn single-bill-scan-action"
                  data-pip-guide="single-scan"
                  onClick={onScanReceipt}
                >
                  <ScanLine
                    size={16}
                    aria-hidden="true"
                  />
                  <span>{labels.scan}</span>
                </button>

                <button
                  type="button"
                  className="btn single-bill-add-action"
                  data-pip-guide="single-add"
                  onClick={onOpenAddItem}
                >
                  <Plus
                    size={16}
                    aria-hidden="true"
                  />
                  <span>{labels.addItem}</span>
                </button>
              </>
            )}

            <button
              type="button"
              className="single-bill-items-toggle"
              aria-expanded={itemsExpanded}
              aria-controls={`${itemsSectionId}-content`}
              onClick={() =>
                setItemsExpanded(value => !value)
              }
            >
              <span>
                {itemsExpanded
                  ? labels.collapseItems || 'Hide items'
                  : labels.expandItems || 'Show items'}
              </span>

              <ChevronDown
                className="single-bill-items-chevron"
                size={16}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        
{!itemsExpanded && (
  <div
    className="single-bill-items-collapsed-summary"
    role="status"
  >
    <div className="single-bill-collapsed-stat">
      <span>
        {locale === 'ru' ? 'Всего позиций'
          : locale === 'vi' ? 'Tổng số món'
          : locale === 'zh' ? '商品数量'
          : 'Total items'}
      </span>
      <strong>{bill.items?.length ?? 0}</strong>
    </div>

    <div className="single-bill-collapsed-stat single-bill-collapsed-stat--amount">
      <span>
        {locale === 'ru' ? 'Сумма позиций'
          : locale === 'vi' ? 'Tổng tiền món'
          : locale === 'zh' ? '商品小计'
          : 'Items subtotal'}
      </span>
      <strong>{formatMoney(subtotal)}</strong>
    </div>
  </div>
)}


        
<div
  id={`${itemsSectionId}-content`}
  hidden={!itemsExpanded}
  className="single-bill-items-content"
>
  {itemList}
</div>

<div className="single-bill-rounding-action mt-3" hidden={readOnly}>
  <button
    type="button"
    className="btn btn-secondary"
    onClick={onRoulette}
  >
    <Dices size={16} aria-hidden="true" />
    {t('rouletteTitle', locale)}
  </button>
</div>
</section>


      {/* ==========================================
          SETTLEMENT
      ========================================== */}

      <section className="single-bill-settlement" data-pip-guide="single-settlement">
        {ready ? (
          renderSettlement(summary, ledgerAccountId ? setLedgerSnapshot : undefined)
        ) : (
          <div className="card p-4">
            <h2 className="font-semibold">
              {t('settlementTitle', locale)}
            </h2>
            <p className="single-bill-empty">
              {labels.incompleteHint}
            </p>
          </div>
        )}
      </section>

    </div>
  );
}
