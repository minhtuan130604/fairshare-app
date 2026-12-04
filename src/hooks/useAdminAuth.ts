import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { captureIdentitySession } from '../lib/accountIdentity';
import { bounded } from '../store/saveQueue';

export function useAdminAuth() {
  const { user, isTransitioning } = useAuthStore();
  const owner = user?.id;
  const epoch = captureIdentitySession().epoch;
  const [verified, setVerified] = useState<{ session: ReturnType<typeof captureIdentitySession>; allowed: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    setVerified(null);
    const session = captureIdentitySession();
    const client = supabase;
    if (!owner || isTransitioning || !client || session.owner !== owner) return;
    void (async () => {
      let allowed = false;
      try {
        const { data, error } = await bounded(client.rpc('is_app_admin'));
        allowed = !error && data === true;
      } catch { /* Fail closed on network errors. */ }
      if (live && session.current() && !useAuthStore.getState().isTransitioning) {
        setVerified({ session, allowed });
      }
    })();
    return () => { live = false; };
  }, [owner, epoch, isTransitioning]);

  const valid = Boolean(owner && !isTransitioning && verified?.session.owner === owner && verified.session.current());
  return { isAdmin: valid && verified?.allowed === true, loading: Boolean(owner && (isTransitioning || (supabase && !valid))) };
}