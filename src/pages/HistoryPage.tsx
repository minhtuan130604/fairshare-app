import { useShallow } from 'zustand/react/shallow';
import { PipEmptyArtwork } from '../components/mascot/PipEmptyArtwork';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowUpDown, BarChart3, CheckCircle2, ChevronRight,
  Clock3, Cloud, Loader2, Plus, ReceiptText, Search,
  Trash2, Users, X, LockKeyhole,
} from 'lucide-react';
import { hasLegacyHistoryRecovery, hasVersionedHistoryRecovery, useBillStore } from '../store/useBillStore';
import { useAuthStore } from '../store/useAuthStore';
import { useLocale, t } from '../hooks/useLocale';
import { calculateBillTotals, calculateMemberBreakdowns, calculateTimelineBreakdowns, calculateSettlements } from '../utils/calculations';
import { settledSettlementKeys, settlementKey, unresolvedSettlementKeys } from '../utils/settlementKeys';
import { formatBillTotal, isRenderableFinancialBill, readFinancialMinorUnits, readLegacyAmount } from '../utils/financialRead';

import { formatMinorUnits } from '../utils/financialMoney';
import { CALCULATION_VERSION_V2 } from '../utils/financialEngineV2';
import { formatCurrency } from '../utils/formatters';
import type { BillSession } from '../types/bill';
import type { HistorySecurePayment } from '../store/billStoreTypes';
import './HistoryPage.css';

interface HistoryPageProps {
  onBack: () => void;
  onOpenBill: () => void;
  onReports?: () => void;
}
type HistoryFilter = 'ALL' | 'SINGLE' | 'TIMELINE' | 'RECEIVED' | 'PAID';
type SortOrder = 'NEWEST' | 'OLDEST' | 'AMOUNT_DESC' | 'AMOUNT_ASC';
type HistoryEntry = { bill: BillSession; received: boolean; rowKey: string };

