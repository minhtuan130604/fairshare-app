import type { BillSession, CurrencyCode } from '../types/bill';

export const DEFAULT_CURRENCY_KEY = 'fairshare_default_currency';

export function readDefaultCurrency(): CurrencyCode {
  try { return localStorage.getItem(DEFAULT_CURRENCY_KEY) === 'RUB' ? 'RUB' : 'VND'; }
  catch { return 'VND'; }
}

export function writeDefaultCurrency(currency: CurrencyCode): boolean {
  try { localStorage.setItem(DEFAULT_CURRENCY_KEY, currency); return true; }
  catch { return false; }
}

// Never relabel a shared, foreign-owned or payment-reported bill through preferences.
export function canChangeBillCurrency(bill: BillSession | null | undefined, userId?: string): boolean {
  if (!bill || bill.isSharedBill || bill.shareId || (bill.user_id && bill.user_id !== userId)) return false;
  if (bill.settled_transfers?.length) return false;
  return !Object.values(bill.transfer_confirmations ?? {}).some(entry => entry.payerConfirmed || entry.receiverConfirmed);
}
