// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildBillWorkbook, exportBillToCsv } from './exportCsv';
import { baselineBill, baselineExpense, baselineItem } from '../test/fixtures/financialBaseline';
import type { BillSession } from '../types/bill';

afterEach(() => vi.restoreAllMocks());
async function exportRows(bill: BillSession) {
  const bytes = await buildBillWorkbook(bill, 'en');
  const entries = unzipSync(new Uint8Array(bytes));
  const xml = (path: string) => new DOMParser().parseFromString(strFromU8(entries[path]), 'application/xml');
  const sheet = xml('xl/worksheets/sheet1.xml');
  const strings = Array.from(xml('xl/sharedStrings.xml').getElementsByTagName('si'), entry => entry.textContent);
  const columns = sheet.getElementsByTagName('col');
  expect(Number(columns[0].getAttribute('width'))).toBeGreaterThan(30);
  expect(sheet.getElementsByTagName('mergeCell').length).toBeGreaterThan(0);
  expect(sheet.getElementsByTagName('f').length).toBe(0);
  expect(sheet.getElementsByTagName('row')[0].getAttribute('ht')).toBeTruthy();
  return Array.from(sheet.getElementsByTagName('row'), row => {
    const values: unknown[] = Array(5).fill(null);
    for (const cell of Array.from(row.getElementsByTagName('c'))) {
      const index = cell.getAttribute('r')!.charCodeAt(0) - 65;
      const raw = cell.getElementsByTagName('v')[0]?.textContent;
      if (raw != null) values[index] = cell.getAttribute('t') === 's' ? strings[Number(raw)] : Number(raw);
    }
    return values;
  });
}

describe('generated XLSX financial baseline', () => {
  it.each(['SINGLE', 'TIMELINE'] as const)('%s exports numeric totals and debts', async mode => {
    const rows = await exportRows(baselineBill({ mode, expenses: [baselineExpense()] }));
    expect(rows.some(row => row[0] === 'Total Amount' && row[1] === 120000)).toBe(true);
    expect(rows.some(row => row.includes(60000))).toBe(true);
    expect(rows.some(row => row.includes(121000))).toBe(false);
  });

  it.each(['VND', 'RUB'] as const)('%s preserves numeric fractions', async currency => {
    const rows = await exportRows(baselineBill({ currency, items: [baselineItem({ price: 101.25, quantity: 1.5 })], taxPercent: 8, tipPercent: 5 }));
    expect(rows.some(row => row[0] === 'Total Amount' && row[1] === 171.62)).toBe(true);
    expect(rows.some(row => row.includes(85.81))).toBe(true);
    expect(rows.some(row => row.includes(1.5))).toBe(true);
  });
  it('stores localized receipt amounts as numbers and names as text', async () => {
    const rows = await exportRows(baselineBill({ items: [baselineItem({ name: '=2+2', price: 310000, quantity: 1 })] }));
    expect(rows.some(row => row[0] === '=2+2' && row[1] === 310000)).toBe(true);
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
    const rows = await exportRows(v2());
    expect(rows.some(row => row.includes('fairshare-financial-v2.0.0'))).toBe(true);
    expect(rows.some(row => row[0] === 'Payer' && row[1] === 'Owner' && row[2] === '1.25')).toBe(true);
  });
  it('rejects incomplete or unknown versions before download', async () => {
    const bill = v2();
    bill.items[0].assignedMemberIds = [];
    await expect(exportBillToCsv(bill, 'en')).rejects.toThrow('FINANCIAL_EXPORT_INCOMPLETE');
    await expect(exportBillToCsv({ ...v2(), calculationVersion: 'future' }, 'en')).rejects.toThrow('FINANCIAL_EXPORT_INCOMPLETE');
  });
});
