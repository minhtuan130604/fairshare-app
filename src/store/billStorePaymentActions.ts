import type { BillState, BillStoreGet, BillStoreSet } from './billStoreTypes';
import type { BillSession } from '../types/bill';
import { useAuthStore } from './useAuthStore';
import { isVersionedBill } from '../utils/billFinancialLifecycle';
import { withBillInHistory } from './billSnapshot';

type PaymentActionDependencies = {
  get: BillStoreGet;
  set: BillStoreSet;
};

type PaymentActions = Pick<BillState, 'toggleTransferSettled' | 'updateTransferConfirmation'>;

export function createBillPaymentActions(deps: PaymentActionDependencies): PaymentActions {
  const { get, set } = deps;
  const guestPaymentBill = (transferKey: string): BillSession | null => {
    const { currentBill, persistenceOwner, persistenceHydration } = get();
    if (useAuthStore.getState().user || persistenceHydration !== 'ready' ||
        persistenceOwner?.kind !== 'guest' || !currentBill ||
        isVersionedBill(currentBill) || currentBill.user_id || currentBill.isSharedBill || !transferKey) return null;
    return currentBill;
  };
  return {
    toggleTransferSettled: (transferKey: string) => {
      if (!guestPaymentBill(transferKey)) return;
      set((state) => {
        if (!state.currentBill) return state;
        const currentSettled = Array.isArray(state.currentBill.settled_transfers)
          ? state.currentBill.settled_transfers
          : [];
        const exists = currentSettled.includes(transferKey);
        const updatedSettled = exists
          ? currentSettled.filter((k) => k !== transferKey)
          : [...currentSettled, transferKey];
        const updatedBill = {
          ...state.currentBill,
          settled_transfers: updatedSettled,
        };
        const updatedHistory = state.history.map((b) =>
          b.id === updatedBill.id ? updatedBill : b
        );
        return {
          currentBill: updatedBill,
          history: updatedHistory,
        };
      });
    },

    updateTransferConfirmation: async (transferKey: string, role: 'payer' | 'receiver') => {
      const currentBill = guestPaymentBill(transferKey);
      if (!currentBill) return;

      const current = currentBill.transfer_confirmations?.[transferKey] ?? {
        payerConfirmed: false,
        receiverConfirmed: false,
      };

      // Payer báo chuyển tiền lần đầu; bấm lại để hủy toàn bộ handshake.
      // Khi payer hủy, receiver luôn bị đưa về trạng thái chưa xác nhận.
      const newConfirmation =
        role === 'payer'
          ? {
              payerConfirmed: !current.payerConfirmed,
              receiverConfirmed: false,
            }
          : {
              ...current,
              receiverConfirmed: !current.receiverConfirmed,
            };

      const updatedConfirmations = {
        ...(currentBill.transfer_confirmations ?? {}),
        [transferKey]: newConfirmation,
      };

      const currentSettled = Array.isArray(currentBill.settled_transfers)
        ? currentBill.settled_transfers
        : [];

      const isSettled = newConfirmation.payerConfirmed && newConfirmation.receiverConfirmed;

      const settledTransfers = isSettled
        ? currentSettled.includes(transferKey)
          ? currentSettled
          : [...currentSettled, transferKey]
        : currentSettled.filter((k) => k !== transferKey);





      const updatedBill: BillSession = {
        ...currentBill,
        transfer_confirmations: updatedConfirmations,
        settled_transfers: settledTransfers,
      };

      // Cập nhật State cục bộ ngay lập tức
      set((state) => ({
        currentBill: updatedBill,
        history: withBillInHistory(state, updatedBill),
      }));

    },


  };
}
