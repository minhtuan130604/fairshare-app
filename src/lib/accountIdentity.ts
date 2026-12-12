import { supabase } from './supabase';
import { ReadFlight } from './readFlight';
import { bounded } from '../store/saveQueue';
import { useAuthStore } from '../store/useAuthStore';
import { isValidUUID } from '../utils/isValidUUID';
import type { FriendIdentityProfile } from './socialCache';

let generation = 0;
let observing = false;
// Only owned-bill presentation reads opt in. Other identity consumers retain
// the existing fresh-read contract. Never cache payment or authorization data.
const presentationReads = new Map<string, { rows: FriendIdentityProfile[]; until: number }>();
const PRESENTATION_TTL_MS = 15_000;
const PRESENTATION_LIMIT = 32;

// Start lazily to avoid accessing AuthStore during module initialization.
export function captureIdentitySession() {
  if (!observing) {
    useAuthStore.subscribe((next, previous) => {
      if (next.user?.id !== previous.user?.id) {
        generation++;
        presentationReads.clear();
      }
    });
    observing = true;
  }
  const owner = useAuthStore.getState().user?.id;
  const epoch = generation;
  return { owner, epoch, current: () =>
    generation === epoch && useAuthStore.getState().user?.id === owner };
}

const identityReads = new ReadFlight<FriendIdentityProfile[]>();

export async function getAccountIdentities(accountIds: readonly string[], ownedBillPresentationId?: string): Promise<FriendIdentityProfile[]> {
  const session = captureIdentitySession();
  const client = supabase;
  if (!session.owner || !client) return [];
  const ids = [...new Set(accountIds.filter(isValidUUID).map(id => id.toLowerCase()))].sort();
  if (!ids.length) return [];
  const key = JSON.stringify([session.owner, session.epoch, ids]);
  const presentationKey = ownedBillPresentationId ? JSON.stringify([key, ownedBillPresentationId]) : '';
  if (presentationKey) {
    const now = Date.now();
    for (const [k, item] of presentationReads) {
      if (item.until <= now) presentationReads.delete(k);
    }
    const cached = presentationReads.get(presentationKey);
    if (cached && session.current()) return cached.rows;
  }
  const rows = await identityReads.run(key, async () => {
    const result = new Map<string, FriendIdentityProfile>();
    for (let offset = 0; offset < ids.length; offset += 100) {
      if (!session.current()) return [];
      const batch = ids.slice(offset, offset + 100);
      const allowed = new Set(batch);
      const { data, error } = await bounded(client.rpc('fairshare_get_account_identities', {
        p_account_ids: batch,
      }));
      if (!session.current()) return [];
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Invalid identity response');
      for (const value of data) {
        if (!value || typeof value !== 'object') continue;
        const row = value as Record<string, unknown>;
        if (typeof row.id !== 'string' || !allowed.has(row.id)) continue;
        result.set(row.id, {
          id: row.id,
          display_name: typeof row.display_name === 'string' ? row.display_name : null,
          username: typeof row.username === 'string' ? row.username : null,
          avatar_url: typeof row.avatar_url === 'string' && /^https:\/\//i.test(row.avatar_url) ? row.avatar_url : null,
        });
      }
    }
    return session.current() ? [...result.values()] : [];
  });
  if (!session.current()) return [];
  if (presentationKey) {
    if (presentationReads.size >= PRESENTATION_LIMIT) presentationReads.clear();
    presentationReads.set(presentationKey, { rows, until: Date.now() + PRESENTATION_TTL_MS });
  }
  return rows;
}
