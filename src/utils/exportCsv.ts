import { calculateBillTotals, calculateMemberBreakdowns, calculateSettlements } from './calculations';
import { resolveFinancialBill } from './financialAdapter';
import { minorUnitsToDecimal } from './financialMoney';
import { findUnknownAssignmentIds } from './sharePreviewAudit';
import type { BillSession, Member } from '../types/bill';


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

function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function textCell(value: string | number): string {
  const raw = String(value);
  // Guard against spreadsheet-formula injection in user-entered bill/item/member names.
  const safe = /^[\s]*[=+@-]/.test(raw) ? `'${raw}` : raw;
  return `<td class="text-cell">${escapeHtml(safe)}</td>`;
}

const renderExcelNumberCell = (val: number, isCurrency = true): string => {
  if (typeof val !== 'number' || Number.isNaN(val)) return '<td class="number-cell">0</td>';

  const isInt = Number.isInteger(val);
  const numFormat = isInt
    ? (isCurrency ? '#,##0' : '0')
    : (isCurrency ? '#,##0.00' : '0.##');
  const formattedText = isInt
    ? Math.round(val).toLocaleString('en-US')
    : val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return `<td class="number-cell" style="mso-number-format:'${numFormat}';">${escapeHtml(formattedText)}</td>`;
};


function headerCell(value: string): string {
  return `<th>${escapeHtml(value)}</th>`;
}

function memberNames(ids: string[] | undefined, members: Member[], unknownLabel: string): string {
  if (!Array.isArray(ids)) return '';
  return ids.map(id => members.find(member => member.id === id)?.name?.trim() || `${unknownLabel} (${id.slice(0, 8)})`).join(', ');
}

