import type { BillSession } from '../../types/bill';
import { financialMemberLabel } from '../../lib/financialMemberPresentation';
import type { Locale } from '../../hooks/useLocale';
import { formatV2ViewAmount, type FinancialViewModel } from '../../utils/financialViewModel';

const COPY = {
  en: { title: 'Financial preview', notice: 'Read only. Payment actions are unavailable for this version.', invalid: 'Unsupported version or invalid financial data.', incomplete: 'Incomplete calculation', total: 'Total', subtotal: 'Subtotal', tax: 'Tax', service: 'Service', shares: 'Calculated shares', transfers: 'Calculated transfers (not payment confirmations)', none: 'No transfers required by this calculation' },
  vi: { title: 'Xem trước tính tiền', notice: 'Chỉ xem. Phiên bản này chưa hỗ trợ thanh toán.', invalid: 'Phiên bản hoặc dữ liệu tài chính không hợp lệ.', incomplete: 'Chưa đủ dữ liệu tính tiền', total: 'Tổng cộng', subtotal: 'Tạm tính', tax: 'Thuế', service: 'Phí dịch vụ', shares: 'Phần tiền được tính', transfers: 'Khoản chuyển dự kiến (chưa xác nhận thanh toán)', none: 'Kết quả tính toán không yêu cầu chuyển khoản' },
  ru: { title: 'Предпросмотр расчёта', notice: 'Только просмотр. Оплата пока недоступна.', invalid: 'Неверная версия или данные расчёта.', incomplete: 'Расчёт не завершён', total: 'Итого', subtotal: 'Подытог', tax: 'Налог', service: 'Сбор', shares: 'Доли участников', transfers: 'Расчётные переводы (не подтверждения оплаты)', none: 'По расчёту переводы не требуются' },
  zh: { title: '费用预览', notice: '仅供查看。此版本暂不支持付款。', invalid: '版本或财务数据无效。', incomplete: '计算数据不完整', total: '总计', subtotal: '小计', tax: '税费', service: '服务费', shares: '计算分摊', transfers: '预计转账（非付款确认）', none: '计算结果无需转账' },
} satisfies Record<Locale, Record<string, string>>;

/** Preparation-only rendering: no write, share, QR or confirmation callbacks. */
export function VersionedBillPreview({ bill, view, locale }: {
  bill: BillSession;
  view: Extract<FinancialViewModel, { kind: 'v2' | 'invalid' }>;
  locale: Locale;
}) {
  const copy = COPY[locale];
  if (view.kind === 'invalid') return <section className="card p-4" role="status">{copy.invalid}</section>;
  const notice = import.meta.env.VITE_FINANCIAL_PAYMENT_V2_PREVIEW === 'true' ? {
    vi: 'Kết quả tính toán, chưa xác nhận thanh toán.',
    en: 'Calculated amounts, not payment confirmations.',
    ru: 'Расчётные суммы, не подтверждение оплаты.',
    zh: '计算金额，非付款确认。',
  }[locale] : copy.notice;
  const { result } = view;
  const totals = result.totals;
  const money = (amount: bigint | null) => formatV2ViewAmount(view, amount, locale) ?? '—';
  const name = (id: string) => {
    const member = [...(Array.isArray(bill.members) ? bill.members : []),
      ...(Array.isArray(bill.timelineMembers) ? bill.timelineMembers : [])].find(member => member?.id === id);
    return financialMemberLabel(id, member?.name, locale, {
      owner: Boolean(bill.user_id && (id === bill.user_id || member?.userId === bill.user_id)),
      shared: Boolean(bill.isSharedBill),
    });
  };
  const complete = result.status === 'complete' && result.memberBreakdowns !== null && result.settlements !== null;
  return <section className="card p-4 space-y-3" data-financial-preview="v2" aria-label={copy.title}>
    <h2 className="font-semibold">{bill.title || copy.title}</h2>
    <p role="status" className="text-sm text-ink-3">{notice}</p>
    <dl className="space-y-2">
      {([['subtotal', totals?.subtotal], ['tax', totals?.tax], ['service', totals?.service], ['total', totals?.total]] as const).map(([key, amount]) =>
        <div key={key} className="flex justify-between gap-2"><dt>{copy[key]}</dt><dd className="num" data-financial-amount={key}>{money(amount ?? null)}</dd></div>)}
    </dl>
    {!complete ? <p role="status" data-financial-incomplete="true">{copy.incomplete}</p> : <>
      <h3 className="font-semibold">{copy.shares}</h3>
      <ul>{result.memberBreakdowns?.map(row => <li className="flex justify-between gap-2" key={row.memberId} data-member-share={row.memberId}><span>{name(row.memberId)}</span><strong>{money(row.owed)}</strong></li>)}</ul>
      <h3 className="font-semibold">{copy.transfers}</h3>
      {result.settlements?.length === 0 ? <p>{copy.none}</p> : <ul>{result.settlements?.map(row =>
        <li key={JSON.stringify([row.fromMemberId, row.toMemberId])} data-calculated-transfer="true" className="flex justify-between gap-2"><span>{name(row.fromMemberId)} → {name(row.toMemberId)}</span><strong>{money(row.amount)}</strong></li>)}</ul>}
    </>}
  </section>;
}
