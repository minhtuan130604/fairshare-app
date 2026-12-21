import { useMemo } from 'react';
import { PipEmptyArtwork } from '../components/mascot/PipEmptyArtwork';
import { ArrowRight, ChartNoAxesColumn, Clock3, FileText, Plus, ReceiptText, ScanLine, Users, Wallet, Sparkles, TrendingUp, TrendingDown, CircleCheck, AlertCircle } from 'lucide-react';
import type { ActivePage } from '../components/layout/Header';
import { useBillStore } from '../store/useBillStore';
import { useAuthStore } from '../store/useAuthStore';
import { useProfileStore } from '../store/useProfileStore';
import { useLocale } from '../hooks/useLocale';
import { calculateBillTotals, calculateMemberBreakdowns } from '../utils/calculations';
import { formatBillTotal, isRenderableFinancialBill } from '../utils/financialRead';
import type { BillSession, MemberGroup, CurrencyCode } from '../types/bill';
import { formatCurrency, formatShortDate } from '../utils/formatters';
import { SINGLE_BILL_COPY } from '../components/singleBill/singleBillCopy';
import './HomePage.css';

const COPY = {
  vi: {
    greeting: 'Chào', welcome: 'Chào mừng đến FairShare!', intro: 'Cùng nhau chia sẻ, mọi khoản đều rõ ràng',
    start: 'Mỗi cuộc vui bắt đầu từ một lần chia tiền công bằng', current: 'HÓA ĐƠN ĐANG MỞ',
    recentBill: 'HÓA ĐƠN GẦN NHẤT', open: 'Mở hóa đơn', startBill: 'Bắt đầu chia hóa đơn',
    scan: 'Quét hóa đơn', scanHint: 'Đọc các món bằng AI', add: 'Tạo hóa đơn', addHint: 'Tự nhập khoản chi',
    actions: 'THAO TÁC NHANH', groups: 'NHÓM CỦA BẠN', recent: 'HOẠT ĐỘNG GẦN ĐÂY',
    seeAll: 'Xem tất cả', members: 'thành viên', noGroups: 'Bạn chưa có nhóm nào',
    groupHint: 'Tạo nhóm cho chuyến đi, bạn bè hoặc gia đình', explore: 'Khám phá nhóm',
    emptyTitle: 'Chưa có hóa đơn nào — khởi đầu thật tốt', emptyHint: 'Quét hóa đơn hoặc tạo khoản chi để bắt đầu',
    getStarted: 'BẮT ĐẦU', firstScan: 'Quét hóa đơn đầu tiên', firstAdd: 'Tạo hóa đơn thủ công',
    recentHint: 'Hóa đơn của bạn sẽ xuất hiện ở đây', groupsHint: 'Danh sách nhóm đã lưu',
    currentHint: 'Tiếp tục nơi bạn đang làm dở', recentHintDetail: 'Được lưu trong lịch sử',
    counts: 'TỔNG QUAN', savedBills: 'Hóa đơn đã lưu', savedGroups: 'Nhóm đã lưu', report: 'Xem báo cáo',
    brand: "CÙNG NHAU, MỌI KHOẢN RÕ RÀNG",
    slogan: "Chia tiền thông minh. Tận hưởng từng khoảnh khắc",
    sloganHint: "Cùng chia sẻ trải nghiệm, để FairShare lo phần con số",
    toReceive: "Được nhận",
    toPay: "Cần trả",
    balanced: "Đã cân bằng",
    noBalance: "Chưa có số dư xác thực",
    balanceEstimate: "Ước tính từ hóa đơn có cùng thành viên · chưa trừ chuyển khoản",
    attention: "CẦN BẠN CHÚ Ý",
    unassigned: "món chưa phân chia",
    unassignedHint: "Gán thành viên để tính chính xác khoản chia",
    reviewBill: "Kiểm tra hóa đơn",
    basedOnBills: "Theo hóa đơn đã lưu",
    balanceDisclosure: "Số dư nhóm chỉ hiển thị khi đối chiếu được thành viên; chưa tính thanh toán đã xác nhận."
  },
  en: {
    greeting: 'Hello', welcome: 'Welcome to FairShare!', intro: 'Share together, keep every amount clear',
    start: 'Great moments start with a fair split', current: 'CURRENT BILL',
    recentBill: 'LATEST BILL', open: 'Open bill', startBill: 'Start splitting',
    scan: 'Scan receipt', scanHint: 'Read items with AI', add: 'New bill', addHint: 'Add expenses manually',
    actions: 'QUICK ACTIONS', groups: 'YOUR GROUPS', recent: 'RECENT ACTIVITY',
    seeAll: 'View all', members: 'members', noGroups: 'No groups yet',
    groupHint: 'Create a group for trips, friends or family', explore: 'Explore groups',
    emptyTitle: 'No bills yet — that’s a good start', emptyHint: 'Scan a receipt or add an expense to make your first split',
    getStarted: 'GET STARTED', firstScan: 'Scan your first receipt', firstAdd: 'Add an expense manually',
    recentHint: 'Your saved bills will appear here', groupsHint: 'Your saved groups',
    currentHint: 'Pick up where you left off', recentHintDetail: 'Saved in your history',
    counts: 'OVERVIEW', savedBills: 'Saved bills', savedGroups: 'Saved groups', report: 'View reports',
    brand: "BETTER TOGETHER. SPLIT SMARTER.",
    slogan: "Less calculating. More living",
    sloganHint: "Enjoy the moments. We'll help keep the split clear",
    toReceive: "To receive",
    toPay: "You owe",
    balanced: "All balanced",
    noBalance: "No verified balance yet",
    balanceEstimate: "Estimated from bills with matching members · transfers not deducted",
    attention: "NEEDS YOUR ATTENTION",
    unassigned: "unassigned items",
    unassignedHint: "Assign members to keep the split accurate",
    reviewBill: "Review bill",
    basedOnBills: "From saved bills",
    balanceDisclosure: "Group balances appear only when members can be matched; confirmed transfers are not deducted."
  },
  ru: {
    greeting: 'Привет', welcome: 'Добро пожаловать в FairShare!', intro: 'Делите расходы вместе и держите всё под контролем',
    start: 'Лучшие моменты начинаются со справедливого разделения счёта', current: 'ТЕКУЩИЙ СЧЁТ',
    recentBill: 'ПОСЛЕДНИЙ СЧЁТ', open: 'Открыть счёт', startBill: 'Разделить счёт',
    scan: 'Сканировать чек', scanHint: 'Распознать покупки с ИИ', add: 'Новый счёт', addHint: 'Добавить расходы вручную',
    actions: 'БЫСТРЫЕ ДЕЙСТВИЯ', groups: 'ВАШИ ГРУППЫ', recent: 'НЕДАВНЯЯ АКТИВНОСТЬ',
    seeAll: 'Все', members: 'участников', noGroups: 'Пока нет групп',
    groupHint: 'Создайте группу для поездок, семьи или друзей', explore: 'Перейти к группам',
    emptyTitle: 'Счетов пока нет — самое время начать', emptyHint: 'Отсканируйте чек или добавьте расходы вручную',
    getStarted: 'НАЧНИТЕ ЗДЕСЬ', firstScan: 'Сканировать первый чек', firstAdd: 'Добавить расходы вручную',
    recentHint: 'Сохранённые счета появятся здесь', groupsHint: 'Ваши сохранённые группы',
    currentHint: 'Продолжайте с того места, где остановились', recentHintDetail: 'Сохранён в истории',
    counts: 'ОБЗОР', savedBills: 'Сохранённые счета', savedGroups: 'Группы', report: 'Смотреть отчёты',
    brand: "ВМЕСТЕ ЛУЧШЕ. ДЕЛИТЬ ПРОЩЕ.",
    slogan: "Меньше подсчётов. Больше моментов",
    sloganHint: "Наслаждайтесь общением — FairShare поможет разобраться с расходами",
    toReceive: "Вам должны",
    toPay: "Вы должны",
    balanced: "Всё поровну",
    noBalance: "Нет подтверждённого баланса",
    balanceEstimate: "Оценка по счетам с совпадающими участниками · без учёта переводов",
    attention: "ТРЕБУЕТ ВНИМАНИЯ",
    unassigned: "позиций без участников",
    unassignedHint: "Назначьте участников, чтобы рассчитать доли корректно",
    reviewBill: "Проверить счёт",
    basedOnBills: "По сохранённым счетам",
    balanceDisclosure: "Баланс показывается только при точном совпадении участников; переводы не вычитаются."
  },
  zh: {
    greeting: '你好', welcome: '欢迎使用 FairShare！', intro: '一起分摊，每笔账都清清楚楚',
    start: '美好时光，从公平分摊开始', current: '当前账单',
    recentBill: '最近账单', open: '打开账单', startBill: '开始分账',
    scan: '扫描收据', scanHint: '使用 AI 识别项目', add: '新建账单', addHint: '手动添加支出',
    actions: '快捷操作', groups: '我的群组', recent: '最近活动',
    seeAll: '查看全部', members: '名成员', noGroups: '还没有群组',
    groupHint: '为朋友、旅行或家庭创建群组', explore: '查看群组',
    emptyTitle: '还没有账单——从这里开始', emptyHint: '扫描收据或手动添加支出，完成第一次分账',
    getStarted: '开始使用', firstScan: '扫描第一张收据', firstAdd: '手动添加支出',
    recentHint: '保存的账单会显示在这里', groupsHint: '保存的群组',
    currentHint: '继续之前的操作', recentHintDetail: '已保存到历史',
    counts: '概览', savedBills: '已保存账单', savedGroups: '已保存群组', report: '查看报表',
    brand: "一起分享，分账更聪明",
    slogan: "少一点计算，多一点精彩",
    sloganHint: "享受相聚时光，分摊交给 FairShare",
    toReceive: "待收款",
    toPay: "待付款",
    balanced: "已平衡",
    noBalance: "暂无可核实余额",
    balanceEstimate: "基于成员匹配的账单估算 · 未扣除已转账金额",
    attention: "需要注意",
    unassigned: "项尚未分配",
    unassignedHint: "分配参与成员以准确计算费用",
    reviewBill: "查看账单",
    basedOnBills: "来自已保存账单",
    balanceDisclosure: "仅当成员能准确匹配时显示余额，未扣除已确认转账。"
  },
} as const;