export function exportBillToCsv(bill: BillSession, locale: string): void {
  const currentLocale: SupportedLocale = (['vi', 'ru', 'en', 'zh'].includes(locale) ? locale : 'vi') as SupportedLocale;
  const dict = EXCEL_I18N[currentLocale];
  const financial = resolveFinancialBill(bill);
  if (financial.kind !== 'legacy') {
    if (financial.kind !== 'v2' || financial.result.status !== 'complete' ||
        !financial.result.totals || !financial.result.memberBreakdowns || !financial.result.settlements) {
      throw new Error('FINANCIAL_EXPORT_INCOMPLETE');
    }
    const result = financial.result;
    const money = (value: bigint) => `<td class="exact-money">${escapeHtml(minorUnitsToDecimal(value, result.currency))}</td>`;
    const catalog = [...bill.members, ...(bill.timelineMembers || [])];
    const name = (id: string) => catalog.find(member => member.id === id)?.name || id;
    const row = (label: string, value: bigint) => `<tr>${textCell(label)}${money(value)}</tr>`;
    const totals = result.totals!;
    const members = result.memberBreakdowns!.map(m => `<tr>${textCell(name(m.memberId))}${money(m.owed)}${money(m.paid)}${money(m.netBalance)}</tr>`).join('');
    const transfers = result.settlements!.map(s => `<tr>${textCell(name(s.fromMemberId))}${textCell(name(s.toMemberId))}${money(s.amount)}</tr>`).join('');
    // V2 export is an exact summary, not a reconstruction of rounded per-line values.
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>td,th{padding:8px;border:1px solid #dce4f2}.exact-money{mso-number-format:'\\@';text-align:right}.text-cell{mso-number-format:'\\@'}</style></head><body>
      <h1>${escapeHtml(bill.title || dict.billTitle)}</h1><p>${escapeHtml(result.calculationVersion)} · ${result.currency}</p>
      <table>${row(dict.subtotal, totals.subtotal)}${row(dict.tip, totals.service)}${row(dict.tax, totals.tax)}${row(dict.grandTotal, totals.total)}</table>
      <h2>${escapeHtml(dict.membersSummary)}</h2><table><tr>${headerCell(dict.participants)}${headerCell(dict.shouldPay)}${headerCell(dict.paidUpfront)}${headerCell(dict.net)}</tr>${members}</table>
      <h2>${escapeHtml(dict.settlements)}</h2><table><tr>${headerCell(dict.sender)}${headerCell(dict.receiver)}${headerCell(dict.amount)}</tr>${transfers}</table></body></html>`;
    downloadExcel(html, bill.title);
    return;
  }
  const localeMap: Record<SupportedLocale, string> = {
    vi: 'vi-VN',
    ru: 'ru-RU',
    zh: 'zh-CN',
    en: 'en-US',
  };
  const formattedDate = new Intl.DateTimeFormat(localeMap[currentLocale], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(bill.date || Date.now()));
  const members = [
    ...(Array.isArray(bill.members) ? bill.members : []),
    ...(bill.mode === 'TIMELINE' && Array.isArray(bill.timelineMembers) ? bill.timelineMembers : []),
  ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);

  const totals = calculateBillTotals(bill);
  const breakdowns = calculateMemberBreakdowns(bill);
  const unallocatedAmount = totals.total - breakdowns.reduce((sum, row) => sum + row.totalOwed, 0);
  const missingIds = findUnknownAssignmentIds(bill);
  const nameForId = (id: string) => members.find(member => member.id === id)?.name?.trim() || `${dict.unknownMember} (${id.slice(0, 8)})`;
  const overviewRows = [
    `<tr>${textCell(dict.billTitle)}${textCell(bill.title || dict.billTitle)}</tr>`,
    `<tr>${textCell(dict.date)}${textCell(formattedDate)}</tr>`,
    `<tr>${textCell(dict.currency)}${textCell(bill.currency)}</tr>`,
    `<tr>${textCell(dict.subtotal)}${renderExcelNumberCell(totals.subtotal)}</tr>`,
    `<tr>${textCell(dict.tip)}${renderExcelNumberCell(totals.tip)}</tr>`,
    `<tr>${textCell(dict.tax)}${renderExcelNumberCell(totals.tax)}</tr>`,
    `<tr class="grand-total">${textCell(dict.grandTotal)}${renderExcelNumberCell(totals.total)}</tr>`,
    ...(unallocatedAmount > 0.01 ? [`<tr>${textCell(dict.unallocated)}${renderExcelNumberCell(unallocatedAmount)}</tr>`] : []),
  ].join('');

  let detailRows = '';
  if (bill.mode === 'TIMELINE') {
    for (const [index, expense] of (bill.expenses || []).entries()) {
      const payerName = nameForId(expense.payerId);
      detailRows += `<tr class="expense-heading"><th colspan="5">${escapeHtml(`${dict.stage} ${index + 1}: ${expense.title || ''} | ${dict.payer}: ${payerName || dict.noAssignment} | ${dict.time}: ${expense.time || dict.noAssignment}`)}</th></tr>`;
      detailRows += `<tr>${headerCell(dict.item)}${headerCell(dict.unitPrice)}${headerCell(dict.quantity)}${headerCell(dict.total)}${headerCell(dict.participants)}</tr>`;
      for (const item of expense.items || []) {
        const price = Number(item.price) || 0;
        const quantity = Number(item.quantity) || 0;
        const itemParticipants = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : expense.participantIds;
        detailRows += `<tr>${textCell(item.name)}${renderExcelNumberCell(price)}${renderExcelNumberCell(quantity, false)}${renderExcelNumberCell(price * quantity)}${textCell(memberNames(itemParticipants, members, dict.unknownMember) || dict.noAssignment)}</tr>`;
      }
      const expenseSubtotal = (expense.items || []).reduce(
        (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0),
        0,
      );
      const expenseTax = expenseSubtotal * ((Number(expense.taxPercent) || 0) / 100);
      const expenseTip = expenseSubtotal * ((Number(expense.tipPercent) || 0) / 100);
      detailRows += `<tr class="subtotal-row">${textCell(dict.subtotal)}${textCell('')}${textCell('')}${renderExcelNumberCell(expenseSubtotal)}${textCell('')}</tr>`;
      if (expenseTip) detailRows += `<tr>${textCell(`${dict.tip} (${expense.tipPercent}%)`)}${textCell('')}${textCell('')}${renderExcelNumberCell(expenseTip)}${textCell('')}</tr>`;
      if (expenseTax) detailRows += `<tr>${textCell(`${dict.tax} (${expense.taxPercent}%)`)}${textCell('')}${textCell('')}${renderExcelNumberCell(expenseTax)}${textCell('')}</tr>`;
      detailRows += `<tr class="grand-total">${textCell(dict.grandTotal)}${textCell('')}${textCell('')}${renderExcelNumberCell(expenseSubtotal + expenseTip + expenseTax)}${textCell('')}</tr>`;
    }
  } else {
    detailRows += `<tr>${headerCell(dict.item)}${headerCell(dict.unitPrice)}${headerCell(dict.quantity)}${headerCell(dict.total)}${headerCell(dict.participants)}</tr>`;
    for (const item of bill.items || []) {
      const price = Number(item.price) || 0;
      const quantity = Number(item.quantity) || 0;
      detailRows += `<tr>${textCell(item.name)}${renderExcelNumberCell(price)}${renderExcelNumberCell(quantity, false)}${renderExcelNumberCell(price * quantity)}${textCell(memberNames(item.assignedMemberIds, members, dict.unknownMember) || dict.noAssignment)}</tr>`;
    }
  }

  const memberRows = breakdowns.map(b => `<tr>${textCell(nameForId(b.memberId))}${renderExcelNumberCell(b.totalOwed)}${renderExcelNumberCell(b.totalPaidUpfront)}${renderExcelNumberCell(b.netBalance)}</tr>`).join('');
  const memberTable = `<h2>${escapeHtml(dict.membersSummary)}</h2><table class="wide-table"><tr>${headerCell(dict.participants)}${headerCell(dict.shouldPay)}${headerCell(dict.paidUpfront)}${headerCell(dict.net)}</tr>${memberRows}</table>`;
  const warning = missingIds.length ? `<p class="warning">${escapeHtml(dict.unknownWarning)} (${missingIds.length})</p>` : '';

  const settlements = calculateSettlements(breakdowns);
  let settlementTable = '';
  if (settlements.length > 0) {
    const settlementRows = settlements.map((settlement) => `<tr>${textCell(nameForId(settlement.fromMemberId))}${textCell(nameForId(settlement.toMemberId))}${renderExcelNumberCell(settlement.amount)}</tr>`).join('');
    settlementTable = `<h2>${escapeHtml(dict.settlements)}</h2><table><tr>${headerCell(dict.sender)}${headerCell(dict.receiver)}${headerCell(dict.amount)}</tr>${settlementRows}</table>`;
  }

  const template = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta http-equiv="content-type" content="text/html; charset=UTF-8" />
  <style>
    body { font-family: Calibri, Arial, sans-serif; color:#14223b; }
    table { border-collapse: collapse; font-family: Calibri, Arial, sans-serif; margin-bottom: 22px; width: 100%; }
    td { mso-number-format:General; }
    .wide-table { width:100%; }
    th { background-color: #245ce5; color: #ffffff; font-weight: bold; border: 1px solid #b6c9f2; padding: 9px 12px; }
    .expense-heading th { background-color:#dce8ff; color:#173a7d; text-align:left; padding:10px; }
    .grand-total td, .subtotal-row td { background:#edf4ff; font-weight:bold; }
    tr:nth-child(even) td { background-color:#f8faff; }
    .warning { border:1px solid #e5a64e; padding:12px; background:#fff5e4; color:#844b05; font-weight:bold; }
    td { border: 1px solid #dce4f2; padding: 8px 12px; vertical-align:top; }
    .text-cell { min-width:95px; max-width:440px; word-wrap:break-word; }
    h1 { font-family: Calibri, Arial, sans-serif; font-size: 22px; color: #155eef; margin-top:15px; }
    h2 { font-family: Calibri, Arial, sans-serif; font-size: 16px; color: #14223b; margin-top:20px; }
    .number-cell { text-align: right; }
    .text-cell { text-align: left; }
  </style>
</head>
<body>
  <h1>${escapeHtml(bill.title || dict.billTitle)}</h1>
  <table>${overviewRows}</table>
  ${warning}
  <h2>${escapeHtml(dict.details)}</h2>
  <table>${detailRows}</table>
  ${memberTable}
  ${settlementTable}
</body>
</html>`;

  downloadExcel(template, bill.title);
}

function downloadExcel(template: string, title: string): void {
  const excelBlob = new Blob(['\uFEFF' + template], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const downloadUrl = URL.createObjectURL(excelBlob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `${(title || 'bill').replace(/\s+/g, '_')}_fairshare.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(downloadUrl);
}
