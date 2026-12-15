import { RefreshCw } from 'lucide-react';
import type { AdminAuditError, AdminAuditEvent } from '../../lib/adminAuditService';

export type AuditActionFilter = 'all' | 'broadcast_sent' | 'support_replied' | 'user_deleted' | 'admin_granted' | 'admin_revoked' | 'support_triaged';

interface AdminAuditPanelProps {
  auditLabels: { title: string; search: string; action: string; all: string; refresh: string; scope: string; empty: string; loading: string; migration: string; permission: string; network: string; unknown: string; actor: string; target: string; recipients: string; unknownAction: string };
  auditLoading: boolean;
  refreshAudit: () => Promise<void>;
  auditSearch: string;
  setAuditSearch: (value: string) => void;
  auditAction: AuditActionFilter;
  setAuditAction: (value: AuditActionFilter) => void;
  auditActionLabel: (action: string) => string;
  auditError: AdminAuditError | null;
  filteredAuditEvents: AdminAuditEvent[];
  formatDateTime: (iso: string | number | null) => string;
  timeLabel: string;
}

export function AdminAuditPanel({
  auditLabels,
  auditLoading,
  refreshAudit,
  auditSearch,
  setAuditSearch,
  auditAction,
  setAuditAction,
  auditActionLabel,
  auditError,
  filteredAuditEvents,
  formatDateTime,
  timeLabel,
}: AdminAuditPanelProps) {
  return (
    <div className="admin-center__panel rounded-2xl border border-line bg-surface space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-4">
        <div><h2 className="text-base font-bold text-ink-1">{auditLabels.title}</h2><p className="text-xs text-ink-3">{auditLabels.scope}</p></div>
        <button type="button" onClick={() => void refreshAudit()} disabled={auditLoading} className="btn btn-secondary text-xs inline-flex items-center gap-1.5"><RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} />{auditLabels.refresh}</button>
      </div>
      <div className="admin-center__audit-filters"><input className="field text-xs" aria-label={auditLabels.search} placeholder={auditLabels.search} value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} /><select className="field text-xs" aria-label={auditLabels.action} value={auditAction} onChange={(e) => setAuditAction(e.target.value as AuditActionFilter)}><option value="all">{auditLabels.all}</option><option value="broadcast_sent">{auditActionLabel('broadcast_sent')}</option><option value="support_replied">{auditActionLabel('support_replied')}</option><option value="user_deleted">{auditActionLabel('user_deleted')}</option>{(['admin_granted', 'admin_revoked', 'support_triaged'] as const).map(action => <option key={action} value={action}>{auditActionLabel(action)}</option>)}</select></div>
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
  );
}
