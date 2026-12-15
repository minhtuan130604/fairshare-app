import type { LucideIcon } from 'lucide-react';
import { Utensils, ShoppingBasket, Car, Ticket, ShoppingBag, Plane, BedDouble, HeartPulse, BookOpen, Repeat2, Gift, Shapes } from 'lucide-react';
import type { Locale } from '../../i18n/locale';
import { BILL_CATEGORIES } from '../../constants/billCategories';

export type LocaleCode = Locale;
type CategoryIcon = LucideIcon;
interface CategoryDefinition { key: string; icon: CategoryIcon; labels: Record<LocaleCode,string> }
const categoryIcons = {
  dining: Utensils,
  groceries: ShoppingBasket,
  transport: Car,
  entertainment: Ticket,
  shopping: ShoppingBag,
  travel: Plane,
  accommodation: BedDouble,
  health: HeartPulse,
  education: BookOpen,
  subscriptions: Repeat2,
  gifts: Gift,
  other: Shapes,
} satisfies Record<(typeof BILL_CATEGORIES)[number]['key'], CategoryIcon>;

export const CATEGORY_OPTIONS: CategoryDefinition[] = BILL_CATEGORIES.map(category => ({
  ...category,
  icon: categoryIcons[category.key],
}));
export const categoryLabel = (value: string | null | undefined, locale: LocaleCode): string =>
  CATEGORY_OPTIONS.find(x => x.key === value)?.labels[locale] || (value?.trim() || {vi:'Chọn danh mục',en:'Choose category',ru:'Выбрать категорию',zh:'选择类别'}[locale]);
