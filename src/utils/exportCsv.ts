import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { resolveFinancialBill } from './financialAdapter';
import { minorUnitsToDecimal } from './financialMoney';
import { findUnknownAssignmentIds } from './sharePreviewAudit';
import type { BillSession, Member } from '../types/bill';
import type { CellObject, Row } from 'write-excel-file/universal-single-thread';


const EXCEL_I18N = {
  vi: {
    billTitle: 'Tên hóa đơn', date: 'Ngày', currency: 'Loại tiền', grandTotal: 'Tổng cộng',
    details: 'Chi tiết chi tiêu', item: 'Món / Khoản chi', stage: 'Chặng', payer: 'Người ứng tiền',
    time: 'Thời gian', unitPrice: 'Đơn giá', quantity: 'Số lượng', total: 'Thành tiền',
    participants: 'Người tham gia', settlements: 'Chuyển khoản / Bù trừ công nợ', sender: 'Người chuyển',
    membersSummary: 'Phân chia theo thành viên', paidUpfront: 'Đã ứng trước', shouldPay: 'Phần phải trả', net: 'Số dư ròng', unknownMember: 'Thành viên chưa xác định', unknownWarning: 'CẢNH BÁO: Có thành viên được gán vào món nhưng không còn trong danh sách; kiểm tra phân chia trước khi chuyển tiền.', tax: 'Thuế', tip: 'Phí dịch vụ',
    receiver: 'Người nhận', amount: 'Số tiền', noAssignment: 'Chưa gán', subtotal: 'Tổng tạm tính', unallocated: 'Chưa phân bổ',
  },
  ru: {
    billTitle: 'Название счёта', date: 'Дата', currency: 'Валюта', grandTotal: 'Общая сумма',
    details: 'Детали расходов', item: 'Позиция / Расход', stage: 'Этап', payer: 'Оплатил', time: 'Время',
    unitPrice: 'Цена за единицу', quantity: 'Количество', total: 'Сумма', participants: 'Участники',
    settlements: 'Переводы / Долги', sender: 'Отправитель', receiver: 'Получатель', amount: 'Сумма',
    membersSummary: 'Распределение по участникам', paidUpfront: 'Внёс заранее', shouldPay: 'Доля участника', net: 'Итоговый баланс', unknownMember: 'Неизвестный участник', unknownWarning: 'ВНИМАНИЕ: В позициях есть ID участников без имён. Проверьте распределение перед переводом.', tax: 'Налог', tip: 'Сервисный сбор',
    noAssignment: 'Не назначено', subtotal: 'Промежуточный итог', unallocated: 'Не распределено между участниками',
  },
  en: {
    billTitle: 'Bill Title', date: 'Date', currency: 'Currency', grandTotal: 'Total Amount',
    details: 'Expense Details', item: 'Item / Expense', stage: 'Stage', payer: 'Paid By', time: 'Time',
    unitPrice: 'Unit Price', quantity: 'Qty', total: 'Total', participants: 'Participants',
    settlements: 'Transfers / Debts', sender: 'Sender', receiver: 'Receiver', amount: 'Amount',
    membersSummary: 'Member breakdown', paidUpfront: 'Paid upfront', shouldPay: 'Share owed', net: 'Net balance', unknownMember: 'Unknown member', unknownWarning: 'WARNING: Some items refer to members not in the bill. Review assignments before sending money.', tax: 'Tax', tip: 'Service fee',
    noAssignment: 'Unassigned', subtotal: 'Subtotal', unallocated: 'Unallocated balance',
  },
  zh: {
    billTitle: '账单名称', date: '日期', currency: '货币', grandTotal: '总金额', details: '费用明细',
    item: '项目 / 费用', stage: '阶段', payer: '付款人', time: '时间', unitPrice: '单价', quantity: '数量',
    total: '小计', participants: '参与人', settlements: '转账 / 结算', sender: '付款方', receiver: '收款方',
    amount: '金额', noAssignment: '未分配', subtotal: '小计', unallocated: '未分配金额',
    membersSummary: '成员分摊明细', paidUpfront: '预付金额', shouldPay: '应付份额', net: '净余额', unknownMember: '未知成员', unknownWarning: '警告：部分项目包含已不在账单中的成员 ID。转账前请检查分配情况。', tax: '税费', tip: '服务费',
  },
} as const;

