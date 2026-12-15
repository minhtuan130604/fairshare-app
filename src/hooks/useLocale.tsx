import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { resolveStoredLocale, type Locale } from '../i18n/locale';

// Keep the existing UI import contract while non-React callers use i18n directly.
export type { Locale } from '../i18n/locale';
export { t } from '../i18n/translate';

interface LocaleContextProps {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

const LocaleContext = createContext<LocaleContextProps>({
  locale: 'vi',
  setLocale: () => undefined,
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    try {
      const stored = localStorage.getItem('app-locale');
      return resolveStoredLocale(stored);
    } catch {
      return 'vi';
    }
  });

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = (nextLocale: Locale) => {
    setLocaleState(nextLocale);
    try {
      localStorage.setItem('app-locale', nextLocale);
    } catch {
      // Storage fallback
    }
  };

  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>;
}

export const useLocale = () => useContext(LocaleContext);
