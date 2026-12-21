import type { BillSession } from '../types/bill';
import { resolveFinancialBill } from './financialAdapter';
import { decimalToMinorUnits, formatMinorUnits, minorUnitsToCheckedNumber } from './financialMoney';
import { formatCurrency } from './formatters';

export function readFinancialResult(bill: BillSession) {
  const resolved = resolveFinancialBill(bill);
  return resolved.kind === 'v2' && resolved.result.status === 'complete' && resolved.result.totals ? resolved.result : null;
}
export function isRenderableFinancialBill(bill: BillSession) { return bill.calculationVersion === undefined || readFinancialResult(bill) !== null; }
export function readFinancialMinorUnits(bill: BillSession, _legacyTotal?: number) {
  if (bill.calculationVersion === undefined) return null;
  return readFinancialResult(bill)?.totals?.total ?? null;
}
export function readLegacyAmount(bill: BillSession, legacyTotal?: number) {
  return bill.calculationVersion === undefined && legacyTotal !== undefined && Number.isFinite(legacyTotal) ? legacyTotal : null;
}
export function aggregateCheckedNumber(legacyAmount: number | null, v2Minor: bigint | null, currency: BillSession['currency']) {
  if (v2Minor === null) return legacyAmount !== null && Number.isFinite(legacyAmount) ? legacyAmount : null;
  if (legacyAmount === null) {
    try { return minorUnitsToCheckedNumber(v2Minor, currency); } catch { return null; }
  }
  try {
    const combined = decimalToMinorUnits(String(legacyAmount), currency) + v2Minor;
    return minorUnitsToCheckedNumber(combined, currency);
  } catch { return null; }
}
export function formatAggregatedAmount(legacyAmount: number | null, v2Minor: bigint | null, currency: BillSession['currency'], locale: string) {
  if (v2Minor === null) return legacyAmount === null ? '—' : formatCurrency(legacyAmount, currency, locale);
  if (legacyAmount === null) return formatMinorUnits(v2Minor, currency, locale);
  try { return formatMinorUnits(decimalToMinorUnits(String(legacyAmount), currency) + v2Minor, currency, locale); }
  catch { return '—'; }
}
export function billTotalOrLegacy(bill: BillSession, legacyTotal?: number) {
  if (bill.calculationVersion === undefined) return legacyTotal ?? null;
  const minor = readFinancialMinorUnits(bill, legacyTotal);
  if (minor === null) return null;
  try { return minorUnitsToCheckedNumber(minor, bill.currency); } catch { return null; }
}
export function formatBillTotal(bill: BillSession, locale: string, legacyTotal?: number) {
  if (bill.calculationVersion !== undefined) {
    const result = readFinancialResult(bill);
    return result?.totals ? formatMinorUnits(result.totals.total, result.currency, locale) : null;
  }
  return formatCurrency(legacyTotal ?? 0, bill.currency, locale);
}
