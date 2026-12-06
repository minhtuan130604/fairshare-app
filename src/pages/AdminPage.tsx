
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { useAdminOperation } from '../hooks/useAdminOperation';
import { useAdminAudit } from '../hooks/useAdminAudit';
import { readAdminOverview } from '../lib/adminOverviewService';
import type { AdminStats, AdminUserRow, SupportMessage } from '../lib/adminModels';
import {
  Users,
  BarChart3,
  MessageSquare,
  RefreshCw,
  CheckCircle2,
  Clock,
  Send,
  Star,
  AlertTriangle,
  ShieldCheck,
  LogOut,
  Trash2,
  UserPlus,
  Search,
  Calendar,
  Activity,
  Receipt,
  Share2,
  Megaphone,
  BadgeCheck,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useLocale, t } from '../hooks/useLocale';

type AdminTab = 'users' | 'analytics' | 'inbox' | 'audit' | 'health';
type AuditActionFilter = 'all' | 'broadcast_sent' | 'support_replied' | 'user_deleted';
type MessageTypeFilter = 'all' | 'support' | 'bug' | 'feedback';
type MessageStatusFilter = 'all' | 'pending' | 'resolved';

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

  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [loading, setLoading] = useState(true);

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
    vi: { broadcast_sent: 'Đã gửi broadcast', support_replied: 'Đã trả lời hỗ trợ', user_deleted: 'Đã xóa người dùng' },
    en: { broadcast_sent: 'Broadcast sent', support_replied: 'Support replied', user_deleted: 'User deleted' },
    ru: { broadcast_sent: 'Рассылка отправлена', support_replied: 'Ответ поддержки', user_deleted: 'Пользователь удалён' },
    zh: { broadcast_sent: '已发送公告', support_replied: '已回复支持请求', user_deleted: '已删除用户' },
  }[locale][action as 'broadcast_sent' | 'support_replied' | 'user_deleted'] ?? auditLabels.unknownAction);
  const filteredAuditEvents = useMemo(() => {
    const query = auditSearch.trim().toLowerCase();
    return auditEvents.filter((event) => (auditAction === 'all' || event.action === auditAction) && (!query || `${event.actor_id ?? ''} ${event.target_id ?? ''}`.toLowerCase().includes(query))).sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  }, [auditEvents, auditAction, auditSearch]);

  // Tab 3: Hộp thư hỗ trợ
  const [statusFilter, setStatusFilter] = useState<MessageStatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<MessageTypeFilter>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketOrder, setTicketOrder] = useState('newest');
  const [ticketPage, setTicketPage] = useState(1);
  const inboxLabels = ({
    vi: { search: 'Tìm yêu cầu hỗ trợ', newest: 'Mới nhất', oldest: 'Cũ nhất', audience: 'Thông báo được gửi đến tất cả tài khoản. Kiểm tra nội dung trước khi gửi.', recipients: 'Số người nhận' },
    en: { search: 'Search support tickets', newest: 'Newest', oldest: 'Oldest', audience: 'This announcement goes to all accounts. Review before sending.', recipients: 'Recipients' },
    ru: { search: 'Поиск обращений', newest: 'Сначала новые', oldest: 'Сначала старые', audience: 'Объявление получат все аккаунты. Проверьте текст перед отправкой.', recipients: 'Получателей' },
    zh: { search: '搜索支持请求', newest: '最新', oldest: '最早', audience: '公告将发送给所有账号。发送前请检查内容。', recipients: '接收人数' },
  })[locale];
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [submittingReplyId, setSubmittingReplyId] = useState<string | null>(null);
  const [isBroadcastOpen, setIsBroadcastOpen] = useState(false);
  const [broadcastLocale, setBroadcastLocale] = useState<'vi' | 'en' | 'ru' | 'zh'>('vi');
  const [broadcastTranslations, setBroadcastTranslations] = useState<Record<'vi' | 'en' | 'ru' | 'zh', { title: string; description: string }>>({
    vi: { title: '', description: '' },
    en: { title: '', description: '' },
    ru: { title: '', description: '' },
    zh: { title: '', description: '' },
  });
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState('');

  const formatMoney = (value: number, currency: 'VND' | 'RUB') => new Intl.NumberFormat(locale === 'vi' ? 'vi-VN' : locale === 'ru' ? 'ru-RU' : locale === 'zh' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 0 }).format(value) + ` ${currency}`;
  const updateBroadcastField = (field: 'title' | 'description', value: string) => {
    setBroadcastTranslations((current) => ({
      ...current,
      [broadcastLocale]: { ...current[broadcastLocale], [field]: value },
    }));
  };

  const handleSendBroadcast = async (event: FormEvent) => {
    event.preventDefault();
    const defaultTranslation = broadcastTranslations.vi;
    if (!supabase || !defaultTranslation.title.trim() || !defaultTranslation.description.trim()) return;
    const current = begin();
    if (!current) return;
    setSendingBroadcast(true);
    try {
      const i18n = Object.fromEntries(
        (['vi', 'en', 'ru', 'zh'] as const).map((language) => [language, {
          title: broadcastTranslations[language].title.trim() || defaultTranslation.title.trim(),
          description: broadcastTranslations[language].description.trim() || defaultTranslation.description.trim(),
        }]),
      );
      const { data, error } = await supabase.rpc('fairshare_admin_broadcast', { p_i18n: i18n });
      if (!current()) return;
      if (error) throw error;
      if (typeof data !== 'number' || !Number.isInteger(data) || data < 1) throw new Error(t('adminNoRecipients', locale));
      setBroadcastMessage(`${t('adminBroadcastSuccess', locale)} · ${inboxLabels.recipients}: ${data}`);
      setBroadcastTranslations({ vi: { title: '', description: '' }, en: { title: '', description: '' }, ru: { title: '', description: '' }, zh: { title: '', description: '' } });
      setBroadcastLocale('vi');
      setIsBroadcastOpen(false);
    } catch {
      if (current()) setBroadcastMessage(t('adminBroadcastError', locale));
    } finally {
      if (current()) setSendingBroadcast(false);
      finish(current);
    }
  };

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

  const handleDeleteUser = async (targetUser: AdminUserRow) => {
    if (!supabase) return;
    if (targetUser.is_admin || targetUser.id === user?.id) {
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

  const handleSendReply = async (msg: SupportMessage) => {
    const text = replyTextMap[msg.id]?.trim();
    if (!text || text.length > 4000 || !supabase || msg.status !== 'pending' || msg.admin_reply) return;
    const current = begin();
    if (!current) return;

    setSubmittingReplyId(msg.id);
    try {
      const now = new Date().toISOString();

      const { data: updated, error: updateError } = await supabase
        .from('support_messages')
        .update({
          admin_reply: text,
          status: 'resolved',
          replied_at: now,
        })
        .eq('id', msg.id)
        .eq('status', 'pending')
        .is('admin_reply', null)
        .select('id, admin_reply, status, replied_at')
        .maybeSingle();

      if (!current()) return;
      if (updateError || !updated || updated.id !== msg.id || updated.status !== 'resolved' || updated.admin_reply !== text) throw new Error('Reply not confirmed');

      setMessages((prev) =>
        prev.map((item) =>
          item.id === msg.id
            ? { ...item, admin_reply: text, status: 'resolved', replied_at: updated.replied_at }
            : item
        )
      );

      setStats((prev) => ({
        ...prev,
        pendingMessages: Math.max(0, prev.pendingMessages - 1),
      }));

      setReplyTextMap((prev) => ({ ...prev, [msg.id]: '' }));
    } catch {
      if (current()) setActionError(t('saveError', locale));
    } finally {
      if (current()) setSubmittingReplyId(null);
      finish(current);
    }
  };

  const handleLogout = async () => {
    localStorage.removeItem('fairshare-bill-storage');
    localStorage.removeItem('fairshare-profile-storage');
    await signOut();
  };

  const formatDateTime = (iso: string | null) => {
    if (!iso) return 'Chưa đăng nhập';
    const d = new Date(iso);
    return d.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const formatDayHeader = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString('vi-VN', {
      weekday: 'long',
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

  const filteredMessages = messages.filter((msg) => {
    const query = ticketSearch.trim().toLocaleLowerCase();
    if (query && ![msg.id, msg.user_name, msg.user_email, msg.message].some(value => (value ?? '').toLocaleLowerCase().includes(query))) return false;
    if (statusFilter !== 'all' && msg.status !== statusFilter) return false;
    if (typeFilter !== 'all' && msg.type !== typeFilter) return false;
    if (dateFilter) {
      const day = new Date(msg.created_at);
      const msgDate = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      if (msgDate !== dateFilter) return false;
    }
    return true;
  }).sort((a, b) => (Date.parse(a.created_at) - Date.parse(b.created_at)) * (ticketOrder === 'oldest' ? 1 : -1));
  const ticketPages = Math.max(1, Math.ceil(filteredMessages.length / 25));
  const visibleTicketPage = Math.min(ticketPage, ticketPages);
  useEffect(() => { setTicketPage(1); }, [ticketSearch, ticketOrder, statusFilter, typeFilter, dateFilter]);
  useEffect(() => { setTicketPage(page => Math.min(page, ticketPages)); }, [ticketPages]);

  const groupedMessagesByDay = filteredMessages.slice((visibleTicketPage - 1) * 25, visibleTicketPage * 25).reduce<Record<string, SupportMessage[]>>(
    (acc, msg) => {
      const dayKey = formatDayHeader(msg.created_at);
      if (!acc[dayKey]) acc[dayKey] = [];
      acc[dayKey].push(msg);
      return acc;
    },
    {}
  );

  const activeUsersLast7Days = usersList.filter((u) => {
    if (!u.last_sign_in_at) return false;
    const diff = Date.now() - new Date(u.last_sign_in_at).getTime();
    return diff <= 7 * 24 * 60 * 60 * 1000;
  }).length;

  const newUsersThisMonth = usersList.filter((u) => {
    const d = new Date(u.created_at);
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur px-4 py-3.5 sm:px-8">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-ink-1">FairShare Admin Center</h1>
                <span className="rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono text-emerald-400">
                  {user?.email}
                </span>
              </div>
              <p className="text-xs text-ink-3">Hệ thống quản lý tài khoản, phân tích và chăm sóc khách hàng</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-2xl bg-surface-2 p-1.5 border border-line">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-emerald-500 text-neutral-950 shadow'
                  : 'text-ink-2 hover:text-ink-1'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>1. Quản lý Users ({usersList.length || stats.totalUsers})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                activeTab === 'analytics'
                  ? 'bg-emerald-500 text-neutral-950 shadow'
                  : 'text-ink-2 hover:text-ink-1'
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              <span>2. Analytics & Sử dụng</span>
            </button>

            <button type="button" onClick={() => setActiveTab('audit')} className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${activeTab === 'audit' ? 'bg-emerald-500 text-neutral-950 shadow' : 'text-ink-2 hover:text-ink-1'}`}>
              <ShieldAlert className="h-4 w-4" />
              <span>{auditLabels.title}</span>
            </button>

            <button type="button" onClick={() => setActiveTab('health')} className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${activeTab === 'health' ? 'bg-emerald-500 text-neutral-950 shadow' : 'text-ink-2 hover:text-ink-1'}`}>
              <Server className="h-4 w-4" />
              <span>{({ vi: 'Sức khỏe hệ thống', en: 'System health', ru: 'Состояние системы', zh: '系统状态' })[locale]}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                activeTab === 'inbox'
                  ? 'bg-emerald-500 text-neutral-950 shadow'
                  : 'text-ink-2 hover:text-ink-1'
              }`}
            >
              <MessageSquare className="h-4 w-4" />
              <span>3. Trả lời User</span>
              {stats.pendingMessages > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] text-white font-bold">
                  {stats.pendingMessages}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsBroadcastOpen(true)}
              className="btn btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span>{t('adminBroadcast', locale)}</span>
            </button>
            <button
              type="button"
              onClick={() => void fetchAllAdminData()}
              disabled={loading || busy}
              className="btn btn-secondary text-xs p-2 cursor-pointer"
              title="Làm mới dữ liệu người dùng"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="btn btn-secondary text-xs inline-flex items-center gap-1.5 text-rose-400 hover:border-rose-500/40 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8 space-y-6">
        {actionError && <p role="alert" className="text-sm text-rose-500">{actionError}</p>}
        {activeTab === 'users' && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-3xl border border-line bg-surface p-6 shadow-xl h-fit space-y-4">
              <div className="flex items-center gap-2.5 border-b border-line pb-3">
                <UserPlus className="h-5 w-5 text-emerald-400" />
                <div>
                  <h2 className="text-sm font-bold text-ink-1">Thêm Người dùng Mới</h2>
                  <p className="text-[11px] text-ink-3">Admin account operations</p>
                </div>
              </div>

              <p className="text-xs text-ink-2">{({ vi: 'Tạm dừng tạo tài khoản từ Admin Center. Người dùng vẫn có thể đăng ký bình thường.', en: 'Admin account creation is temporarily unavailable. Normal registration remains available.', ru: 'Создание аккаунтов в панели временно недоступно. Обычная регистрация работает.', zh: '管理中心暂时无法创建账号，普通注册仍可使用。' })[locale]}</p>
            </div>

            <div className="lg:col-span-2 rounded-3xl border border-line bg-surface p-6 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-4">
                <div>
                  <h2 className="text-base font-bold text-ink-1">
                    Danh sách Tài khoản ({filteredUsers.length})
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

              <div className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-ink-2">{labels.role}<select className="field block mt-1" value={userRole} onChange={(e) => { setUserRole(e.target.value); setUserPage(1); }}><option value="all">{labels.all}</option><option value="admin">{labels.admin}</option><option value="member">{labels.member}</option></select></label>
                <label className="text-xs text-ink-2">{labels.activity}<select className="field block mt-1" value={userActivity} onChange={(e) => { setUserActivity(e.target.value); setUserPage(1); }}><option value="all">{labels.all}</option><option value="recent">{labels.recent}</option><option value="never">{labels.never}</option></select></label>
                <label className="text-xs text-ink-2">{labels.sort}<select className="field block mt-1" value={userSort} onChange={(e) => { setUserSort(e.target.value); setUserPage(1); }}><option value="newest">{labels.newest}</option><option value="oldest">{labels.oldest}</option><option value="name">{labels.name}</option><option value="bills">{labels.bills}</option></select></label>
                <button type="button" className="btn btn-secondary text-xs" onClick={() => { setUserSearch(''); setUserRole('all'); setUserActivity('all'); setUserSort('newest'); setUserPage(1); }}>{labels.clear}</button>
              </div>
              {loading ? (
                <div className="py-12 text-center text-xs text-ink-3">Đang tải danh sách người dùng...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line text-ink-3 uppercase text-[10px]">
                        <th className="py-3 px-2">{t('adminUsersColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminRoleColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminBillsColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminSharedColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminQrColumn', locale)}</th>
                        <th className="py-3 px-2">{t('adminLastSignInColumn', locale)}</th>
                        <th className="py-3 px-2">Ngày tạo</th>
                        <th className="py-3 px-2 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/40">
                      {visibleUsers.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-ink-3">{labels.empty}</td></tr>}
                      {visibleUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-surface-2/40 transition">
                          <td className="py-3 px-2">
                            <p className="font-semibold text-ink-1">{u.display_name}</p>
                            <p className="text-[11px] text-ink-3 font-mono">{u.email}</p>
                          </td>
                          <td className="py-3 px-2">
                            {u.is_admin ? (
                              <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                                ADMIN
                              </span>
                            ) : (
                              <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[10px] text-ink-3">
                                User
                              </span>
                            )}
                          </td>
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
                            {new Date(u.created_at).toLocaleDateString('vi-VN')}
                          </td>
                          <td className="py-3 px-2 text-right">
                            {!u.is_admin && u.id !== user?.id && (
                              <button
                                type="button"
                                disabled={busy}
                                 onClick={() => void handleDeleteUser(u)}
                                className="p-1.5 rounded-lg text-ink-3 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                title="Xóa người dùng"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-xs">
                    <span aria-live="polite">{filteredUsers.length ? pageStart + 1 : 0}–{Math.min(pageStart + pageSize, filteredUsers.length)} / {filteredUsers.length}</span>
                    <label>{labels.size} <select className="field" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setUserPage(1); }}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label>
                    <div className="flex items-center gap-2"><button type="button" className="btn btn-secondary text-xs" disabled={visiblePage <= 1} onClick={() => setUserPage(visiblePage - 1)}>{labels.previous}</button><span>{visiblePage} / {pageCount}</span><button type="button" className="btn btn-secondary text-xs" disabled={visiblePage >= pageCount} onClick={() => setUserPage(visiblePage + 1)}>{labels.next}</button></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'analytics' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
              <div className="rounded-3xl border border-line bg-surface p-5 space-y-2">
                <span className="text-xs text-ink-3 font-medium">{t('adminAmountVnd', locale)}</span>
                <p className="text-xl font-bold font-mono text-emerald-400">{formatMoney(stats.totalAmountVnd, 'VND')}</p>
              </div>
              <div className="rounded-3xl border border-line bg-surface p-5 space-y-2">
                <span className="text-xs text-ink-3 font-medium">{t('adminAmountRub', locale)}</span>
                <p className="text-xl font-bold font-mono text-blue-400">{formatMoney(stats.totalAmountRub, 'RUB')}</p>
              </div>
              <div className="rounded-3xl border border-line bg-surface p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ink-3 font-medium">Tổng Users đăng ký</span>
                  <Users className="h-5 w-5 text-emerald-400" />
                </div>
                <p className="text-3xl font-bold font-mono text-ink-1">
                  {usersList.length || stats.totalUsers}
                </p>
                <p className="text-[11px] text-emerald-400">
                  +{newUsersThisMonth} người dùng mới trong tháng này
                </p>
              </div>

              <div className="rounded-3xl border border-line bg-surface p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ink-3 font-medium">Hoạt động (7 ngày qua)</span>
                  <Activity className="h-5 w-5 text-blue-400" />
                </div>
                <p className="text-3xl font-bold font-mono text-ink-1">{activeUsersLast7Days}</p>
                <p className="text-[11px] text-ink-3">
                  Chỉ số{' '}
                  {usersList.length > 0
                    ? Math.round((activeUsersLast7Days / usersList.length) * 100)
                    : 0}
                  % tổng số người dùng
                </p>
              </div>

              <div className="rounded-3xl border border-line bg-surface p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ink-3 font-medium">Tổng Hóa Đơn Đã Tạo</span>
                  <Receipt className="h-5 w-5 text-purple-400" />
                </div>
                <p className="text-3xl font-bold font-mono text-ink-1">{stats.totalBills}</p>
                <p className="text-[11px] text-ink-3">
                  Trung bình{' '}
                  {usersList.length > 0 ? (stats.totalBills / usersList.length).toFixed(1) : 0}{' '}
                  bill / người dùng
                </p>
              </div>

              <div className="rounded-3xl border border-line bg-surface p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ink-3 font-medium">Lượt Chia Sẻ & Phản Hồi</span>
                  <Share2 className="h-5 w-5 text-amber-400" />
                </div>
                <p className="text-3xl font-bold font-mono text-ink-1">
                  {stats.totalShares + messages.length}
                </p>
                <p className="text-[11px] text-ink-3">
                  {stats.totalShares} lượt share bill · {messages.length} tin nhắn hỗ trợ
                </p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-3xl border border-line bg-surface p-6 space-y-4">
                <h3 className="text-sm font-bold text-ink-1">
                  Lượt Đăng nhập & Sử dụng gần nhất
                </h3>
                <div className="space-y-2.5">
                  {[...usersList]
                    .filter((u) => u.last_sign_in_at)
                    .sort(
                      (a, b) =>
                        new Date(b.last_sign_in_at!).getTime() -
                        new Date(a.last_sign_in_at!).getTime()
                    )
                    .slice(0, 6)
                    .map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between rounded-2xl bg-surface-2/60 px-4 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-ink-1">{u.display_name}</p>
                          <p className="text-[11px] text-ink-3 font-mono">{u.email}</p>
                        </div>
                        <div className="text-right">
                          <span className="text-emerald-400 font-mono text-[11px]">
                            {formatDateTime(u.last_sign_in_at)}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div className="rounded-3xl border border-line bg-surface p-6 space-y-4">
                <h3 className="text-sm font-bold text-ink-1">
                  Top người dùng tạo nhiều hóa đơn nhất
                </h3>
                <div className="space-y-2.5">
                  {[...usersList]
                    .sort((a, b) => b.bills_count - a.bills_count)
                    .slice(0, 6)
                    .map((u, idx) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between rounded-2xl bg-surface-2/60 px-4 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 font-bold font-mono text-[11px]">
                            #{idx + 1}
                          </span>
                          <div>
                            <p className="font-semibold text-ink-1">{u.display_name}</p>
                            <p className="text-[11px] text-ink-3 font-mono">{u.email}</p>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-ink-1">
                          {u.bills_count} hóa đơn
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="rounded-3xl border border-line bg-surface p-6 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-4">
              <div><h2 className="text-base font-bold text-ink-1">{auditLabels.title}</h2><p className="text-xs text-ink-3">{auditLabels.scope}</p></div>
              <button type="button" onClick={() => void refreshAudit()} disabled={auditLoading} className="btn btn-secondary text-xs inline-flex items-center gap-1.5"><RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} />{auditLabels.refresh}</button>
            </div>
            <div className="flex flex-wrap gap-2"><input className="field flex-1 min-w-52 text-xs" aria-label={auditLabels.search} placeholder={auditLabels.search} value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} /><select className="field text-xs" aria-label={auditLabels.action} value={auditAction} onChange={(e) => setAuditAction(e.target.value as AuditActionFilter)}><option value="all">{auditLabels.all}</option><option value="broadcast_sent">{auditActionLabel('broadcast_sent')}</option><option value="support_replied">{auditActionLabel('support_replied')}</option><option value="user_deleted">{auditActionLabel('user_deleted')}</option></select></div>
            {auditError && <p role="alert" className="text-xs text-rose-400">{auditError.kind === 'missing_migration' ? auditLabels.migration : auditError.kind === 'permission' ? auditLabels.permission : auditError.kind === 'network' ? auditLabels.network : auditLabels.unknown}</p>}
            {auditLoading ? <div className="py-12 text-center text-xs text-ink-3">{auditLabels.loading}</div> : auditError ? null : filteredAuditEvents.length === 0 ? <div className="py-12 text-center text-xs text-ink-3">{auditLabels.empty}</div> : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-line text-[10px] uppercase text-ink-3"><th className="py-3 px-2">{auditLabels.action}</th><th className="py-3 px-2">{({ vi: 'Thời gian', en: 'Timestamp', ru: 'Время', zh: '时间' })[locale]}</th><th className="py-3 px-2">{auditLabels.actor}</th><th className="py-3 px-2">{auditLabels.target}</th><th className="py-3 px-2">{auditLabels.recipients}</th></tr></thead><tbody className="divide-y divide-line/40">{filteredAuditEvents.map((event) => <tr key={event.id}><td className="py-3 px-2 font-semibold text-ink-1">{auditActionLabel(event.action)}</td><td className="py-3 px-2 text-ink-2 font-mono">{formatDateTime(event.occurred_at)}</td><td className="py-3 px-2 text-ink-2 font-mono">{event.actor_id ?? '—'}</td><td className="py-3 px-2 text-ink-2 font-mono">{event.target_id ?? '—'}</td><td className="py-3 px-2 text-ink-2">{event.recipient_count ?? '—'}</td></tr>)}</tbody></table></div>}
          </div>
        )}

        {activeTab === 'health' && (
          <div className="rounded-3xl border border-line bg-surface p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-line pb-4"><div><h2 className="text-base font-bold text-ink-1">{({ vi: 'Sức khỏe hệ thống', en: 'System health', ru: 'Состояние системы', zh: '系统状态' })[locale]}</h2><p className="text-xs text-ink-3">{({ vi: 'Các chỉ số phản ánh những request ứng dụng đã thực hiện.', en: 'Metrics reflect application requests made by this dashboard.', ru: 'Показатели отражают запросы, выполненные этой панелью.', zh: '指标反映此面板已执行的应用请求。' })[locale]}</p></div><button type="button" onClick={() => { void fetchAllAdminData(); void refreshAudit(); }} disabled={loading || auditLoading} className="btn btn-secondary text-xs inline-flex items-center gap-1.5"><RefreshCw className="h-3.5 w-3.5" />{auditLabels.refresh}</button></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.authorization}</p><p className="mt-2 font-semibold text-emerald-400">{healthLabels.authorized}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.adminRequest}</p><p className={`mt-2 font-semibold ${adminReadStatus === 'failed' ? 'text-rose-400' : adminReadStatus === 'success' ? 'text-emerald-400' : adminReadStatus === 'partial_failure' ? 'text-amber-400' : 'text-ink-3'}`}>{({ not_checked: healthLabels.statusNotChecked, checking: healthLabels.statusChecking, success: healthLabels.statusSuccess, partial_failure: healthLabels.statusPartial, failed: healthLabels.statusFailed })[adminReadStatus]}</p><p className="text-[11px] text-ink-3">{adminDataLatencyMs == null ? '—' : `${healthLabels.latency}: ${adminDataLatencyMs} ms`}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.auditRpc}</p><p className={`mt-2 font-semibold ${auditError ? 'text-rose-400' : lastSuccessfulRefresh ? 'text-emerald-400' : auditLoading ? 'text-amber-400' : 'text-ink-3'}`}>{auditError ? (auditError.kind === 'missing_migration' ? healthLabels.unavailable : healthLabels.failed) : auditLoading ? healthLabels.statusChecking : lastSuccessfulRefresh ? healthLabels.available : healthLabels.statusNotChecked}</p><p className="text-[11px] text-ink-3">{latencyMs == null ? '—' : `${healthLabels.latency}: ${latencyMs} ms`}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{({ vi: 'Tin hỗ trợ đã tải', en: 'Support tickets loaded', ru: 'Загруженные обращения', zh: '已加载支持请求' })[locale]}</p><p className="mt-2 font-semibold text-ink-1">{messages.length}</p></div></div>
            <p className="text-xs text-ink-3">{lastAdminDataRefresh ? `${healthLabels.lastAdmin}: ${new Date(lastAdminDataRefresh).toLocaleString()}` : healthLabels.statusNotChecked} · {lastSuccessfulRefresh ? `${healthLabels.lastAudit}: ${new Date(lastSuccessfulRefresh).toLocaleString()}` : healthLabels.auditNotChecked}</p>
          </div>
        )}

        {activeTab === 'inbox' && (
          <div className="rounded-3xl border border-line bg-surface p-6 shadow-xl space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-line pb-5">
              <div>
                <h2 className="text-base font-bold text-ink-1">Trung tâm Phản hồi Khách hàng</h2>
                <p className="text-xs text-ink-3">
                  Phân loại theo ngày, giải quyết thắc mắc & CSKH
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex rounded-xl bg-surface-2 p-1 text-xs">
                  {(['all', 'support', 'bug', 'feedback'] as MessageTypeFilter[]).map((tKey) => (
                    <button
                      key={tKey}
                      type="button"
                      onClick={() => setTypeFilter(tKey)}
                      className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                        typeFilter === tKey
                          ? 'bg-emerald-500 text-neutral-950 font-bold'
                          : 'text-ink-3 hover:text-ink-1'
                      }`}
                    >
                      {tKey === 'all'
                        ? 'Mọi kiểu'
                        : tKey === 'support'
                        ? 'Hỗ trợ'
                        : tKey === 'bug'
                        ? 'Báo lỗi'
                        : 'Góp ý'}
                    </button>
                  ))}
                </div>

                <div className="flex rounded-xl bg-surface-2 p-1 text-xs">
                  {(['all', 'pending', 'resolved'] as MessageStatusFilter[]).map((sKey) => (
                    <button
                      key={sKey}
                      type="button"
                      onClick={() => setStatusFilter(sKey)}
                      className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                        statusFilter === sKey
                          ? 'bg-accent text-white font-semibold'
                          : 'text-ink-3 hover:text-ink-1'
                      }`}
                    >
                      {sKey === 'all'
                        ? 'Tất cả'
                        : sKey === 'pending'
                        ? 'Chưa xử lý'
                        : 'Đã giải quyết'}
                    </button>
                  ))}
                </div>

                <div className="relative flex items-center">
                  <Calendar className="absolute left-3 h-3.5 w-3.5 text-ink-3 pointer-events-none" />
                  <input
                    type="date"
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="field pl-9 py-1.5 text-xs"
                  />
                  {dateFilter && (
                    <button
                      type="button"
                      onClick={() => setDateFilter('')}
                      className="ml-1.5 text-xs text-rose-400 hover:underline cursor-pointer"
                    >
                      Xóa lọc ngày
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input className="field flex-1 min-w-0 text-xs" aria-label={inboxLabels.search} placeholder={inboxLabels.search} value={ticketSearch} onChange={e => setTicketSearch(e.target.value)} />
              <select className="field text-xs" aria-label={labels.sort} value={ticketOrder} onChange={e => setTicketOrder(e.target.value)}>
                <option value="newest">{inboxLabels.newest}</option><option value="oldest">{inboxLabels.oldest}</option>
              </select>
              <span className="text-xs text-ink-3">{filteredMessages.length} · {visibleTicketPage}/{ticketPages}</span>
              <button type="button" className="btn btn-secondary text-xs" disabled={visibleTicketPage <= 1} onClick={() => setTicketPage(visibleTicketPage - 1)}>{labels.previous}</button>
              <button type="button" className="btn btn-secondary text-xs" disabled={visibleTicketPage >= ticketPages} onClick={() => setTicketPage(visibleTicketPage + 1)}>{labels.next}</button>
            </div>
            {Object.keys(groupedMessagesByDay).length === 0 ? (
              <div className="py-14 text-center text-xs text-ink-3">
                Không có tin nhắn nào khớp với bộ lọc hiện tại.
              </div>
            ) : (
              <div className="space-y-6">
                {Object.entries(groupedMessagesByDay).map(([dayLabel, dayMessages]) => (
                  <div key={dayLabel} className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-surface-2 border border-line px-3 py-1 text-xs font-semibold text-emerald-400">
                        📅 {dayLabel}
                      </span>
                      <span className="text-xs text-ink-3">({dayMessages.length} tin nhắn)</span>
                    </div>

                    <div className="space-y-3">
                      {dayMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className="rounded-2xl border border-line bg-surface-2/60 p-4 space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-line/40 pb-2.5">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <span className="font-semibold text-xs text-ink-1">
                                {msg.user_name}
                              </span>
                              <span className="text-[11px] text-ink-3 font-mono">
                                ({msg.user_email})
                              </span>

                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                  msg.type === 'bug'
                                    ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                    : msg.type === 'feedback'
                                    ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                }`}
                              >
                                {msg.type === 'bug'
                                  ? 'Báo lỗi'
                                  : msg.type === 'feedback'
                                  ? 'Góp ý'
                                  : 'Hỗ trợ'}
                              </span>

                              {msg.rating && (
                                <span className="flex items-center gap-0.5 text-amber-400 text-xs">
                                  <Star className="h-3.5 w-3.5 fill-amber-400" />
                                  <span>{msg.rating}/5</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[11px] text-ink-3 font-mono">
                              <Clock className="h-3.5 w-3.5 text-emerald-400" />
                              <span>{formatDateTime(msg.created_at)}</span>
                              <span>Trạng thái</span>
                              {msg.status === 'resolved' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-400 font-sans font-semibold">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Đã xử lý
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-amber-400 font-sans font-semibold">
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  Chờ phản hồi
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="text-xs text-ink-1 leading-relaxed bg-surface/70 p-3 rounded-xl border border-white/5">
                            {msg.message}
                          </p>

                          {msg.admin_reply ? (
                            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-400">
                                <span>Phản hồi của Admin:</span>
                                {msg.replied_at && (
                                  <span className="font-mono font-normal text-ink-3">
                                    {formatDateTime(msg.replied_at)}
                                  </span>
                                )}
                              </div>
                              <p className="text-ink-2">{msg.admin_reply}</p>
                            </div>
                          ) : (
                            <div className="flex gap-2 pt-1">
                              <input
                                className="field flex-1 text-xs"
                                maxLength={4000}
                                placeholder="Nhập câu trả lời cho người dùng này..."
                                value={replyTextMap[msg.id] || ''}
                                onChange={(e) =>
                                  setReplyTextMap((prev) => ({
                                    ...prev,
                                    [msg.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSendReply(msg);
                                  }
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => void handleSendReply(msg)}
                                disabled={
                                  busy || submittingReplyId === msg.id || !replyTextMap[msg.id]?.trim()
                                }
                                className="btn btn-primary text-xs px-4 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                              >
                                {submittingReplyId === msg.id ? (
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <>
                                    <Send className="h-3.5 w-3.5" />
                                    <span>Gửi trả lời</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      {isBroadcastOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSendBroadcast} className="w-full max-w-md rounded-3xl border border-line bg-surface p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink-1">{t('adminBroadcast', locale)}</h2>
              <button type="button" onClick={() => setIsBroadcastOpen(false)} className="text-ink-3 hover:text-ink-1 text-xl cursor-pointer" aria-label={t('close', locale)}>x</button>
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Ngôn ngữ thông báo">
              {(['vi', 'en', 'ru', 'zh'] as const).map((language) => (
                <button key={language} type="button" role="tab" aria-selected={broadcastLocale === language} onClick={() => setBroadcastLocale(language)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${broadcastLocale === language ? 'bg-emerald-500 text-neutral-950' : 'bg-surface-2 text-ink-2'}`}>
                  {{ vi: 'Tiếng Việt', en: 'English', ru: 'Русский', zh: '中文' }[language]}
                </button>
              ))}
            </div>
            <label className="block text-xs text-ink-3">{t('adminBroadcastTitle', locale)}{broadcastLocale === 'vi' && ' · Mặc định'}<input maxLength={200} required={broadcastLocale === 'vi'} value={broadcastTranslations[broadcastLocale].title} onChange={(e) => updateBroadcastField('title', e.target.value)} className="field mt-1 w-full text-sm" /></label>
            <label className="block text-xs text-ink-3">{t('adminBroadcastDescription', locale)}{broadcastLocale === 'vi' && ' · Mặc định'}<textarea maxLength={4000} required={broadcastLocale === 'vi'} rows={5} value={broadcastTranslations[broadcastLocale].description} onChange={(e) => updateBroadcastField('description', e.target.value)} className="field mt-1 w-full text-sm resize-none" /></label>
            <p className="text-xs text-ink-2">{inboxLabels.audience}</p>
            <p className="text-xs text-ink-3">Các bản dịch để trống sẽ dùng nội dung tiếng Việt mặc định.</p>
            <button type="submit" disabled={busy || sendingBroadcast} className="btn btn-primary w-full flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
              {sendingBroadcast ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{t('adminBroadcastSend', locale)}
            </button>
          </form>
        </div>
      )}
      {broadcastMessage && <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-emerald-500/30 bg-surface p-3 text-xs text-emerald-400 shadow-xl">{broadcastMessage}</div>}
      </main>
    </div>
  );
}
