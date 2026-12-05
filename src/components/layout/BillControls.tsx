import { useShallow } from 'zustand/react/shallow';
import { RotateCcw } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useLocale, t } from '../../hooks/useLocale';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';

export function BillControls({ compact = false }: { compact?: boolean } = {}) {
  const { currentBill, resetCurrentBill, switchWorkspaceMode } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    resetCurrentBill: state.resetCurrentBill,
    switchWorkspaceMode: state.switchWorkspaceMode,
  })));
  const { locale } = useLocale();
  const { user } = useAuthStore();

  if (!currentBill) return null;

  const isReadOnly = isBillReadOnly(currentBill, user?.id);
  const effectiveTimeline = currentBill.mode === 'TIMELINE' || Boolean(currentBill.expenses?.length);
  const switchMode = async (mode: 'SINGLE' | 'TIMELINE') => {
    const result = await switchWorkspaceMode(mode);
    if (['error', 'cancelled', 'superseded'].includes(result.status)) {
      window.alert(({ vi: 'Không lưu được hóa đơn hiện tại. Thử lại sau.', en: 'Could not save this bill. Please retry.', ru: 'Не удалось сохранить счёт. Повторите попытку.', zh: '无法保存当前账单，请重试。' } as const)[locale]);
    }
  };

  // Currency preferences are available in Profile / Settings.
  if (compact) return (
    <div className="single-bill-mode" role="group" aria-label={t('billControlsTitle', locale)}>
      <button type="button" disabled={isReadOnly} aria-pressed={!effectiveTimeline} onClick={() => { void switchMode('SINGLE'); }}>{t('billModeSingle', locale)}</button>
      <button type="button" disabled={isReadOnly} aria-pressed={effectiveTimeline} onClick={() => { void switchMode('TIMELINE'); }}>{t('billModeTimeline', locale)}</button>
    </div>
  );

  return (
    <section
      className="card flex min-w-0 flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
      aria-label={t('billControlsTitle', locale)}
    >
      {/* Chọn chế độ: Hóa đơn lẻ vs Nhóm hóa đơn */}
      <div
        className="min-w-0 rounded-xl border border-line bg-surface-2 p-1 sm:flex-1 sm:basis-72 sm:max-w-md"
        role="group"
        aria-label={t('billControlsTitle', locale)}
      >
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => { void switchMode('SINGLE'); }}
            aria-pressed={!effectiveTimeline}
            disabled={isReadOnly}
            className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-bold leading-snug transition cursor-pointer disabled:cursor-not-allowed sm:text-sm ${
              !effectiveTimeline
                ? 'border-accent bg-accent text-accent-ink shadow-sm'
                : 'border-transparent text-ink-2 hover:bg-surface hover:text-ink'
            }`}
          >
            {t('billModeSingle', locale)}
          </button>

          <button
            type="button"
            onClick={() => { void switchMode('TIMELINE'); }}
            aria-pressed={effectiveTimeline}
            disabled={isReadOnly}
            className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-bold leading-snug transition cursor-pointer disabled:cursor-not-allowed sm:text-sm ${
              effectiveTimeline
                ? 'border-accent bg-accent text-accent-ink shadow-sm'
                : 'border-transparent text-ink-2 hover:bg-surface hover:text-ink'
            }`}
          >
            {t('billModeTimeline', locale)}
          </button>
        </div>
      </div>

      {/* Nút làm mới */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:ml-auto">
        {!isReadOnly && (
          <button
            type="button"
            onClick={resetCurrentBill}
            aria-label={t('resetBill', locale)}
            title={t('resetBill', locale)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-medium text-ink-2 transition hover:bg-surface-2 hover:text-ink cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t('resetBill', locale)}</span>
          </button>
        )}
      </div>
    </section>
  );
}
