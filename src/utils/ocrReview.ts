// Receipt review calculations use the same additive-fee convention as bills.
// Printed adjustments remain informational until the ledger supports them.
export function receiptReviewTotal(subtotal: number, vat: number | null, service: number | null): number {
  return subtotal * (1 + (vat ?? 0) / 100 + (service ?? 0) / 100);
}

export function receiptTotalDiff(calculated: number, printed: number, currency: string): number {
  // Compare amounts at the displayed currency precision, not raw floats.
  const scale = currency === 'RUB' ? 100 : 1;
  return (Math.round(calculated * scale) - Math.round(printed * scale)) / scale;
}

interface FeeTarget {
  items?: readonly unknown[];
  taxPercent?: number;
  tipPercent?: number;
}

// A bill/expense-wide fee change must not reprice items already present.
export function receiptFeesCompatible(target: FeeTarget | undefined, vat: number | null, service: number | null): boolean {
  if (!target) return false;
  if (!target.items?.length) return true;
  return (target.taxPercent ?? 0) === (vat ?? 0) && (target.tipPercent ?? 0) === (service ?? 0);
}
