import { useEffect, useState } from 'react';
import { captureIdentitySession, getAccountIdentities } from '../../lib/accountIdentity';

const TTL_MS = 90_000;
const MAX_ENTRIES = 100;
const cache = new Map<string, { url: string; until: number }>();
const inFlight = new Map<string, Promise<string>>();
let cacheEpoch = -1;

async function getAccountAvatar(viewerId: string, linkedUserId: string): Promise<string> {
  const session = captureIdentitySession();
  if (!session.owner || session.owner !== viewerId) return '';
  if (cacheEpoch !== session.epoch) {
    cache.clear();
    inFlight.clear();
    cacheEpoch = session.epoch;
  }
  const key = `${viewerId}|${linkedUserId}`;
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.url;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const request = (async () => {
    const rows = await getAccountIdentities([linkedUserId]);
    if (!session.current()) return '';
    const value = rows[0]?.avatar_url || '';
    cache.set(key, { url: value, until: Date.now() + TTL_MS });
    for (const [k, item] of cache) {
      if (item.until <= Date.now() || cache.size > MAX_ENTRIES) cache.delete(k);
    }
    return value;
  })();
  inFlight.set(key, request);
  try { return await request; }
  finally { if (inFlight.get(key) === request) inFlight.delete(key); }
}

export function useLinkedAccountAvatar(viewerId: string, linkedUserId: string) {
  const key = viewerId && linkedUserId ? `${viewerId}|${linkedUserId}` : '';
  const [result, setResult] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!key) return;
    let mounted = true;
    const session = captureIdentitySession();
    const refresh = () => {
      void getAccountAvatar(viewerId, linkedUserId).then(url => {
        if (mounted && session.current()) setResult({ key, url });
      }).catch(() => {
        if (mounted && session.current()) setResult({ key, url: '' });
      });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { mounted = false; window.removeEventListener('focus', refresh); };
  }, [key, linkedUserId, viewerId]);
  return result?.key === key ? result.url : '';
}
