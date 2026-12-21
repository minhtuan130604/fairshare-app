import { useState, useMemo, useEffect } from 'react';
import {
  Clock,
  BarChart3,
  ShoppingBag,
  Utensils,
  Car,
  Film,
  Compass,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
  Tag,
} from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { useLocale } from '../../hooks/useLocale';
import { isVersionedBill } from '../../utils/billFinancialLifecycle';
import { versionedReportMetrics, versionedReportMinorMetrics } from '../../utils/financialReportMetrics';
import { aggregateCheckedNumber, billTotalOrLegacy, readFinancialMinorUnits, readLegacyAmount } from '../../utils/financialRead';
import { minorUnitsToCheckedNumber } from '../../utils/financialMoney';
import { FINANCIAL_REPORT_NOTICE } from '../../utils/financialConsumerNotice';
import { calculateBillTotals, calculateMemberBreakdowns } from '../../utils/calculations';
import { formatCurrency } from '../../utils/formatters';
import type { BillSession } from '../../types/bill';
import { Avatar } from '../ui/Avatar';
import { supabase } from '../../lib/supabase';
import { getCachedFriendProfiles } from '../../lib/socialCache';
import './SpendingAnalyticsDashboard.css';

type FilterMode = 'week' | 'month' | 'year';

type DashboardCurrency = 'VND' | 'RUB';

interface CategoryMetric {
  key: string;
  name: string;
  icon: any;
  color: string;
  amount: bigint;
  percentage: number;
  currency: DashboardCurrency;
}

const CATEGORY_META: Record<string, { label: { vi: string; en: string; ru: string; zh: string }; icon: any; color: string }> = {
  dining: { label: { vi: 'Ăn uống & Cafe', en: 'Dining & Cafe', ru: 'Рестораны и кафе', zh: '餐饮与咖啡' }, icon: Utensils, color: '#10b981' },
  shopping: { label: { vi: 'Mua sắm & Tiêu dùng', en: 'Shopping', ru: 'Покупки', zh: '购物与超市' }, icon: ShoppingBag, color: '#3b82f6' },
  transport: { label: { vi: 'Di chuyển & Đi lại', en: 'Transport', ru: 'Транспорт', zh: '交通与出行' }, icon: Car, color: '#f59e0b' },
  entertainment: { label: { vi: 'Vui chơi & Giải trí', en: 'Entertainment', ru: 'Развлечения', zh: '娱乐与休闲' }, icon: Film, color: '#ec4899' },
  travel: { label: { vi: 'Du lịch & Khách sạn', en: 'Travel', ru: 'Путешествия', zh: '旅游与住宿' }, icon: Compass, color: '#8b5cf6' },
  other: { label: { vi: 'Khác', en: 'Other', ru: 'Другое', zh: '其他' }, icon: HelpCircle, color: '#64748b' },
};

const CUSTOM_CATEGORY_PALETTE = [
  '#f97316',
  '#06b6d4',
  '#ef4444',
  '#eab308',
  '#a855f7',
  '#14b8a6',
  '#f43f5e',
  '#6366f1',
];

