import { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
import { captureIdentitySession } from './accountIdentity';
import { paymentV2Preview, paymentV2Actions } from './paymentReviewV2';
import { ReadFlight } from './readFlight';

const permissionReads = new ReadFlight<unknown>();
const permissionWrites = new Set<string>();
function isAccessDenied(error: unknown, message: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '42501'
    && 'message' in error && error.message === message);
}
export function isPayerBillAccessDenied(error: unknown): boolean {
  return isAccessDenied(error, 'Payer has no bill access');
}
export function isViewerBillAccessDenied(error: unknown): boolean {
  return isAccessDenied(error, 'No access to this bill');
}
function versioned(name: string, revisionToken?: string) {
  if (paymentV2Preview) {
    if (!paymentV2Actions || !revisionToken) throw new Error('Payment actions unavailable');
    return { name: `${name}_v2`, args: { p_revision_token: revisionToken } };
  }
  if (revisionToken) throw new Error('Payment version mismatch');
  return { name, args: {} };
}
async function call(name: string, args: Record<string, unknown>, revisionToken?: string, write = false): Promise<unknown> {
  const session = captureIdentitySession();
  if (!session.owner || !supabase) throw new Error('Authentication required');
  const client = supabase;
  const rpc = versioned(name, revisionToken);
  const payload = { ...args, ...rpc.args };
  const key = JSON.stringify([session.owner, args.p_bill_id, args.p_payer_user_id]);
  if (write && permissionWrites.has(key)) throw new Error('Payment permission update in progress');
  if (write) permissionWrites.add(key);
  try {
    const request = () => client.rpc(rpc.name, payload);
    const run = async () => {
      if (!session.current()) throw new Error('Payment session changed');
      const { data, error } = write ? await request() : await bounded(request());
      if (error || !session.current()) {
        const failure = new Error('Payment request failed') as Error & { code?: string };
        if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') failure.code = error.code;
        if (isPayerBillAccessDenied(error)) failure.message = 'Payer has no bill access';
        else if (isViewerBillAccessDenied(error)) failure.message = 'No access to this bill';
        throw failure;
      }
      return data;
    };
    const result = name === 'fairshare_get_payment_permissions'
      ? await permissionReads.run(JSON.stringify([session.owner, session.epoch, rpc.name, payload]), run)
      : await run();
    if (!session.current()) throw new Error('Payment session changed');
    return result;
  } finally { if (write) permissionWrites.delete(key); }
}

export async function readPaymentDetails(billId: string, transferKey: string, revisionToken?: string): Promise<Record<string, string> | null> {
  const data = await call('fairshare_get_payment_details', { p_bill_id: billId, p_transfer_key: transferKey }, revisionToken);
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

export async function readPaymentPermissions(billId: string, revisionToken?: string): Promise<string[]> {
  const data = await call('fairshare_get_payment_permissions', { p_bill_id: billId }, revisionToken);
  if (!Array.isArray(data)) throw new Error('Invalid payment permissions');
  return data.flatMap(row => row && typeof row.payer_user_id === 'string' ? [row.payer_user_id] : []);
}

export async function setPaymentPermission(billId: string, payerUserId: string, allowed: boolean, revisionToken?: string): Promise<void> {
  const data = await call('fairshare_set_payment_permission', { p_bill_id: billId, p_payer_user_id: payerUserId, p_allowed: allowed }, revisionToken, true);
  if (data !== allowed) throw new Error('Unexpected permission result');
}