type SupportedLocale = keyof typeof EXCEL_I18N;

// Keep the legacy entry point name for existing callers; the output is a real XLSX.
type CellValue = string | number;

function memberNames(ids: string[] | undefined, members: Member[], unknownLabel: string): string {
  if (!Array.isArray(ids)) return '';
  return ids.map(id => members.find(member => member.id === id)?.name?.trim() || `${unknownLabel} (${id.slice(0, 8)})`).join(', ');
}

export async function buildBillWorkbook(bill: BillSession, locale: string) {
  const financial = resolveFinancialBill(bill);
  if (financial.kind !== 'legacy' && (financial.kind !== 'v2' || financial.result.status !== 'complete' ||
      !financial.result.totals || !financial.result.memberBreakdowns || !financial.result.settlements)) {
    throw new Error('FINANCIAL_EXPORT_INCOMPLETE');
  }
  const dict = EXCEL_I18N[(['vi', 'ru', 'en', 'zh'].includes(locale) ? locale : 'vi') as SupportedLocale];
  const { default: writeXlsxFile } = await import('write-excel-file/universal-single-thread');
  const rows: Row[] = [];
  const widths = [38, 24, 20, 24, 42];
  const workbook = () => writeXlsxFile(rows, {
    sheet: 'FairShare', columns: widths.map(width => ({ width })),
  }, { fontFamily: 'Calibri', fontSize: 12 }).toArrayBuffer();
  const add = (values: CellValue[], style: 'normal' | 'header' | 'section' | 'total' = 'normal') => {
    const height = Math.min(409, Math.max(22, ...values.map((value, i) => {
      const width = style === 'section' ? widths.reduce((sum, w) => sum + w, 0) : widths[i];
      const lines = String(value).split('\n').reduce((n, line) => n + Math.max(1, Math.ceil([...line].length / (width * 0.75))), 0);
      return 16 * lines + 8;
    })));
    const cells: Row = values.map(value => {
      const numeric = typeof value === 'number';
      const cell: CellObject = numeric
        ? { value, type: Number, format: Number.isInteger(value) ? '#,##0' : '#,##0.00' }
        : { value, type: String, format: '@' };
      return {
        ...cell, height, wrap: true, alignVertical: 'center', align: numeric ? 'right' : 'left',
        ...(style !== 'normal' ? { fontWeight: 'bold' as const, backgroundColor: style === 'header' ? '#245CE5' : '#EAF1FF' } : {}),
        textColor: style === 'header' ? '#FFFFFF' : '#14223B',
        ...(style === 'section' ? { columnSpan: widths.length } : {}),
      };
    });
    if (style === 'section') while (cells.length < widths.length) cells.push(null);
    rows.push(cells);
  };
  const section = (value: string) => add([value], 'section');
  const money = (value: number) => Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
  section(bill.title || dict.billTitle);
  if (financial.kind === 'v2') {
    const result = financial.result;
    // Keep exact decimal text for V2, including values exceeding Excel's 15-digit precision.
    const exact = (value: bigint) => minorUnitsToDecimal(value, result.currency);
    const catalog = [...bill.members, ...(bill.timelineMembers || [])];
    const name = (id: string) => catalog.find(member => member.id === id)?.name || id;
    const totals = result.totals!;
    add([result.calculationVersion, result.currency]);
    add([dict.subtotal, exact(totals.subtotal)]);
    add([dict.tip, exact(totals.service)]);
    add([dict.tax, exact(totals.tax)]);
    add([dict.grandTotal, exact(totals.total)], 'total');
    section(dict.membersSummary);
    add([dict.participants, dict.shouldPay, dict.paidUpfront, dict.net], 'header');
    for (const m of result.memberBreakdowns!) add([name(m.memberId), exact(m.owed), exact(m.paid), exact(m.netBalance)]);
    section(dict.settlements);
    add([dict.sender, dict.receiver, dict.amount], 'header');
    for (const transfer of result.settlements!) add([name(transfer.fromMemberId), name(transfer.toMemberId), exact(transfer.amount)]);
    return workbook();
  }
  if (financial.kind !== 'legacy') throw new Error('FINANCIAL_EXPORT_INCOMPLETE');
  const formattedDate = new Intl.DateTimeFormat(({ vi: 'vi-VN', ru: 'ru-RU', zh: 'zh-CN', en: 'en-US' } as Record<string, string>)[locale] || 'vi-VN', {
    day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(bill.date || Date.now()));
  const members = [...(bill.members || []), ...(bill.mode === 'TIMELINE' ? bill.timelineMembers || [] : [])]
    .filter((member, index, list) => list.findIndex(candidate => candidate.id === member.id) === index);
  const totals = calculateBillTotals(bill);
  const breakdowns = calculateMemberBreakdowns(bill);
  const unallocated = totals.total - breakdowns.reduce((sum, row) => sum + row.totalOwed, 0);
  const missingIds = findUnknownAssignmentIds(bill);
  const name = (id: string) => members.find(member => member.id === id)?.name?.trim() || `${dict.unknownMember} (${id.slice(0, 8)})`;
  add([dict.billTitle, bill.title || dict.billTitle]);
  add([dict.date, formattedDate]);
  add([dict.currency, bill.currency]);
  add([dict.subtotal, money(totals.subtotal)]);
  add([dict.tip, money(totals.tip)]);
  add([dict.tax, money(totals.tax)]);
  add([dict.grandTotal, money(totals.total)], 'total');
  if (unallocated > 0.01) add([dict.unallocated, money(unallocated)]);
  if (missingIds.length) section(`${dict.unknownWarning} (${missingIds.length})`);
  section(dict.details);
  const header = () => add([dict.item, dict.unitPrice, dict.quantity, dict.total, dict.participants], 'header');
  const itemRows = (items: BillSession['items'], fallback?: string[]) => {
    for (const item of items) {
      const price = Number(item.price) || 0;
      const qty = Number(item.quantity) || 0;
      const ids = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : fallback;
      add([item.name, money(price), money(qty), money(price * qty), memberNames(ids, members, dict.unknownMember) || dict.noAssignment]);
    }
  };
  if (bill.mode === 'TIMELINE') {
    for (const [index, expense] of (bill.expenses || []).entries()) {
      section(`${dict.stage} ${index + 1}: ${expense.title || ''} | ${dict.payer}: ${name(expense.payerId)} | ${dict.time}: ${expense.time || dict.noAssignment}`);
      header();
      itemRows(expense.items || [], expense.participantIds);
      const subtotal = (expense.items || []).reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
      const tax = subtotal * ((Number(expense.taxPercent) || 0) / 100);
      const tip = subtotal * ((Number(expense.tipPercent) || 0) / 100);
      add([dict.subtotal, '', '', money(subtotal)], 'total');
      if (tip) add([`${dict.tip} (${expense.tipPercent}%)`, '', '', money(tip)]);
      if (tax) add([`${dict.tax} (${expense.taxPercent}%)`, '', '', money(tax)]);
      add([dict.grandTotal, '', '', money(subtotal + tax + tip)], 'total');
    }
  } else {
    header();
    itemRows(bill.items || []);
  }
  section(dict.membersSummary);
  add([dict.participants, dict.shouldPay, dict.paidUpfront, dict.net], 'header');
  for (const b of breakdowns) add([name(b.memberId), money(b.totalOwed), money(b.totalPaidUpfront), money(b.netBalance)]);
  const settlements = calculateSettlements(breakdowns);
  if (settlements.length) {
    section(dict.settlements);
    add([dict.sender, dict.receiver, dict.amount], 'header');
    for (const transfer of settlements) add([name(transfer.fromMemberId), name(transfer.toMemberId), money(transfer.amount)]);
  }
  return workbook();
}

export async function prepareBillSpreadsheet(bill: BillSession, locale: string): Promise<File> {
  const buffer = await buildBillWorkbook(bill, locale);
  return new File([new Uint8Array(buffer)], `${(bill.title || 'bill').replace(/[^\p{L}\p{N}]+/gu, '_')}_fairshare.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function downloadBillSpreadsheet(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  try { link.click(); }
  finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); }
}

export async function exportBillToCsv(bill: BillSession, locale: string, isCurrent = () => true): Promise<void> {
  const file = await prepareBillSpreadsheet(bill, locale);
  if (isCurrent()) downloadBillSpreadsheet(file);
}
