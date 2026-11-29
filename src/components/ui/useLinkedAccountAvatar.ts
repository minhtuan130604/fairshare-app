/**
 * Display-only avatar resolver. Never matches an account by name or email.
 * A bill member is eligible ONLY when its verified userId/user_id is present.
 * No bill writes, profile writes, or payment changes.
 */
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const TTL_MS = 90_000;
type AvatarEntry = { url: string; until: number };
const cache = new Map<string, AvatarEntry>();
const inFlight = new Map<string, Promise<string>>();
const MAX_ENTRIES = 100;

async function getAccountAvatar(viewerId: string, linkedUserId: string): Promise<string> {
  const key = `${viewerId}|${linkedUserId}`;
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.url;
  const existing = inFlight.get(key);
  if (existing) return existing;
  if (!supabase) return '';

  const request = (async () => {
    // Profile RLS is respected: no service key, no bill JSON, no name matching.
    const { data, error } = await supabase
      .from('profiles')
      .select('id,avatar_url')
      .eq('id', linkedUserId)
      .maybeSingle();
    if (error) return '';
    const url = typeof data?.avatar_url === 'string' ? data.avatar_url.trim() : '';
    // Only use real image URLs for remote accounts. Legacy data: URLs remain fallback.
    const value = /^https:\/\//i.test(url) ? url : '';
    cache.set(key, { url: value, until: Date.now() + TTL_MS });
    if (cache.size > MAX_ENTRIES) {
      for (const [k, item] of cache) {
        if (item.until < Date.now() || cache.size > MAX_ENTRIES) cache.delete(k);
      }
    }
    return value;
  })();

  inFlight.set(key, request);
  try { return await request; } finally { inFlight.delete(key); }
}

export function useLinkedAccountAvatar(viewerId: string, linkedUserId: string) {
  const key = viewerId && linkedUserId ? `${viewerId}|${linkedUserId}` : '';
  const [result, setResult] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    if (!key) return;
    let mounted = true;
    const refresh = () => {
      void getAccountAvatar(viewerId, linkedUserId).then(url => {
        if (mounted) setResult({ key, url });
      }).catch(() => {
        if (mounted) setResult({ key, url: '' });
      });
    };
    refresh();
    // Focus checks use cache; no network while TTL is valid.
    window.addEventListener('focus', refresh);
    return () => { mounted = false; window.removeEventListener('focus', refresh); };
  }, [key, linkedUserId, viewerId]);

  return result?.key === key ? result.url : '';
}