/** Saved MemberGroup has no bill ID. Only show a labelled estimate for an
 * unambiguous exact roster match, never imply the amount is settled or verified. */
const rosterKey = (names: string[]) => names.map(name => name.trim().toLocaleLowerCase())
  .filter(Boolean).sort().join('\u001f');

type GroupBalance = { currency: CurrencyCode; amount: number };

function estimateGroupBalance(
  group: MemberGroup,
  allGroups: MemberGroup[],
  bills: BillSession[],
  billTotals: Map<string, ReturnType<typeof calculateBillTotals>>,
  userId: string | undefined,
  userEmail: string | undefined,
  displayName: string,
): GroupBalance[] | null {
  if (!group.members || group.members.length < 2) return null;
  const key = rosterKey(group.members.map(member => member.name));
  if (!key || allGroups.filter(other => rosterKey(other.members.map(member => member.name)) === key).length !== 1) return null;
  const ownEmail = (userEmail || '').trim().toLowerCase();
  const ownName = displayName.trim().toLowerCase();
  const result = new Map<CurrencyCode, number>();
  let count = 0;

  for (const entry of bills) {
    if (entry.calculationVersion !== undefined) continue;
    if (!entry || !Array.isArray(entry.members) || entry.members.length !== group.members.length) continue;
    if (rosterKey(entry.members.map(member => member.name)) !== key) continue;
    if (!['VND', 'RUB'].includes(entry.currency)) continue;
    if ((billTotals.get(entry.id)?.itemCount ?? 0) === 0) continue;
    const matches = entry.members.filter(member =>
      (Boolean(userId) && member.id === userId) ||
      (Boolean(ownEmail) && member.email?.trim().toLowerCase() === ownEmail) ||
      (Boolean(ownName) && member.name.trim().toLowerCase() === ownName)
    );
    if (matches.length !== 1) continue;
    const breakdown = calculateMemberBreakdowns(entry).find(item => item.memberId === matches[0].id);
    if (!breakdown || !Number.isFinite(breakdown.netBalance)) continue;
    result.set(entry.currency, (result.get(entry.currency) || 0) + breakdown.netBalance);
    count += 1;
  }
  return count ? [...result].map(([currency, amount]) => ({ currency, amount })) : null;
}

