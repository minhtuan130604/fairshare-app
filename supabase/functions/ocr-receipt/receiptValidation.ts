// Shared, runtime-independent validation. Never coerce untrusted numeric values.
export const MAX_ITEMS = 800;
export const MAX_AMOUNT = 1_000_000_000_000;
export const MAX_QUANTITY = 1_000_000;
export const MAX_ITEM_NAME = 300;
export const MAX_TITLE = 500;
export type ReceiptLanguage = 'vi' | 'en' | 'ru' | 'zh';
export type ReceiptCategory = 'dining' | 'shopping' | 'transport' | 'entertainment' | 'travel' | 'other';
export interface ReceiptPayload {
  language: ReceiptLanguage;
  title: string;
  category: ReceiptCategory;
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
  if (subtotal * (1 + (vatRate ?? 0) / 100 + (serviceRate ?? 0) / 100) > MAX_AMOUNT) return null;
  // Project only expected fields; ignore any provider-injected metadata.
  return { language, category, title: title.trim(), vatRate, serviceRate, items: clean, detectedTotal };
}