const LABELS = {
  vi: { subtitle: 'Những khoảnh khắc chung, đã được ghi lại', search: 'Tìm hóa đơn, người hoặc nhóm', all: 'Tất cả', single: 'Hóa đơn lẻ', group: 'Nhóm hóa đơn', received: 'Được chia sẻ', paid: 'Đã trả', month: 'TỔNG GIÁ TRỊ ĐÃ GHI NHẬN', activities: 'hoạt động', pending: 'Chưa thanh toán', confirmed: 'Đã trả', toPay: 'Cần thanh toán', unknown: 'Chưa xác nhận', readonly: 'Chỉ xem', unavailable: 'Dữ liệu không khả dụng', unsupported: 'Phiên bản không được hỗ trợ', emptyTitle: 'Chưa có hóa đơn trong lịch sử', emptyText: 'Hóa đơn đã lưu và được chia sẻ sẽ xuất hiện tại đây sau lần chia đầu tiên', makeFirst: 'BẮT ĐẦU CHIA TIỀN', start: 'Tạo hóa đơn mới', noMatch: 'Không tìm thấy hóa đơn phù hợp', shared: 'Được chia sẻ bởi', noCurrencySum: 'Nhiều đơn vị tiền tệ', sort: 'Sắp xếp', newer: 'Mới nhất', older: 'Cũ nhất', high: 'Số tiền giảm dần', low: 'Số tiền tăng dần', remove: 'Xóa hóa đơn', sync: 'Đồng bộ', retry: 'Thử lại', accounts: 'Hóa đơn nhận được chỉ có quyền xem', noTransfers: 'Chưa có chuyển khoản' },
  en: { subtitle: 'Good times, all accounted for', search: 'Search bills, people or groups', all: 'All', single: 'Single', group: 'Group', received: 'Received', paid: 'Paid', month: 'TOTAL RECORDED VALUE', activities: 'recorded activities', pending: 'Pending', confirmed: 'Paid', toPay: 'To pay', unknown: 'Unconfirmed', readonly: 'View only', unavailable: 'Data unavailable', unsupported: 'Unsupported version', emptyTitle: 'No bills in your history yet', emptyText: 'Your saved and received bills will appear after your first split', makeFirst: 'MAKE YOUR FIRST SPLIT', start: 'Create a bill', noMatch: 'No matching bills found', shared: 'Shared by', noCurrencySum: 'Multiple currencies', sort: 'Sort', newer: 'Newest', older: 'Oldest', high: 'Amount: high to low', low: 'Amount: low to high', remove: 'Delete bill', sync: 'Sync', retry: 'Retry', accounts: 'Received bills are view-only', noTransfers: 'No transfers yet' },
  ru: { subtitle: 'Все общие расходы — в одном месте', search: 'Поиск счетов, людей или групп', all: 'Все', single: 'Одиночные', group: 'Групповые', received: 'Полученные', paid: 'Оплаченные', month: 'ОБЩАЯ СУММА В ИСТОРИИ', activities: 'записей', pending: 'Ожидается', confirmed: 'Оплачено', toPay: 'К оплате', unknown: 'Не подтверждено', readonly: 'Только просмотр', unavailable: 'Данные недоступны', unsupported: 'Неподдерживаемая версия', emptyTitle: 'История пока пуста', emptyText: 'Сохранённые и полученные счета появятся после первого разделения', makeFirst: 'РАЗДЕЛИТЕ ПЕРВЫЙ СЧЁТ', start: 'Создать счёт', noMatch: 'Счета не найдены', shared: 'Поделился', noCurrencySum: 'Разные валюты', sort: 'Сортировка', newer: 'Сначала новые', older: 'Сначала старые', high: 'Сначала дорогие', low: 'Сначала дешёвые', remove: 'Удалить счёт', sync: 'Синхронизация', retry: 'Повторить', accounts: 'Полученные счета доступны только для просмотра', noTransfers: 'Переводов пока нет' },
  zh: { subtitle: '每一笔共享消费，都有记录', search: '搜索账单、朋友或群组', all: '全部', single: '单笔', group: '群组', received: '收到的', paid: '已支付', month: '已记录总金额', activities: '条记录', pending: '待处理', confirmed: '已支付', toPay: '待支付', unknown: '未确认', readonly: '仅可查看', unavailable: '数据不可用', unsupported: '不支持的版本', emptyTitle: '暂无历史账单', emptyText: '首次分账后，保存和收到的账单会显示在这里', makeFirst: '开始第一次分账', start: '创建账单', noMatch: '未找到匹配的账单', shared: '分享者', noCurrencySum: '多种货币', sort: '排序', newer: '最新', older: '最旧', high: '金额从高到低', low: '金额从低到高', remove: '删除账单', sync: '同步', retry: '重试', accounts: '收到的账单只能查看', noTransfers: '暂无转账' },
} as const;

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
}
function billBreakdowns(bill: BillSession) {
  return bill.mode === 'TIMELINE' ? calculateTimelineBreakdowns(bill) : calculateMemberBreakdowns(bill);
}
function statusFor(bill: BillSession, received: boolean, v2Ready: boolean, secure?: HistorySecurePayment): 'PAID' | 'PENDING' | 'RECEIVED' | 'UNKNOWN' | 'NONE' {
  if (received) return 'RECEIVED';
  if (bill.calculationVersion !== undefined) {
    // A compact cloud result is authoritative only for its own matching row.
    if (!v2Ready || bill.calculationVersion !== CALCULATION_VERSION_V2 ||
        secure?.bill !== bill || secure.keys !== null || !isRenderableFinancialBill(bill)) return 'UNKNOWN';
    return secure.financialV2Status ?? 'UNKNOWN';
  }
  // The canonical server ledger already checked the complete financial revision.
  // Never reinterpret its rounded transfer keys using local decimal calculations.
  if (secure?.status !== undefined) return secure.bill === bill ? secure.status : 'UNKNOWN';
  const transfers = calculateSettlements(billBreakdowns(bill));
  if (!transfers.length) return 'NONE';
  const legacy = Array.isArray(bill.settled_transfers) ? bill.settled_transfers : [];
  const confirmed = secure?.bill === bill && secure.keys ? [...legacy, ...secure.keys] : legacy;
  const settled = settledSettlementKeys(transfers, confirmed);
  const unresolved = unresolvedSettlementKeys(transfers, confirmed);
  if (unresolved.size > 0) return 'UNKNOWN';
  const complete = transfers.every(s => settled.has(settlementKey(s)));
  return complete ? 'PAID' : secure && (secure.bill !== bill || secure.keys === null) ? 'UNKNOWN' : 'PENDING';
}
function dateStamp(bill: BillSession) {
  const d = new Date(bill.date || '');
  return Number.isFinite(d.getTime()) ? d.getTime() : 0;
}

