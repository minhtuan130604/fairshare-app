import { useEffect, useRef } from 'react';
import { captureBillHydrationGuard, applyRemoteBillUpdate, captureBillSession, isBillSessionCurrent, useBillStore } from '../store/useBillStore';
import { supabase } from '../lib/supabase';
import { isVersionedBill } from '../utils/billFinancialLifecycle';
import type { BillSession } from '../types/bill';

// Exactly one active owned-bill listener; never mount this in desktop/mobile children.
export function useOwnedBillRealtime(currentBill: BillSession | null | undefined, userId: string | undefined) {
  // Lắng nghe Realtime trực tiếp cho hóa đơn đang mở
  const currentBillId = currentBill?.id;
  const activeOwnedBill = Boolean(currentBill && !currentBill.isSharedBill && currentBill.user_id === userId);
  // Keep the mutation guard fresh without tearing down Realtime on every edit.
  const hydrationGuardRef = useRef(captureBillHydrationGuard());
  hydrationGuardRef.current = captureBillHydrationGuard();
  useEffect(() => {
    if (!currentBillId || !userId || !supabase || !activeOwnedBill) return;

    const client = supabase;
    let active = true;
    const session = captureBillSession();
    const channel = client
      .channel(`bill-transfer-${currentBillId}`)
      // Never hydrate financial state from client-originated broadcast payloads.
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bills',
          filter: `id=eq.${currentBillId}`,
        },
        (payload: any) => {
          if (!active || !isBillSessionCurrent(session, userId) || !hydrationGuardRef.current()) return;
          if (payload.new?.id !== currentBillId || payload.new?.user_id !== userId) return;
          const raw = payload.new?.data || payload.new || {};
          // Versioned documents cannot consume legacy payment handshakes.
          if (isVersionedBill(raw) || isVersionedBill(useBillStore.getState().currentBill)) return;
          const newConfirmations =
            raw.transfer_confirmations || payload.new?.transfer_confirmations;
          const newSettled = Array.isArray(raw.settled_transfers)
            ? raw.settled_transfers
            : payload.new?.settled_transfers;


          if (newConfirmations !== undefined || newSettled !== undefined) {
            applyRemoteBillUpdate((state) => {
              if (!state.currentBill || state.currentBill.id !== currentBillId || state.currentBill.isSharedBill || state.currentBill.user_id !== userId) return state;
              const nextBill = {
                ...state.currentBill,
                transfer_confirmations: newConfirmations ?? state.currentBill.transfer_confirmations,
                settled_transfers: newSettled ?? state.currentBill.settled_transfers,
              };
              return {
                currentBill: nextBill,
                history: state.history.map((bill) => bill.id === currentBillId ? nextBill : bill),
                sharedBills: state.sharedBills.map((bill) => bill.id === currentBillId ? { ...bill, ...nextBill } : bill),
              };
            });
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [currentBillId, userId, activeOwnedBill]);
}
