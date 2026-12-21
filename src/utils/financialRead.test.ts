import { describe, expect, it } from 'vitest';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';
import { billTotalOrLegacy, formatBillTotal, isRenderableFinancialBill, readFinancialResult } from './financialRead';
import type { BillSession } from '../types/bill';

const v2 = (overrides: Record<string, unknown> = {}) => ({
  id: 'v2', title: 'V2', date: '2026-12-10T12:00:00.000Z', calculationVersion: CALCULATION_VERSION_V2,
  mode: 'SINGLE', currency: 'VND', splitMode: 'ITEMIZED', taxBase: 'SUBTOTAL',
  members: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], paidByMemberId: 'a',
  items: [{ id: 'item', price: '100', quantity: '1', assignedMemberIds: ['a', 'b'] }],
  taxPercent: '0', tipPercent: '0', expenses: [], ...overrides,
}) as unknown as BillSession;

describe('financial read boundary', () => {
  it('keeps V1 totals on the caller-provided legacy result', () => {
    const legacy = { ...v2(), calculationVersion: undefined, currency: 'VND' } as BillSession;
    expect(billTotalOrLegacy(legacy, 123.45)).toBe(123.45);
    expect(formatBillTotal(legacy, 'en', 123.45)).toContain('123');
    expect(isRenderableFinancialBill(legacy)).toBe(true);
  });

  it.each([
    ['SINGLE VND', v2(), 100n, '₫100'],
    ['SINGLE RUB', v2({ currency: 'RUB', items: [{ id: 'item', price: '1.23', quantity: '1', assignedMemberIds: ['a', 'b'] }] }), 123n, 'RUB'],
    ['TIMELINE VND', v2({ mode: 'TIMELINE', items: [], paidByMemberId: '', expenses: [{ id: 'e', payerId: 'a', participantIds: ['a', 'b'], items: [{ id: 'i', price: '100', quantity: '1', assignedMemberIds: ['a', 'b'] }], tipPercent: '0', taxPercent: '0', taxBase: 'SUBTOTAL' }] }), 100n, '100'],
    ['TIMELINE RUB', v2({ mode: 'TIMELINE', currency: 'RUB', items: [], paidByMemberId: '', expenses: [{ id: 'e', payerId: 'a', participantIds: ['a', 'b'], items: [{ id: 'i', price: '0.03', quantity: '1', assignedMemberIds: ['a', 'b'] }], tipPercent: '0', taxPercent: '0', taxBase: 'SUBTOTAL' }] }), 3n, 'RUB'],
  ])('reads %s with exact minor units', (_name, bill, total, formatted) => {
    expect(readFinancialResult(bill as BillSession)?.totals?.total).toBe(total);
    expect(formatBillTotal(bill as BillSession, 'en')).toContain(formatted);
  });

  it('applies SUBTOTAL_PLUS_SERVICE before VAT', () => {
    const result = readFinancialResult(v2({ items: [{ id: 'item', price: '100', quantity: '1', assignedMemberIds: ['a'] }], tipPercent: '10', taxPercent: '20', taxBase: 'SUBTOTAL_PLUS_SERVICE' }));
    expect(result?.totals).toMatchObject({ subtotal: 100n, service: 10n, tax: 22n, total: 132n });
  });

  it('preserves RUB kopecks and avoids floating-point accumulation', () => {
    const first = v2({ currency: 'RUB', items: [{ id: 'a', price: '0.01', quantity: '1', assignedMemberIds: ['a'] }] });
    const second = v2({ currency: 'RUB', items: [{ id: 'b', price: '0.02', quantity: '1', assignedMemberIds: ['a'] }] });
    expect(billTotalOrLegacy(first)).toBe(0.01);
    expect(billTotalOrLegacy(second)).toBe(0.02);
    expect((readFinancialResult(first)!.totals!.total + readFinancialResult(second)!.totals!.total)).toBe(3n);
    expect(formatBillTotal(v2({ currency: 'RUB', items: [{ id: 'a', price: '0.01', quantity: '1', assignedMemberIds: ['a'] }, { id: 'b', price: '0.02', quantity: '1', assignedMemberIds: ['a'] }] }), 'en')).toContain('0.03');
  });

  it('keeps V1 and V2 same-currency totals as explicit values and separates currencies', () => {
    const v2Total = billTotalOrLegacy(v2({ currency: 'VND' }));
    const legacyTotal = billTotalOrLegacy({ ...v2({ currency: 'VND' }), calculationVersion: undefined } as BillSession, 25);
    expect(v2Total).toBe(100);
    expect(legacyTotal).toBe(25);
    expect(v2Total! + legacyTotal!).toBe(125);
    expect(billTotalOrLegacy(v2({ currency: 'RUB', items: [{ id: 'i', price: '1.00', quantity: '1', assignedMemberIds: ['a'] }] }))).toBe(1);
  });

  it('fails closed for unsupported, malformed, incomplete and unsafe V2 documents', () => {
    expect(isRenderableFinancialBill(v2({ calculationVersion: 'future' }))).toBe(false);
    expect(isRenderableFinancialBill(v2({ items: undefined }))).toBe(false);
    expect(isRenderableFinancialBill(v2({ items: [{ id: 'i', price: 'bad', quantity: '1', assignedMemberIds: ['a'] }] }))).toBe(false);
    expect(isRenderableFinancialBill(v2({ items: [{ id: 'i', price: '100', quantity: '1', assignedMemberIds: [] }] }))).toBe(false);
    const huge = v2({ items: [{ id: 'i', price: '1000000000001', quantity: '1', assignedMemberIds: ['a'] }] });
    expect(readFinancialResult(huge)).not.toBeNull();
    expect(billTotalOrLegacy(huge)).toBeNull();
    expect(formatBillTotal(huge, 'en')).toContain('1,000,000,000,001');
  });
});
