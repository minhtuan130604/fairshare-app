import { supabase } from './supabase';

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
}

const statuses: PaymentStatus[] = [
  'pending', 'reported', 'confirmed', 'legacy_locked'
];

const pendingLedgerRequests = new Map<string, Promise<SecureTransfer[]>>();
const recentLedgers = new Map<string, { rows: SecureTransfer[]; expiresAt: number }>();
const ledgerCacheKey = (billId: string, accountId?: string): string =>
  accountId ? `${accountId}:${billId}` : `unscoped:${billId}`;

export function invalidateSecureLedger(billId: string): void {
  // Invalidate all account-scoped entries on a real payment change.
  for (const key of pendingLedgerRequests.keys()) {
    if (key.endsWith(`:${billId}`)) pendingLedgerRequests.delete(key);
  }
  for (const key of recentLedgers.keys()) {
    if (key.endsWith(`:${billId}`)) recentLedgers.delete(key);
  }
}

export function readSecureLedger(
  billId: string, accountId?: string
): Promise<SecureTransfer[]> {
  const key = ledgerCacheKey(billId, accountId);
  const existing = pendingLedgerRequests.get(key);
  if (existing) return existing;

  const cached = accountId ? recentLedgers.get(key) : undefined;
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.rows);
  recentLedgers.delete(key);

  // A short cache for successful reads only; 403 errors are never cached.
  const promise = fetchSecureLedger(billId).then(rows => {
    if (accountId) recentLedgers.set(key, { rows, expiresAt: Date.now() + 5_000 });
    if (recentLedgers.size > 100) recentLedgers.clear();
    return rows;
  });
  pendingLedgerRequests.set(key, promise);

  void promise.finally(() => {
    if (pendingLedgerRequests.get(key) === promise) {
      pendingLedgerRequests.delete(key);
    }
  }).catch(() => {});

  return promise;
}

async function fetchSecureLedger(
  billId: string
): Promise<SecureTransfer[]> {
  if (!supabase) throw new Error('Supabase unavailable');

  const { data, error } = await supabase.rpc(
    'fairshare_get_payment_ledger',
    { p_bill_id: billId }
  );

  if (error) throw error;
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
    };
  });
}

export async function writeSecurePayment(
  billId: string,
  transferKey: string,
  action: PaymentAction
): Promise<void> {
  if (!supabase) throw new Error('Supabase unavailable');

  const { data, error } = await supabase.rpc(
    'fairshare_set_payment_status',
    {
      p_bill_id: billId,
      p_transfer_key: transferKey,
      p_action: action,
    }
  );

  if (error) throw error;
  invalidateSecureLedger(billId);

  const result = data as Record<string, unknown> | null;

  if (
    result?.key !== transferKey ||
    !['pending', 'reported', 'confirmed'].includes(
      String(result.status)
    )
  ) {
    throw new Error('Invalid payment acknowledgement');
  }
}