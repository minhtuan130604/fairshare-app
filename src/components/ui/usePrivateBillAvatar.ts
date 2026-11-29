/**
 * P0.6-F6C: resolve an archived avatar in the currently opened bill.
 * Does not fetch full bill JSON, does not alter payment, does not fetch for normal URLs.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Member } from '../../types/bill';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { supabase } from '../../lib/supabase';

const PRIVATE_REF = /^bill-avatar:[a-f0-9]{64}$/;
const TTL_MS = 110_000; // shorter than the signed URL's 120s
const cache = new Map<string, { url: string; until: number }>();
const inFlight = new Map<string, Promise<string>>();
const MAX_ENTRIES = 128;

async function getUrl(key: string, billId: string, memberIndex: number): Promise<string> {
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.url;
  if (!supabase) throw new Error('Supabase unavailable');
  const pending = inFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    const { data, error } = await supabase.functions.invoke('fairshare-private-avatar', {
      body: { billId, memberIndex },
    });
    if (error || typeof data?.url !== 'string' || !data.url.startsWith('https://')) {
      throw new Error('Archive avatar unavailable');
    }
    const lifetime = typeof data.expiresIn === 'number'
      ? Math.min(TTL_MS, Math.max(0, (data.expiresIn - 10) * 1000))
      : TTL_MS;
    if (lifetime < 1_000) throw new Error('Archive avatar URL expired');
    cache.set(key, { url: data.url, until: Date.now() + lifetime });
    if (cache.size > MAX_ENTRIES) {
      for (const [k, item] of cache) {
        if (item.until < Date.now() || cache.size > MAX_ENTRIES) cache.delete(k);
      }
    }
    return data.url as string;
  })();
  inFlight.set(key, task);
  try { return await task; } finally { inFlight.delete(key); }
}

/** Never grant a URL solely from a hash. Server checks the bill and index. */
export function usePrivateBillAvatar(reference: string, member?: Member | null) {
  const bill = useBillStore(s => s.currentBill);
  const viewerId = useAuthStore(s => s.user?.id ?? '');
  const [result, setResult] = useState<{ key: string; url: string } | null>(null);

  const lookup = useMemo(() => {
    if (!viewerId || !bill?.id || !member || !PRIVATE_REF.test(reference)) return null;
    // The member must be identifiable inside this exact bill.
    const same = bill.members.findIndex(m =>
      m.id === member.id && m.avatar_url === reference
    );
    if (same < 0) return null;
    // Same hash in a bill may share a signed URL, but access is still checked server-side.
    const canonicalIndex = bill.members.findIndex(m => m.avatar_url === reference);
    if (canonicalIndex < 0) return null;
    const key = `${viewerId}|${bill.id}|${reference}`;
    return { key, billId: bill.id, memberIndex: canonicalIndex };
  }, [bill, viewerId, member, reference]);

  useEffect(() => {
    let mounted = true;
    if (!lookup) return () => { mounted = false; };
    void getUrl(lookup.key, lookup.billId, lookup.memberIndex)
      .then(url => { if (mounted) setResult({ key: lookup.key, url }); })
      .catch(() => { if (mounted) setResult(null); });
    return () => { mounted = false; };
  }, [lookup]);

  return {
    url: lookup && result?.key === lookup.key ? result.url : '',
    invalidate: () => { if (lookup) cache.delete(lookup.key); },
  };
}
