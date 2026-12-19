import { captureIdentitySession } from '../../lib/accountIdentity';
import { supabase } from '../../lib/supabase';
import { bounded } from '../../store/saveQueue';
import type { GuideKind } from './pipGuideCopy';

const kinds = ['single', 'group', 'reports'] as const;
type Eligibility = Record<GuideKind, boolean>;
const statusRpc = 'fairshare_get_first_sign_in_guide_status';
let cache: { scope: string; status?: Eligibility } | undefined;

// The session_id claim is used only to scope a UI cache, never to authorize writes.
export function guideSessionId(token: string | undefined): string | undefined {
  try {
    if (!token) return undefined;
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const id = payload.session_id;
    return typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ? id : undefined;
  } catch { return undefined; }
}

export const guideEligibilityScope = (owner: string, epoch: number, sessionId?: string) =>
  `${owner}:${epoch}:${sessionId ?? ''}`;

export const guideEligibilityIsCurrent = (scope: string, sessionId?: string) => !sessionId || cache?.scope === scope;

export function prefetchGuideEligibility(owner: string | undefined, epoch: number, sessionId?: string) {
  const client = supabase;
  if (!owner || !sessionId || !client) { cache = undefined; return Promise.resolve(); }
  const identity = captureIdentitySession();
  if (identity.owner !== owner || identity.epoch !== epoch) return Promise.resolve();
  const scope = guideEligibilityScope(owner, epoch, sessionId);
  if (cache?.scope === scope) return Promise.resolve();
  const entry: NonNullable<typeof cache> = { scope };
  cache = entry;
  return Promise.resolve().then(async () => {
    if (!identity.current() || cache !== entry) return;
    const { data, error } = await bounded(client.rpc(statusRpc));
    if (!identity.current() || cache !== entry || error || !data ||
        typeof data !== 'object' || !kinds.every(kind => typeof data[kind] === 'boolean')) return;
    entry.status = { single: data.single, group: data.group, reports: data.reports };
  }).catch(() => { /* Missing RPC, offline or invalid response: use confirmed claim path. */ });
}

// Coordinate same-origin tabs using Web Locks. Storage is only a veto on the
// optimistic path, never evidence of server eligibility. No lock/storage =>
// conservatively wait for the existing atomic server claim.
export async function claimWithGuideEligibility(
  scope: string, sessionId: string | undefined, kind: GuideKind,
  current: () => boolean, showEarly: () => void, claim: () => Promise<boolean>,
): Promise<boolean> {
  if (!current()) return false;
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!sessionId || !locks) return claim();
  const key = `fairshare:guide-attempt:${sessionId}:${kind}`;
  let entered = false;
  try {
    return await locks.request(key, async () => {
      entered = true;
      if (!current()) return false;
      let early = false;
      try {
        if (localStorage.getItem(key) === null) {
          localStorage.setItem(key, '1');
          early = cache?.scope === scope && cache.status?.[kind] === true;
        }
      } catch { /* Storage restricted: await the authoritative claim. */ }
      if (early) showEarly();
      return claim();
    });
  } catch (error) {
    // Never retry a claim that already started inside the lock.
    if (entered) throw error;
    return current() ? claim() : false;
  }
}
