import type { FinancialResultV2 } from './financialEngineV2';

export type FinancialCurrency = FinancialResultV2['currency'];
const MAX_WIRE_DIGITS = 1024;
// Current server ledger ceiling in major units; not a new business limit for the engine.
export const PAYMENT_MAJOR_LIMIT = 1_000_000_000_000n;

export function minorUnitScale(currency: FinancialCurrency): 1 | 100 {
  if (currency === 'VND') return 1;
  if (currency === 'RUB') return 100;
  throw new RangeError('Unsupported financial currency');
}

/** Canonical JSON-safe signed integer string. Never send bigint directly as JSON. */
export function encodeMinorUnits(value: bigint): string {
  if (typeof value !== 'bigint') throw new TypeError('Expected bigint minor units');
  const encoded = value.toString();
  if (encoded.replace(/^-/, '').length > MAX_WIRE_DIGITS) throw new RangeError('Minor units exceed wire limit');
  return encoded;
}

/** Decode money fields only, not a trusted ledger or a payment authorization. */
export function decodeMinorUnits(value: unknown): bigint {
  if (typeof value !== 'string' || value.length > MAX_WIRE_DIGITS + 1 ||
      !/^(?:0|-?[1-9][0-9]*)(?![\s\S])/.test(value) || value.replace(/^-/, '').length > MAX_WIRE_DIGITS) {
    throw new TypeError('Expected canonical minor-unit integer string');
  }
  return BigInt(value);
}

/** Exact major-unit decimal for display/export. No binary floating-point conversion. */
export function minorUnitsToDecimal(value: bigint, currency: FinancialCurrency): string {
  const scale = BigInt(minorUnitScale(currency));
  const absolute = value < 0n ? -value : value;
  const sign = value < 0n ? '-' : '';
  return sign + (absolute / scale).toString() +
    (scale === 100n ? '.' + (absolute % scale).toString().padStart(2, '0') : '');
}

/** Exact inverse of minorUnitsToDecimal; never rounds extra fractional digits. */
export function decimalToMinorUnits(value: unknown, currency: FinancialCurrency): bigint {
  const scale = minorUnitScale(currency);
  if (typeof value !== 'string' || value.length > MAX_WIRE_DIGITS + 4) throw new TypeError('Invalid decimal amount');
  const match = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?(?![\s\S])/.exec(value);
  if (!match || (scale === 1 && match[3] !== undefined)) throw new TypeError('Invalid decimal amount');
  const amount = BigInt(match[2]) * BigInt(scale) + BigInt((match[3] ?? '').padEnd(scale === 100 ? 2 : 1, '0'));
  return decodeMinorUnits(encodeMinorUnits(match[1] === '-' ? -amount : amount));
}

/** Use only at a number-only consumer boundary. Verify a minor-unit round trip. */
export function minorUnitsToCheckedNumber(value: bigint, currency: FinancialCurrency): number {
  const scale = minorUnitScale(currency);
  const limit = PAYMENT_MAJOR_LIMIT * BigInt(scale);
  if (value > limit || value < -limit) throw new RangeError('Amount exceeds current server payment range');
  const major = Number(value) / scale;
  if (!Number.isSafeInteger(Number(value)) ||
      decimalToMinorUnits(major.toFixed(scale === 100 ? 2 : 0), currency) !== value) {
    throw new RangeError('Amount cannot round-trip at currency precision');
  }
  return major;
}

/** Localized exact currency display, including large amounts and negative subunits. */
export function formatMinorUnits(value: bigint, currency: FinancialCurrency, locale?: string): string {
  const scale = BigInt(minorUnitScale(currency));
  const absolute = value < 0n ? -value : value;
  const whole = absolute / scale;
  const remainder = absolute % scale;
  const digits = scale === 100n && remainder !== 0n ? 2 : 0;
  const localeTag = locale === 'en' ? 'en-US' : locale === 'ru' ? 'ru-RU' : locale === 'zh' ? 'zh-CN' : 'vi-VN';
  const formatter = new Intl.NumberFormat(localeTag, {
    style: 'currency', currency, numberingSystem: 'latn', minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  const signedWhole = value < 0n ? (whole === 0n ? -0 : -whole) : whole;
  return formatter.formatToParts(signedWhole).map(part => part.type === 'fraction'
    ? remainder.toString().padStart(2, '0') : part.value).join('');
}

/** Explicit export-only projection. Incomplete results retain null ledger fields.
 * Not a persisted bill schema, server acknowledgement, or trusted ledger decoder.
 */
export function serializeFinancialResult(result: FinancialResultV2) {
  if (result.minorUnitScale !== minorUnitScale(result.currency)) throw new RangeError('Currency scale mismatch');
  const money = encodeMinorUnits;
  return {
    calculationVersion: result.calculationVersion,
    currency: result.currency,
    minorUnitScale: result.minorUnitScale,
    status: result.status,
    taxPolicy: { defaultBase: result.taxPolicy.defaultBase,
      expenses: result.taxPolicy.expenses.map(row => ({ expenseId: row.expenseId, taxBase: row.taxBase })) },
    roundingPolicy: result.roundingPolicy,
    totals: result.totals === null ? null : {
      subtotal: money(result.totals.subtotal), service: money(result.totals.service), tax: money(result.totals.tax),
      total: money(result.totals.total), itemCount: result.totals.itemCount,
    },
    memberBreakdowns: result.status !== 'complete' || result.memberBreakdowns === null ? null : result.memberBreakdowns.map(row => ({
      memberId: row.memberId, subtotal: money(row.subtotal), service: money(row.service), tax: money(row.tax),
      owed: money(row.owed), paid: money(row.paid), netBalance: money(row.netBalance),
    })),
    settlements: result.status !== 'complete' || result.settlements === null ? null : result.settlements.map(row => ({
      fromMemberId: row.fromMemberId, toMemberId: row.toMemberId, amount: money(row.amount),
    })),
    issues: result.issues.map(issue => ({ code: issue.code, path: issue.path, message: issue.message })),
  };
}