export function HistoryPage({ onBack, onOpenBill, onReports }: HistoryPageProps) {
  const { history, localHistory, recordedHistory, historySecurePayments, cloudSaves, sharedBills, loadBillFromHistory, deleteBillFromHistory, deleteSharedBill, initializeNewBill, syncHistory, fetchUserBills, historyFetchState, isSyncing, syncError } = useBillStore(useShallow(state => ({
    history: state.recordedHistory ?? state.history,
    localHistory: state.history,
    recordedHistory: state.recordedHistory,
    historySecurePayments: state.historySecurePayments,
    cloudSaves: state.cloudSaves,
    sharedBills: state.sharedBills,
    loadBillFromHistory: state.loadBillFromHistory,
    deleteBillFromHistory: state.deleteBillFromHistory,
    deleteSharedBill: state.deleteSharedBill,
    initializeNewBill: state.initializeNewBill,
    syncHistory: state.syncHistory,
    fetchUserBills: state.fetchUserBills,
    historyFetchState: state.historyFetchState,
    isSyncing: state.isSyncing,
    syncError: state.syncError,
  })));
  const { user } = useAuthStore();
  const v2Ready = Boolean(user?.id) && historyFetchState === 'success' && import.meta.env.VITE_FINANCIAL_PAYMENT_V2_PREVIEW === 'true';
  // Payment actions update the secure ledger, not the bill row. Refresh the
  // compact cloud list on entering History after the initial auth load.
  useEffect(() => {
    if (user?.id && useBillStore.getState().historyFetchState === 'success') void fetchUserBills(true);
  }, [user?.id, fetchUserBills]);
  const { locale } = useLocale();
  const copy = LABELS[locale];
  const draftCopy = {
    vi: { title: 'Bản nháp chưa đồng bộ', note: 'Không tính vào tổng đã ghi nhận', open: 'Mở bản nháp', attached: 'Có bản nháp', conflict: 'Hóa đơn đã thay đổi trên đám mây. Bản nháp vẫn được giữ lại.' },
    en: { title: 'Unsynced drafts', note: 'Not included in recorded totals', open: 'Open draft', attached: 'Draft available', conflict: 'The cloud bill has changed. Your draft is retained.' },
    ru: { title: 'Несинхронизированные черновики', note: 'Не входят в сохранённую сумму', open: 'Открыть черновик', attached: 'Есть черновик', conflict: 'Счёт в облаке изменён. Черновик сохранён.' },
    zh: { title: '未同步的草稿', note: '不计入已记录的总额', open: '打开草稿', attached: '有草稿', conflict: '云端账单已更改，草稿已保留。' },
  }[locale];
  const localDrafts = recordedHistory && user ? localHistory.filter(bill => {
    if (!bill.id || bill.isSharedBill || (bill.user_id && bill.user_id !== user.id) ||
        (bill as BillSession & { __historyProjection?: boolean }).__historyProjection) return false;
    const save = cloudSaves?.[user.id + ':' + bill.id];
    return hasLegacyHistoryRecovery(bill.id) || hasVersionedHistoryRecovery(bill.id) || save?.status === 'error' ||
      (historyFetchState === 'success' && !recordedHistory.some(saved => saved.id === bill.id));
  }) : [];
  const [filter, setFilter] = useState<HistoryFilter>('ALL');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<SortOrder>('NEWEST');
  const [syncingNow, setSyncingNow] = useState(false);
  const [billToDelete, setBillToDelete] = useState<HistoryEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  const removeErrorText = { vi: 'Không thể gỡ hóa đơn. Vui lòng thử lại.', en: 'Could not remove the shared bill. Please retry.', ru: 'Не удалось убрать счёт. Повторите попытку.', zh: '无法移除共享账单，请重试。' }[locale];
  const ownedDeleteConflict = syncError === 'Cloud deletion confirmed; newer local edits retained. Review before deleting again.';
  const ownedDeleteErrorText = (ownedDeleteConflict ? {
    vi: 'Cloud đã xóa hóa đơn, nhưng thay đổi mới trên thiết bị vẫn được giữ lại. Xóa lại sẽ loại bỏ bản cục bộ này.',
    en: 'The cloud bill was deleted, but newer local edits were retained. Confirming again will remove this local copy.',
    ru: 'Счёт удалён из облака, но новые локальные изменения сохранены. Повторное подтверждение удалит локальную копию.',
    zh: '云端账单已删除，但较新的本地修改仍保留。再次确认将移除此本地副本。',
  } : {
    vi: 'Chưa thể xác nhận xóa hóa đơn. Dữ liệu cục bộ được giữ lại. Hãy đồng bộ và thử lại.',
    en: 'Bill deletion was not confirmed. Local data is retained. Sync and retry.',
    ru: 'Удаление счёта не подтверждено. Локальные данные сохранены. Повторите синхронизацию и удаление.',
    zh: '尚未确认删除账单。本地数据已保留，请同步后重试。',
  })[locale];
  const confirmation = {
    vi: { title: 'Xóa hóa đơn?', received: 'Gỡ hóa đơn được chia sẻ khỏi lịch sử của bạn?', warning: 'Hành động này không thể hoàn tác.', cancel: 'Hủy', delete: 'Xóa hóa đơn', wait: 'Đang xóa…' },
    en: { title: 'Delete this bill?', received: 'Remove this shared bill from your history?', warning: 'This action cannot be undone.', cancel: 'Cancel', delete: 'Delete bill', wait: 'Deleting…' },
    ru: { title: 'Удалить счёт?', received: 'Убрать полученный счёт из вашей истории?', warning: 'Это действие нельзя отменить.', cancel: 'Отмена', delete: 'Удалить счёт', wait: 'Удаление…' },
    zh: { title: '删除账单？', received: '从您的历史记录中移除此共享账单？', warning: '此操作无法撤销。', cancel: '取消', delete: '删除账单', wait: '删除中…' },
  }[locale];
  const confirmDeletion = async () => {
    if (!billToDelete || isDeleting) return;
    setIsDeleting(true);
    setRemoveError(false);
    try {
      const removed = billToDelete.received
        ? await deleteSharedBill(billToDelete.bill.shareId || billToDelete.bill.id)
        : await deleteBillFromHistory(billToDelete.bill.id);
      if (!removed) {
        setRemoveError(true);
        return;
      }
      setBillToDelete(null);
    } finally { setIsDeleting(false); }
  };

  const entries = useMemo(() => {
    const result = new Map<string, HistoryEntry>();
    for (const bill of history) {
      if (!bill?.id) continue;
      result.set(`my:${bill.id}`, { bill, received: false, rowKey: `my:${bill.id}` });
    }
    for (const bill of sharedBills) {
      if (!bill?.id) continue;
      const key = `received:${bill.shareId || bill.id}`;
      result.set(key, { bill, received: true, rowKey: key });
    }
    return [...result.values()].filter(({ bill }) => bill.calculationVersion !== undefined || (bill.items?.length || 0) > 0 || (bill.expenses?.length || 0) > 0 || calculateBillTotals(bill).total > 0 || Boolean(bill.title?.trim()));
  }, [history, sharedBills]);

  const visible = useMemo(() => {
    const needle = normalize(query);
    return entries.filter(({ bill, received }) => {
      if (filter === 'SINGLE' && (received || bill.mode === 'TIMELINE')) return false;
      if (filter === 'TIMELINE' && (received || bill.mode !== 'TIMELINE')) return false;
      if (filter === 'RECEIVED' && !received) return false;
      if (filter === 'PAID' && statusFor(bill, received, v2Ready, historySecurePayments?.[bill.id]) !== 'PAID') return false;
      if (!needle) return true;
      const members = [...(bill.members || []), ...(bill.timelineMembers || [])].map(x => x?.name || '').join(' ');
      return normalize([bill.title, bill.sharedBy, members].join(' ')).includes(needle);
    }).sort((a, b) => {
      if (order === 'AMOUNT_DESC' || order === 'AMOUNT_ASC') {
        const aLegacy = readLegacyAmount(a.bill, a.bill.calculationVersion === undefined ? calculateBillTotals(a.bill).total : undefined);
        const bLegacy = readLegacyAmount(b.bill, b.bill.calculationVersion === undefined ? calculateBillTotals(b.bill).total : undefined);
        const aa = readFinancialMinorUnits(a.bill);
        const bb = readFinancialMinorUnits(b.bill);
        if (aLegacy !== null || bLegacy !== null) {
          const av = aLegacy ?? Number(aa ?? 0n) / (a.bill.currency === 'RUB' ? 100 : 1);
          const bv = bLegacy ?? Number(bb ?? 0n) / (b.bill.currency === 'RUB' ? 100 : 1);
          const delta = av < bv ? -1 : av > bv ? 1 : 0;
          return order === 'AMOUNT_DESC' ? -delta : delta;
        }
        if (aa === null || bb === null) return aa === null ? (bb === null ? 0 : 1) : -1;
        const delta = aa < bb ? -1 : aa > bb ? 1 : 0;
        return order === 'AMOUNT_DESC' ? -delta : delta;
      }
      return (dateStamp(b.bill) - dateStamp(a.bill)) * (order === 'OLDEST' ? -1 : 1);
    });
  }, [entries, query, filter, order, historySecurePayments, v2Ready]);

  const prefetched = useRef<{ account: string | null; ids: Set<string> }>({ account: null, ids: new Set() });
  useEffect(() => {
    const accountId = user?.id;
    if (!accountId || historyFetchState !== 'success') return;
    if (prefetched.current.account !== accountId) prefetched.current = { account: accountId, ids: new Set() };
    const attempted = prefetched.current.ids;
    const candidates: HistoryEntry[] = [];
    for (const entry of visible) {
      if (candidates.length + attempted.size >= 2) break;
      const { bill, received } = entry;
      if ((received ? !!bill.shareId : bill.user_id === accountId &&
          !!(bill as BillSession & { __historyProjection?: boolean }).__historyProjection) &&
          bill.calculationVersion === undefined && !attempted.has(bill.id) &&
          calculateSettlements(billBreakdowns(bill)).length > 0) candidates.push(entry);
    }
    if (!candidates.length) return;
    let active = true;
    const timer = setTimeout(() => {
      void import('../lib/securePayments').then(({ prefetchHistoryLedger }) => {
        if (!active || useBillStore.getState().historyFetchState !== 'success') return;
        for (const { bill } of candidates) {
          attempted.add(bill.id);
          void prefetchHistoryLedger(bill.id, accountId);
        }
      }).catch(() => {});
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [visible, user?.id, historyFetchState]);

  const datedGroups = useMemo(() => {
    const groups: { key: string; label: string; records: HistoryEntry[] }[] = [];
    for (const entry of visible) {
      const date = new Date(entry.bill.date || '');
      const key = Number.isFinite(date.getTime()) ? `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` : 'unknown';
      const last = groups.find(g => g.key === key);
      if (last) last.records.push(entry);
      else groups.push({ key, label: key === 'unknown' ? '—' : new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(date).toUpperCase(), records: [entry] });
    }
    return groups;
  }, [visible, locale]);

  const monthly = useMemo(() => {
    const now = new Date();
    const monthEntries = entries.filter(({ bill }) => {
      const d = new Date(bill.date || '');
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    const legacyTotals = new Map<string, number>();
    const v2Totals = new Map<string, bigint>();
    for (const { bill } of monthEntries) {
      const cur = bill.currency || 'VND';
      const legacy = readLegacyAmount(bill, bill.calculationVersion === undefined ? calculateBillTotals(bill).total : undefined);
      const minor = readFinancialMinorUnits(bill);
      if (legacy !== null) legacyTotals.set(cur, (legacyTotals.get(cur) || 0) + legacy);
      if (minor !== null) v2Totals.set(cur, (v2Totals.get(cur) || 0n) + minor);
    }
    const values: Array<{ currency: string; formatted: string; amount: number | bigint }> = [
      ...[...legacyTotals].map(([currency, amount]) => ({ currency, formatted: formatCurrency(amount, currency as BillSession['currency'], locale), amount })),
      ...[...v2Totals].map(([currency, amount]) => ({ currency: `${currency} · V2`, formatted: formatMinorUnits(amount, currency as BillSession['currency'], locale), amount })),
    ];
    return { count: monthEntries.length, values };
  }, [entries, locale]);

  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date()).toUpperCase();
  const isLoadingHistory = historyFetchState === 'idle' || historyFetchState === 'loading';
  const isEmptyHistory = historyFetchState === 'success' && entries.length === 0;
  const showEmptyError = historyFetchState === 'error' && entries.length === 0;
  const errorCopy = {
    vi: { conflict: 'Dữ liệu trên thiết bị được giữ nguyên. Hãy thử đồng bộ lại.', failed: 'Không thể tải lịch sử hóa đơn. Vui lòng thử lại.' },
    en: { conflict: 'Local data is retained. Please try syncing again.', failed: 'Could not load bill history. Please try again.' },
    ru: { conflict: 'Локальные данные сохранены. Повторите синхронизацию.', failed: 'Не удалось загрузить историю. Попробуйте ещё раз.' },
    zh: { conflict: '本地数据已保留，请重新同步。', failed: '无法加载账单历史，请重试。' },
  }[locale];
  const historyConflict = syncError === 'Cloud refresh conflicted with local changes; local data retained.' ||
    syncError === 'Cloud refresh conflicted with unsaved local changes; local data retained.';
  const ownedDeleteError = syncError === 'Owned bill deletion not confirmed; local data retained.' ||
    syncError === 'Bill has pending local changes or a cloud operation; sync before deleting.' ||
    ownedDeleteConflict;
  const legacyConflict = syncError === 'Cloud revision conflict. Local changes retained.' ||
    syncError === 'Cloud bill has changed; local draft retained.' ||
    syncError === 'Cloud bill has changed or a previous operation is unresolved. Local changes retained.' ||
    syncError === 'Previous cloud operation unresolved; local draft retained. Use History sync to retry the same save.' ||
    syncError === 'Previous save acknowledged but cloud revision differs. Local changes retained.';
  const displayedError = (legacyConflict || historyConflict) && localDrafts.length && historyFetchState !== 'error' ? null : legacyConflict ? draftCopy.conflict : historyConflict ? errorCopy.conflict : historyFetchState === 'error' ? errorCopy.failed : syncError === 'Shared bill removal failed.' ? removeErrorText : ownedDeleteError ? ownedDeleteErrorText : syncError;
  const startBill = () => { initializeNewBill(); onOpenBill(); };
  const doSync = async () => {
    if (!user || syncingNow || isSyncing) return;
    setSyncingNow(true);
    try { await syncHistory(); } finally { setSyncingNow(false); }
  };
  const filters: { value: HistoryFilter; label: string }[] = [
    { value: 'ALL', label: copy.all }, { value: 'SINGLE', label: copy.single },
    { value: 'TIMELINE', label: copy.group }, { value: 'RECEIVED', label: copy.received }, { value: 'PAID', label: copy.paid },
  ];
  return (
    <main className="fs-history">
      <div className="fs-history__heading">
        <div className="fs-history__heading-main">
          <button type="button" className="fs-history__back" onClick={onBack} aria-label={t('backToWorkspace', locale)}><ArrowLeft size={20}/></button>
          <div><h1>{t('billHistoryPageTitle', locale)}</h1><p>{copy.subtitle}</p></div>
        </div>
        <div className="fs-history__heading-actions">
          {onReports && <button type="button" className="fs-history__reports" onClick={onReports} aria-label={t('navReports', locale)} title={t('navReports', locale)}><BarChart3 size={21}/></button>}
          <button type="button" className="fs-history__sync" onClick={() => void doSync()} disabled={!user || isSyncing || syncingNow} title={copy.sync} aria-label={copy.sync}>{isSyncing || syncingNow ? <Loader2 className="fs-history__spin" size={18}/> : <Cloud size={18}/>}</button>
        </div>
      </div>
      {localDrafts.length > 0 && <section className="fs-history__drafts" aria-label={draftCopy.title}>
        <div className="fs-history__drafts-heading"><Clock3 size={17}/><div><strong>{draftCopy.title}</strong><small>{draftCopy.note}</small></div></div>
        {localDrafts.map(bill => <button key={bill.id} type="button" className="fs-history__draft" aria-label={`${draftCopy.open}: ${bill.title || t('unnamedBill', locale)}`} onClick={() => {
          void Promise.resolve(loadBillFromHistory(bill.id)).then(() => {
            if (useBillStore.getState().currentBill?.id === bill.id) onOpenBill();
          });
        }}><span>{bill.title?.trim() || t('unnamedBill', locale)}</span><strong>{formatBillTotal(bill, locale, bill.calculationVersion === undefined ? calculateBillTotals(bill).total : undefined) || '—'}</strong><ChevronRight size={16}/></button>)}
      </section>}
      {displayedError && !showEmptyError && <div role="alert" className="fs-history__error flex items-center justify-between gap-3">
        <span>{displayedError}</span>
        {historyFetchState === 'error' && <button type="button" onClick={() => void fetchUserBills(true)}>{copy.retry}</button>}
      </div>}
      {isLoadingHistory ? (
        <div className="fs-history__empty-layout" aria-live="polite">
          <div className="fs-history__empty-card"><Loader2 className="fs-history__spin" size={42} /><h2>{copy.sync}…</h2></div>
        </div>
      ) : showEmptyError ? (
        <div className="fs-history__empty-layout">
          <div className="fs-history__empty-card"><h2>{copy.sync}</h2><p role="alert">{displayedError || errorCopy.failed}</p><button type="button" onClick={() => void fetchUserBills(true)}>{copy.retry}</button></div>
        </div>
      ) : isEmptyHistory ? (
        <div className="fs-history__empty-layout">
          <div className="fs-history__empty-card">
            <div className="fs-history__empty-art"><PipEmptyArtwork scene="history" fallback={<ReceiptText size={74} strokeWidth={1.3} />} /></div>
            <p className="fs-history__empty-overline">{copy.subtitle}</p>
            <h2>{copy.emptyTitle}</h2><p>{copy.emptyText}</p>
          </div>
          <div className="fs-history__empty-actions"><span>{copy.makeFirst}</span><button type="button" onClick={startBill}><Plus size={18}/>{copy.start}</button><small><LockKeyhole size={13}/>{copy.accounts}</small></div>
        </div>
      ) : (
        <>
          <section className="fs-history__month" aria-label={copy.month}>
            <span>{monthLabel} · {copy.month}</span>
            <div className="fs-history__currency-values" aria-label={copy.month}>
              {monthly.values.length === 0
                ? <strong>—</strong>
                : monthly.values.map(({ currency, formatted }) => <div className="fs-history__currency-line" key={currency}>
                  <span className="fs-history__currency-code">{currency}</span>
                  <strong title={formatted}>{formatted}</strong>
                </div>)}
            </div>
            <small>{monthly.count} {copy.activities}</small>
            <ReceiptText className="fs-history__month-icon" size={23}/>
          </section>
          <div className="fs-history__searchbar"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={copy.search} aria-label={copy.search}/>{query && <button onClick={() => setQuery('')} type="button" aria-label="Clear"><X size={16}/></button>}</div>
          <div className="fs-history__filters" role="group" aria-label={copy.all}>
            {filters.map(f => <button key={f.value} type="button" aria-pressed={filter === f.value} className={filter === f.value ? 'is-selected' : ''} onClick={() => setFilter(f.value)}>{f.label}</button>)}
          </div>
          <div className="fs-history__sort"><label htmlFor="history-sort"><ArrowUpDown size={16}/>{copy.sort}</label><select id="history-sort" value={order} onChange={e => setOrder(e.target.value as SortOrder)}><option value="NEWEST">{copy.newer}</option><option value="OLDEST">{copy.older}</option><option value="AMOUNT_DESC">{copy.high}</option><option value="AMOUNT_ASC">{copy.low}</option></select></div>
          {visible.length === 0 ? <div className="fs-history__no-results">{copy.noMatch}</div> : (
            <div className="fs-history__groups">{datedGroups.map(g => (
              <section key={g.key} className="fs-history__day"><h2>{g.label}</h2><div className="fs-history__entries">{g.records.map(({ bill, received, rowKey }) => {
                const status = statusFor(bill, received, v2Ready, historySecurePayments?.[bill.id]);
                const amount = formatBillTotal(bill, locale, bill.calculationVersion === undefined ? calculateBillTotals(bill).total : undefined) || '—';
                const isGroup = bill.mode === 'TIMELINE';
                const memberCount = new Set([...(bill.members || []), ...(bill.timelineMembers || [])].map(m=>m.id)).size;
                const statusLabel = status === 'PAID' ? copy.confirmed : status === 'RECEIVED' ? copy.readonly : status === 'UNKNOWN' ? copy.unknown : status === 'PENDING' ? copy.pending : copy.noTransfers;
                const unavailable = bill.calculationVersion !== undefined && !isRenderableFinancialBill(bill);
                const unavailableLabel = unavailable ? (bill.calculationVersion === 'fairshare-financial-v2.0.0' ? copy.unavailable : copy.unsupported) : '';
                return <article key={rowKey} className="fs-history__entry">
                  <button type="button" className="fs-history__entry-open" onClick={() => { void Promise.resolve(loadBillFromHistory(bill.id)).then(() => {
                    if (useBillStore.getState().currentBill?.id === bill.id) onOpenBill();
                  }); }}>
                    <span className={`fs-history__entry-icon ${received?'is-received':isGroup?'is-group':''}`}>{received ? <LockKeyhole size={19}/> : isGroup ? <Users size={19}/> : <ReceiptText size={19}/>}</span>
                    <span className="fs-history__entry-info"><strong>{bill.title?.trim() || t('unnamedBill', locale)}</strong><small>{received ? `${copy.shared} ${bill.sharedBy || '—'} · ${copy.readonly}` : `${isGroup ? copy.group : copy.single} · ${memberCount} ${t('membersNav', locale)}${localDrafts.some(draft => draft.id === bill.id) ? ` · ${draftCopy.attached}` : ''}${unavailable ? ` · ${unavailableLabel}` : ''}`}</small></span>
                    <span className="fs-history__entry-value"><strong>{amount}</strong><small className={`fs-history__status fs-history__status--${status.toLowerCase()}`}>{status === 'PAID' && <CheckCircle2 size={12}/>} {status === 'PENDING' && <Clock3 size={12}/>} {statusLabel}</small></span>
                    <ChevronRight size={18} className="fs-history__chevron"/>
                  </button>
                  {!unavailable && bill.calculationVersion === undefined && <button type="button" className="fs-history__delete" title={copy.remove} aria-label={`${copy.remove}: ${bill.title || t('unnamedBill', locale)}`} onClick={() => { setRemoveError(false); setBillToDelete({ bill, received, rowKey }); }}><Trash2 size={16}/></button>}
                </article>;
              })}</div></section>
            ))}</div>
          )}
        </>
      )}
      {billToDelete && (
        <div className="fs-history-confirm-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !isDeleting) setBillToDelete(null); }}>
          <div className="fs-history-confirm" role="dialog" aria-modal="true" aria-labelledby="fs-history-confirm-title">
            <div className="fs-history-confirm-icon"><Trash2 size={22} /></div>
            <h2 id="fs-history-confirm-title">{confirmation.title}</h2>
            <p className="fs-history-confirm-bill">{billToDelete.bill.title || t('unnamedBill', locale)}</p>
            <p>{billToDelete.received ? confirmation.received : confirmation.warning}</p>
            {removeError && <p role="alert" className="text-sm text-rose-500">{billToDelete.received ? removeErrorText : ownedDeleteErrorText}</p>}
            <div className="fs-history-confirm-actions">
              <button type="button" className="fs-history-confirm-cancel" disabled={isDeleting} onClick={() => setBillToDelete(null)}>{confirmation.cancel}</button>
              <button type="button" className="fs-history-confirm-delete" disabled={isDeleting} onClick={() => void confirmDeletion()}>{isDeleting ? <Loader2 className="fs-history__spin" size={17} /> : <Trash2 size={17} />}{isDeleting ? confirmation.wait : confirmation.delete}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
