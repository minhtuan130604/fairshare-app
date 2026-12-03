import { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
let cacheGeneration = 0;

export const SOCIAL_CACHE_TTL_MS = 60_000; // Keep friend/profile search fresh without polling.

export interface FriendIdentityProfile {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

type CachedValue<T> = { value: T; cachedAt: number };

let cachedFriendships: CachedValue<Record<string, any>[]> | null = null;
let cachedFriendProfiles: CachedValue<FriendIdentityProfile[]> | null = null;
let friendshipsRequest: Promise<Record<string, any>[]> | null = null;
let friendProfilesRequest: Promise<FriendIdentityProfile[]> | null = null;

function isFresh<T>(entry: CachedValue<T> | null): entry is CachedValue<T> {
  return Boolean(entry && Date.now() - entry.cachedAt < SOCIAL_CACHE_TTL_MS);
}

export function getCachedFriendships(): Promise<Record<string, any>[]> {
  if (isFresh(cachedFriendships)) return Promise.resolve(cachedFriendships.value);
  if (friendshipsRequest) return friendshipsRequest;
  const generation = cacheGeneration;
  friendshipsRequest = (async () => {
    if (!supabase) return [];
    const { data, error } = await bounded(supabase.from('friendships').select('id, user_id, friend_id, friend_email, status, created_at').order('created_at', { ascending: false }));
    if (generation !== cacheGeneration) return [];
    if (error) throw error;
    const rows = (data ?? []) as Record<string, any>[];
    cachedFriendships = { value: rows, cachedAt: Date.now() };
    return rows;
  })().finally(() => { if (generation === cacheGeneration) friendshipsRequest = null; });
  return friendshipsRequest;
}

export function getCachedFriendProfiles(): Promise<FriendIdentityProfile[]> {
  if (isFresh(cachedFriendProfiles)) return Promise.resolve(cachedFriendProfiles.value);
  if (friendProfilesRequest) return friendProfilesRequest;
  const generation = cacheGeneration;
  friendProfilesRequest = (async () => {
    if (!supabase) return [];
    const { data, error } = await bounded(supabase.rpc('fairshare_get_friend_profiles'));
    if (generation !== cacheGeneration) return [];
    if (error) throw error;
    const rows: FriendIdentityProfile[] = [];
    for (const value of Array.isArray(data) ? data : []) {
      if (!value || typeof value !== 'object' || typeof (value as Record<string, unknown>).id !== 'string') continue;
      const row = value as Record<string, unknown>;
      if (row.display_name !== null && row.display_name !== undefined && typeof row.display_name !== 'string') continue;
      if (row.username !== null && row.username !== undefined && typeof row.username !== 'string') continue;
      if (row.avatar_url !== null && row.avatar_url !== undefined && typeof row.avatar_url !== 'string') continue;
      rows.push({
        id: row.id as string,
        display_name: typeof row.display_name === 'string' ? row.display_name : null,
        username: typeof row.username === 'string' ? row.username : null,
        avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
      });
    }
    cachedFriendProfiles = { value: rows, cachedAt: Date.now() };
    return rows;
  })().finally(() => { if (generation === cacheGeneration) friendProfilesRequest = null; });
  return friendProfilesRequest;
}

export function invalidateSocialCache(): void {
  cacheGeneration++;
  friendshipsRequest = null; friendProfilesRequest = null;
  cachedFriendships = null;
  cachedFriendProfiles = null;
}
