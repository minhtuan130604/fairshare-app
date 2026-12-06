import type { supabase } from './supabase';
import { bounded } from '../store/saveQueue';

export const ADMIN_AUDIT_LIMIT = 100;

export interface AdminAuditEvent {
  id: string;
  occurred_at: string;
  actor_id: string | null;
  action: string;
  target_id: string | null;
  recipient_count: number | null;
}

export type AdminAuditErrorKind = 'missing_migration' | 'permission' | 'network' | 'unknown';

export class AdminAuditError extends Error {
  readonly kind: AdminAuditErrorKind;

  constructor(kind: AdminAuditErrorKind, message: string) {
    super(message);
    this.kind = kind;
    this.name = 'AdminAuditError';
  }
}

function classifyAuditError(error: unknown): AdminAuditError {
  const value = error as { code?: string; message?: string } | null;
  const code = value?.code ?? '';
  const message = value?.message ?? 'Audit request failed';
  if (code === 'PGRST202' || code === '42P01' || code === '42883' || /does not exist|undefined function|schema cache/i.test(message)) {
    return new AdminAuditError('missing_migration', message);
  }
  if (code === '42501' || /permission|not authorized|forbidden|row-level security/i.test(message)) {
    return new AdminAuditError('permission', message);
  }
  if (/network|fetch|timeout|offline|failed to|abort/i.test(message)) {
    return new AdminAuditError('network', message);
  }
  return new AdminAuditError('unknown', message);
}

export async function readRecentAdminAudit(client: NonNullable<typeof supabase>, current: () => boolean): Promise<AdminAuditEvent[] | null> {
  if (!current()) return null;
  let result: { data: unknown; error: unknown };
  try {
    result = await bounded(client.rpc('fairshare_admin_audit_recent', { p_limit: ADMIN_AUDIT_LIMIT }));
  } catch (error) {
    if (!current()) return null;
    throw classifyAuditError(error);
  }
  if (!current()) return null;
  if (result.error) {
    if (!current()) return null;
    throw classifyAuditError(result.error);
  }
  if (!current()) return null;
  if (!Array.isArray(result.data)) throw new AdminAuditError('unknown', 'Audit response was not a list');
  return result.data.map((row) => {
    const value = row as Record<string, unknown>;
    return {
      id: String(value.id ?? ''),
      occurred_at: String(value.occurred_at ?? ''),
      actor_id: value.actor_id == null ? null : String(value.actor_id),
      action: String(value.action ?? 'unknown'),
      target_id: value.target_id == null ? null : String(value.target_id),
      recipient_count: value.recipient_count == null ? null : Number(value.recipient_count),
    };
  });
}

export function auditRequestError(error: unknown): AdminAuditError {
  return error instanceof AdminAuditError ? error : classifyAuditError(error);
}
