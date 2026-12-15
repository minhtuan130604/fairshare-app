import { RefreshCw } from 'lucide-react';
import type { AdminAuditError } from '../../lib/adminAuditService';
import type { Locale } from '../../hooks/useLocale';

export type AdminReadStatus = 'not_checked' | 'checking' | 'success' | 'partial_failure' | 'failed';

interface AdminHealthPanelProps {
  locale: Locale;
  fetchAllAdminData: () => Promise<void>;
  refreshAudit: () => Promise<void>;
  loading: boolean;
  auditLoading: boolean;
  refreshLabel: string;
  adminReadStatus: AdminReadStatus;
  adminDataLatencyMs: number | null;
  auditError: AdminAuditError | null;
  lastSuccessfulRefresh: number | null;
  latencyMs: number | null;
  supportCount: number;
  lastAdminDataRefresh: number | null;
  formatDateTime: (iso: string | number | null) => string;
}

export function AdminHealthPanel({
  locale,
  fetchAllAdminData,
  refreshAudit,
  loading,
  auditLoading,
  refreshLabel,
  adminReadStatus,
  adminDataLatencyMs,
  auditError,
  lastSuccessfulRefresh,
  latencyMs,
  supportCount,
  lastAdminDataRefresh,
  formatDateTime,
}: AdminHealthPanelProps) {
  const healthLabels = ({
    vi: { authorization: 'Quyền admin', authorized: 'Đã xác thực', adminRequest: 'Yêu cầu dữ liệu admin', auditRpc: 'Audit RPC', statusNotChecked: 'Chưa kiểm tra', statusChecking: 'Đang kiểm tra', statusSuccess: 'Thành công', statusPartial: 'Lỗi một phần', statusFailed: 'Thất bại', available: 'Có sẵn', unavailable: 'Không khả dụng', failed: 'Thất bại', latency: 'Thời lượng request ứng dụng', lastAdmin: 'Lần làm mới admin thành công', lastAudit: 'Lần làm mới audit thành công', auditNotChecked: 'Audit chưa được kiểm tra' },
    en: { authorization: 'Admin authorization', authorized: 'Authorized', adminRequest: 'Admin data request', auditRpc: 'Audit RPC', statusNotChecked: 'Not checked', statusChecking: 'Checking', statusSuccess: 'Successful', statusPartial: 'Partial failure', statusFailed: 'Failed', available: 'Available', unavailable: 'Unavailable', failed: 'Failed', latency: 'Application request duration', lastAdmin: 'Last successful admin refresh', lastAudit: 'Last successful audit refresh', auditNotChecked: 'Audit has not been checked' },
    ru: { authorization: 'Права администратора', authorized: 'Авторизован', adminRequest: 'Запрос данных администратора', auditRpc: 'Audit RPC', statusNotChecked: 'Не проверялось', statusChecking: 'Проверка', statusSuccess: 'Успешно', statusPartial: 'Частичная ошибка', statusFailed: 'Ошибка', available: 'Доступен', unavailable: 'Недоступен', failed: 'Ошибка', latency: 'Длительность запроса приложения', lastAdmin: 'Последнее успешное обновление данных администратора', lastAudit: 'Последнее успешное обновление audit', auditNotChecked: 'Audit ещё не проверялся' },
    zh: { authorization: '管理员权限', authorized: '已授权', adminRequest: '管理员数据请求', auditRpc: 'Audit RPC', statusNotChecked: '尚未检查', statusChecking: '检查中', statusSuccess: '成功', statusPartial: '部分失败', statusFailed: '失败', available: '可用', unavailable: '不可用', failed: '失败', latency: '应用请求耗时', lastAdmin: '最近一次成功刷新管理员数据', lastAudit: '最近一次成功审计刷新', auditNotChecked: '尚未检查审计' },
  })[locale];
  return (
    <div className="admin-center__panel rounded-2xl border border-line bg-surface space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4"><div><h2 className="text-base font-bold text-ink-1">{({ vi: 'Sức khỏe hệ thống', en: 'System health', ru: 'Состояние системы', zh: '系统状态' })[locale]}</h2><p className="text-xs text-ink-3">{({ vi: 'Các chỉ số phản ánh những request ứng dụng đã thực hiện.', en: 'Metrics reflect application requests made by this dashboard.', ru: 'Показатели отражают запросы, выполненные этой панелью.', zh: '指标反映此面板已执行的应用请求。' })[locale]}</p></div><button type="button" onClick={() => { void fetchAllAdminData(); void refreshAudit(); }} disabled={loading || auditLoading} className="btn btn-secondary text-xs inline-flex items-center gap-1.5"><RefreshCw className="h-3.5 w-3.5" />{refreshLabel}</button></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.authorization}</p><p className="mt-2 font-semibold text-emerald-400">{healthLabels.authorized}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.adminRequest}</p><p className={`mt-2 font-semibold ${adminReadStatus === 'failed' ? 'text-rose-400' : adminReadStatus === 'success' ? 'text-emerald-400' : adminReadStatus === 'partial_failure' ? 'text-amber-400' : 'text-ink-3'}`}>{({ not_checked: healthLabels.statusNotChecked, checking: healthLabels.statusChecking, success: healthLabels.statusSuccess, partial_failure: healthLabels.statusPartial, failed: healthLabels.statusFailed })[adminReadStatus]}</p><p className="text-[11px] text-ink-3">{adminDataLatencyMs == null ? '—' : `${healthLabels.latency}: ${adminDataLatencyMs} ms`}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{healthLabels.auditRpc}</p><p className={`mt-2 font-semibold ${auditError ? 'text-rose-400' : lastSuccessfulRefresh ? 'text-emerald-400' : auditLoading ? 'text-amber-400' : 'text-ink-3'}`}>{auditError ? (auditError.kind === 'missing_migration' ? healthLabels.unavailable : healthLabels.failed) : auditLoading ? healthLabels.statusChecking : lastSuccessfulRefresh ? healthLabels.available : healthLabels.statusNotChecked}</p><p className="text-[11px] text-ink-3">{latencyMs == null ? '—' : `${healthLabels.latency}: ${latencyMs} ms`}</p></div><div className="rounded-2xl bg-surface-2 p-4"><p className="text-xs text-ink-3">{({ vi: 'Tin hỗ trợ đã tải', en: 'Support tickets loaded', ru: 'Загруженные обращения', zh: '已加载支持请求' })[locale]}</p><p className="mt-2 font-semibold text-ink-1">{supportCount}</p></div></div>
      <p className="text-xs text-ink-3">{lastAdminDataRefresh ? `${healthLabels.lastAdmin}: ${formatDateTime(lastAdminDataRefresh)}` : healthLabels.statusNotChecked} · {lastSuccessfulRefresh ? `${healthLabels.lastAudit}: ${formatDateTime(lastSuccessfulRefresh)}` : healthLabels.auditNotChecked}</p>
    </div>
  );
}