export function HomePage({ onNavigate, onScan, onNewBill }: {
  onNavigate: (page: ActivePage) => void;
  onScan: () => void;
  onNewBill: () => void;
}) {
  const bill = useBillStore(state => state.currentBill);
  const history = useBillStore(state => state.recordedHistory ?? state.history);
  const groups = useBillStore(state => state.savedGroups);
  const user = useAuthStore(state => state.user);
  const profile = useProfileStore(state => state.profile);
  const { locale } = useLocale();
  const copy = COPY[locale];
  const name = (profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '').trim();
  const shortName = name.split(/\s+/)[0];
  const hasCurrentContent = useMemo(
    () => Boolean(bill && isRenderableFinancialBill(bill) && (bill.calculationVersion !== undefined || calculateBillTotals(bill).itemCount > 0 || bill.title?.trim())),
    [bill],
  );
  const recentBills = useMemo(() => [...history].filter(entry => Boolean(entry?.id) && isRenderableFinancialBill(entry)).sort((a, b) => {
    const aTime = Date.parse(a.date || '') || 0;
    const bTime = Date.parse(b.date || '') || 0;
    return bTime - aTime;
  }), [history]);
  const billTotals = useMemo(() => {
    const totals = new Map(recentBills.filter(entry => entry.calculationVersion === undefined).map(entry => [entry.id, calculateBillTotals(entry)]));
    if (bill && bill.calculationVersion === undefined) totals.set(bill.id, calculateBillTotals(bill));
    return totals;
  }, [bill, recentBills]);
  const latest = hasCurrentContent ? bill : recentBills[0];
  const empty = !hasCurrentContent && recentBills.length === 0;
  const groupBalanceMap = useMemo(() => new Map(groups.map(group => [
    group.id,
    estimateGroupBalance(group, groups, recentBills, billTotals, user?.id, user?.email, name),
  ])), [groups, recentBills, billTotals, user?.id, user?.email, name]);
  // A visible, actionable attention item backed by current bill data, not fabricated notifications.
  const unassignedCount = bill
    ? bill.mode === 'TIMELINE'
      ? (bill.expenses || []).reduce((sum, expense) => sum + expense.items.filter(item => !item.assignedMemberIds?.length && !expense.participantIds?.length).length, 0)
      : bill.items.filter(item => !item.assignedMemberIds?.length).length
    : 0;

  const total = latest && latest.calculationVersion === undefined ? billTotals.get(latest.id)?.total ?? 0 : 0;
  const openLatest = () => {
    if (hasCurrentContent) {
      onNavigate('workspace');
      return;
    }
    if (latest) {
      void Promise.resolve(useBillStore.getState().loadBillFromHistory(latest.id)).then(() => {
        if (useBillStore.getState().currentBill?.id === latest.id) onNavigate('workspace');
      });
    }
  };
  const openHistoryBill = (id: string) => {
    void Promise.resolve(useBillStore.getState().loadBillFromHistory(id)).then(() => {
      if (useBillStore.getState().currentBill?.id === id) onNavigate('workspace');
    });
  };

  return (
    <main className="neo-home-v2">
      <header className="neo-home-v2-heading">
        <p className="neo-home-v2-eyebrow"><Sparkles size={13} aria-hidden="true" />FAIRSHARE / SPLIT SMARTER</p>
        <h1>{empty ? copy.welcome : `${copy.greeting}${shortName ? `, ${shortName}` : ''}!`}</h1>
        <p className="neo-home-v23-slogan">{copy.slogan}</p>
        <p className="neo-home-v23-slogan-hint">{empty ? copy.start : copy.sloganHint}</p>
      </header>

      {empty ? (
        <section className="neo-home-v2-empty neo-home-v2-panel">
          <div className="neo-home-v2-empty-icon" aria-hidden="true"><PipEmptyArtwork scene="home" fallback={<ReceiptText size={52} strokeWidth={1.5} />} /></div>
          <strong>{copy.emptyTitle}</strong>
          <p>{copy.emptyHint}</p>
        </section>
      ) : (
        <section className="neo-home-v2-hero fs-p252-home-hero" aria-label={hasCurrentContent ? copy.current : copy.recentBill}>
          <span className="fs-p252-home-pip" aria-hidden="true"><PipEmptyArtwork scene="home" fallback={<ReceiptText size={42} strokeWidth={1.5} />} /></span>
          <div className="neo-home-v2-hero-copy">
            <span className="neo-home-v2-hero-label">{hasCurrentContent ? copy.current : copy.recentBill} · {latest?.currency}</span>
            <strong>{latest ? formatCurrency(total, latest.currency, locale) : ''}</strong>
            <p>{latest?.title?.trim() || SINGLE_BILL_COPY[locale].untitled}</p>
            <small>{hasCurrentContent ? copy.currentHint : copy.recentHintDetail}</small>
          </div>
          <button type="button" className="neo-home-v2-hero-action" onClick={openLatest}>
            <Wallet size={18} aria-hidden="true" />{copy.open}<ArrowRight size={16} aria-hidden="true" />
          </button>
        </section>
      )}

      <div className="neo-home-v2-dashboard">
        <section className="neo-home-v2-actions-section" aria-labelledby="neo-home-actions-title">
          <h2 className="neo-home-v2-label" id="neo-home-actions-title">{empty ? copy.getStarted : copy.actions}</h2>
          <div className="neo-home-v2-actions">
            <button type="button" className="neo-home-v2-action neo-home-v2-action--primary" onClick={onScan}>
              <ScanLine size={23} aria-hidden="true" />
              <span><strong>{empty ? copy.firstScan : copy.scan}</strong><small>{copy.scanHint}</small></span>
            </button>
            <button type="button" className="neo-home-v2-action" onClick={onNewBill}>
              <Plus size={23} aria-hidden="true" />
              <span><strong>{empty ? copy.firstAdd : copy.add}</strong><small>{copy.addHint}</small></span>
            </button>
          </div>
        </section>

        <section className="neo-home-v2-groups-section" aria-labelledby="neo-home-groups-title">
          <div className="neo-home-v2-section-heading"><h2 className="neo-home-v2-label" id="neo-home-groups-title">{copy.groups}</h2><button type="button" onClick={() => onNavigate('groups')}>{copy.seeAll}</button></div>
          {groups.length ? <div className="neo-home-v2-groups">
            {groups.slice(0, 2).map(group => {
              const balances = groupBalanceMap.get(group.id);
              return (
                <button type="button" className="neo-home-v2-group neo-home-v2-panel neo-home-v23-group" key={group.id} onClick={() => onNavigate('groups')}>
                  <span className="neo-home-v23-group-top">
                    <span className="neo-home-v2-group-avatar">{group.name.trim().slice(0, 2).toUpperCase()}</span>
                    <span className="neo-home-v2-group-info"><strong>{group.name}</strong><small>{group.members.length} {copy.members}</small></span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </span>
                  <span className="neo-home-v23-group-balances">
                    {balances ? balances.map(balance => {
                      const positive = balance.amount > 0.01;
                      const negative = balance.amount < -0.01;
                      return <span key={balance.currency} className={`neo-home-v23-balance ${positive ? 'is-positive' : negative ? 'is-negative' : 'is-zero'}`}>
                        {positive ? <TrendingUp size={15} aria-hidden="true" /> : negative ? <TrendingDown size={15} aria-hidden="true" /> : <CircleCheck size={15} aria-hidden="true" />}
                        <span><small>{positive ? copy.toReceive : negative ? copy.toPay : copy.balanced}</small>
                          <strong>{formatCurrency(Math.abs(balance.amount), balance.currency, locale)}</strong></span>
                      </span>;
                    }) : <span className="neo-home-v23-unverified"><CircleCheck size={14} aria-hidden="true" />{copy.noBalance}</span>}
                  </span>
                </button>
              );
            })}
          </div> : <button type="button" className="neo-home-v2-no-groups neo-home-v2-panel" onClick={() => onNavigate('groups')}>
            <span className="neo-home-v2-group-avatar"><Users size={23} aria-hidden="true" /></span>
            <span className="neo-home-v2-group-info"><strong>{copy.noGroups}</strong><small>{copy.groupHint}</small><em>{copy.explore}</em></span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>}
          {groups.length > 0 && <p className="neo-home-v23-balance-note">{copy.balanceDisclosure}</p>}
        </section>

        {unassignedCount > 0 && <section className="neo-home-v23-attention" aria-labelledby="neo-home-v23-attention-title">
          <h2 id="neo-home-v23-attention-title" className="neo-home-v2-label">{copy.attention}</h2>
          <button type="button" className="neo-home-v23-attention-card" onClick={() => onNavigate('workspace')}>
            <span className="neo-home-v23-attention-icon"><AlertCircle size={21} aria-hidden="true" /></span>
            <span><strong>{unassignedCount} {copy.unassigned}</strong><small>{copy.unassignedHint}</small><em>{copy.reviewBill} <ArrowRight size={14} aria-hidden="true" /></em></span>
          </button>
        </section>}

        <section className="neo-home-v2-overview-section" aria-labelledby="neo-home-overview-title">
          <div className="neo-home-v2-section-heading"><h2 className="neo-home-v2-label" id="neo-home-overview-title">{copy.counts}</h2><button type="button" onClick={() => onNavigate('analytics')}>{copy.report}</button></div>
          <div className="neo-home-v2-overview">
            <div className="neo-home-v2-overview-stat neo-home-v2-panel"><FileText size={20} aria-hidden="true"/><strong>{recentBills.length}</strong><small>{copy.savedBills}</small></div>
            <div className="neo-home-v2-overview-stat neo-home-v2-panel"><Users size={20} aria-hidden="true"/><strong>{groups.length}</strong><small>{copy.savedGroups}</small></div>
          </div>
        </section>

        <section className="neo-home-v2-recent-section" aria-labelledby="neo-home-recent-title">
          <div className="neo-home-v2-section-heading"><h2 className="neo-home-v2-label" id="neo-home-recent-title">{copy.recent}</h2><button type="button" onClick={() => onNavigate('history')}>{copy.seeAll}</button></div>
          {recentBills.length ? <div className="neo-home-v2-recent-list neo-home-v2-panel">
            {recentBills.slice(0, 3).map(entry => (
              <button className="neo-home-v2-recent-row" type="button" key={entry.id} onClick={() => openHistoryBill(entry.id)}>
                <span className="neo-home-v2-recent-icon"><ReceiptText size={19} aria-hidden="true"/></span>
                <span className="neo-home-v2-recent-copy"><strong>{entry.title || SINGLE_BILL_COPY[locale].untitled}</strong><small>{formatShortDate(entry.date, locale)}</small></span>
                <span className="neo-home-v2-recent-amount">{formatBillTotal(entry, locale, entry.calculationVersion === undefined ? billTotals.get(entry.id)?.total : undefined) || '—'}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            ))}
          </div> : <div className="neo-home-v2-no-activity neo-home-v2-panel"><Clock3 size={20} aria-hidden="true"/><span>{copy.recentHint}</span></div>}
        </section>

        <button type="button" className="neo-home-v2-reports-shortcut" onClick={() => onNavigate('analytics')}>
          <ChartNoAxesColumn size={19} aria-hidden="true" />{copy.report}<ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
    </main>
  );
}
