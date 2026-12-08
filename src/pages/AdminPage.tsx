
import { useEffect, useMemo, useRef, useState } from 'react';
import { AdminAccountDetails, roleForRow } from '../components/admin/AdminAccountDetails';
import { createAdminExpansionService, type Role } from '../lib/adminExpansionService';
import { AdminBroadcastComposer } from '../components/admin/AdminBroadcastComposer';
import { AdminSupportQueue } from '../components/admin/AdminSupportQueue';
import { AdminActivityPanel } from '../components/admin/AdminActivityPanel';
import { FairShareBrandMark } from '../components/ui/FairShareBrandMark';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { useAdminOperation } from '../hooks/useAdminOperation';
import { useAdminAudit } from '../hooks/useAdminAudit';
import { readAdminOverview } from '../lib/adminOverviewService';
import type { AdminStats, AdminUserRow, SupportMessage } from '../lib/adminModels';
import {
  Users,
  LayoutDashboard,
  BarChart3,
  MessageSquare,
  RefreshCw,
  LogOut,
  Trash2,
  Search,
  Megaphone,
  BadgeCheck,
  Server,
  ShieldAlert,
  MoreHorizontal,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useLocale, t } from '../hooks/useLocale';

import './AdminPage.css';

type AdminTab = 'overview' | 'users' | 'analytics' | 'inbox' | 'audit' | 'health';
type AuditActionFilter = 'all' | 'broadcast_sent' | 'support_replied' | 'user_deleted' | 'admin_granted' | 'admin_revoked' | 'support_triaged';

export function AdminPage() {
  const { user, signOut } = useAuthStore();
  const { isAdmin, loading } = useAdminAuth();
  const { locale } = useLocale();
  if (loading) return <p className="p-6 text-center">{t('loading', locale)}</p>;
  if (!isAdmin || !user) return <div className="p-6 text-center"><p role="alert">{t('saveError', locale)}</p><button type="button" className="btn btn-secondary mt-4" onClick={() => void signOut()}>{({ vi: 'Đăng xuất', en: 'Sign out', ru: 'Выйти', zh: '退出登录' })[locale]}</button></div>;
  return <AuthorizedAdminPage key={user.id} />;
}

