// Shared, runtime-independent validation. Never coerce untrusted numeric values.
export const MAX_ITEMS = 800;
export const MAX_AMOUNT = 1_000_000_000_000;
export const MAX_QUANTITY = 1_000_000;
export const MAX_ITEM_NAME = 300;
export const MAX_TITLE = 500;
export type ReceiptLanguage = 'vi' | 'en' | 'ru' | 'zh';
export type ReceiptCategory = 'dining' | 'shopping' | 'transport' | 'entertainment' | 'travel' | 'other';
export type ChargeMode = 'included' | 'excluded' | 'unknown' | 'none';
export interface ReceiptChargeInfo {
  vatMode: ChargeMode;
  vatRates: number[];
  serviceMode: ChargeMode;
  reportedServiceRate: number | null;
  // Informational only: the current financial engine has no signed adjustments.
  roundingAdjustment: number | null;
  discountAmount: number | null;
}
export interface ReceiptPayload extends ReceiptChargeInfo {
  language: ReceiptLanguage;
  title: string;
  category: ReceiptCategory;
  // Only additive, uniform percentages; never an included or ambiguous rate.
  vatRate: number | null;
  serviceRate: number | null;
  items: { name: string; quantity: number; price: number }[];
  detectedTotal: number | null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function boundedNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
// Match the existing payment ledger's maximum four fractional digits.
export function validRate(value: unknown): value is number {
  return boundedNumber(value, 0, 100) && /^[0-9]{1,3}(\.[0-9]{1,4})?$/.test(String(value));
}
export function validItem(name: unknown, quantity: unknown, price: unknown): boolean {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= MAX_ITEM_NAME &&
    boundedNumber(quantity, 0.0001, MAX_QUANTITY) && /^[0-9]{1,7}(\.[0-9]{1,4})?$/.test(String(quantity)) &&
    boundedNumber(price, 0, MAX_AMOUNT) && /^[0-9]{1,12}(\.[0-9]{1,4})?$/.test(String(price)) &&
    quantity * price <= MAX_AMOUNT;
}

function validChargeMode(value: unknown): value is ChargeMode {
  return value === 'included' || value === 'excluded' || value === 'unknown' || value === 'none';
}

export function validateReceipt(value: unknown): ReceiptPayload | null {
  if (!isRecord(value)) return null;
  const { language, category, title, vatRate, serviceRate, items, detectedTotal } = value;
  if (language !== 'vi' && language !== 'en' && language !== 'ru' && language !== 'zh') return null;
  if (category !== 'dining' && category !== 'shopping' && category !== 'transport' &&
      category !== 'entertainment' && category !== 'travel' && category !== 'other') return null;
  if (typeof title !== 'string' || title.trim().length > MAX_TITLE) return null;
  if (vatRate !== null && !validRate(vatRate)) return null;
  if (serviceRate !== null && !validRate(serviceRate)) return null;
  if (detectedTotal !== null && !boundedNumber(detectedTotal, 0, MAX_AMOUNT)) return null;
  // R1 payloads did not distinguish included VAT. Treat missing modes as
  // unknown, not as permission to add the reported rate to every line.
  const rawVatMode = value.vatMode === undefined ? 'unknown' : value.vatMode;
  const rawServiceMode = value.serviceMode === undefined ? 'unknown' : value.serviceMode;
  if (!validChargeMode(rawVatMode) || !validChargeMode(rawServiceMode)) return null;
  let vatMode: ChargeMode = rawVatMode;
  let serviceMode: ChargeMode = rawServiceMode;
  const rawRates = value.vatRates === undefined ? (vatRate && vatRate > 0 ? [vatRate] : []) : value.vatRates;
  if (!Array.isArray(rawRates) || rawRates.length > 10 || !rawRates.every(validRate)) return null;
  const vatRates: number[] = [...new Set<number>(rawRates)];
  const reportedServiceRate = value.reportedServiceRate === undefined ? serviceRate : value.reportedServiceRate;
  if (reportedServiceRate !== null && !validRate(reportedServiceRate)) return null;
  const roundingAdjustment = value.roundingAdjustment === undefined ? null : value.roundingAdjustment;
  const discountAmount = value.discountAmount === undefined ? null : value.discountAmount;
  if (roundingAdjustment !== null && !boundedNumber(roundingAdjustment, -MAX_AMOUNT, MAX_AMOUNT)) return null;
  if (discountAmount !== null && !boundedNumber(discountAmount, 0, MAX_AMOUNT)) return null;

  // A mixed-rate receipt cannot be represented by the single bill-wide VAT
  // field. Unclear or conflicting values remain visible, but are not applied.
  if (vatMode === 'excluded' && (!(vatRate && vatRate > 0) || vatRates.length !== 1 || vatRates[0] !== vatRate)) vatMode = 'unknown';
  if (serviceMode === 'excluded' && (!(serviceRate && serviceRate > 0) || reportedServiceRate !== serviceRate)) serviceMode = 'unknown';
  if (vatMode === 'none' && (vatRates.some(rate => rate > 0) || (vatRate ?? 0) > 0)) vatMode = 'unknown';
  if (serviceMode === 'none' && ((reportedServiceRate ?? 0) > 0 || (serviceRate ?? 0) > 0)) serviceMode = 'unknown';
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) return null;
  const clean: ReceiptPayload['items'] = [];
  let subtotal = 0;
  for (const item of items) {
    if (!isRecord(item) || !validItem(item.name, item.quantity, item.price)) return null;
    const name = (item.name as string).trim();
    const quantity = item.quantity as number;
    const price = item.price as number;
    subtotal += quantity * price;
    if (subtotal > MAX_AMOUNT) return null;
    clean.push({ name, quantity, price });
  }
  let additionalVat = vatMode === 'excluded' ? vatRate : (vatRate === null ? null : 0);
  let additionalService = serviceMode === 'excluded' ? serviceRate : (serviceRate === null ? null : 0);
  const proposed = subtotal * (1 + (additionalVat ?? 0) / 100 + (additionalService ?? 0) / 100);
  // A model's 'excluded' label is not sufficient when the printed total
  // contradicts it. Do not invent a missing item or adjust a price to match.
  // Discounts/rounding can also explain disagreement, so mark it unknown
  // rather than inferring that the charge was definitely included.
  if (detectedTotal !== null && Math.abs(proposed - detectedTotal) > Math.abs(subtotal - detectedTotal) + 0.01) {
    if (vatMode === 'excluded') { vatMode = 'unknown'; additionalVat = 0; }
    if (serviceMode === 'excluded') { serviceMode = 'unknown'; additionalService = 0; }
  }
  if (subtotal * (1 + (additionalVat ?? 0) / 100 + (additionalService ?? 0) / 100) > MAX_AMOUNT) return null;
  // Project only expected fields. Normalization is idempotent when the same
  // payload is revalidated by the browser after the Edge Function.
  return { language, category, title: title.trim(), vatRate: additionalVat, serviceRate: additionalService,
    vatMode, vatRates, serviceMode, reportedServiceRate, roundingAdjustment, discountAmount, items: clean, detectedTotal };
}
