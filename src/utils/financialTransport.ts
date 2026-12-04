import { CALCULATION_VERSION_V2 } from './financialEngineV2';

type Document = Record<string, unknown>;

export class FinancialTransportError extends Error {
  readonly path: string;
  constructor(path: string, reason: string) {
    super(`${path}: ${reason}`);
    this.name = 'FinancialTransportError';
    this.path = path;
  }
}

function record(value: unknown, path: string): Document {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new FinancialTransportError(path, 'Expected an object');
  }
  return value as Document;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new FinancialTransportError(path, 'Expected an array');
  return value;
}

function transform(value: unknown, strict: boolean): Document {
  const bill = record(value, 'bill');
  if (bill.calculationVersion === undefined) return bill;
  if (bill.calculationVersion !== CALCULATION_VERSION_V2) {
    throw new FinancialTransportError('calculationVersion', 'Unsupported version');
  }
  const decimal = (input: unknown, path: string): string => {
    // Preserve strings byte for byte. Semantic validation belongs to the engine.
    if (typeof input === 'string') return input;
    if (!strict && typeof input === 'number' && Number.isFinite(input)
        && input >= 0 && input <= Number.MAX_SAFE_INTEGER) return String(input);
    throw new FinancialTransportError(path, 'Expected an exact decimal string or a supported draft number');
  };
  const expense = (source: Document, path: string): Document => ({
    ...source,
    tipPercent: decimal(source.tipPercent, `${path}.tipPercent`),
    taxPercent: decimal(source.taxPercent, `${path}.taxPercent`),
    items: array(source.items, `${path}.items`).map((entry, index) => {
      const at = `${path}.items[${index}]`;
      const item = record(entry, at);
      return { ...item, price: decimal(item.price, `${at}.price`),
        quantity: decimal(item.quantity, `${at}.quantity`) };
    }),
  });
  if (bill.mode === 'SINGLE') return expense(bill, 'single');
  if (bill.mode === 'TIMELINE') return { ...bill,
    expenses: array(bill.expenses, 'expenses').map((entry, index) => {
      const at = `expenses[${index}]`;
      return expense(record(entry, at), at);
    }),
  };
  throw new FinancialTransportError('mode', 'Explicit supported mode required');
}

/** Trusted local draft only. Numbers already rounded by JS cannot regain lost precision.
 * Does not validate the full bill, enforce server limits, or authorize saving/payment.
 * Shallow structural copies preserve inactive fields and unrelated metadata.
 */
export function prepareFinancialTransport(value: unknown): Document {
  return transform(value, false);
}

/** Verify the decimal field types of a persisted V2 document without coercion.
 * Legacy documents are untouched. Must not be used as a full schema validator.
 */
export function assertStrictFinancialTransport(value: unknown): void {
  transform(value, true);
}