function AuthorizedAdminPage() {
  const { user, signOut } = useAuthStore();
  const { locale } = useLocale();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [metricsRefresh, setMetricsRefresh] = useState(0);

  // Dữ liệu tổng quan
  const [stats, setStats] = useState<AdminStats>({
    totalUsers: 0,
    totalBills: 0,
    totalShares: 0,
    totalAmountVnd: 0,
    totalAmountRub: 0,
    pendingMessages: 0,
  });
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [lastAdminDataRefresh, setLastAdminDataRefresh] = useState<number | null>(null);
  const [adminDataLatencyMs, setAdminDataLatencyMs] = useState<number | null>(null);
  const [adminReadStatus, setAdminReadStatus] = useState<'not_checked' | 'checking' | 'success' | 'partial_failure' | 'failed'>('not_checked');

  // Tab 1: Quản lý Users
  const [moreOpen, setMoreOpen] = useState(false);
  const moreToggle = useRef<HTMLButtonElement>(null);
  const accountDetails = useRef<HTMLDivElement>(null);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [roleRefreshRequired, setRoleRefreshRequired] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userRole, setUserRole] = useState('all');
  const [userActivity, setUserActivity] = useState('all');
  const [userSort, setUserSort] = useState('newest');
  const [userPage, setUserPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const labels = ({
    vi: { search: 'Tìm theo email hoặc tên...', role: 'Vai trò', activity: 'Đăng nhập', sort: 'Sắp xếp', all: 'Tất cả', admin: 'Admin / được bảo vệ', member: 'Người dùng', recent: '7 ngày qua', never: 'Chưa đăng nhập', newest: 'Mới nhất', oldest: 'Cũ nhất', name: 'Tên A–Z', bills: 'Nhiều hóa đơn nhất', previous: 'Trước', next: 'Sau', size: 'Số dòng', empty: 'Không có tài khoản phù hợp', clear: 'Xóa bộ lọc', scope: 'Danh sách tài khoản đã tải' },
    en: { search: 'Search email or name...', role: 'Role', activity: 'Sign-in', sort: 'Sort', all: 'All', admin: 'Admin / protected', member: 'User', recent: 'Last 7 days', never: 'Never signed in', newest: 'Newest', oldest: 'Oldest', name: 'Name A–Z', bills: 'Most bills', previous: 'Previous', next: 'Next', size: 'Rows', empty: 'No matching accounts', clear: 'Clear filters', scope: 'Loaded account list' },
    ru: { search: 'Поиск по почте или имени...', role: 'Роль', activity: 'Вход', sort: 'Сортировка', all: 'Все', admin: 'Админ / защищён', member: 'Пользователь', recent: 'За 7 дней', never: 'Без входа', newest: 'Сначала новые', oldest: 'Сначала старые', name: 'По имени', bills: 'По числу счетов', previous: 'Назад', next: 'Далее', size: 'Строк', empty: 'Нет подходящих аккаунтов', clear: 'Сбросить фильтры', scope: 'Загруженные аккаунты' },
    zh: { search: '搜索邮箱或姓名...', role: '角色', activity: '登录', sort: '排序', all: '全部', admin: '管理员 / 受保护', member: '用户', recent: '最近7天', never: '从未登录', newest: '最新', oldest: '最早', name: '姓名排序', bills: '账单最多', previous: '上一页', next: '下一页', size: '行数', empty: '没有匹配的账号', clear: '清除筛选', scope: '已加载账号列表' },
  })[locale];
  const { actionError, setActionError, busy, begin, finish } = useAdminOperation(user?.id);
  const { events: auditEvents, error: auditError, loading: auditLoading, lastSuccessfulRefresh, latencyMs, refresh: refreshAudit } = useAdminAudit(true, user?.id);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditAction, setAuditAction] = useState<AuditActionFilter>('all');

  const auditLabels = ({
    vi: { title: 'Nhật ký quản trị', search: 'Tìm actor hoặc target ID', action: 'Loại sự kiện', all: 'Tất cả', refresh: 'Làm mới', scope: 'Tìm kiếm và bộ lọc chỉ áp dụng cho các sự kiện gần đây đã tải', empty: 'Không có sự kiện phù hợp', loading: 'Đang tải nhật ký...', migration: 'RPC audit chưa có trên môi trường này.', permission: 'Bạn không có quyền đọc nhật ký audit.', network: 'Không thể kết nối tới audit RPC.', unknown: 'Không thể tải nhật ký audit.', actor: 'Actor', target: 'Target', recipients: 'Người nhận', unknownAction: 'Sự kiện không xác định' },
    en: { title: 'Admin audit logs', search: 'Search actor or target ID', action: 'Event type', all: 'All', refresh: 'Refresh', scope: 'Search and filters apply only to the loaded recent events', empty: 'No matching events', loading: 'Loading audit logs...', migration: 'The audit RPC is not available in this environment.', permission: 'You do not have permission to read audit logs.', network: 'The audit RPC could not be reached.', unknown: 'Audit logs could not be loaded.', actor: 'Actor', target: 'Target', recipients: 'Recipients', unknownAction: 'Unknown event' },
    ru: { title: 'Журнал администратора', search: 'Поиск по actor или target ID', action: 'Тип события', all: 'Все', refresh: 'Обновить', scope: 'Поиск и фильтры применяются только к загруженным последним событиям', empty: 'Подходящих событий нет', loading: 'Загрузка журнала...', migration: 'Audit RPC недоступен в этой среде.', permission: 'Нет доступа к журналу audit.', network: 'Не удалось подключиться к audit RPC.', unknown: 'Не удалось загрузить журнал audit.', actor: 'Actor', target: 'Target', recipients: 'Получатели', unknownAction: 'Неизвестное событие' },
    zh: { title: '管理员审计日志', search: '搜索 actor 或 target ID', action: '事件类型', all: '全部', refresh: '刷新', scope: '搜索和筛选仅适用于已加载的近期事件', empty: '没有匹配事件', loading: '正在加载审计日志...', migration: '当前环境尚未提供 audit RPC。', permission: '没有读取审计日志的权限。', network: '无法连接 audit RPC。', unknown: '无法加载审计日志。', actor: 'Actor', target: 'Target', recipients: '接收人数', unknownAction: '未知事件' },
  })[locale];
  const healthLabels = ({
    vi: { authorization: 'Quyền admin', authorized: 'Đã xác thực', adminRequest: 'Yêu cầu dữ liệu admin', auditRpc: 'Audit RPC', statusNotChecked: 'Chưa kiểm tra', statusChecking: 'Đang kiểm tra', statusSuccess: 'Thành công', statusPartial: 'Lỗi một phần', statusFailed: 'Thất bại', available: 'Có sẵn', unavailable: 'Không khả dụng', failed: 'Thất bại', latency: 'Thời lượng request ứng dụng', lastAdmin: 'Lần làm mới admin thành công', lastAudit: 'Lần làm mới audit thành công', auditNotChecked: 'Audit chưa được kiểm tra.' },
    en: { authorization: 'Admin authorization', authorized: 'Authorized', adminRequest: 'Admin data request', auditRpc: 'Audit RPC', statusNotChecked: 'Not checked', statusChecking: 'Checking', statusSuccess: 'Successful', statusPartial: 'Partial failure', statusFailed: 'Failed', available: 'Available', unavailable: 'Unavailable', failed: 'Failed', latency: 'Application request duration', lastAdmin: 'Last successful admin refresh', lastAudit: 'Last successful audit refresh', auditNotChecked: 'Audit has not been checked.' },
    ru: { authorization: 'Права администратора', authorized: 'Авторизован', adminRequest: 'Запрос данных администратора', auditRpc: 'Audit RPC', statusNotChecked: 'Не проверялось', statusChecking: 'Проверка', statusSuccess: 'Успешно', statusPartial: 'Частичная ошибка', statusFailed: 'Ошибка', available: 'Доступен', unavailable: 'Недоступен', failed: 'Ошибка', latency: 'Длительность запроса приложения', lastAdmin: 'Последнее успешное обновление данных администратора', lastAudit: 'Последнее успешное обновление audit', auditNotChecked: 'Audit ещё не проверялся.' },
    zh: { authorization: '管理员权限', authorized: '已授权', adminRequest: '管理员数据请求', auditRpc: 'Audit RPC', statusNotChecked: '尚未检查', statusChecking: '检查中', statusSuccess: '成功', statusPartial: '部分失败', statusFailed: '失败', available: '可用', unavailable: '不可用', failed: '失败', latency: '应用请求耗时', lastAdmin: '最近一次成功刷新管理员数据', lastAudit: '最近一次成功审计刷新', auditNotChecked: '尚未检查审计。' },
  })[locale];
  const auditActionLabel = (action: string) => ({
    vi: { broadcast_sent: 'Đã gửi broadcast', support_replied: 'Đã trả lời hỗ trợ', user_deleted: 'Đã xóa người dùng', admin_granted:'Đã cấp quyền Admin',admin_revoked:'Đã thu hồi quyền Admin',support_triaged:'Đã phân loại hỗ trợ' },
    en: { broadcast_sent: 'Broadcast sent', support_replied: 'Support replied', user_deleted: 'User deleted',admin_granted:'Admin granted',admin_revoked:'Admin revoked',support_triaged:'Support triaged' },
    ru: { broadcast_sent: 'Рассылка отправлена', support_replied: 'Ответ поддержки', user_deleted: 'Пользователь удалён',admin_granted:'Права выданы',admin_revoked:'Права отозваны',support_triaged:'Заявка классифицирована' },
    zh: { broadcast_sent: '已发送公告', support_replied: '已回复支持请求', user_deleted: '已删除用户',admin_granted:'已授予管理员权限',admin_revoked:'已撤销管理员权限',support_triaged:'已分类支持请求' },
  }[locale][action as Exclude<AuditActionFilter,'all'>] ?? auditLabels.unknownAction);
  const filteredAuditEvents = useMemo(() => {
    const query = auditSearch.trim().toLowerCase();
    return auditEvents.filter((event) => (auditAction === 'all' || event.action === auditAction) && (!query || `${event.actor_id ?? ''} ${event.target_id ?? ''}`.toLowerCase().includes(query))).sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  }, [auditEvents, auditAction, auditSearch]);

  const [isBroadcastOpen, setIsBroadcastOpen] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState('');

  const formatMoney = (value: number, currency: 'VND' | 'RUB') => new Intl.NumberFormat(locale === 'vi' ? 'vi-VN' : locale === 'ru' ? 'ru-RU' : locale === 'zh' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 0 }).format(value) + ` ${currency}`;
  const fetchAllAdminData = async () => {
    if (!supabase) return;
    const current = begin();
    if (!current) return;
    setLoading(true);
    setAdminReadStatus('checking');
    const started = performance.now();
    try {
      const overview = await readAdminOverview(supabase, current, stats.pendingMessages);
      if (!current() || !overview) return;
      setUsersList(overview.users);
      setRoleRefreshRequired(false);
      setMessages(overview.messages);
      setStats(overview.stats);
      setAdminDataLatencyMs(Math.round(performance.now() - started));
      setAdminReadStatus(overview.statsUnavailable ? 'partial_failure' : 'success');
      if (!overview.statsUnavailable) setLastAdminDataRefresh(Date.now());
    } catch {
      if (current()) {
        setUsersList([]);
        setMessages([]);
        setStats({ totalUsers: 0, totalBills: 0, totalShares: 0, totalAmountVnd: 0, totalAmountRub: 0, pendingMessages: 0 });
        setAdminReadStatus('failed');
        setActionError(t('saveError', locale));
      }
    } finally {
      if (current()) setLoading(false);
      finish(current);
    }
  };

  useEffect(() => {
    void fetchAllAdminData();
  }, []);

  const actorRow = usersList.find(row => row.id === user?.id);
  const canManageRoles = !roleRefreshRequired && actorRow != null && roleForRow(actorRow) === 'super_admin';
  const account = usersList.find(row => row.id === selectedAccount);
  const currentAccountId = account?.id;
  useEffect(() => {
    if (currentAccountId && activeTab === 'users' && window.matchMedia?.('(max-width: 899px)').matches) {
      accountDetails.current?.focus();
    }
  }, [currentAccountId, activeTab]);
  const changeAccountRole = async (target: AdminUserRow, expected: Role, next: Role) => {
    if (!supabase || !canManageRoles || target.id === user?.id || roleForRow(target) !== expected || expected === next) return;
    if (!usersList.some(row => row.id === target.id && roleForRow(row) === expected)) return;
    const valid = begin();
    if (!valid) return;
    const token = useAuthStore.getState().session?.access_token;
    const current = () => valid() && useAuthStore.getState().session?.access_token === token;
    setRoleRefreshRequired(true);
    let changed = false;
    try {
      await createAdminExpansionService(supabase, current).setRole(target.id, expected, next);
      if (!current()) return;
      setUsersList(previous => previous.map(row => row.id === target.id ? { ...row, role: next, is_admin: next === 'admin' } : row));
      changed = true;
      void refreshAudit();
    } catch {
      if (current()) setActionError(({vi:'Không xác nhận được thay đổi quyền. Làm mới danh sách trước khi thử lại.',en:'Role change not confirmed. Refresh accounts before retrying.',ru:'Изменение роли не подтверждено. Обновите список перед повтором.',zh:'角色变更未确认，请刷新账号列表后重试。'})[locale]);
    } finally { finish(valid); }
    if (changed && current()) await fetchAllAdminData();
  };

  const handleDeleteUser = async (targetUser: AdminUserRow) => {
    if (!supabase) return;
    if (roleForRow(targetUser) !== 'user' || targetUser.id === user?.id || roleRefreshRequired) {
      alert('Không thể xóa tài khoản Admin đang đăng nhập!');
      return;
    }

    const confirmed = window.confirm(
      `Bạn có chắc chắn muốn xóa vĩnh viễn người dùng "${targetUser.email}"?`
    );
    if (!confirmed) return;
    const current = begin();
    if (!current) return;

    try {
      const { error } = await supabase.rpc('admin_delete_user', {
        target_user_id: targetUser.id,
      });
      if (!current()) return;
      if (error) throw error;

      setUsersList((prev) => prev.filter((u) => u.id !== targetUser.id));
      setStats((prev) => ({ ...prev, totalUsers: Math.max(0, prev.totalUsers - 1) }));
    } catch {
      if (current()) setActionError(t('saveError', locale));
    } finally { finish(current); }
  };

  const handleLogout = async () => {
    localStorage.removeItem('fairshare-bill-storage');
    localStorage.removeItem('fairshare-profile-storage');
    await signOut();
  };

  const formatDateTime = (iso: string | number | null) => {
    if (!iso) return labels.never;
    const d = new Date(iso);
    return d.toLocaleString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const filteredUsers = useMemo(() => {
    const query = userSearch.trim().toLocaleLowerCase();
    const now = Date.now();
    const time = (value: string) => Date.parse(value) || 0;
    return usersList.filter((u) => {
      if (query && !u.email.toLocaleLowerCase().includes(query) && !u.display_name.toLocaleLowerCase().includes(query)) return false;
      if (userRole === 'admin' && !u.is_admin) return false;
      if (userRole === 'member' && u.is_admin) return false;
      if (userActivity === 'never' && u.last_sign_in_at !== null) return false;
      if (userActivity === 'recent') {
        const signedIn = u.last_sign_in_at ? Date.parse(u.last_sign_in_at) : NaN;
        if (!Number.isFinite(signedIn) || signedIn > now || now - signedIn > 7 * 86400000) return false;
      }
      return true;
    }).sort((a, b) => {
      const comparison = userSort === 'name' ? a.display_name.localeCompare(b.display_name, locale)
        : userSort === 'bills' ? b.bills_count - a.bills_count
        : userSort === 'oldest' ? time(a.created_at) - time(b.created_at)
        : time(b.created_at) - time(a.created_at);
      return comparison || a.id.localeCompare(b.id);
    });
  }, [usersList, userSearch, userRole, userActivity, userSort, locale]);
  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const visiblePage = Math.min(userPage, pageCount);
  const pageStart = (visiblePage - 1) * pageSize;
  const visibleUsers = filteredUsers.slice(pageStart, pageStart + pageSize);
  useEffect(() => { setUserPage((page) => Math.min(page, pageCount)); }, [pageCount]);

  const navCopy = ({ vi: ['Tổng quan','Người dùng','Phân tích','Hỗ trợ','Audit','Hệ thống'], en: ['Overview','Users','Analytics','Support','Audit','Health'], ru: ['Обзор','Аккаунты','Аналитика','Поддержка','Аудит','Система'], zh: ['概览','用户','分析','支持','审计','系统'] })[locale];
  const nav = [ {id:'overview',icon:LayoutDashboard}, {id:'users',icon:Users}, {id:'analytics',icon:BarChart3}, {id:'inbox',icon:MessageSquare}, {id:'audit',icon:ShieldAlert}, {id:'health',icon:Server} ] as const;
  const screenTitle = navCopy[nav.findIndex(item => item.id === activeTab)];
  const moreLabel = { vi: 'Thêm', en: 'More', ru: 'Ещё', zh: '更多' }[locale];
  const signOutLabel = { vi: 'Đăng xuất', en: 'Sign out', ru: 'Выйти', zh: '退出登录' }[locale];
  const detailsLabel = { vi: 'Chi tiết', en: 'Details', ru: 'Подробнее', zh: '详情' }[locale];
  const createdLabel = { vi: 'Ngày tạo', en: 'Created', ru: 'Создан', zh: '创建日期' }[locale];
  const timeLabel = { vi: 'Thời gian', en: 'Timestamp', ru: 'Время', zh: '时间' }[locale];
  const moreActive = activeTab === 'analytics' || activeTab === 'audit' || activeTab === 'health';

  const navButton = ({ id, icon: Icon }: typeof nav[number]) => (
    <button
      key={id}
      type="button"
      aria-current={activeTab === id ? 'page' : undefined}
      className="admin-center__nav-button"
      onClick={() => {
        setActiveTab(id);
        setMoreOpen(false);
        if (moreOpen) moreToggle.current?.focus();
      }}
    >
      <Icon size={20} aria-hidden="true" />
      <span>{navCopy[nav.findIndex(item => item.id === id)]}</span>
    </button>
  );

  const accountRole = (row: AdminUserRow) => (
    <span className={row.is_admin
      ? 'rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400'
      : 'rounded-md bg-surface-2 px-2 py-0.5 text-[10px] text-ink-3'}>
      {row.is_admin ? { super_admin: 'SUPER ADMIN', admin: 'ADMIN', user: '—' }[roleForRow(row) ?? 'user'] : labels.member}
    </span>
  );

  const accountIdentity = (row: AdminUserRow) => (
    <button
      type="button"
      className="admin-center__identity"
      onClick={() => setSelectedAccount(row.id)}
      aria-label={`${detailsLabel} ${row.email}`}
    >
      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-soft text-xs text-accent">
        {(row.display_name || row.email || '?').slice(0, 2).toUpperCase()}
      </span>
      <span className="min-w-0">
        <strong className="block text-ink-1">{row.display_name || row.email}</strong>
        <span className="block text-[11px] text-ink-3">{row.email}</span>
      </span>
    </button>
  );

  const deleteAccount = (row: AdminUserRow) => (
    roleForRow(row) === 'user' && row.id !== user?.id && !roleRefreshRequired && (
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleDeleteUser(row)}
        className="admin-center__delete"
        aria-label="Delete account"
        title={{ vi: 'Xóa tài khoản', en: 'Delete account', ru: 'Удалить аккаунт', zh: '删除账号' }[locale]}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
    )
  );
  const overviewCopy = {
    vi: { activity: 'Hoạt động gần đây', support: 'Hàng đợi hỗ trợ', audit: 'Mở nhật ký', inbox: 'Mở hỗ trợ' },
    en: { activity: 'Recent activity', support: 'Support workload', audit: 'Open audit logs', inbox: 'Open support inbox' },
    ru: { activity: 'Последние действия', support: 'Очередь поддержки', audit: 'Открыть журнал', inbox: 'Открыть поддержку' },
    zh: { activity: '近期活动', support: '支持队列', audit: '打开审计日志', inbox: '打开支持队列' },
  }[locale];
  const overviewValues = [stats.totalUsers,stats.totalBills,stats.totalShares,stats.pendingMessages];
  const overviewLabels = ({vi:['Tài khoản','Hóa đơn','Lượt chia sẻ','Chờ hỗ trợ'],en:['Accounts','Bills','Shares','Pending support'],ru:['Аккаунты','Счета','Общий доступ','Обращения'],zh:['账号','账单','分享','待处理支持']})[locale];
  return (
    <div className="admin-center min-h-screen bg-canvas text-ink">
      <aside className="admin-center__sidebar" aria-label="Admin Center">
        <div className="flex items-center gap-3">
          <FairShareBrandMark size={40} decorative />
          <div><strong>FairShare</strong><p className="text-xs text-ink-3">Admin Center</p></div>
        </div>
        <nav className="flex flex-col gap-1" aria-label="Admin Center">{nav.map(navButton)}</nav>
        <span className="mt-auto break-all text-xs text-ink-3">{user?.email}</span>
      </aside>

      <header className="admin-center__header">
        <div className="admin-center__topbar">
          <div className="admin-center__heading">
            <span className="admin-center__mobile-brand"><FairShareBrandMark size={32} decorative /></span>
            <div className="min-w-0">
              <p className="text-xs text-ink-3">Admin Center</p>
              <h1 className="admin-center__title">{screenTitle}</h1>
            </div>
          </div>
          <div className="admin-center__actions">
            <button type="button" onClick={() => setIsBroadcastOpen(true)} className="btn btn-primary admin-center__broadcast" aria-label={t('adminBroadcast', locale)} title={t('adminBroadcast', locale)}>
              <Megaphone size={18} aria-hidden="true" /><span>{t('adminBroadcast', locale)}</span>
            </button>
            <button type="button" aria-label={auditLabels.refresh} title={auditLabels.refresh} onClick={() => { void fetchAllAdminData(); setMetricsRefresh(n => n + 1); }} disabled={loading || busy} className="btn btn-secondary admin-center__icon-button">
              <RefreshCw size={17} aria-hidden="true" className={loading ? 'animate-spin' : undefined} />
            </button>
            <button type="button" onClick={() => void handleLogout()} className="btn btn-secondary admin-center__icon-button" aria-label={signOutLabel} title={signOutLabel}>
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <nav className="admin-center__mobile-nav" aria-label="Admin Center" onKeyDown={event => {
        if (event.key === 'Escape' && moreOpen) {
          setMoreOpen(false);
          moreToggle.current?.focus();
        }
      }}>
        {nav.filter(({ id }) => id === 'overview' || id === 'users' || id === 'inbox').map(navButton)}
        <button
          ref={moreToggle}
          type="button"
          className="admin-center__nav-button"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? 'admin-center-more' : undefined}
          data-active={moreActive}
          onClick={() => setMoreOpen(open => !open)}
        >
          <MoreHorizontal size={20} aria-hidden="true" /><span>{moreLabel}</span>
        </button>
        {moreOpen && <div id="admin-center-more" className="admin-center__more">
          {nav.filter(({ id }) => id === 'analytics' || id === 'audit' || id === 'health').map(navButton)}
        </div>}
      </nav>

      <main className="admin-center__main">
        {activeTab === 'overview' && (
          <section className="space-y-4">
            <div className="admin-center__overview-grid">
              {overviewLabels.map((label, index) => (
                <div key={label} className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-xs text-ink-3">{label}</p>
                  <p className="mt-2 text-2xl font-bold text-ink-1">{adminReadStatus === 'success' ? overviewValues[index].toLocaleString(locale) : '—'}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(['VND', 'RUB'] as const).map(currency => (
                <div key={currency} className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-xs text-ink-3">{t(currency === 'VND' ? 'adminAmountVnd' : 'adminAmountRub', locale)}</p>
                  <p className="mt-2 text-lg font-bold text-ink-1 break-words">{adminReadStatus === 'success' ? formatMoney(currency === 'VND' ? stats.totalAmountVnd : stats.totalAmountRub, currency) : '—'}</p>
                </div>
              ))}
            </div>
            <div className="admin-center__overview-detail">
              <section className="admin-center__panel rounded-2xl border border-line bg-surface">
                <h2 className="text-base font-bold">{overviewCopy.activity}</h2>
                {auditLoading ? <p className="mt-3 text-xs text-ink-3">{auditLabels.loading}</p> : auditError ? (
                  <p className="mt-3 text-xs text-ink-3">{auditLabels.unknown}</p>
                ) : auditEvents.length > 0 ? (
                  <ul className="mt-3 divide-y divide-line">
                    {auditEvents.slice(0, 3).map(event => (
                      <li key={event.id} className="flex flex-wrap justify-between gap-2 py-2 text-xs">
                        <span className="font-medium">{auditActionLabel(event.action)}</span>
                        <time dateTime={event.occurred_at} className="text-ink-3">{formatDateTime(event.occurred_at)}</time>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-3 text-xs text-ink-3">{auditLabels.empty}</p>}
                <button type="button" className="mt-2 min-h-9 text-sm font-medium text-accent hover:underline" onClick={() => setActiveTab('audit')}>{overviewCopy.audit}</button>
              </section>
              <section className="admin-center__panel rounded-2xl border border-line bg-surface">
                <h2 className="text-base font-bold">{overviewCopy.support}</h2>
                <p className="mt-3 text-2xl font-bold">{adminReadStatus === 'success' ? stats.pendingMessages.toLocaleString(locale) : '—'}</p>
                <p className="text-xs text-ink-3">{overviewLabels[3]}</p>
                <button type="button" className="mt-2 min-h-9 text-sm font-medium text-accent hover:underline" onClick={() => setActiveTab('inbox')}>{overviewCopy.inbox}</button>
              </section>
            </div>
          </section>
        )}
        {actionError && <p role="alert" className="text-sm text-rose-500">{actionError}</p>}
        {activeTab === 'users' && (
          <div className="admin-center__users">
            <div className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-4">
                <div>
                  <h2 className="text-base font-bold text-ink-1">
                    {({vi:'Tài khoản',en:'Accounts',ru:'Аккаунты',zh:'账号'})[locale]} ({filteredUsers.length})
                  </h2>
                  <p className="text-xs text-ink-3">
                    {labels.scope} · {usersList.length}
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-3" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => { setUserSearch(e.target.value); setUserPage(1); }}
                    aria-label={labels.search}
                    placeholder={labels.search}
                    className="field pl-9 w-full text-xs"
                  />
                </div>
              </div>

              <div className="admin-center__user-filters">
                <label className="text-xs text-ink-2">{labels.role}<select className="field block mt-1" value={userRole} onChange={(e) => { setUserRole(e.target.value); setUserPage(1); }}><option value="all">{labels.all}</option><option value="admin">{labels.admin}</option><option value="member">{labels.member}</option></select></label>
                <label className="text-xs text-ink-2">{labels.activity}<select className="field block mt-1" value={userActivity} onChange={(e) => { setUserActivity(e.target.value); setUserPage(1); }}><option value="all">{labels.all}</option><option value="recent">{labels.recent}</option><option value="never">{labels.never}</option></select></label>
                <label className="text-xs text-ink-2">{labels.sort}<select className="field block mt-1" value={userSort} onChange={(e) => { setUserSort(e.target.value); setUserPage(1); }}><option value="newest">{labels.newest}</option><option value="oldest">{labels.oldest}</option><option value="name">{labels.name}</option><option value="bills">{labels.bills}</option></select></label>
                <button type="button" className="btn btn-secondary text-xs" onClick={() => { setUserSearch(''); setUserRole('all'); setUserActivity('all'); setUserSort('newest'); setUserPage(1); }}>{labels.clear}</button>
              </div>
              {loading ? (
                <div className="py-12 text-center text-xs text-ink-3">Đang tải danh sách người dùng...</div>
              ) : (
                <>
                  <ul className="admin-center__mobile-records" aria-label={t('adminUsersColumn', locale)}>
                    {visibleUsers.length === 0 && <li className="py-8 text-center text-sm text-ink-3">{labels.empty}</li>}
                    {visibleUsers.map(row => (
                      <li key={row.id} className="admin-center__record">
                        <div className="flex items-start justify-between gap-2">
                          {accountIdentity(row)}
                          {deleteAccount(row)}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          {accountRole(row)}
                          <span className="text-ink-2">{t('adminBillsColumn', locale)} · {row.bills_count}</span>
                        </div>
                        <p className="mt-2 text-xs text-ink-3">{t('adminLastSignInColumn', locale)} · {formatDateTime(row.last_sign_in_at)}</p>
                      </li>
                    ))}
                  </ul>
                  <div className="admin-center__table-area">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line text-ink-3 uppercase text-[10px]">
                        <th className="py-3 px-2">{t('adminUsersColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminRoleColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminBillsColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminSharedColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminQrColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminLastSignInColumn', locale)}</th>
                        <th className="py-3 px-2">{createdLabel}</th>
                        <th className="py-3 px-2 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/40">
                      {visibleUsers.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-ink-3">{labels.empty}</td></tr>}
                      {visibleUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-surface-2/40 transition">
                          <td className="py-3 px-2">{accountIdentity(u)}</td>
                          <td className="py-3 px-2">{accountRole(u)}</td>
                          <td className="py-3 px-2 font-mono font-semibold text-ink-1">
                            {u.bills_count}
                          </td>
                          <td className="py-3 px-2 font-mono text-ink-2">{u.shared_count}</td>
                          <td className="py-3 px-2">
                            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${u.has_qr ? 'bg-emerald-500/15 text-emerald-400' : 'bg-surface-2 text-ink-3'}`}>
                              <BadgeCheck className="h-3.5 w-3.5" />
                              {t(u.has_qr ? 'adminQrConfigured' : 'adminQrNotConfigured', locale)}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-[11px] text-ink-2">
                            {formatDateTime(u.last_sign_in_at)}
                          </td>
                          <td className="py-3 px-2 text-[11px] text-ink-3">
                            {new Date(u.created_at).toLocaleDateString(locale)}
                          </td>
                          <td className="py-3 px-2 text-right">{deleteAccount(u)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                  <div className="admin-center__pagination">
                    <span aria-live="polite">{filteredUsers.length ? pageStart + 1 : 0}–{Math.min(pageStart + pageSize, filteredUsers.length)} / {filteredUsers.length}</span>
                    <label>{labels.size} <select className="field" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setUserPage(1); }}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label>
                    <div className="flex items-center gap-2"><button type="button" className="btn btn-secondary text-xs" disabled={visiblePage <= 1} onClick={() => setUserPage(visiblePage - 1)}>{labels.previous}</button><span>{visiblePage} / {pageCount}</span><button type="button" className="btn btn-secondary text-xs" disabled={visiblePage >= pageCount} onClick={() => setUserPage(visiblePage + 1)}>{labels.next}</button></div>
                  </div>
                </>
              )}
            </div>
            <div ref={accountDetails} tabIndex={account ? -1 : undefined} className="admin-center__account-details">
              <AdminAccountDetails account={account} locale={locale} actorId={user?.id} canManageRoles={canManageRoles} busy={busy} refreshRequired={roleRefreshRequired} onClose={() => setSelectedAccount(null)} onRoleChange={changeAccountRole} onRefresh={() => void fetchAllAdminData()} />
            </div>
          </div>
        )}

        {activeTab === 'analytics' && user && <AdminActivityPanel locale={locale} owner={user.id} refresh={metricsRefresh} />}

        {activeTab === 'audit' && (
          <div className="admin-center__panel rounded-2xl border border-line bg-surface space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-4">
              <div><h2 className="text-base font-bold text-ink-1">{auditLabels.title}</h2><p className="text-xs text-ink-3">{auditLabels.scope}</p></div>
              <button type="button" onClick={() => void refreshAudit()} disabled={auditLoading} className="btn btn-secondary text-xs inline-flex items-center gap-1.5"><RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} />{auditLabels.refresh}</button>
            </div>
            <div className="admin-center__audit-filters"><input className="field text-xs" aria-label={auditLabels.search} placeholder={auditLabels.search} value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} /><select className="field text-xs" aria-label={auditLabels.action} value={auditAction} onChange={(e) => setAuditAction(e.target.value as AuditActionFilter)}><option value="all">{auditLabels.all}</option><option value="broadcast_sent">{auditActionLabel('broadcast_sent')}</option><option value="support_replied">{auditActionLabel('support_replied')}</option><option value="user_deleted">{auditActionLabel('user_deleted')}</option>{(['admin_granted','admin_revoked','support_triaged'] as const).map(action => <option key={action} value={action}>{auditActionLabel(action)}</option>)}</select></div>
            {auditError && <p role="alert" className="text-xs text-rose-400">{auditError.kind === 'missing_migration' ? auditLabels.migration : auditError.kind === 'permission' ? auditLabels.permission : auditError.kind === 'network' ? auditLabels.network : auditLabels.unknown}</p>}
            {auditLoading ? <div className="py-12 text-center text-xs text-ink-3">{auditLabels.loading}</div> : auditError ? null : filteredAuditEvents.length === 0 ? <div className="py-12 text-center text-xs text-ink-3">{auditLabels.empty}</div> : (
              <>
                <ul className="admin-center__mobile-records" aria-label={auditLabels.title}>
                  {filteredAuditEvents.map(event => (
                    <li key={event.id} className="admin-center__record">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <strong className="text-sm">{auditActionLabel(event.action)}</strong>
                        <time dateTime={event.occurred_at} className="text-xs text-ink-3">{formatDateTime(event.occurred_at)}</time>
                      </div>
                      <dl className="admin-center__audit-details">
                        {event.actor_id && <div><dt>{auditLabels.actor}</dt><dd>{event.actor_id}</dd></div>}
                        {event.target_id && <div><dt>{auditLabels.target}</dt><dd>{event.target_id}</dd></div>}
                        {event.recipient_count != null && <div><dt>{auditLabels.recipients}</dt><dd>{event.recipient_count}</dd></div>}
                      </dl>
                    </li>
                  ))}
                </ul>
                <div className="admin-center__table-area">
                  <table className="w-full text-left text-xs">
                    <thead><tr className="border-b border-line text-[10px] uppercase text-ink-3">
                      {[auditLabels.action, timeLabel, auditLabels.actor, auditLabels.target, auditLabels.recipients].map(label => (
                        <th key={label} scope="col" className="py-3 px-2">{label}</th>
                      ))}
                    </tr></thead>
                    <tbody className="divide-y divide-line/40">
                      {filteredAuditEvents.map(event => (
                        <tr key={event.id}>
                          <td className="py-3 px-2 font-semibold text-ink-1">{auditActionLabel(event.action)}</td>
                          <td className="py-3 px-2 text-ink-2">{formatDateTime(event.occurred_at)}</td>
                          <td className="py-3 px-2 text-ink-2 font-mono">{event.actor_id ?? '—'}</td>
                          <td className="py-3 px-2 text-ink-2 font-mono">{event.target_id ?? '—'}</td>
                          <td className="py-3 px-2 text-ink-2">{event.recipient_count ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'health' && (
          <div className="admin-center__panel rounded-2xl border border-line bg-surface space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4"><div><h2 className="text-base font-bold text-ink-1">{({ vi: 'Sức khỏe hệ thống', en: 'System health', ru: 'Состояние системы', zh: '系统状态' })[locale]}</h2><p className="text-xs text-ink-3">{({ vi: 'Các chỉ số phản ánh những request ứng dụng đã thực hiện.', en: 'Metrics reflect application requests made by this dashboard.', ru: 'Показатели отражают запросы, выполненные этой панелью.', zh: '指标反映此面板已执行的应用请求。' })[locale]}</p></div><button type="button" onClick={() => { void fetchAllAdminData(); void refreshAudit(); }} disabled={loading || auditLoading} className="btn btn-secondary text-xs inline-flex items-center gap-1.5"><RefreshCw className="h-3.5 w-3.5" />{auditLabels.refresh}</button></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.authorization}</p><p className="mt-2 font-semibold text-emerald-400">{healthLabels.authorized}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.adminRequest}</p><p className={`mt-2 font-semibold ${adminReadStatus === 'failed' ? 'text-rose-400' : adminReadStatus === 'success' ? 'text-emerald-400' : adminReadStatus === 'partial_failure' ? 'text-amber-400' : 'text-ink-3'}`}>{({ not_checked: healthLabels.statusNotChecked, checking: healthLabels.statusChecking, success: healthLabels.statusSuccess, partial_failure: healthLabels.statusPartial, failed: healthLabels.statusFailed })[adminReadStatus]}</p><p className="text-[11px] text-ink-3">{adminDataLatencyMs == null ? '—' : `${healthLabels.latency}: ${adminDataLatencyMs} ms`}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.auditRpc}</p><p className={`mt-2 font-semibold ${auditError ? 'text-rose-400' : lastSuccessfulRefresh ? 'text-emerald-400' : auditLoading ? 'text-amber-400' : 'text-ink-3'}`}>{auditError ? (auditError.kind === 'missing_migration' ? healthLabels.unavailable : healthLabels.failed) : auditLoading ? healthLabels.statusChecking : lastSuccessfulRefresh ? healthLabels.available : healthLabels.statusNotChecked}</p><p className="text-[11px] text-ink-3">{latencyMs == null ? '—' : `${healthLabels.latency}: ${latencyMs} ms`}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{({ vi: 'Tin hỗ trợ đã tải', en: 'Support tickets loaded', ru: 'Загруженные обращения', zh: '已加载支持请求' })[locale]}</p><p className="mt-2 font-semibold text-ink-1">{messages.length}</p></div></div>
            <p className="text-xs text-ink-3">{lastAdminDataRefresh ? `${healthLabels.lastAdmin}: ${formatDateTime(lastAdminDataRefresh)}` : healthLabels.statusNotChecked} · {lastSuccessfulRefresh ? `${healthLabels.lastAudit}: ${formatDateTime(lastSuccessfulRefresh)}` : healthLabels.auditNotChecked}</p>
          </div>
        )}

        {activeTab === 'inbox' && user && <AdminSupportQueue locale={locale} owner={user.id} refresh={metricsRefresh} onMutation={() => { void fetchAllAdminData(); void refreshAudit(); }} />}
      {isBroadcastOpen && user && <AdminBroadcastComposer key={user.id} owner={user.id} locale={locale} users={usersList} busy={busy} begin={begin} finish={finish} onClose={()=>setIsBroadcastOpen(false)} onSent={count=>{setBroadcastMessage(`${t('adminBroadcastSuccess',locale)} · ${auditLabels.recipients}: ${count}`);setIsBroadcastOpen(false);void refreshAudit();}} />}
      {broadcastMessage && <div role="status" className="admin-center__toast fixed right-5 z-50 max-w-sm rounded-xl border border-emerald-500/30 bg-surface p-3 text-xs text-emerald-400 shadow-xl">{broadcastMessage}</div>}
      </main>
    </div>
  );
}
