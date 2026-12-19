import { supabase } from './supabase';
import { bounded, PERSISTENCE_TIMEOUT_MS } from '../store/saveQueue';
import { clearHistoryLedgers, hasHistoryLedger, historyLedgerGeneration, rememberHistoryLedger } from './historyLedgerPrefetch';
import { paymentV2Preview, paymentV2Actions, parsePaymentLedgerV2, type ServerPaymentSnapshot } from './paymentReviewV2';

export type PaymentAction =
  | 'report'
  | 'cancel_report'
  | 'confirm'
  | 'undo_confirmation';

export type PaymentStatus =
  | 'pending'
  | 'reported'
  | 'confirmed'
  | 'legacy_locked';

export interface SecureTransfer {
  key: string;
  fromMemberId: string;
  toMemberId: string;
  amount: number;
  payerUserId: string | null;
  receiverUserId: string | null;
  status: PaymentStatus;
  canReport: boolean;
  canConfirm: boolean;
  server?: ServerPaymentSnapshot;
  financialRevision?: string;
}

const statuses: PaymentStatus[] = [
  'pending', 'reported', 'confirmed', 'legacy_locked'
];

export const PAYMENT_LEDGER_TIMEOUT = new Error('Payment ledger request timed out');

type LedgerFlight = { promise: Promise<SecureTransfer[]> };
const pendingLedgerRequests = new Map<string, LedgerFlight>();
const recentLedgers = new Map<string, { rows: SecureTransfer[]; expiresAt: number }>();
const ledgerCacheKey = (billId: string, accountId: string): string => JSON.stringify([accountId, billId]);
const billRevisions = new Map<string, number>();
let sessionEpoch = 0;
let sessionAccount: string | null = null;
const sessionListeners = new Set<() => void>();
export const getPaymentSessionEpoch = () => sessionEpoch;
export function subscribePaymentSession(listener: () => void) {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
}

if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    const next = session?.user.id ?? null;
    if (event !== 'SIGNED_OUT' && next === sessionAccount) return;
    sessionAccount = next;
    sessionEpoch++;
    pendingLedgerRequests.clear();
    recentLedgers.clear();
    clearHistoryLedgers();
    billRevisions.clear();
    sessionListeners.forEach(listener => listener());
  });
}

export function invalidateSecureLedger(billId: string): void {
  clearHistoryLedgers(billId);
  billRevisions.set(billId, (billRevisions.get(billId) ?? 0) + 1);
  for (const key of new Set([...pendingLedgerRequests.keys(), ...recentLedgers.keys()])) {
    if (JSON.parse(key)[1] !== billId) continue;
    recentLedgers.delete(key);
    pendingLedgerRequests.delete(key);
  }
}

async function verifySession(accountId: string, epoch: number) {
  if (!supabase) throw new Error('Supabase unavailable');
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== accountId || epoch !== sessionEpoch) {
    throw new Error('Authenticated account does not match the active session');
  }
}

export async function readSecureLedger(billId: string, accountId?: string): Promise<SecureTransfer[]> {
  if (!accountId?.trim()) throw new Error('Authenticated account is required');
  const epoch = sessionEpoch;
  const revision = billRevisions.get(billId) ?? 0;
  await bounded(verifySession(accountId, epoch), PERSISTENCE_TIMEOUT_MS, PAYMENT_LEDGER_TIMEOUT);
  if (revision !== (billRevisions.get(billId) ?? 0)) throw new Error('Ledger request was invalidated');
  const key = ledgerCacheKey(billId, accountId);
  const existing = pendingLedgerRequests.get(key);
  if (existing) return existing.promise;
  const cached = recentLedgers.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.rows;
  recentLedgers.delete(key);
  const request = fetchSecureLedger(billId, accountId).then(async rows => {
    await verifySession(accountId, epoch);
    return rows;
  });
  const flight: LedgerFlight = { promise: bounded(request, PERSISTENCE_TIMEOUT_MS, PAYMENT_LEDGER_TIMEOUT).then(rows => {
    if (pendingLedgerRequests.get(key) !== flight) throw new Error('Ledger request was invalidated');
    recentLedgers.set(key, { rows, expiresAt: Date.now() + 5_000 });
    return rows;
  }) };
  pendingLedgerRequests.set(key, flight);
  void flight.promise.finally(() => {
    if (pendingLedgerRequests.get(key) === flight) pendingLedgerRequests.delete(key);
  }).catch(() => {});
  return flight.promise;
}

