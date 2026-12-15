import type { Locale } from '../i18n/locale';

interface CategoryDefinition { key: string; labels: Record<Locale, string> }

export const BILL_CATEGORIES = [
  { key:'dining', labels:{vi:'Ăn uống',en:'Food & drink',ru:'Еда и напитки',zh:'餐饮'} },
  { key:'groceries', labels:{vi:'Thực phẩm',en:'Groceries',ru:'Продукты',zh:'食品杂货'} },
  { key:'transport', labels:{vi:'Di chuyển',en:'Transport',ru:'Транспорт',zh:'交通'} },
  { key:'entertainment', labels:{vi:'Giải trí',en:'Entertainment',ru:'Развлечения',zh:'娱乐'} },
  { key:'shopping', labels:{vi:'Mua sắm',en:'Shopping',ru:'Покупки',zh:'购物'} },
  { key:'travel', labels:{vi:'Du lịch',en:'Travel',ru:'Путешествия',zh:'旅行'} },
  { key:'accommodation', labels:{vi:'Lưu trú',en:'Accommodation',ru:'Проживание',zh:'住宿'} },
  { key:'health', labels:{vi:'Sức khỏe',en:'Health',ru:'Здоровье',zh:'健康'} },
  { key:'education', labels:{vi:'Giáo dục',en:'Education',ru:'Образование',zh:'教育'} },
  { key:'subscriptions', labels:{vi:'Đăng ký định kỳ',en:'Subscriptions',ru:'Подписки',zh:'订阅'} },
  { key:'gifts', labels:{vi:'Quà tặng',en:'Gifts',ru:'Подарки',zh:'礼品'} },
  { key:'other', labels:{vi:'Khác',en:'Other',ru:'Другое',zh:'其他'} },
] as const satisfies readonly CategoryDefinition[];

export const isKnownBillCategory = (value: unknown): boolean =>
  BILL_CATEGORIES.some(category => category.key === value);
