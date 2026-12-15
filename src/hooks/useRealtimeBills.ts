import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { applyInactiveOwnedBillRealtime, captureBillSession, isBillSessionCurrent, refreshCleanActiveLegacyBill, resumeActiveLegacySave, useBillStore } from '../store/useBillStore';
import { useLocale } from './useLocale';
import { isRedundantBillUpdate } from '../utils/realtimeBillSnapshot';
import { createRealtimeRefresh } from '../lib/realtimeRefresh';

export function useRealtimeBills() {
  // Depend on identity, not an auth user object that may be replaced on refresh.
  const userId = useAuthStore((state) => state.user?.id);
  const fetchUserBills = useBillStore((state) => state.fetchUserBills);
  const { locale } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;

  useEffect(() => {
    if (!userId || !supabase) return;

    let active = true;
    const session = captureBillSession();
    const valid = () => active && isBillSessionCurrent(session, userId);
    const refresh = createRealtimeRefresh(valid, () => fetchUserBills(true).then(() => valid() ? refreshCleanActiveLegacyBill() : undefined));
    const { queueRefresh } = refresh;

    // Received bills cannot subscribe to raw bill rows after owner-only RLS.
    // Revalidate known shares while visible, including missed DELETE events.
    const refreshReceived = () => {
      if (!valid() || document.visibilityState === 'hidden') return;
      const state = useBillStore.getState();
      if (!state.sharedBills.length && !state.currentBill?.isSharedBill) return;
      // Polling/resume are hints, not new mutations. Do not queue another
      // fetch behind one already scheduled or running. Realtime events still
      // use queueRefresh directly and retain their trailing refresh.
      if (refresh.busy() || state.historyFetchState === 'loading') return;
      if (refresh.recentlyStarted(19_000)) return;
      queueRefresh();
    };
    const sharedRefreshTimer = setInterval(refreshReceived, 20_000);
    document.addEventListener('visibilitychange', refreshReceived);
    window.addEventListener('focus', refreshReceived);
    const stageCas = import.meta.env.MODE === 'financial-staging' && import.meta.env.VITE_LEGACY_CAS_R22 === 'true';
    const resumeOwned = () => { if (stageCas && valid()) queueRefresh(); };
    const reconnectOwned = () => {
      if (!stageCas || !valid()) return;
      void resumeActiveLegacySave().finally(resumeOwned);
    };
    if (stageCas) window.addEventListener('online', reconnectOwned);

    // Lắng nghe cả share mới/xóa và thay đổi xác nhận chuyển khoản của các bill.
    const channel = supabase
      .channel(`realtime-bills-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'bill_shares',
          filter: `receiver_id=eq.${userId}`,
        },
        async () => {
          // Tự động tải lại danh sách hóa đơn
          if (!valid()) return;
          queueRefresh();
          if (!valid()) return;

          const message =
            localeRef.current === 'en'
              ? 'You just received a new shared bill!'
              : localeRef.current === 'ru'
                ? 'Вам пришел новый общий счёт!'
                : localeRef.current === 'zh'
                  ? '您刚刚收到了一张新的共享账单！'
                  : 'Bạn vừa nhận được một hóa đơn được chia sẻ!';

          // Hiển thị thông báo trình duyệt / in-app alert nhẹ
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('FairShare', { body: message });
          } else {
            console.log('[FairShare Realtime]:', message);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'bill_shares',
          filter: `receiver_id=eq.${userId}`,
        },
        () => {
          if (valid()) queueRefresh();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bill_shares',
          filter: `sender_id=eq.${userId}`,
        },
        () => {
          if (valid()) queueRefresh();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bills',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (!valid()) return;
          // This owner-bill UPDATE is already represented byte-for-byte (as
          // structured JSON) in our local store. Fetching all owned/shared
          // bills again would be redundant. Any missing/mismatched field,
          // including an unobserved payment confirmation, falls back to the
          // existing full refresh, preserving cross-device correctness.
          if (isRedundantBillUpdate(payload, useBillStore.getState(), userId)) return;
          // A complete update for an inactive, clean owned bill can be applied
          // directly to History. Active/dirty/partial payloads stay on the
          // existing safe full-refresh path.
          if (applyInactiveOwnedBillRealtime(payload, userId)) return;
          queueRefresh();
        }
      )
      .subscribe(status => {
        if (status !== 'SUBSCRIBED') return;
        resumeOwned();
      });

    return () => {
      active = false;
      refresh.dispose();
      clearInterval(sharedRefreshTimer);
      document.removeEventListener('visibilitychange', refreshReceived);
      window.removeEventListener('focus', refreshReceived);
      window.removeEventListener('online', reconnectOwned);
      void supabase?.removeChannel(channel);
    };
  }, [userId, fetchUserBills]);
}