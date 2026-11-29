import { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
let cacheGeneration = 0;

export const SOCIAL_CACHE_TTL_MS = 60_000; // Keep friend/profile search fresh without polling.

type CachedValue<T> = { value: T; cachedAt: number };

let cachedFriendships: CachedValue<Record<string, any>[]> | null = null;
let cachedFriendProfiles: CachedValue<Record<string, any>[]> | null = null;
let friendshipsRequest: Promise<Record<string, any>[]> | null = null;
let friendProfilesRequest: Promise<Record<string, any>[]> | null = null;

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

/** Profiles danh bạ dùng một payload đầy đủ để các màn hình dùng chung một request. */
export function getCachedFriendProfiles(): Promise<Record<string, any>[]> {
  if (isFresh(cachedFriendProfiles)) return Promise.resolve(cachedFriendProfiles.value);
  if (friendProfilesRequest) return friendProfilesRequest;
  const generation = cacheGeneration;
  friendProfilesRequest = (async () => {
    if (!supabase) return [];
    const { data, error } = await bounded(supabase.from('profiles').select('id, display_name, username, avatar_url, bank_name, account_number, account_holder, phone_number, russia_bank, russia_account_holder, russia_qr_url, custom_qr_url'));
    if (generation !== cacheGeneration) return [];
    if (error) throw error;
    const rows = (data ?? []) as Record<string, any>[];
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
