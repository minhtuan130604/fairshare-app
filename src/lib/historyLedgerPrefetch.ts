import type { BillSession } from '../types/bill';
import type { SecureTransfer } from './securePayments';

// Ephemeral display-only snapshots. Never persist these or promote them to a
// financial save acknowledgement. The active panel still reads the live ledger.
type Entry = { accountId: string; billId: string; revision: string; rows: SecureTransfer[]; expiresAt: number };
const entries = new Map<string, Entry>();
let generation = 0;
export const historyLedgerGeneration = () => generation;
const opening = new WeakMap<BillSession, Entry>();
const key = (accountId: string, billId: string) => JSON.stringify([accountId, billId]);
const fresh = (entry: Entry | undefined) => !!entry && entry.expiresAt > Date.now();

export function rememberHistoryLedger(accountId: string, billId: string, rows: SecureTransfer[], expiresAt: number) {
  const revision = rows[0]?.financialRevision;
  if (expiresAt <= Date.now() || !revision || !/^[a-f0-9]{32}$/.test(revision) ||
      !rows.every(row => row.financialRevision === revision)) return;
  for (const [id, entry] of entries) if (!fresh(entry)) entries.delete(id);
  const id = key(accountId, billId);
  entries.delete(id);
  entries.set(id, { accountId, billId, revision, rows, expiresAt });
  while (entries.size > 4) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

export function hasHistoryLedger(accountId: string, billId: string) {
  return fresh(entries.get(key(accountId, billId)));
}

export function bindOpeningHistoryLedger(bill: BillSession, accountId: string, revision: unknown) {
  opening.delete(bill);
  const entry = entries.get(key(accountId, bill.id));
  if (entry && fresh(entry) && entry.revision === revision) opening.set(bill, entry);
}

export function getOpeningHistoryLedger(bill: BillSession, accountId?: string | null): SecureTransfer[] | null {
  const entry = opening.get(bill);
  return entry && entry.accountId === accountId && fresh(entry) &&
    entries.get(key(entry.accountId, entry.billId)) === entry ? entry.rows : null;
}

export function clearHistoryLedgers(billId?: string) {
  if (billId === undefined) { generation++; entries.clear(); }
  else for (const [id, entry] of entries) if (entry.billId === billId) entries.delete(id);
}
