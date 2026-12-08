import { useEffect } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { supabase } from '../lib/supabase';
import { captureIdentitySession } from '../lib/accountIdentity';
import { createAdminExpansionService } from '../lib/adminExpansionService';
import { startActivityRecording } from '../lib/activityRecording';

export function useActivityRecording() {
  const user = useAuthStore(s => s.user);
  const transitioning = useAuthStore(s => s.isTransitioning);
  const verified = !!user?.email_confirmed_at && user.is_anonymous !== true;
  useEffect(() => {
    if (!verified || !user?.id || transitioning || !supabase) return;
    const session = captureIdentitySession();
    const service = createAdminExpansionService(supabase, session.current);
    const key = `fairshare_activity_day_${user.id}`;
    const record = async () => {
      const day = new Date().toISOString().slice(0, 10);
      try { if (sessionStorage.getItem(key) === day) return false; } catch { /* Server deduplicates when storage is unavailable. */ }
      const inserted = await service.recordActivity();
      if (session.current()) {
        try { sessionStorage.setItem(key, day); } catch { /* No local persistence requirement. */ }
      }
      return inserted;
    };
    return startActivityRecording({ record, current: session.current });
  }, [user?.id, verified, transitioning]);
}
