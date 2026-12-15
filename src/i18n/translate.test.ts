import { describe, expect, it } from 'vitest';
import { resolveStoredLocale, type Locale } from './locale';
import { t } from './translate';
import { localizedBillTitle } from '../utils/localizedBillTitle';
import vi from './vi';
import en from './en';
import ru from './ru';
import zh from './zh';

const dictionaries: Record<Locale, Record<string, string>> = { vi, en, ru, zh };
// Existing gaps use English fallback. This allowlist may shrink as copy is completed.
const knownMissing: Record<Locale, readonly string[]> = {
  vi: ['amountToTransfer'],
  en: [],
  ru: [],
  zh: [
    'adminBillsColumn', 'adminSharedColumn', 'adminQrColumn', 'adminLastSignInColumn',
    'billTitlePlaceholder', 'singleBillMode', 'timelineMode', 'timelineBadge',
    'payerConfirmedBadge', 'markPaidBtn', 'payerMarkedPaid', 'confirmReceivedBtn',
    'cancelPaidReportBtn', 'readOnlyBillNotice', 'allPaid', 'unpaidCount',
  ],
};
const placeholders = (value: string) => Array.from(value.matchAll(/\{([^{}]+)\}/g), match => match[1]).sort();

describe('translation contract', () => {
  it('keeps locale coverage and interpolation placeholders aligned with English', () => {
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      const missing = Object.keys(en).filter(key => !Object.hasOwn(dictionary, key));
      expect(missing.filter(key => !knownMissing[locale as Locale].includes(key))).toEqual([]);
      for (const [key, value] of Object.entries(dictionary)) {
        expect(Object.hasOwn(en, key)).toBe(true);
        expect(placeholders(value)).toEqual(placeholders(dictionaries.en[key]));
      }
    }
  });

  it('returns the original dictionary value for every localized key', () => {
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      for (const [key, value] of Object.entries(dictionary)) {
        expect(t(key, locale as Locale)).toBe(value);
      }
    }
  });

  it('uses English for missing locale entries and the key for unknown entries', () => {
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      for (const [key, value] of Object.entries(en)) {
        if (!Object.hasOwn(dictionary, key)) expect(t(key, locale as Locale)).toBe(value);
      }
    }
    expect(t('unknown.translation.key', 'zh')).toBe('unknown.translation.key');
  });

  it('interpolates numbers and strings without removing unresolved placeholders', () => {
    expect(t('itemAssignedTo', 'en', { count: 2, names: 'A & B' })).toBe('Assigned to 2 people: A & B');
    expect(t('itemAssignedTo', 'en', { count: 0 })).toBe('Assigned to 0 people: {names}');
    expect(t('unknown.{name}.{name}', 'vi', { name: 'Pip' })).toBe('unknown.Pip.Pip');
  });

  it('restores only supported stored locale identifiers', () => {
    for (const locale of Object.keys(dictionaries)) expect(resolveStoredLocale(locale)).toBe(locale);
    for (const value of [null, '', 'fr', 'EN', 'constructor', '__proto__', 'toString']) {
      expect(resolveStoredLocale(value)).toBe('vi');
    }
  });

  it('localizes legacy default bill titles without altering named bills', () => {
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      expect(localizedBillTitle(' Hóa đơn ', locale as Locale)).toBe(dictionary.unnamedBill);
      expect(localizedBillTitle(undefined, locale as Locale)).toBe(dictionary.unnamedBill);
      expect(localizedBillTitle(' Café ', locale as Locale)).toBe('Café');
    }
  });
});
