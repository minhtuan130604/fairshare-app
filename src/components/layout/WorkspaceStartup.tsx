import { t, type Locale } from '../../hooks/useLocale';

export function WorkspaceLoading({ locale }: { locale: Locale }) {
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

export function WorkspaceInitError({ locale, onRetry }: { locale: Locale; onRetry: () => void }) {
  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center gap-4 px-6 text-center">
      <h2 className="text-lg font-semibold">{t('workspaceInitFailed', locale)}</h2>
      <p className="text-sm text-ink-2">{t('workspaceInitRetry', locale)}</p>
      <button type="button" className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white" onClick={onRetry}>{t('retry', locale)}</button>
    </div>
  );
}
