import { expect, it } from 'vitest';
import { BILL_CATEGORIES, isKnownBillCategory } from './billCategories';
import { CATEGORY_OPTIONS, categoryLabel } from '../components/bill/categoryCatalog';

it('keeps the existing category order, labels and icons across OCR and UI', () => {
  const keys = ['dining', 'groceries', 'transport', 'entertainment', 'shopping', 'travel', 'accommodation', 'health', 'education', 'subscriptions', 'gifts', 'other'];
  expect(BILL_CATEGORIES.map(category => category.key)).toEqual(keys);
  expect(CATEGORY_OPTIONS.map(({ key, labels }) => ({ key, labels }))).toEqual(BILL_CATEGORIES);
  for (const category of CATEGORY_OPTIONS) {
    expect(category.icon).toBeTruthy();
    expect(isKnownBillCategory(category.key)).toBe(true);
    for (const locale of ['vi', 'en', 'ru', 'zh'] as const) {
      expect(categoryLabel(category.key, locale)).toBe(category.labels[locale]);
    }
  }
});

it('does not normalize unknown OCR categories or remove custom display labels', () => {
  for (const value of ['Dining', ' dining ', 'custom', 'constructor', '__proto__', '', null, undefined, 0]) {
    expect(isKnownBillCategory(value)).toBe(false);
  }
  expect(categoryLabel(' custom ', 'en')).toBe('custom');
  expect(categoryLabel(undefined, 'en')).toBe('Choose category');
});
