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
