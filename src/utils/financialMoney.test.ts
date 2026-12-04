import { describe, expect, it } from 'vitest';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';
import { resolveFinancialBill } from './financialAdapter';
import { decodeMinorUnits, decimalToMinorUnits, encodeMinorUnits, formatMinorUnits,
  minorUnitScale, minorUnitsToCheckedNumber, minorUnitsToDecimal, PAYMENT_MAJOR_LIMIT,
  serializeFinancialResult } from './financialMoney';

function result(price: string, assignedMemberIds = ['a', 'b']) {
  const resolution = resolveFinancialBill({
    calculationVersion: CALCULATION_VERSION_V2, currency: 'RUB', mode: 'SINGLE',
    splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', members: [{ id: 'a' }, { id: 'b' }],
    paidByMemberId: 'a', tipPercent: 0, taxPercent: 0,
    items: [{ id: 'item', price, quantity: 1, assignedMemberIds }],
  });
  if (resolution.kind !== 'v2') throw new Error('Expected V2 result');
  return resolution.result;
}

describe('P6.2B exact money boundary (preparation only)', () => {
  it('uses only supported currency scales', () => {
    expect(minorUnitScale('VND')).toBe(1);
    expect(minorUnitScale('RUB')).toBe(100);
    expect(() => minorUnitScale('USD' as 'RUB')).toThrow();
  });
  it('round-trips signed bigint values through JSON strings above MAX_SAFE_INTEGER', () => {
    for (const n of [0n, 1n, -1n, 9007199254740993n, -9007199254740993n]) {
      expect(decodeMinorUnits(JSON.parse(JSON.stringify(encodeMinorUnits(n))))).toBe(n);
    }
  });
  it('rejects ambiguous and noncanonical wire values', () => {
    for (const v of [1, null, {}, '', '01', '-0', '+1', '1e3', '1.0', ' 1', '1\n', '1'.repeat(1025)]) {
      expect(() => decodeMinorUnits(v)).toThrow();
    }
    expect(() => encodeMinorUnits(1 as unknown as bigint)).toThrow();
    expect(() => encodeMinorUnits(10n ** 1024n)).toThrow();
  });
  it('round-trips exact VND and RUB major decimal strings', () => {
    for (const currency of ['VND', 'RUB'] as const) {
      for (const n of [0n, 1n, -1n, 99n, 100n, 9007199254740993n, -9007199254740993n]) {
        expect(decimalToMinorUnits(minorUnitsToDecimal(n, currency), currency)).toBe(n);
      }
    }
    expect(minorUnitsToDecimal(-1n, 'RUB')).toBe('-0.01');
    expect(minorUnitsToDecimal(125n, 'RUB')).toBe('1.25');
    expect(decimalToMinorUnits('1.2', 'RUB')).toBe(120n);
  });
  it('rejects fractional VND, excess RUB precision and malformed decimals', () => {
    expect(() => decimalToMinorUnits('1.0', 'VND')).toThrow();
    for (const v of [0.01, '0.001', '1e2', '+1', '01', '1.', '.1', '1\n', ' 1', null]) {
      expect(() => decimalToMinorUnits(v, 'RUB')).toThrow();
    }
  });
  it('preserves one kopek and signed values at a checked number boundary', () => {
    expect(minorUnitsToCheckedNumber(1n, 'RUB')).toBe(0.01);
    expect(minorUnitsToCheckedNumber(-125n, 'RUB')).toBe(-1.25);
    expect(minorUnitsToCheckedNumber(100n, 'VND')).toBe(100);
  });
  it('enforces the current server major-unit ceiling in both currencies', () => {
    for (const currency of ['VND', 'RUB'] as const) {
      const limit = PAYMENT_MAJOR_LIMIT * BigInt(minorUnitScale(currency));
      expect(minorUnitsToCheckedNumber(limit, currency)).toBe(Number(PAYMENT_MAJOR_LIMIT));
      expect(minorUnitsToCheckedNumber(limit - 1n, currency)).toBe(Number(PAYMENT_MAJOR_LIMIT) - 1 / minorUnitScale(currency));
      expect(() => minorUnitsToCheckedNumber(limit + 1n, currency)).toThrow();
      expect(() => minorUnitsToCheckedNumber(-limit - 1n, currency)).toThrow();
    }
  });
  it('formats large exact values without losing minor units', () => {
    expect(formatMinorUnits(9007199254740993n, 'VND', 'en')).toBe('₫9,007,199,254,740,993');
    expect(formatMinorUnits(9007199254740993n, 'RUB', 'en')).toContain('90,071,992,547,409.93');
    expect(formatMinorUnits(-1n, 'RUB', 'en')).toContain('-');
    expect(formatMinorUnits(-1n, 'RUB', 'en')).toContain('0.01');
  });
  it('matches existing locale formatting for exact small values in all four locales', () => {
    for (const [locale, tag] of [['vi', 'vi-VN'], ['en', 'en-US'], ['ru', 'ru-RU'], ['zh', 'zh-CN']]) {
      for (const [currency, minor] of [['VND', 12345n], ['RUB', -12345n], ['RUB', 100n]] as const) {
        const digits = currency === 'RUB' && minor % 100n !== 0n ? 2 : 0;
        expect(formatMinorUnits(minor, currency, locale)).toBe(new Intl.NumberFormat(tag, {
          style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
        }).format(minorUnitsToCheckedNumber(minor, currency)));
      }
    }
  });
  it('serializes every money field, retains version and leaves engine output untouched', () => {
    const source = result('0.02');
    const wire = JSON.parse(JSON.stringify(serializeFinancialResult(source)));
    expect(wire.calculationVersion).toBe(CALCULATION_VERSION_V2);
    expect(wire.minorUnitScale).toBe(100);
    expect(wire.totals).toEqual({ subtotal: '2', service: '0', tax: '0', total: '2', itemCount: 1 });
    expect(wire.memberBreakdowns[1]).toEqual({ memberId: 'b', subtotal: '1', service: '0', tax: '0', owed: '1', paid: '0', netBalance: '-1' });
    expect(wire.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: '1' }]);
    expect(source.totals?.total).toBe(2n);
  });
  it('keeps incomplete ledger null and preserves validation issues', () => {
    const source = result('1.25', []);
    const wire = serializeFinancialResult(source);
    expect(wire.status).toBe('incomplete');
    expect(wire.totals?.total).toBe('125');
    expect(wire.memberBreakdowns).toBeNull();
    expect(wire.settlements).toBeNull();
    expect(wire.issues).toEqual(source.issues);
    expect(serializeFinancialResult(result('bad')).totals).toBeNull();
  });
  it('rejects inconsistent result currency scales', () => {
    expect(() => serializeFinancialResult({ ...result('1'), minorUnitScale: 1 })).toThrow();
  });
});
