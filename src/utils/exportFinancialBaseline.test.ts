// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportBillToCsv } from './exportCsv';
import { baselineBill, baselineExpense, baselineItem } from '../test/fixtures/financialBaseline';
import type { BillSession } from '../types/bill';

afterEach(() => vi.restoreAllMocks());
async function exportHtml(bill: BillSession) {
  let captured: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
    captured = blob as Blob;
    return 'blob:synthetic-export';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  exportBillToCsv(bill, 'en');
  expect(captured).toBeDefined();
  return captured!.text();
}

describe('D3.2A generated XLS financial baseline', () => {
  it.each(['SINGLE', 'TIMELINE'] as const)('%s export agrees with utility total and debt, not cloud summary', async mode => {
    const html = await exportHtml(baselineBill({ mode, expenses: [baselineExpense()] }));
    expect(html).toMatch(/Total Amount<\/td><td[^>]*>120,000<\/td>/);
    expect(html).toContain('>60,000</td>');
    expect(html).not.toContain('>121,000</td>');
  });

  it.each(['VND', 'RUB'] as const)('%s export renders fractions to two places regardless of currency', async currency => {
    const html = await exportHtml(baselineBill({ currency, items: [baselineItem({ price: 101.25, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 }));
    expect(html).toMatch(/Total Amount<\/td><td[^>]*>171.62<\/td>/);
    expect(html).toContain('>85.81</td>');
    expect(html).toContain('>1.50</td>');
  });
});

describe('P6.5 exact V2 export', () => {
  const v2 = (): BillSession => ({
    id: 'v2-export', title: 'Exact', date: '2026-12-05', currency: 'RUB', mode: 'SINGLE',
    calculationVersion: 'fairshare-financial-v2.0.0', taxBase: 'SUBTOTAL', splitMode: 'ITEMIZED',
    paidByMemberId: 'a', tipPercent: 0, taxPercent: 0,
    members: [{ id: 'a', name: 'Owner', avatarColor: '' }, { id: 'b', name: 'Payer', avatarColor: '' }],
    items: [{ id: 'i', name: 'Test', price: 1.25, quantity: 1, assignedMemberIds: ['b'] }],
  });
  it('exports exact V2 totals and settlement without legacy recalculation', async () => {
    const html = await exportHtml(v2());
    expect(html).toContain('fairshare-financial-v2.0.0');
    expect(html).toContain('>1.25</td>');
    expect(html).toContain('>Payer</td><td class="text-cell">Owner</td><td class="exact-money">1.25</td>');
  });
  it('rejects incomplete or unknown versions before download', () => {
    const bill = v2();
    bill.items[0].assignedMemberIds = [];
    expect(() => exportBillToCsv(bill, 'en')).toThrow('FINANCIAL_EXPORT_INCOMPLETE');
    expect(() => exportBillToCsv({ ...v2(), calculationVersion: 'future' }, 'en')).toThrow('FINANCIAL_EXPORT_INCOMPLETE');
  });
});
