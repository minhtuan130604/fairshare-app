import type { BillSession } from '../types/bill';

/**
 * Fail-closed filter for Supabase Realtime UPDATEs.
 * Skip a full-history refresh only when a full server row exactly matches a
 * locally present owned bill, including the transfer handshake columns.
 * Event payloads without a complete `data` object are never skipped.
 */
type SnapshotState = { currentBill: BillSession | null; history: BillSession[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stableJson(value: unknown): string | undefined {
  try {
    const visited = new WeakSet<object>();
    return JSON.stringify(value, function (_key, entry: unknown) {
      if (isObject(entry)) {
        if (visited.has(entry)) throw new TypeError('Circular JSON');
        visited.add(entry);
        return Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]));
      }
      return entry;
    });
  } catch {
    return undefined;
  }
}

// Only a short-lived record of the exact payload we ourselves sent. Never infer
// that an arbitrary update is redundant just because it has the same bill ID.
const localWrites = new Map<string, { payload: string; title: string; expiresAt: number }>();

export function rememberLocalBillWrite(
  ownerId: string, billId: string, data: unknown, title: string
): void {
  const payload = stableJson(data);
  if (!payload) return;
  const now = Date.now();
  for (const [key, record] of localWrites) {
    if (record.expiresAt <= now) localWrites.delete(key);
  }
  if (localWrites.size > 200) localWrites.clear();
  localWrites.set(`${ownerId}:${billId}`, { payload, title, expiresAt: now + 30_000 });
}

export function isRedundantBillUpdate(event: unknown, state: SnapshotState, ownerId: string): boolean {
  if (!isObject(event) || !isObject(event.new)) return false;
  const row = event.new;
  if (typeof row.id !== 'string' || row.user_id !== ownerId || !isObject(row.data)) return false;
  if (!Object.prototype.hasOwnProperty.call(row, 'transfer_confirmations') ||
      !Object.prototype.hasOwnProperty.call(row, 'settled_transfers')) return false;
  if (!isObject(row.transfer_confirmations) || !Array.isArray(row.settled_transfers)) return false;
  const local = (state.currentBill?.id === row.id ? state.currentBill : null) ??
    state.history.find(bill => bill.id === row.id);
  if (!local || local.isSharedBill || (local.user_id && local.user_id !== ownerId)) return false;
  if (typeof row.title === 'string' && row.title !== local.title) return false;

  // P2 sends the entire bill in `data`. Any differences (including unsaved
  // local edits and remote changes) must be resolved by normal refresh.
  const data = stableJson(row.data);
  // Cloud hydration adds client-side metadata that is not always
  // present in the JSON document saved to bills.data.
  // Compare the actual persisted payload, not those local wrappers.
  const comparableLocal: Record<string, unknown> = { ...local };

  const hydrationOnlyKeys = [
    'user_id',
    'isSharedBill',
    'shareId',
    'sharedBy',
    'transfer_confirmations',
    'settled_transfers',
  ];

  for (const key of hydrationOnlyKeys) {
    if (!Object.prototype.hasOwnProperty.call(row.data, key)) {
      delete comparableLocal[key];
    }
  }

  const localData = stableJson(comparableLocal);
  const remoteTransfers = stableJson(row.transfer_confirmations);
  const localTransfers = stableJson(local.transfer_confirmations ?? {});
  const remoteSettled = stableJson(row.settled_transfers);
  const localSettled = stableJson(local.settled_transfers ?? []);

  // A self-authored UPDATE may reach Realtime before its RPC acknowledgment.
  // The hydrated local bill can contain extra view metadata, so its full JSON
  // can differ even when the exact RPC payload is already known locally.
  // Still verify legacy payment columns to avoid hiding external confirmations.
  const ownWrite = localWrites.get(`${ownerId}:${row.id}`);
  if (ownWrite && ownWrite.expiresAt > Date.now() &&
      row.title === ownWrite.title && data === ownWrite.payload &&
      remoteTransfers !== undefined && remoteTransfers === localTransfers &&
      remoteSettled !== undefined && remoteSettled === localSettled) {
    return true;
  }
  return data !== undefined && localData !== undefined && data === localData &&
    remoteTransfers !== undefined && remoteTransfers === localTransfers &&
    remoteSettled !== undefined && remoteSettled === localSettled;
}
