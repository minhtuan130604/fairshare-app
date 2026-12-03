import { describe, expect, it } from 'vitest';
import { receiptFeesCompatible, receiptReviewTotal, receiptTotalDiff } from './ocrReview';

describe('receipt review reconciliation', () => {
  it('does not add VAT already included in the recognized item prices', () => {
    expect(receiptReviewTotal(687.2516, 0, 0)).toBeCloseTo(687.2516, 4);
    expect(receiptTotalDiff(687.2516, 737, 'RUB')).toBe(-49.75);
  });
  it('retains the actual 0.15 RUB discrepancy instead of inventing an adjustment', () => {
    const total = receiptReviewTotal(737.1516, 0, 0);
    expect(total).toBeCloseTo(737.1516, 4);
    expect(receiptTotalDiff(total, 737, 'RUB')).toBe(0.15);
  });
  it('applies separate VAT and fees on the same subtotal', () => {
    expect(receiptReviewTotal(100, 10, 5)).toBeCloseTo(115, 8);
  });
  it('compares amounts at displayed precision', () => {
    expect(receiptTotalDiff(737.1516, 737.15, 'RUB')).toBe(0);
    expect(receiptTotalDiff(10000.1, 10000, 'VND')).toBe(0);
    expect(receiptTotalDiff(10000.6, 10000, 'VND')).toBe(1);
  });
  it('allows clearing stale fees on an empty target only', () => {
    expect(receiptFeesCompatible({ items: [], taxPercent: 18, tipPercent: 0 }, 0, 0)).toBe(true);
    expect(receiptFeesCompatible({ items: [{}], taxPercent: 18, tipPercent: 0 }, 0, 0)).toBe(false);
  });
  it('allows importing into a nonempty target only when additive rates match', () => {
    expect(receiptFeesCompatible({ items: [{}], taxPercent: 10, tipPercent: 5 }, 10, 5)).toBe(true);
    expect(receiptFeesCompatible({ items: [{}], taxPercent: 10, tipPercent: 5 }, 10, 0)).toBe(false);
    expect(receiptFeesCompatible(undefined, 0, 0)).toBe(false);
  });
});
