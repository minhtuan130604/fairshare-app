import { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
import { captureIdentitySession } from './accountIdentity';

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const session = captureIdentitySession();
  if (!session.owner || !supabase) throw new Error('Authentication required');
  const { data, error } = await bounded(supabase.rpc(name, args));
  if (!session.current()) throw new Error('Payment session changed');
  if (error) throw error;
  return data;
}

export async function readPaymentDetails(billId: string, transferKey: string): Promise<Record<string, string> | null> {
  const data = await call('fairshare_get_payment_details', { p_bill_id: billId, p_transfer_key: transferKey });
  if (data === null) return null;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid payment details');
  const source = data as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const key of ['bank_name', 'account_number', 'account_holder', 'phone_number', 'russia_bank', 'russia_account_holder', 'russia_qr_url']) {
    const value = source[key];
    if (typeof value === 'string' && (key !== 'russia_qr_url' || /^https:\/\//i.test(value))) result[key] = value;
  }
  return result;
}

export async function readPaymentPermissions(billId: string): Promise<string[]> {
  const data = await call('fairshare_get_payment_permissions', { p_bill_id: billId });
  if (!Array.isArray(data)) throw new Error('Invalid payment permissions');
  return data.flatMap(row => row && typeof row.payer_user_id === 'string' ? [row.payer_user_id] : []);
}

export async function setPaymentPermission(billId: string, payerUserId: string, allowed: boolean): Promise<void> {
  const data = await call('fairshare_set_payment_permission', { p_bill_id: billId, p_payer_user_id: payerUserId, p_allowed: allowed });
  if (data !== allowed) throw new Error('Unexpected permission result');
}
