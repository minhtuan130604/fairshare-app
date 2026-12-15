import { useShallow } from 'zustand/react/shallow';
import { buildFinancialViewModel } from '../../utils/financialViewModel';
import { VersionedBillPreview } from '../singleBill/VersionedBillPreview';
import { Clock3, Plus } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { useLocale, t } from '../../hooks/useLocale';
import { formatShortDate } from '../../utils/formatters';
import { TimelineAssignmentRepair } from '../summary/TimelineAssignmentRepair';
import { ExpenseCard } from './TimelineExpenseCard';
import './TimelineExpenseList.css';

export function TimelineExpenseList() {
  const { currentBill, addExpense, clearAllExpenses } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    addExpense: state.addExpense,
    clearAllExpenses: state.clearAllExpenses,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  if (!currentBill) return null;

  // Versioned documents are preview-only until server parity and lifecycle gates pass.
  if ('calculationVersion' in currentBill && currentBill.calculationVersion !== undefined) {
    const view = buildFinancialViewModel(currentBill);
    if (view.kind === 'v2' || view.kind === 'invalid') {
      return <VersionedBillPreview bill={currentBill} view={view} locale={locale} />;
    }
    return null;
  }


  const expenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
  const isReadOnly = isBillReadOnly(currentBill, user?.id);

  const handleAddFirstExpense = () => {
    addExpense({
      title: t('legTitle', locale, { index: 1 }),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
    });
  };

  return (
    <section className="timeline-expense-list group-bills-expense-section min-w-0 rounded-2xl border border-line bg-canvas p-3 text-ink sm:p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="group-bills-timeline-mobile-label text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            {t('timelineBadge', locale)}
          </p>
          <h2 className="group-bills-timeline-mobile-label mt-1 text-lg font-semibold">{t('billModeTimeline', locale)}</h2>
          <h2 className="group-bills-timeline-desktop-title">
            {locale === 'vi' ? 'Các chặng chi tiêu' : locale === 'ru' ? 'Этапы расходов' : locale === 'zh' ? '支出阶段' : 'Expense timeline'}
          </h2>
        </div>

        {!isReadOnly && expenses.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t('confirmClearAllExpenses', locale))) clearAllExpenses();
            }}
            className="btn btn-secondary shrink-0 px-3 py-2 text-xs hover:text-danger cursor-pointer"
          >
            {t('clearAllExpenses', locale)}
          </button>
        )}
      </div>

      <TimelineAssignmentRepair />
      {expenses.length > 0 && <p className="group-bills-expenses-date">{formatShortDate(currentBill.date, locale)}</p>}
      {expenses.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line/60 bg-surface-2/40 p-8 text-center">
          <Clock3 className="mb-2 h-8 w-8 text-accent" />
          <p className="text-sm text-ink-2">{t('noExpensesYet', locale)}</p>
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleAddFirstExpense}
              className="btn btn-primary mt-4 px-4 py-2 text-xs cursor-pointer"
              data-pip-guide="group-add-expense"
            >
              <Plus className="h-4 w-4" />
              {t('addFirstExpense', locale)}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="group-bills-expenses space-y-3">
            {expenses.map((expense, index) => (
              <ExpenseCard key={expense.id} expense={expense} index={index} />
            ))}
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() =>
                addExpense({
                  title: t('legTitle', locale, { index: expenses.length + 1 }),
                  time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
                })
              }
              data-pip-guide="group-add-expense"
              className="btn btn-primary mt-5 w-full py-3 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {t('addExpenseBtn', locale)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
