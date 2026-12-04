import { describe, expect, it } from 'vitest';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';
import { resolveFinancialBill } from './financialAdapter';
import { serializeFinancialResult } from './financialMoney';
import { assertStrictFinancialTransport, prepareFinancialTransport } from './financialTransport';

const item = (price: unknown = 1.005, quantity: unknown = 1) => ({
  id: 'i1', price, quantity, assignedMemberIds: ['b'], name: 'test',
});
const base = () => ({
  calculationVersion: CALCULATION_VERSION_V2, mode: 'SINGLE', currency: 'RUB',
  splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL', members: [{ id: 'a' }, { id: 'b' }],
  paidByMemberId: 'a', tipPercent: 0, taxPercent: 0, items: [item()], title: 'test',
});
const wire = (doc: unknown) => {
  const resolved = resolveFinancialBill(doc);
  if (resolved.kind !== 'v2') throw new Error('Expected V2 result');
  return serializeFinancialResult(resolved.result);
};

describe('P6.4C strict decimal transport preparation', () => {
  it('preserves legacy object identity and does not upgrade it', () => {
    const legacy = { items: [item()], mode: undefined };
    expect(prepareFinancialTransport(legacy)).toBe(legacy);
    expect(() => assertStrictFinancialTransport(legacy)).not.toThrow();
  });
  it.each([null, '', 'future', 2])('rejects explicit unsupported version %s', version => {
    expect(() => prepareFinancialTransport({ ...base(), calculationVersion: version })).toThrow('calculationVersion');
  });
  it('converts only active fields and preserves original calculation', () => {
    const source = { ...base(), expenses: [{ items: [item(123)] }] };
    const before = structuredClone(source);
    const prepared = prepareFinancialTransport(source);
    expect(prepared).toEqual({ ...source, tipPercent: '0', taxPercent: '0', items: [item('1.005', '1')] });
    expect(source).toEqual(before);
    expect(wire(prepared)).toEqual(wire(source));
    expect(prepareFinancialTransport(prepared)).toEqual(prepared);
    expect(() => assertStrictFinancialTransport(prepared)).not.toThrow();
  });
  it('preserves exact strings, even semantic errors for engine validation', () => {
    for (const price of ['1.0049999999999999999', '1e-100', 'bad', '-1', '']) {
      const source = { ...base(), items: [item(price)] };
      const prepared = prepareFinancialTransport(source);
      expect(prepared.items).toEqual([item(price, '1')]);
      expect(wire(prepared)).toEqual(wire(source));
    }
  });
  it('normalizes timeline fields only and preserves inactive root', () => {
    const source = { ...base(), mode: 'TIMELINE', items: null, taxPercent: null,
      expenses: [{ id: 'e1', payerId: 'a', participantIds: ['a', 'b'],
        items: [item()], taxPercent: 10, tipPercent: '5.00' }] };
    const prepared = prepareFinancialTransport(source);
    expect(prepared.items).toBeNull();
    expect(prepared.taxPercent).toBeNull();
    expect(prepared.expenses).toEqual([{ ...source.expenses[0], items: [item('1.005', '1')], taxPercent: '10' }]);
    expect(wire(prepared)).toEqual(wire(source));
    expect(() => assertStrictFinancialTransport(prepared)).not.toThrow();
  });
  it.each([NaN, Infinity, -Infinity, -1, Number.MAX_SAFE_INTEGER + 1, null, undefined, true, {}])('rejects invalid draft price %s', price => {
    expect(() => prepareFinancialTransport({ ...base(), items: [{ ...item(), price }] })).toThrow('single.items[0].price');
  });
  it('preserves canonical number notation and zero', () => {
    expect(prepareFinancialTransport({ ...base(), items: [item(1e-100, -0)] }).items).toEqual([item('1e-100', '0')]);
  });
  it('rejects malformed active structure and does not infer a mode', () => {
    expect(() => prepareFinancialTransport({ ...base(), mode: undefined })).toThrow('mode');
    expect(() => prepareFinancialTransport({ ...base(), items: null })).toThrow('single.items');
    expect(() => prepareFinancialTransport({ ...base(), mode: 'TIMELINE', expenses: null })).toThrow('expenses');
  });
  it('strict reader rejects raw numbers in each active field', () => {
    const strict = prepareFinancialTransport(base());
    for (const changed of [{ ...strict, taxPercent: 0 }, { ...strict, tipPercent: 0 },
      { ...strict, items: [item(1.005, '1')] }, { ...strict, items: [item('1.005', 1)] }]) {
      expect(() => assertStrictFinancialTransport(changed)).toThrow();
    }
  });
});
