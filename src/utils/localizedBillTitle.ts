import { t, type Locale } from '../hooks/useLocale';

// Older saves stored this Vietnamese default as a literal title.
export function isDefaultBillTitle(title: string | null | undefined): boolean {
  const value = title?.trim();
  return !value || value === 'Hóa đơn';
}

export function localizedBillTitle(title: string | null | undefined, locale: Locale): string {
  const value = title?.trim() ?? '';
  return isDefaultBillTitle(value) ? t('unnamedBill', locale) : value;
}
