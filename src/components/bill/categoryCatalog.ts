import type { LucideIcon } from 'lucide-react';
import { Utensils, ShoppingBasket, Car, Ticket, ShoppingBag, Plane, BedDouble, HeartPulse, BookOpen, Repeat2, Gift, Shapes } from 'lucide-react';
import type { Locale } from '../../i18n/locale';

export type LocaleCode = Locale;
type CategoryIcon = LucideIcon;
interface CategoryDefinition { key: string; icon: CategoryIcon; labels: Record<LocaleCode,string> }
export const CATEGORY_OPTIONS: CategoryDefinition[] = [
  { key:'dining', icon:Utensils, labels:{vi:'Ăn uống',en:'Food & drink',ru:'Еда и напитки',zh:'餐饮'} },
  { key:'groceries', icon:ShoppingBasket, labels:{vi:'Thực phẩm',en:'Groceries',ru:'Продукты',zh:'食品杂货'} },
  { key:'transport', icon:Car, labels:{vi:'Di chuyển',en:'Transport',ru:'Транспорт',zh:'交通'} },
  { key:'entertainment', icon:Ticket, labels:{vi:'Giải trí',en:'Entertainment',ru:'Развлечения',zh:'娱乐'} },
  { key:'shopping', icon:ShoppingBag, labels:{vi:'Mua sắm',en:'Shopping',ru:'Покупки',zh:'购物'} },
  { key:'travel', icon:Plane, labels:{vi:'Du lịch',en:'Travel',ru:'Путешествия',zh:'旅行'} },
  { key:'accommodation', icon:BedDouble, labels:{vi:'Lưu trú',en:'Accommodation',ru:'Проживание',zh:'住宿'} },
  { key:'health', icon:HeartPulse, labels:{vi:'Sức khỏe',en:'Health',ru:'Здоровье',zh:'健康'} },
  { key:'education', icon:BookOpen, labels:{vi:'Giáo dục',en:'Education',ru:'Образование',zh:'教育'} },
  { key:'subscriptions', icon:Repeat2, labels:{vi:'Đăng ký định kỳ',en:'Subscriptions',ru:'Подписки',zh:'订阅'} },
  { key:'gifts', icon:Gift, labels:{vi:'Quà tặng',en:'Gifts',ru:'Подарки',zh:'礼品'} },
  { key:'other', icon:Shapes, labels:{vi:'Khác',en:'Other',ru:'Другое',zh:'其他'} },
];
export const categoryLabel = (value: string | null | undefined, locale: LocaleCode): string =>
  CATEGORY_OPTIONS.find(x => x.key === value)?.labels[locale] || (value?.trim() || {vi:'Chọn danh mục',en:'Choose category',ru:'Выбрать категорию',zh:'选择类别'}[locale]);
