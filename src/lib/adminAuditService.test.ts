import { describe, expect, it, vi } from 'vitest';
import { ADMIN_AUDIT_LIMIT, readRecentAdminAudit } from './adminAuditService';

const event = { id: 'e1', occurred_at: '2026-01-01T00:00:00Z', actor_id: 'a1', action: 'broadcast_sent', target_id: null, recipient_count: 3 };
const client = (result: unknown) => ({ rpc: vi.fn().mockResolvedValue(result) }) as never;

describe('admin audit service', () => {
  it('requests the bounded recent RPC and normalizes safe fields', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [event], error: null });
    const result = await readRecentAdminAudit({ rpc } as never, () => true);
    expect(rpc).toHaveBeenCalledWith('fairshare_admin_audit_recent', { p_limit: ADMIN_AUDIT_LIMIT });
    expect(result).toEqual([event]);
  });

  it('returns null when a successful response becomes stale after the request starts', async () => {
    let current = true;
    let resolve!: (value: { data: unknown; error: unknown }) => void;
    const pending = new Promise<{ data: unknown; error: unknown }>((res) => { resolve = res; });
    const request = readRecentAdminAudit({ rpc: vi.fn().mockReturnValue(pending) } as never, () => current);
    current = false;
    resolve({ data: [event], error: null });
    await expect(request).resolves.toBeNull();
  });

  it('returns null when a rejected response becomes stale after the request starts', async () => {
    let current = true;
    let reject!: (reason: unknown) => void;
    const pending = new Promise<{ data: unknown; error: unknown }>((_resolve, rej) => { reject = rej; });
    const request = readRecentAdminAudit({ rpc: vi.fn().mockReturnValue(pending) } as never, () => current);
    current = false;
    reject(new Error('network timeout'));
    await expect(request).resolves.toBeNull();
  });

  it('classifies missing migration and permission failures', async () => {
    await expect(readRecentAdminAudit(client({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }), () => true)).rejects.toMatchObject({ kind: 'missing_migration' });
    await expect(readRecentAdminAudit(client({ data: null, error: { code: '42501', message: 'permission denied' } }), () => true)).rejects.toMatchObject({ kind: 'permission' });
    await expect(readRecentAdminAudit(client({ data: null, error: { message: 'network timeout' } }), () => true)).rejects.toMatchObject({ kind: 'network' });
  });
});
