import { describe, expect, it } from 'vitest';
import { settledSettlementKeys, settlementKey } from './settlementKeys';
import { unresolvedSettlementKeys } from './settlementKeys';

const first = { fromMemberId: 'payer', toMemberId: 'receiver', amount: 10.24 };
const second = { fromMemberId: 'payer', toMemberId: 'receiver', amount: 10.49 };

describe('settlement identity', () => {
  it('keeps distinct fractional transfers distinct', () => {
    expect(settlementKey(first)).not.toBe(settlementKey(second));
  });

  it('does not resolve an ambiguous rounded legacy key', () => {
    expect(settledSettlementKeys([first, second], ['payer>receiver:10'])).toEqual(new Set());
  });

  it('does not map a legacy rounded key onto a current transfer', () => {
    expect(settledSettlementKeys([first], ['payer>receiver:10'])).toEqual(new Set());
    expect(unresolvedSettlementKeys([first], ['payer>receiver:10'])).toEqual(new Set([settlementKey(first)]));
  });

  it('keeps an exact current key stable across floating-point noise', () => {
    expect(settlementKey({ ...first, amount: 10.240000000000002 })).toBe(settlementKey(first));
  });
});
