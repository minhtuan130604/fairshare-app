import type { BillSession } from '../types/bill';

/** Any declared version, even null/unsupported, must not enter legacy writes. */
export function isVersionedBill(bill: { calculationVersion?: unknown } | null | undefined): boolean {
  return bill?.calculationVersion !== undefined;
}

/** A fingerprint, not a server CAS token. Preserve the declared V2 document. */
export function financialSaveRevision(bill: BillSession): string {
  return JSON.stringify(isVersionedBill(bill) ? bill : {
    ...bill, currency: bill.currency || 'VND',
    mode: bill.expenses?.length ? 'TIMELINE' : (bill.mode || 'SINGLE'),
    expenses: Array.isArray(bill.expenses) ? bill.expenses : [],
  });
}

/** Local hydration and queued writes do not establish a verified cloud revision. */
export function hasVerifiedLegacyLedgerRevision(
  bill: BillSession,
  ownerId: string,
  persistedRevision: string | undefined,
): boolean {
  return !!ownerId && bill.user_id === ownerId && !bill.isSharedBill && !isVersionedBill(bill) &&
    !(bill as BillSession & { __historyProjection?: boolean }).__historyProjection &&
    persistedRevision === financialSaveRevision(bill);
}