// Only History calls this small best-effort prefetch. A failed or outdated read
// must not interfere with ordinary navigation or the subsequent live refresh.
export async function prefetchHistoryLedger(billId: string, accountId: string): Promise<void> {
  if (paymentV2Preview || import.meta.env.VITE_FINANCIAL_SAVE_V2 === 'true' ||
      import.meta.env.VITE_LEGACY_CAS_R22 === 'true' || hasHistoryLedger(accountId, billId)) return;
  const epoch = sessionEpoch;
  const revision = billRevisions.get(billId) ?? 0;
  const historyGeneration = historyLedgerGeneration();
  try {
    const rows = await readSecureLedger(billId, accountId);
    const cached = recentLedgers.get(ledgerCacheKey(billId, accountId));
    if (epoch === sessionEpoch && historyGeneration === historyLedgerGeneration() &&
        revision === (billRevisions.get(billId) ?? 0) && cached?.rows === rows) {
      rememberHistoryLedger(accountId, billId, rows, cached.expiresAt);
    }
  } catch { /* Optional display acceleration only. */ }
}

async function fetchSecureLedger(billId: string, accountId: string): Promise<SecureTransfer[]> {
  if (!supabase) throw new Error('Supabase unavailable');
  const request = supabase.rpc(paymentV2Preview ? 'fairshare_get_payment_ledger_v2' : 'fairshare_get_payment_ledger', { p_bill_id: billId });
  const { data, error } = await request;

  if (error) throw error;
  if (paymentV2Preview) return parsePaymentLedgerV2(data, billId, accountId);
  if (!Array.isArray(data)) {
    throw new Error('Invalid ledger response');
  }

  return data.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Invalid ledger entry');
    }

    const r = raw as Record<string, unknown>;
    const amount = Number(r.amount);

    if (
      typeof r.key !== 'string' || !r.key ||
      typeof r.fromMemberId !== 'string' ||
      typeof r.toMemberId !== 'string' ||
      !Number.isFinite(amount) || amount <= 0 ||
      !statuses.includes(r.status as PaymentStatus)
    ) {
      throw new Error('Invalid ledger entry');
    }

    return {
      key: r.key,
      fromMemberId: r.fromMemberId,
      toMemberId: r.toMemberId,
      amount,
      status: r.status as PaymentStatus,
      payerUserId: typeof r.payerUserId === 'string'
        ? r.payerUserId : null,
      receiverUserId: typeof r.receiverUserId === 'string'
        ? r.receiverUserId : null,
      canReport: r.canReport === true,
      canConfirm: r.canConfirm === true,
      ...(typeof r.financialRevision === 'string' && /^[a-f0-9]{32}$/.test(r.financialRevision)
        ? { financialRevision: r.financialRevision } : {}),
    };
  });
}

// Keep a lock until transport settles, even across a session transition.
const paymentLocks = new Set<string>();

export async function writeSecurePayment(
  billId: string,
  transferKey: string,
  action: PaymentAction,
  accountId?: string,
  revisionToken?: string,
): Promise<void> {
  if (!supabase) throw new Error('Supabase unavailable');
  if (!accountId?.trim()) throw new Error('Authenticated account is required');
  if (paymentV2Preview && (!paymentV2Actions || !revisionToken)) throw new Error('Payment actions unavailable');
  if (!paymentV2Preview && revisionToken) throw new Error('Payment version mismatch');
  const epoch = sessionEpoch;
  const key = JSON.stringify([accountId, billId, transferKey]);
  if (paymentLocks.has(key)) throw new Error('Payment operation already in progress');
  paymentLocks.add(key);
  try {
    // If the session check stalls, never dispatch a payment after its deadline.
    await bounded(verifySession(accountId, epoch), PERSISTENCE_TIMEOUT_MS, new Error('Payment session check timed out'));
    const { data, error } = await supabase.rpc(paymentV2Preview ? 'fairshare_set_payment_status_v2' : 'fairshare_set_payment_status', {
      p_bill_id: billId, p_transfer_key: transferKey, p_action: action,
      ...(paymentV2Preview ? { p_revision_token: revisionToken } : {}),
    });
    if (error) throw error;
    const result = data as Record<string, unknown> | null;
    const allowed = action === 'report' ? ['reported', 'confirmed'] :
      action === 'cancel_report' ? ['pending'] : action === 'confirm' ? ['confirmed'] : ['reported', 'pending'];
    if (result?.key !== transferKey || !allowed.includes(String(result.status)) ||
        (paymentV2Preview && result.revisionToken !== revisionToken)) {
      throw new Error('Invalid payment acknowledgement');
    }
    await bounded(verifySession(accountId, epoch));
  } finally {
    if (epoch === sessionEpoch) invalidateSecureLedger(billId);
    paymentLocks.delete(key);
  }
}