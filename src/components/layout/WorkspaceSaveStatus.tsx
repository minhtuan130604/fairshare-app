import { t, type Locale } from '../../hooks/useLocale';
import type { SaveStatus } from '../../hooks/useAutoSaveBill';

export function WorkspaceSaveStatus({ saveStatus, isSyncing, locale }: { saveStatus: SaveStatus; isSyncing: boolean; locale: Locale }) {
  return <>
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
  </>;
}
