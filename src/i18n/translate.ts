import type { Locale } from './locale';
import vi from './vi';
import en from './en';
import ru from './ru';
import zh from './zh';

type TranslationParams = Record<string, string | number>;
const translations = { vi, en, ru, zh } satisfies Record<Locale, Record<string, string>>;
type TranslationKey = keyof typeof translations.vi;

export function t(key: TranslationKey | string, locale: Locale, params?: TranslationParams): string {
  const dict = translations[locale] as Record<string, string>;
  const fallbackDict = translations.en as Record<string, string>;
  let value = dict?.[key] ?? fallbackDict?.[key] ?? key;

  if (params) {
    for (const [name, replacement] of Object.entries(params)) {
      value = value.replaceAll(`{${name}}`, String(replacement));
    }
  }
  return value;
}
