import { t, type Locale } from '../../hooks/useLocale';
import { formatCurrency } from '../../utils/formatters';
import type { BillSession, BillExpense, MemberBreakdown, SettlementTransaction } from '../../types/bill';
import type { calculateBillTotals } from '../../utils/calculations';

interface ShareReceiptBreakdownProps {
  currentBill: BillSession;
  locale: Locale;
  expenses: BillExpense[];
  breakdowns: MemberBreakdown[];
  settlements: SettlementTransaction[];
  billTotals: ReturnType<typeof calculateBillTotals>;
  getMemberLabel: (id: string) => string;
}

export function ShareReceiptBreakdown({ currentBill, locale, expenses, breakdowns, settlements, billTotals, getMemberLabel }: ShareReceiptBreakdownProps) {
  const { subtotal: billSubtotal, tax: totalTax, tip: totalTip, total: grandTotal } = billTotals;
  return (
    <>
      {currentBill.mode === 'TIMELINE' ? (
        <div className="space-y-3">
          {expenses.map((expense, expenseIndex) => (
            <div key={expense.id} className="fs-share-expense-block rounded-xl border border-line/60 bg-surface-2/60 p-3">
              <div className="fs-share-export-row flex items-center justify-between gap-2">
                <div className="text-sm font-semibold">
                  {expense.time || '--:--'} — {expense.title || `${t('timeLabel', locale)} ${expenseIndex + 1}`}
                </div>
                <span className="shrink-0 font-medium text-accent">
                  {formatCurrency(
                    (() => {
                      const subtotal = expense.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
                      const serviceFee = subtotal * ((expense.tipPercent || 0) / 100);
                      const vat = subtotal * ((expense.taxPercent || 0) / 100);
                      return subtotal + serviceFee + vat;
                    })(),
                    currentBill.currency
                  )}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-ink-3">
                {t('payerLabel', locale)}: {getMemberLabel(expense.payerId)}
              </div>
              <div className="mt-2 space-y-1">
                {expense.items.map((item, itemIndex) => (
                  <div key={item.id} className="fs-share-export-row flex justify-between gap-3 text-xs">
                    <span>{itemIndex + 1}. {item.name} <span className="whitespace-nowrap">×{item.quantity}</span></span>
                    <span className="shrink-0">{formatCurrency(item.price * item.quantity, currentBill.currency)}</span>
                  </div>
                ))}
              </div>
              {((expense.taxPercent || 0) > 0 || (expense.tipPercent || 0) > 0) && (
                <div className="mt-2 border-t border-dashed border-line/60 pt-1.5 text-[11px] text-ink-3 space-y-0.5">
                  {(expense.taxPercent || 0) > 0 && (
                    <div className="fs-share-export-row flex justify-between">
                      <span>{t('taxLabel', locale).replace(' (%)', '')} {expense.taxPercent}%</span>
                      <span>{formatCurrency((() => {
                        const subtotal = expense.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
                        return subtotal * ((expense.taxPercent || 0) / 100);
                    })(), currentBill.currency)}</span>
                    </div>
                  )}
                  {(expense.tipPercent || 0) > 0 && (
                    <div className="fs-share-export-row flex justify-between">
                      <span>{t('serviceFee', locale)} {expense.tipPercent}%</span>
                      <span>{formatCurrency(expense.items.reduce((sum, item) => sum + item.price * item.quantity, 0) * (expense.tipPercent / 100), currentBill.currency)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {currentBill.items.map((item, idx) => (
            <div key={item.id} className="fs-share-export-row flex justify-between gap-3">
              <span>{idx + 1}. {item.name} <span className="whitespace-nowrap">×{item.quantity}</span></span>
              <span className="shrink-0">{formatCurrency(item.price * item.quantity, currentBill.currency)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="border-t border-dashed border-line pt-3 space-y-1">
        <div className="fs-share-total-row flex justify-between text-ink-2">
          <span>{t('totalItems', locale)}</span>
          <span>{formatCurrency(billSubtotal, currentBill.currency)}</span>
        </div>
        {currentBill.mode === 'TIMELINE' ? (
          <>
            {expenses.some((expense) => (expense.taxPercent || 0) > 0) && (
              <div className="fs-share-total-row flex justify-between text-ink-2">
                <span>{t('taxLabel', locale).replace(' (%)', '')}</span>
                <span>{formatCurrency(totalTax, currentBill.currency)}</span>
              </div>
            )}
            {expenses.some((expense) => (expense.tipPercent || 0) > 0) && (
              <div className="fs-share-total-row flex justify-between text-ink-2">
                <span>{t('serviceFee', locale)}</span>
                <span>{formatCurrency(totalTip, currentBill.currency)}</span>
              </div>
            )}
          </>
        ) : (
          <>
            {(currentBill.taxPercent || 0) > 0 && (
              <div className="fs-share-total-row flex justify-between text-ink-2">
                <span>{t('taxLabel', locale).replace(' (%)', '')} {currentBill.taxPercent}%</span>
                <span>{formatCurrency(totalTax, currentBill.currency)}</span>
              </div>
            )}
            {(currentBill.tipPercent || 0) > 0 && (
              <div className="fs-share-total-row flex justify-between text-ink-2">
                <span>{t('serviceFee', locale)} {currentBill.tipPercent}%</span>
                <span>{formatCurrency(totalTip, currentBill.currency)}</span>
              </div>
            )}
          </>
        )}
        <div className="fs-share-total-row flex justify-between text-base font-semibold text-accent pt-2 border-t border-dashed border-line">
          <span>{t('total', locale)}</span>
          <span>{formatCurrency(grandTotal, currentBill.currency)}</span>
        </div>
      </div>

      {breakdowns.length > 0 && (
        <div className="border-t border-dashed border-line pt-3 space-y-1">
          <div className="font-semibold mb-1">{t('eachPersonPays', locale)}</div>
          {breakdowns.filter(b => Math.abs(b.totalOwed) > 0.005).map((b) => {
            return (
              <div key={b.memberId} className="fs-share-person-row flex justify-between gap-3">
                <span>{getMemberLabel(b.memberId)}</span>
                <span>{formatCurrency(b.totalOwed, currentBill.currency)}</span>
              </div>
            );
          })}
        </div>
      )}

      {settlements.length > 0 && (
        <div className="border-t border-dashed border-line pt-3 space-y-1">
          <div className="font-semibold mb-1">{t('settlementTitle', locale)}</div>
          {settlements.map((s, idx) => {
            return (
              <div key={idx} className="fs-share-settlement-row flex justify-between gap-3">
                <span>{getMemberLabel(s.fromMemberId)} → {getMemberLabel(s.toMemberId)}</span>
                <span className="shrink-0">{formatCurrency(s.amount, currentBill.currency)}</span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
