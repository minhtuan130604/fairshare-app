import { describe, expect, it } from 'vitest';
import { financialTransferKeyV2 as key } from './financialTransferKey';

describe('Financial V2 transfer keys (SQL189 contract)', () => {
  it.each([
    ['RUB', 'b', 'a', 125n, 'v2:RUB:62:61:125'],
    ['RUB', 'b', 'a', 135n, 'v2:RUB:62:61:135'],
    ['RUB', 'b', 'a', 1n, 'v2:RUB:62:61:1'],
    ['VND', 'b', 'a', 125n, 'v2:VND:62:61:125'],
    ['VND', 'b', 'a', 1n, 'v2:VND:62:61:1'],
    ['RUB', 'a', 'b', 125n, 'v2:RUB:61:62:125'],
    ['RUB', 'a>b', 'c', 125n, 'v2:RUB:613e62:63:125'],
    ['RUB', 'a', 'b>c', 125n, 'v2:RUB:61:623e63:125'],
    ['VND', 'a:b', 'c', 1n, 'v2:VND:613a62:63:1'],
    ['VND', 'a', 'b:c', 1n, 'v2:VND:61:623a63:1'],
    ['RUB', 'Ж', 'a', 1n, 'v2:RUB:d096:61:1'],
    ['VND', '安', 'a', 1n, 'v2:VND:e5ae89:61:1'],
    ['RUB', '😀', 'a', 1n, 'v2:RUB:f09f9880:61:1'],
    ['VND', 'ă', 'a', 1n, 'v2:VND:c483:61:1'],
    ['VND', 'a b', 'a', 1n, 'v2:VND:612062:61:1'],
    ['VND', 'A', 'a', 1n, 'v2:VND:41:61:1'],
    ['VND', 'b', 'a', 1000000000000n, 'v2:VND:62:61:1000000000000'],
    ['RUB', 'b', 'a', 100000000000000n, 'v2:RUB:62:61:100000000000000'],
  ] as const)('encodes %s %s -> %s (%s)', (currency, from, to, amount, expected) => {
    expect(key(currency, from, to, amount)).toBe(expected);
  });

  it.each(['', ' ', '\uFEFF', '\uD800', '\uDC00', 'a\uD800b', 'a\0b'])('rejects invalid ID %j', id => {
    expect(() => key('RUB', id, 'a', 1n)).toThrow();
    expect(() => key('RUB', 'a', id, 1n)).toThrow();
  });
  it.each([0n, -1n, 100000000000001n, 1, '1', NaN, Infinity, null])('rejects invalid amount %s', amount => {
    expect(() => key('RUB', 'b', 'a', amount as bigint)).toThrow();
  });
  it('rejects unsupported currency, self transfers and VND overflow', () => {
    expect(() => key('USD' as 'RUB', 'b', 'a', 1n)).toThrow();
    expect(() => key('RUB', 'a', 'a', 1n)).toThrow();
    expect(() => key('VND', 'b', 'a', 1000000000001n)).toThrow();
  });
  it('preserves IDs without trimming or Unicode normalization', () => {
    expect(key('VND', ' a ', 'b', 1n)).not.toBe(key('VND', 'a', 'b', 1n));
    expect(key('VND', 'é', 'b', 1n)).not.toBe(key('VND', 'e\u0301', 'b', 1n));
  });
  it.each(['x'.repeat(112), 'Ж'.repeat(56), '安'.repeat(37) + 'x', '😀'.repeat(28)])('accepts 112 UTF-8 bytes: %s', id => {
    expect(key('RUB', id, 'a', 1n)).toMatch(/^v2:RUB:/);
    expect(key('RUB', 'a', id, 1n)).toMatch(/^v2:RUB:/);
  });
  it.each(['x'.repeat(113), 'Ж'.repeat(56) + 'x', '安'.repeat(38), '😀'.repeat(28) + 'x'])('rejects overlong UTF-8 ID: %s', id => {
    expect(() => key('RUB', id, 'a', 1n)).toThrow('112 UTF-8 bytes');
    expect(() => key('RUB', 'a', id, 1n)).toThrow('112 UTF-8 bytes');
  });
  it('fits the payment storage constraint at maximum length and amount', () => {
    expect(key('RUB', '😀'.repeat(28), 'x'.repeat(112), 100000000000000n)).toHaveLength(472);
  });
  it('is injective across distinct tested tuples', () => {
    const ids = ['a', 'A', 'a>b', 'b>c', 'a:b', 'b:c', '😀', '\uE000', 'é', 'e\u0301'];
    const keys = new Set<string>();
    for (const currency of ['VND', 'RUB'] as const) for (const from of ids) for (const to of ids) {
      if (from === to) continue;
      for (const amount of [1n, 125n, 135n]) {
        const value = key(currency, from, to, amount);
        expect(keys.has(value)).toBe(false);
        keys.add(value);
      }
    }
    expect(keys.size).toBe(540);
  });
});
