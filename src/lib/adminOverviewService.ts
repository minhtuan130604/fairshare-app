import type { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
import { normalizeOverviewStats, normalizeUserRow, type SupportMessage } from './adminModels';

// Read privileged data only while the initiating admin session remains current.
// A stale request returns null before any further query or UI commit.
export async function readAdminOverview(client: NonNullable<typeof supabase>, current: () => boolean, pendingMessages: number) {
  const { data: allowed, error: authError } = await bounded(client.rpc('is_app_admin'));
  if (!current()) return null;
  if (authError || allowed !== true) throw new Error('Admin authorization required');
  const { data: rpcStats, error: statsErr } = await bounded(client.rpc('get_admin_overview_stats'));
  if (!current()) return null;
  const { data: rpcUsers, error: usersErr } = await bounded(client.rpc('get_admin_users_list_v2'));
  if (!current()) return null;
  if (usersErr || !Array.isArray(rpcUsers)) throw new Error('Admin users unavailable');
  const { data: messagesData, error: messagesError } = await bounded(client
    .from('support_messages').select('*').order('created_at', { ascending: false }));
  if (!current()) return null;
  if (messagesError || !Array.isArray(messagesData)) throw new Error('Support messages unavailable');
  const { data: stillAllowed, error: recheckError } = await bounded(client.rpc('is_app_admin'));
  if (!current()) return null;
  if (recheckError || stillAllowed !== true) throw new Error('Admin authorization required');
  const rawStats = Array.isArray(rpcStats) ? rpcStats[0] : rpcStats;
  return {
    users: (rpcUsers as Array<Record<string, unknown>>).map(normalizeUserRow),
    messages: messagesData as SupportMessage[],
    stats: { ...normalizeOverviewStats((rawStats ?? {}) as Record<string, unknown>, pendingMessages), pendingMessages: messagesData.filter(row => row.status === 'pending').length },
    statsUnavailable: Boolean(statsErr || !rawStats),
  };
}
