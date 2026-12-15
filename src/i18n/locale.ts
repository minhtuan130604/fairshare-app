export type Locale = 'vi' | 'ru' | 'en' | 'zh';

// Only supported locale identifiers may be restored from browser storage.
export function resolveStoredLocale(stored: string | null): Locale {
  return stored === 'vi' || stored === 'ru' || stored === 'en' || stored === 'zh'
    ? stored
    : 'vi';
}
