import { describe, expect, it } from 'vitest';
import type { AdminUserRow } from '../../lib/adminModels';
import { filterAdminUsers, paginateAdminUsers } from './adminUserDirectory';

const now = Date.parse('2026-12-15T12:00:00Z');
const daysAgo = (days: number) => new Date(now - days * 86400000).toISOString();
const row = (id: string, extra: Partial<AdminUserRow> = {}): AdminUserRow => ({
  id, email: `${id}@example.test`, display_name: id, role: 'user', is_admin: false,
  created_at: daysAgo(10), last_sign_in_at: null, bill_count: 0, bills_count: 0,
  shared_count: 0, has_qr: false, ...extra,
});
const filters = { userSearch: '', userRole: 'all', userActivity: 'all', userSort: 'newest', locale: 'en' as const };

describe('Admin user directory', () => {
  it('combines normalized search with role and never-signed-in filters', () => {
    const users = [row('a', { display_name: 'ALICE', is_admin: true }), row('alice-member'), row('alice-active', { is_admin: true, last_sign_in_at: daysAgo(1) })];
    expect(filterAdminUsers(users, { ...filters, userSearch: ' ALIce ', userRole: 'admin', userActivity: 'never' }, now).map(u => u.id)).toEqual(['a']);
  });

  it('includes the seven-day boundary but excludes future, invalid and older sign-ins', () => {
    const users = [row('boundary', { last_sign_in_at: daysAgo(7) }), row('future', { last_sign_in_at: daysAgo(-1) }), row('invalid', { last_sign_in_at: 'invalid' }), row('old', { last_sign_in_at: daysAgo(8) }), row('never')];
    expect(filterAdminUsers(users, { ...filters, userActivity: 'recent' }, now).map(u => u.id)).toEqual(['boundary']);
  });

  it('sorts by bill count with a deterministic ID tie-break without mutating input', () => {
    const users = [row('b', { bills_count: 2 }), row('a', { bills_count: 2 }), row('c', { bills_count: 3 })];
    expect(filterAdminUsers(users, { ...filters, userSort: 'bills' }, now).map(u => u.id)).toEqual(['c', 'a', 'b']);
    expect(users.map(u => u.id)).toEqual(['b', 'a', 'c']);
  });

  it('clamps a stale page after filtering and preserves the empty first page', () => {
    const users = [row('a'), row('b'), row('c')];
    expect(paginateAdminUsers(users, 4, 2)).toEqual({ pageCount: 2, visiblePage: 2, pageStart: 2, visibleUsers: [users[2]] });
    expect(paginateAdminUsers([], 4, 2)).toEqual({ pageCount: 1, visiblePage: 1, pageStart: 0, visibleUsers: [] });
  });
});