function normalizeString(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function SpendingAnalyticsDashboard() {
  const { recordedHistory, history: localHistory, savedGroups } = useBillStore();
  const history = recordedHistory ?? localHistory;
  const { user } = useAuthStore();
  const { profile } = useProfileStore();
  const { locale } = useLocale();

  const [filterMode, setFilterMode] = useState<FilterMode>('month');
  const [activeCurrency, setActiveCurrency] = useState<DashboardCurrency>('VND');
  const [showCategoryDetail, setShowCategoryDetail] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date()); // Current period by default
  const [profilesMap, setProfilesMap] = useState<Record<string, { id?: string; display_name?: string; avatar_url?: string }>>({});

  useEffect(() => {
    async function loadFriendProfiles() {
      if (!supabase) return;
      try {
        const data = await getCachedFriendProfiles();
        if (data) {
          const map: Record<string, { display_name?: string; avatar_url?: string }> = {};
          data.forEach((p) => {
            const identity = {
              id: p.id,
              display_name: p.display_name ?? undefined,
              avatar_url: p.avatar_url ?? undefined,
            };
            if (identity.id) map[identity.id] = identity;
            if (identity.display_name) map[normalizeString(identity.display_name)] = identity;
          });
          setProfilesMap(map);
        }
      } catch (err) {
        console.error('Profiles load error:', err);
      }
    }
    void loadFriendProfiles();
  }, []);

  const i18n = useMemo(() => {
    const dict = {
      vi: {
        title: 'Báo cáo Chi tiêu & Mối quan hệ',
        subtitle: 'Theo dõi chi tiết báo cáo tài chính hàng tháng và quan hệ bạn bè',
        month: 'Tháng',
        week: 'Tuần',
        year: 'Năm',
        all: 'Tất cả',
        netSpending: 'Phần tiền của bạn đã chi',
        fromBills: (count: number, label: string) => `Dựa trên ${count} hóa đơn trong ${label}`,
        groupSpending: 'Tổng quy mô các cuộc vui',
        totalBeforeSplit: 'Tổng chi phí cả nhóm trước khi chia tiền',
        byCategory: 'Cơ cấu chi tiêu cá nhân',
        categoryVND: 'Cơ cấu chi tiêu (VND)',
        categoryRUB: 'Cơ cấu chi tiêu (RUB)',
        noExpensePeriod: (label: string) => `Không có chi tiêu nào trong ${label}`,
        frequentBuddies: 'Cạ cứng đi ăn / mua sắm nhiều nhất',
        noBuddies: (label: string) => `Chưa có dữ liệu tụ tập cùng bạn bè trong ${label}`,
        hangouts: 'kèo chung',
        haventMet: 'Đã lâu chưa tụ tập lại',
        allUpToDate: 'Tuyệt vời! Bạn vẫn gặp gỡ đều đặn với mọi người',
        daysAgo: (days: number) => `${days} ngày trước`,
        totalCenter: 'TỔNG CHI',
        allTimeLabel: 'Toàn bộ thời gian',
      },
      en: {
        title: 'Spending & Social Insights',
        subtitle: 'Monthly financial insights and hangout buddies',
        month: 'Month',
        week: 'Week',
        year: 'Year',
        all: 'All',
        netSpending: 'Your Net Spending',
        fromBills: (count: number, label: string) => `From ${count} bills in ${label}`,
        groupSpending: 'Total Group Spending',
        totalBeforeSplit: 'Total group bills before split',
        byCategory: 'Spending by Category',
        categoryVND: 'Spending Breakdown (VND)',
        categoryRUB: 'Spending Breakdown (RUB)',
        noExpensePeriod: (label: string) => `No expenses recorded in ${label}`,
        frequentBuddies: 'Frequent Hangout Buddies',
        noBuddies: (label: string) => `No hangout data with buddies in ${label}`,
        hangouts: 'hangouts',
        haventMet: 'Haven’t Met in a While',
        allUpToDate: 'Great! All contacts are active',
        daysAgo: (days: number) => `${days} days ago`,
        totalCenter: 'TOTAL',
        allTimeLabel: 'All Time',
      },
      ru: {
        title: 'Аналитика расходов',
        subtitle: 'Ежемесячная статистика ваших расходов и встреч с друзьями',
        month: 'Месяц',
        week: 'Неделя',
        year: 'Год',
        all: 'Все время',
        netSpending: 'Ваши личные расходы',
        fromBills: (count: number, label: string) => `На основе ${count} счетов (${label})`,
        groupSpending: 'Общая сумма встреч',
        totalBeforeSplit: 'Общая сумма счетов компании до разделения',
        byCategory: 'Категории расходов',
        categoryVND: 'Категории расходов (VND)',
        categoryRUB: 'Категории расходов (RUB)',
        noExpensePeriod: (label: string) => `Нет расходов за ${label}`,
        frequentBuddies: 'Чаще всего проводите время с',
        noBuddies: (label: string) => `Нет совместных встреч с друзьями за ${label}`,
        hangouts: 'встреч',
        haventMet: 'Давно не виделись',
        allUpToDate: 'Отлично! Вы регулярно общаетесь со всеми друзьями',
        daysAgo: (days: number) => `${days} дн. назад`,
        totalCenter: 'ИТОГО',
        allTimeLabel: 'Все время',
      },
      zh: {
        title: '支出与社交分析',
        subtitle: '每月个人支出明细及好友聚会频率统计',
        month: '按月',
        week: '按周',
        year: '按年',
        all: '全部',
        netSpending: '您的个人实付',
        fromBills: (count: number, label: string) => `基于 ${label} 的 ${count} 笔账单`,
        groupSpending: '聚会总支出规模',
        totalBeforeSplit: '分摊前的聚会账单总金额',
        byCategory: '支出类别构成',
        categoryVND: '支出构成 (VND)',
        categoryRUB: '支出构成 (RUB)',
        noExpensePeriod: (label: string) => `${label} 内暂无支出记录`,
        frequentBuddies: '聚会最频繁的好友',
        noBuddies: (label: string) => `${label} 内暂无好友聚会记录`,
        hangouts: '次同行',
        haventMet: '好久不见的好友',
        allUpToDate: '太棒了！您与所有朋友都有定期联系',
        daysAgo: (days: number) => `${days} 天前`,
        totalCenter: '总计',
        allTimeLabel: '全部时间',
      },
    };
    return dict[locale as 'vi' | 'en' | 'ru' | 'zh'] || dict.en;
  }, [locale]);

  const myId = user?.id || profile?.id || 'member_me_default';

  // Lấy chính xác các tên hiển thị của tài khoản đang đăng nhập
  const myNamesList = useMemo(() => {
    const names = [
      profile?.display_name,
      user?.user_metadata?.display_name,
      user?.user_metadata?.full_name,
      user?.user_metadata?.name,
      'tôi',
      'me',
    ];
    return names
      .filter((n): n is string => Boolean(n && typeof n === 'string' && n.trim().length > 0))
      .map((n) => normalizeString(n));
  }, [profile?.display_name, user]);

  // Nhận diện tài khoản: chỉ tính là chính chủ nếu khớp ID hoặc khớp chính xác tên tài khoản đang login
  const isMe = (member: { id?: string; name?: string; user_id?: string; userId?: string }) => {
    if (member.id && (member.id === myId || member.id === 'member_me_default')) return true;
    if (member.user_id && user?.id && member.user_id === user.id) return true;
    if (member.userId && user?.id && member.userId === user.id) return true;

    const norm = normalizeString(member.name || '');
    if (!norm) return false;

    // So khớp chính xác tuyệt đối với tên tài khoản đang đăng nhập
    return myNamesList.some((myName) => norm === myName);
  };

  const groupAvatarsMap = useMemo(() => {
    const map: Record<string, string> = {};
    (savedGroups || []).forEach((g: any) => {
      (g.members || []).forEach((gm: any) => {
        if (gm.name && gm.avatar_url) {
          map[normalizeString(gm.name)] = gm.avatar_url;
        }
      });
    });
    return map;
  }, [savedGroups]);

  const handlePrev = () => {
    const d = new Date(selectedDate);
    if (filterMode === 'month') d.setMonth(d.getMonth() - 1);
    else if (filterMode === 'week') d.setDate(d.getDate() - 7);
    else if (filterMode === 'year') d.setFullYear(d.getFullYear() - 1);
    setSelectedDate(d);
  };

  const handleNext = () => {
    const d = new Date(selectedDate);
    if (filterMode === 'month') d.setMonth(d.getMonth() + 1);
    else if (filterMode === 'week') d.setDate(d.getDate() + 7);
    else if (filterMode === 'year') d.setFullYear(d.getFullYear() + 1);
    setSelectedDate(d);
  };

  const weekRange = useMemo(() => {
    const current = new Date(selectedDate);
    const day = current.getDay();
    const diffToMonday = current.getDate() - (day === 0 ? 6 : day - 1);
    const monday = new Date(current.setDate(diffToMonday));
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    return { monday, sunday };
  }, [selectedDate]);

  const timeLabel = useMemo(() => {
    const y = selectedDate.getFullYear();
    const m = selectedDate.getMonth() + 1;
    const paddedMonth = m < 10 ? `0${m}` : `${m}`;
    if (filterMode === 'month') {
      return locale === 'vi' ? `Tháng ${m}/${y}` : locale === 'ru' ? `Месяц: ${paddedMonth}.${y}` : `Month: ${paddedMonth}/${y}`;
    }
    if (filterMode === 'week') {
      const monStr = `${weekRange.monday.getDate()}/${weekRange.monday.getMonth() + 1}`;
      const sunStr = `${weekRange.sunday.getDate()}/${weekRange.sunday.getMonth() + 1}/${y}`;
      return `${monStr} - ${sunStr}`;
    }
    if (filterMode === 'year') {
      return locale === 'vi' ? `Năm ${y}` : locale === 'ru' ? `Год: ${y}` : `Year: ${y}`;
    }
    return '';
  }, [filterMode, selectedDate, weekRange, locale, i18n.allTimeLabel]);

  const versionedMetrics = useMemo(() => {
    const rows = new Map<BillSession, NonNullable<ReturnType<typeof versionedReportMetrics>>>();
    for (const bill of (history || []) as BillSession[]) {
      if (!isVersionedBill(bill)) continue;
      const metrics = versionedReportMetrics(bill, user?.id);
      if (metrics) rows.set(bill, metrics);
    }
    return rows;
  }, [history, user?.id]);
  const hasVersionedHistory = (history || []).some(isVersionedBill);
  const filteredBills: BillSession[] = useMemo(() => {
    return (history || []).filter((bill: BillSession) => {
      if (isVersionedBill(bill) && !versionedMetrics.has(bill)) return false;
      const hasItems = Array.isArray(bill.items) && bill.items.length > 0;
      const hasExpenses = Array.isArray(bill.expenses) && bill.expenses.length > 0;
      const billTotal = versionedMetrics.get(bill)?.total ?? (bill.calculationVersion === undefined ? calculateBillTotals(bill).total : billTotalOrLegacy(bill) ?? 0);
      if (!hasItems && !hasExpenses && billTotal <= 0) return false;

      const billDate = new Date(bill.date);
      if (isNaN(billDate.getTime())) return false;

      if (filterMode === 'month') {
        return billDate.getMonth() === selectedDate.getMonth() && billDate.getFullYear() === selectedDate.getFullYear();
      }
      if (filterMode === 'week') {
        return billDate >= weekRange.monday && billDate <= weekRange.sunday;
      }
      return billDate.getFullYear() === selectedDate.getFullYear();
    });
  }, [history, filterMode, selectedDate, weekRange, versionedMetrics]);

  const legacyShare = (bill: BillSession, total: number) => {
    const breakdown = calculateMemberBreakdowns(bill).find(b => {
      const member = bill.members.find(m => m.id === b.memberId);
      return member ? isMe(member) : false;
    });
    return breakdown ? breakdown.totalOwed : total / (bill.members.length || 1);
  };

  const stats = useMemo(() => {
    const spent: Record<DashboardCurrency, bigint> = { VND: 0n, RUB: 0n };
    const legacySpent: Record<DashboardCurrency, number> = { VND: 0, RUB: 0 };
    const group: Record<DashboardCurrency, bigint> = { VND: 0n, RUB: 0n };
    const legacyGroup: Record<DashboardCurrency, number> = { VND: 0, RUB: 0 };
    const categoryTotals: Record<DashboardCurrency, bigint> = { VND: 0n, RUB: 0n };
    const catMap: Record<string, { name: string; amount: bigint; color: string; icon: any; currency: DashboardCurrency }> = {};
    let customColorIndex = 0;

    filteredBills.forEach((bill) => {
      const exact = versionedMetrics.get(bill);
      const currency: DashboardCurrency = exact?.currency ?? (bill.currency === 'RUB' ? 'RUB' : 'VND');
      const legacyTotal = bill.calculationVersion === undefined ? calculateBillTotals(bill).total : undefined;
      const billMinor = readFinancialMinorUnits(bill);
      const legacyAmount = readLegacyAmount(bill, legacyTotal);
      const minor = exact ? versionedReportMinorMetrics(bill, user?.id) : null;
      const shareMinor = minor?.shareMinor ?? (bill.calculationVersion === undefined ? readFinancialMinorUnits(bill, legacyShare(bill, calculateBillTotals(bill).total)) : null);
      if ((billMinor === null && legacyAmount === null) || shareMinor === null) return;
      if (billMinor !== null) group[currency] += billMinor;
      spent[currency] += shareMinor;
      categoryTotals[currency] += shareMinor;

      const rawCat = (bill.category || 'dining').trim();
      const categoryKey = `${currency}:${rawCat}`;
      if (!catMap[categoryKey]) {
        const meta = CATEGORY_META[rawCat];
        if (meta) {
          const localizedName = meta.label[locale as 'vi' | 'en' | 'ru' | 'zh'] || meta.label.en;
          catMap[categoryKey] = {
            name: localizedName,
            amount: 0n,
            color: meta.color,
            icon: meta.icon,
            currency,
          };
        } else {
          const assignedColor = CUSTOM_CATEGORY_PALETTE[customColorIndex % CUSTOM_CATEGORY_PALETTE.length];
          customColorIndex += 1;
          catMap[categoryKey] = {
            name: rawCat,
            amount: 0n,
            color: assignedColor,
            icon: Tag,
            currency,
          };
        }
      }
      if (shareMinor !== null) catMap[categoryKey].amount += shareMinor;
    });

    const categories: CategoryMetric[] = Object.entries(catMap)
      .map(([key, val]) => ({
        key,
        name: val.name,
        icon: val.icon,
        color: val.color,
        currency: val.currency,
        amount: val.amount,
        percentage: categoryTotals[val.currency] > 0n ? Number((val.amount * 10000n) / categoryTotals[val.currency]) / 100 : 0,
      }))
      .filter((cat) => cat.amount > 0n)
      .sort((a, b) => a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1);

    const displayedSpent: Record<DashboardCurrency, number | null> = {
      VND: aggregateCheckedNumber(legacySpent.VND || null, spent.VND || null, 'VND'),
      RUB: aggregateCheckedNumber(legacySpent.RUB || null, spent.RUB || null, 'RUB'),
    };
    const displayedGroup: Record<DashboardCurrency, number | null> = {
      VND: aggregateCheckedNumber(legacyGroup.VND || null, group.VND || null, 'VND'),
      RUB: aggregateCheckedNumber(legacyGroup.RUB || null, group.RUB || null, 'RUB'),
    };
    return { spent, group, categories, legacySpent, legacyGroup, displayedSpent, displayedGroup };
  }, [filteredBills, locale, myNamesList, myId, versionedMetrics]);

  // Phân tích CẠ CỨNG: Tự động gom nhóm theo ID, Avatar URL hoặc STK/SĐT để xử lý triệt để việc đổi tên cho MỌI tài khoản
  const socialMetrics = useMemo(() => {
    // Danh sách các thực thể bạn bè đã được gom nhóm
    const friendEntities: Array<{
      ids: Set<string>;
      names: Set<string>;
      avatars: Set<string>;
      phonesOrBanks: Set<string>;
      displayName: string;
      latestNameDate: Date;
      count: number;
      lastDate: Date;
      avatar_url?: string;
      isProfileName: boolean;
    }> = [];

    // Tạo map tra cứu nhanh từ avatar_url -> profile mới nhất trên Supabase
    const avatarToProfileMap: Record<string, { id?: string; display_name?: string; avatar_url?: string }> = {};
    Object.values(profilesMap).forEach((p) => {
      if (p?.avatar_url) {
        avatarToProfileMap[p.avatar_url.trim()] = p;
      }
    });

    // Sắp xếp hóa đơn từ cũ đến mới để tên ở hóa đơn mới hơn tự động ghi đè tên cũ
    const sortedBills = filteredBills.filter(bill => !isVersionedBill(bill)).sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    sortedBills.forEach((bill: BillSession) => {
      const billDate = new Date(bill.date);
      // Tránh đếm trùng 1 người 2 lần trong cùng 1 hóa đơn
      const countedEntityIndicesInThisBill = new Set<number>();

      (bill.members || []).forEach((m: any) => {
        if (isMe(m)) return; // Bỏ qua chính chủ đang đăng nhập

        const rawName = (m.name || '').trim();
        if (!rawName) return;

        const normName = normalizeString(rawName);
        const memberUserId = m.user_id || m.userId || (profilesMap[m.id] ? m.id : '');

        // Tìm profile khớp qua ID, tên, hoặc qua chính avatar_url của thành viên
        const rawAvatar = (
          m.avatar_url ||
          groupAvatarsMap[normName] ||
          profilesMap[memberUserId]?.avatar_url ||
          profilesMap[normName]?.avatar_url ||
          ''
        ).trim();

        const matchedProfile =
          (memberUserId ? profilesMap[memberUserId] : undefined) ||
          profilesMap[normName] ||
          (rawAvatar ? avatarToProfileMap[rawAvatar] : undefined);

        const resolvedId = (matchedProfile as any)?.id || memberUserId || '';
        const resolvedAvatar = (matchedProfile?.avatar_url || rawAvatar || '').trim();
        const bankOrPhone = (m.account_number || m.phone_number || '').trim();

        // Tìm xem người này đã xuất hiện trong danh sách thực thể chưa (khớp ID, Tên, Avatar hoặc STK/SĐT)
        let entityIndex = friendEntities.findIndex((entity) => {
          if (resolvedId && entity.ids.has(resolvedId)) return true;
          if (entity.names.has(normName)) return true;
          if (resolvedAvatar && entity.avatars.has(resolvedAvatar)) return true;
          if (bankOrPhone && bankOrPhone.length >= 6 && entity.phonesOrBanks.has(bankOrPhone)) return true;
          return false;
        });

        if (entityIndex === -1) {
          // Tạo thực thể bạn bè mới
          const newEntity = {
            ids: new Set<string>(resolvedId ? [resolvedId] : []),
            names: new Set<string>([normName]),
            avatars: new Set<string>(resolvedAvatar ? [resolvedAvatar] : []),
            phonesOrBanks: new Set<string>(bankOrPhone && bankOrPhone.length >= 6 ? [bankOrPhone] : []),
            displayName: matchedProfile?.display_name || rawName,
            latestNameDate: billDate,
            count: 0,
            lastDate: billDate,
            avatar_url: resolvedAvatar || undefined,
            isProfileName: Boolean(matchedProfile?.display_name),
          };
          friendEntities.push(newEntity);
          entityIndex = friendEntities.length - 1;
        } else {
          // Gộp thông tin nhận diện vào thực thể đã có
          const entity = friendEntities[entityIndex];
          if (resolvedId) entity.ids.add(resolvedId);
          entity.names.add(normName);
          if (resolvedAvatar) {
            entity.avatars.add(resolvedAvatar);
            entity.avatar_url = resolvedAvatar;
          }
          if (bankOrPhone && bankOrPhone.length >= 6) {
            entity.phonesOrBanks.add(bankOrPhone);
          }

          // Luôn ưu tiên tên chính thức từ bảng profiles (tên mới nhất hiện tại)
          // Hoặc nếu chưa có profile thì lấy tên từ hóa đơn có ngày mới hơn
          if (matchedProfile?.display_name) {
            entity.displayName = matchedProfile.display_name;
            entity.isProfileName = true;
          } else if (!entity.isProfileName && billDate >= entity.latestNameDate) {
            entity.displayName = rawName;
            entity.latestNameDate = billDate;
          }

          if (billDate > entity.lastDate) {
            entity.lastDate = billDate;
          }
        }

        // Tăng số kèo chung (mỗi bill chỉ tính 1 lần cho mỗi người bạn)
        if (!countedEntityIndicesInThisBill.has(entityIndex)) {
          friendEntities[entityIndex].count += 1;
          countedEntityIndicesInThisBill.add(entityIndex);
        }
      });
    });

    const friendList = friendEntities.map((e) => ({
      name: e.displayName,
      count: e.count,
      lastDate: e.lastDate,
      avatar_url: e.avatar_url,
    }));

    const topFriends = [...friendList].sort((a, b) => b.count - a.count).slice(0, 6);

    const now = new Date();
    const distantFriends = friendList
      .filter((f) => now.getTime() - f.lastDate.getTime() > 25 * 24 * 60 * 60 * 1000)
      .sort((a, b) => a.lastDate.getTime() - b.lastDate.getTime())
      .slice(0, 3);

    return { topFriends, distantFriends };
  }, [filteredBills, myNamesList, profilesMap, groupAvatarsMap, myId]);

  // Chỉ lấy những loại tiền thực tế CÓ PHÁT SINH CHI TIÊU (> 0) trong kỳ đang chọn
  const breakdownByCurrency = useMemo(() => {
    const activeCurrencies = (['VND', 'RUB'] as DashboardCurrency[]).filter(
      (c) => stats.spent[c] > 0
    );

    return activeCurrencies.map((currency) => {
      const cats = stats.categories.filter((cat) => cat.currency === currency);
      let accumulatedAngle = 0;
      const slices = cats.map((cat) => {
        const sliceAngle = (cat.percentage / 100) * 360;
        const startAngle = accumulatedAngle;
        accumulatedAngle += sliceAngle;
        return { ...cat, startAngle, sliceAngle };
      });
      return { currency, categories: cats, slices };
    });
  }, [stats.categories, stats.spent]);

  // Currency visibility is based on real data in the selected period, never a fixed VND/RUB pair.
  // If the period is empty, the report uses a neutral empty state rather than 0 VND by default.
  const availableCurrencies = useMemo(() =>
    (['VND', 'RUB'] as DashboardCurrency[]).filter(currency =>
      stats.group[currency] > 0 || stats.spent[currency] > 0
    ), [stats.group, stats.spent]);
  const hasPeriodData = availableCurrencies.length > 0;
  const displayedCurrency: DashboardCurrency = availableCurrencies.includes(activeCurrency)
    ? activeCurrency : availableCurrencies[0] || activeCurrency;
  const activeBreakdown = breakdownByCurrency.find((entry) => entry.currency === displayedCurrency);
  const currencyName = displayedCurrency === 'VND' ? 'Vietnamese đồng' : 'Russian ruble';
  const reportsCopy = {
    vi: { title:'Báo cáo', subtitle:'Chi tiêu của bạn. Những người bạn đồng hành', share:'PHẦN CHI TIÊU CỦA BẠN', where:'CHI TIÊU THEO DANH MỤC', people:'BẠN BÈ & NHÓM', more:'Khoảng thời gian', trend:'XU HƯỚNG CHI TIÊU', noData:'Không có chi tiêu trong kỳ này', group:'Tổng hóa đơn nhóm', neutral:'Chọn kỳ khác để xem báo cáo', viewAll:'Xem tất cả', back:'Quay lại', categoriesDetail:'Chi tiêu theo danh mục' },
    en: { title:'Reports', subtitle:'Your spending. Your people', share:'YOUR SHARE', where:'WHERE IT WENT', people:'PEOPLE & GROUPS', more:'Other periods', trend:'SPENDING TREND', noData:'No spending in this period', group:'Total group bills', neutral:'Choose another period to view your report', viewAll:'View all', back:'Back', categoriesDetail:'Spending categories' },
    ru: { title:'Отчёты', subtitle:'Ваши расходы. Ваши люди', share:'ВАША ДОЛЯ', where:'КАТЕГОРИИ РАСХОДОВ', people:'ЛЮДИ И ГРУППЫ', more:'Другие периоды', trend:'ДИНАМИКА РАСХОДОВ', noData:'Нет расходов за этот период', group:'Все счета группы', neutral:'Выберите другой период для просмотра', viewAll:'Все категории', back:'Назад', categoriesDetail:'Категории расходов' },
    zh: { title:'报表', subtitle:'您的支出，您的伙伴', share:'您的支出份额', where:'支出分类', people:'朋友与群组', more:'其他期间', trend:'支出趋势', noData:'此期间没有支出', group:'群组账单总额', neutral:'请选择其他期间', viewAll:'查看全部', back:'返回', categoriesDetail:'支出类别' },
  }[locale as 'vi'|'en'|'ru'|'zh'] || { title:'Reports', subtitle:'Your spending. Your people', share:'YOUR SHARE', where:'WHERE IT WENT', people:'PEOPLE & GROUPS', more:'Other periods', trend:'SPENDING TREND', noData:'No spending in this period', group:'Total group bills', neutral:'Choose another period to view your report', viewAll:'View all', back:'Back', categoriesDetail:'Spending categories' };

  // P8.4: Real per-period trend, computed from the same bills and member-share rules as the summary.
  // Week = Monday-Sunday, month = 4 date ranges, year = January-December.
  const trend = useMemo(() => {
    const labels = filterMode === 'week'
      ? (locale === 'ru' ? ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']
        : locale === 'vi' ? ['T2','T3','T4','T5','T6','T7','CN']
        : locale === 'zh' ? ['周一','周二','周三','周四','周五','周六','周日']
        : ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])
      : filterMode === 'month' ? ['W1','W2','W3','W4']
      : Array.from({ length: 12 }, (_, i) => `${i + 1}`);
    const values = labels.map(() => 0n);
    filteredBills.forEach(bill => {
      const exact = versionedMetrics.get(bill);
      const currency: DashboardCurrency = exact?.currency ?? (bill.currency === 'RUB' ? 'RUB' : 'VND');
      if (currency !== displayedCurrency) return;
      const date = new Date(bill.date);
      if (!Number.isFinite(date.getTime())) return;
      const bucket = filterMode === 'week' ? (date.getDay() + 6) % 7
        : filterMode === 'month' ? Math.min(3, Math.floor((date.getDate() - 1) / 7))
        : date.getMonth();
      const share = readFinancialMinorUnits(bill);
      const legacyShareAmount = readLegacyAmount(bill, bill.calculationVersion === undefined ? legacyShare(bill, calculateBillTotals(bill).total) : undefined);
      if (share !== null) values[bucket] += share;
      else if (legacyShareAmount !== null) values[bucket] += BigInt(Math.trunc(legacyShareAmount));
    });
    const maxMinor = values.reduce((max, value) => value > max ? value : max, 0n);
    let max = 0;
    try { max = minorUnitsToCheckedNumber(maxMinor, displayedCurrency); } catch { max = 0; }
    const x = (index: number) => labels.length > 1 ? 12 + index * 296 / (labels.length - 1) : 160;
    const y = (value: number) => max > 0 ? 65 - (value / max) * 49 : 55;
    const points = values.map((value, index) => { let numeric = 0; try { numeric = minorUnitsToCheckedNumber(value, displayedCurrency); } catch { numeric = 0; } return { x: x(index), y: y(numeric), value: numeric, label: labels[index] }; });
    return { points, polyline: points.map(p => `${p.x},${p.y}`).join(' '), max };
  }, [filterMode, locale, filteredBills, displayedCurrency, myId, myNamesList, versionedMetrics]);

  if (showCategoryDetail) return (
    <section className="analytics-v3 analytics-v3__detail-page animate-fadeIn" aria-label={reportsCopy.categoriesDetail}>
      <header className="analytics-v3__detail-header">
        <button type="button" className="analytics-v3__back" onClick={() => setShowCategoryDetail(false)} aria-label={reportsCopy.back}><ChevronLeft size={19}/></button>
        <h2>{reportsCopy.categoriesDetail}</h2>
      </header>
      {hasVersionedHistory && <p role="status">{FINANCIAL_REPORT_NOTICE[locale]}</p>}
      <p className="analytics-v3__detail-subtitle">{timeLabel} · {hasPeriodData ? displayedCurrency : reportsCopy.noData}</p>
      <div className="analytics-v3__panel analytics-v3__detail-total">
        <span className="analytics-v3__eyebrow muted">{reportsCopy.share}</span>
        <strong>{hasPeriodData && stats.displayedSpent[displayedCurrency] !== null ? formatCurrency(stats.displayedSpent[displayedCurrency]!, displayedCurrency) : '—'}</strong>
      </div>
      <h3 className="analytics-v3__detail-list-heading">{reportsCopy.where}</h3>
      {!activeBreakdown || activeBreakdown.categories.length===0 ? <div className="analytics-v3__panel analytics-v3__empty">{i18n.noExpensePeriod(timeLabel)}</div> :
        <div className="analytics-v3__detail-list">{activeBreakdown.categories.map(cat=>{
          const Icon=cat.icon;
          return <div className="analytics-v3__detail-category analytics-v3__panel" key={cat.key}>
            <span className="analytics-v3__category-icon" style={{color:cat.color,backgroundColor:`${cat.color}17`}}><Icon size={18}/></span>
            <div className="analytics-v3__detail-category-name"><strong>{cat.name}</strong><small>{cat.percentage.toFixed(1)}%</small></div>
            <strong className="analytics-v3__detail-category-amount">{formatCurrency(minorUnitsToCheckedNumber(cat.amount, cat.currency),cat.currency)}</strong>
          </div>;
        })}</div>}
    </section>
  );

  return (
    <section className="analytics-v3 animate-fadeIn" aria-label={reportsCopy.title}>
      <header className="analytics-v3__intro">
        <div className="analytics-v3__eyebrow">FAIRSHARE / SPEND WITH PERSPECTIVE</div>
        <div className="analytics-v3__title-row">
          <div><h2>{reportsCopy.title}</h2><p>{reportsCopy.subtitle}</p></div>
          <span className="analytics-v3__title-icon" aria-hidden="true"><BarChart3 size={21}/></span>
        </div>
      </header>

      {hasVersionedHistory && <p role="status">{FINANCIAL_REPORT_NOTICE[locale]}</p>}
      <div className="analytics-v3__controls" data-pip-guide="reports-period" role="group" aria-label={reportsCopy.more}>
        {(['week', 'month', 'year'] as const).map(mode => (
          <button type="button" key={mode} aria-pressed={filterMode === mode}
            className={filterMode === mode ? 'is-active' : ''}
            onClick={() => { setFilterMode(mode); setShowCategoryDetail(false); }}>
            {mode === 'week' ? i18n.week : mode === 'month' ? i18n.month : i18n.year}
          </button>
        ))}
      </div>

      <div className="analytics-v3__period-nav" data-pip-guide="reports-period">
        <button type="button" aria-label="Previous period" onClick={handlePrev}><ChevronLeft size={17}/></button>
        <span>{timeLabel}</span>
        <button type="button" aria-label="Next period" onClick={handleNext}><ChevronRight size={17}/></button>
      </div>

      <article className="analytics-v3__share" data-pip-guide="reports-total">
        <div className="analytics-v3__share-top">
          <div><span className="analytics-v3__eyebrow muted">{reportsCopy.share} · {timeLabel}</span></div>
          {availableCurrencies.length>1 && <div className="analytics-v3__currency-select" role="group" aria-label="Currency">
            {availableCurrencies.map(currency=><button type="button" key={currency} aria-pressed={displayedCurrency===currency}
              className={displayedCurrency===currency?'is-active':''} onClick={()=>setActiveCurrency(currency)}>{currency}</button>)}
          </div>}
          {availableCurrencies.length===1 && <span className="analytics-v3__currency-label">{displayedCurrency}</span>}
        </div>
        {hasPeriodData ? <>
          <strong className="analytics-v3__share-amount">{stats.displayedSpent[displayedCurrency] === null ? '—' : formatCurrency(stats.displayedSpent[displayedCurrency]!,displayedCurrency)}</strong>
          <p className="analytics-v3__share-meta">{i18n.fromBills(filteredBills.length,timeLabel)}</p>
          <div className="analytics-v3__trend" aria-label={reportsCopy.trend}>
            <div className="analytics-v3__trend-caption">{reportsCopy.trend}</div>
            <svg viewBox="0 0 320 84" preserveAspectRatio="none" role="img" aria-label={`${reportsCopy.trend}: ${trend.points.map(p => `${p.label} ${formatCurrency(p.value, displayedCurrency)}`).join(', ')}`}>
              <line x1="12" y1="66" x2="308" y2="66" stroke="currentColor" strokeOpacity=".13"/>
              <line x1="12" y1="40" x2="308" y2="40" stroke="currentColor" strokeOpacity=".08" strokeDasharray="3 5"/>
              <polyline points={trend.polyline} fill="none" stroke="var(--r-blue)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
              {trend.points.map((point,index) => <circle key={index} cx={point.x} cy={point.y} r="3" fill="var(--r-blue)">
                <title>{`${point.label}: ${formatCurrency(point.value, displayedCurrency)}`}</title>
              </circle>)}
            </svg>
            <div className="analytics-v3__trend-labels">{trend.points.map((point,index)=><span key={index}>{point.label}</span>)}</div>
          </div>
          <div className="analytics-v3__share-secondary"><span>{reportsCopy.group}</span><strong>{stats.displayedGroup[displayedCurrency] === null ? '—' : formatCurrency(stats.displayedGroup[displayedCurrency]!,displayedCurrency)}</strong></div>
        </> : <div className="analytics-v3__share-empty"><strong>{reportsCopy.noData}</strong><span>{reportsCopy.neutral}</span></div>}
      </article>

      <div className="analytics-v3__details">
      <section className="analytics-v3__detail-section" data-pip-guide="reports-category">
      <div className="analytics-v3__section-heading"><h3>{reportsCopy.where}</h3>
        {activeBreakdown && activeBreakdown.categories.length>0 && <button type="button" className="analytics-v3__view-all" onClick={()=>setShowCategoryDetail(true)}>{reportsCopy.viewAll}<ChevronRight size={14}/></button>}
      </div>
      <article className="analytics-v3__panel analytics-v3__breakdown">
        {!hasPeriodData || !activeBreakdown || activeBreakdown.categories.length===0 ?
          <div className="analytics-v3__empty">{i18n.noExpensePeriod(timeLabel)}</div> :
          <>
            <div className="analytics-v3__breakdown-content">
              <div className="analytics-v3__donut" aria-label={i18n.byCategory}>
                <svg viewBox="0 0 36 36" role="img" aria-label={i18n.byCategory}>
                  {activeBreakdown.slices.map(slice=><circle key={slice.key} cx="18" cy="18" r="15.915" fill="none" stroke={slice.color}
                    strokeWidth="4.6" strokeDasharray={`${slice.percentage} ${100-slice.percentage}`} strokeDashoffset={100-slice.startAngle/3.6}/>)}
                </svg>
                <div className="analytics-v3__donut-center"><span>{currencyName}</span>
                  <strong>{stats.displayedSpent[displayedCurrency] === null ? '—' : formatCurrency(stats.displayedSpent[displayedCurrency]!,displayedCurrency)}</strong></div>
              </div>
              <div className="analytics-v3__categories">
                {activeBreakdown.categories.slice(0,4).map(cat=>{
                  const Icon=cat.icon;
                  return <div className="analytics-v3__category" key={cat.key}>
                    <span className="analytics-v3__category-icon" style={{color:cat.color,backgroundColor:`${cat.color}17`}}><Icon size={16}/></span>
                    <div className="analytics-v3__category-text"><strong>{cat.name}</strong><span>{formatCurrency(minorUnitsToCheckedNumber(cat.amount, cat.currency),cat.currency)} · {cat.percentage.toFixed(0)}%</span></div>
                    <span className="analytics-v3__category-bar" style={{backgroundColor:cat.color}} aria-hidden="true"/>
                  </div>;
                })}
              </div>
            </div>
          </>}
      </article>

      </section>
      <section className="analytics-v3__detail-section">
      <div className="analytics-v3__section-heading"><h3>{reportsCopy.people}</h3></div>
      <article className="analytics-v3__panel analytics-v3__people">
        {socialMetrics.topFriends.length===0 ? <div className="analytics-v3__empty">{i18n.noBuddies(timeLabel)}</div> :
          <div className="analytics-v3__people-list">{socialMetrics.topFriends.map(friend=><div className="analytics-v3__friend" key={friend.name}>
            <Avatar member={{name:friend.name,avatar_url:friend.avatar_url} as any} size="sm"/>
            <span className="analytics-v3__friend-name">{friend.name}</span>
            <span className="analytics-v3__friend-count">{friend.count} {i18n.hangouts}</span>
          </div>)}</div>}
      </article>
      {socialMetrics.distantFriends.length>0 && <section className="analytics-v3__distant">
        <h3><Clock size={15}/>{i18n.haventMet}</h3>
        {socialMetrics.distantFriends.map(friend=><div key={friend.name}>
          <Avatar member={{name:friend.name,avatar_url:friend.avatar_url} as any} size="sm"/>
          <span>{friend.name}</span>
          <small>{i18n.daysAgo(Math.floor((Date.now()-friend.lastDate.getTime())/86400000))}</small>
        </div>)}
      </section>}
      </section>
      </div>
    </section>
  );
}
