import { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
import { getPaymentSessionEpoch, invalidateSecureLedger } from './securePayments';
import { createFinancialPaymentClient, type FinancialPaymentTransport } from './financialPaymentClient';

// Independent flags: the existing Payment API V2 flags must not activate Financial V2.
export const financialPaymentV2Preview = import.meta.env.VITE_FINANCIAL_PAYMENT_V2_PREVIEW === 'true';
export const financialPaymentV2Actions = financialPaymentV2Preview && import.meta.env.VITE_FINANCIAL_PAYMENT_V2_ACTIONS === 'true';

const client = createFinancialPaymentClient({
  previewEnabled: financialPaymentV2Preview,
  actionsEnabled: financialPaymentV2Actions,
  getSessionEpoch: getPaymentSessionEpoch,
  async getAccountId() {
    if (!supabase) throw new Error('Supabase unavailable');
    const { data, error } = await bounded(supabase.auth.getSession());
    if (error) throw error;
    return data.session?.user.id ?? null;
  },
  async read(billId) {
    if (!supabase) throw new Error('Supabase unavailable');
    const { data, error } = await bounded(supabase.rpc('fairshare_get_financial_payment_ledger_v2', { p_bill_id: billId }));
    if (error) throw error;
    return data;
  },
  async write(args) {
    if (!supabase) throw new Error('Supabase unavailable');
    try {
      const { data, error } = await supabase.rpc('fairshare_set_financial_payment_status_v2', args);
      if (error) throw error;
      return data;
    } finally {
      invalidateSecureLedger(args.p_bill_id);
    }
  },
} satisfies FinancialPaymentTransport);

export const readFinancialPaymentLedger = client.read;
export const writeFinancialPayment = client.write;
export const invalidateFinancialPaymentLedger = client.invalidate;
