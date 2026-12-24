import { useMemo, useRef, useState } from 'react';
import { useBillStore } from '../../store/useBillStore';
import { useProfileStore } from '../../store/useProfileStore';
import type { BillSession, CurrencyCode } from '../../types/bill';
import type { Locale } from '../../hooks/useLocale';
import { buildCreateDocument, newCreateExpense, newCreateLine, newFinancialDraft, type CreateExpense, type CreateLine, type FinancialCreateDraft } from '../../lib/financialCreateV2';
import { VersionedLinkedFriends } from './VersionedLinkedFriends';
import { formatMinorUnits } from '../../utils/financialMoney';

const COPY = {
  vi: { open: 'Tạo hóa đơn V2', cancel: 'Đóng', title: 'Tên hóa đơn', single: 'Hóa đơn lẻ', timeline: 'Hóa đơn nhóm', currency: 'Tiền tệ', members: 'Thành viên', member: 'Tên thành viên', addMember: 'Thêm thành viên', me: 'Tôi', expense: 'Tên khoản chi', time: 'Giờ', mode: 'Loại hóa đơn', addExpense: 'Thêm khoản chi', payer: 'Người trả trước', name: 'Tên món', price: 'Đơn giá', quantity: 'Số lượng', addItem: 'Thêm món', tax: 'Thuế (%)', service: 'Phí dịch vụ (%)', base: 'Cơ sở tính thuế', subtotal: 'Tiền món', plus: 'Tiền món + phí dịch vụ', assigned: 'Chia cho', remove: 'Xóa', total: 'Tổng cộng', invalid: 'Điền đầy đủ và kiểm tra số tiền, người trả và người chia.', save: 'Lưu hóa đơn V2', saving: 'Đang lưu…', failed: 'Chưa thể tạo hóa đơn. Kiểm tra trạng thái đồng bộ trước khi thử lại.', note: 'Bản nháp chưa gửi sẽ mất khi đóng hoặc tải lại. Chỉ gửi khi bấm Lưu.' },
  en: { open: 'Create V2 bill', cancel: 'Close', title: 'Bill title', single: 'Single bill', timeline: 'Group bill', currency: 'Currency', members: 'Members', member: 'Member name', addMember: 'Add member', me: 'Me', expense: 'Expense title', time: 'Time', mode: 'Bill type', addExpense: 'Add expense', payer: 'Paid by', name: 'Item name', price: 'Unit price', quantity: 'Quantity', addItem: 'Add item', tax: 'Tax (%)', service: 'Service (%)', base: 'Tax base', subtotal: 'Subtotal', plus: 'Subtotal + service', assigned: 'Split with', remove: 'Remove', total: 'Total', invalid: 'Complete the fields and check amounts, payers and assignments.', save: 'Save V2 bill', saving: 'Saving…', failed: 'Creation not confirmed. Check sync status before retrying.', note: 'Unsubmitted form edits are lost on close or reload. Only Save sends the bill.' },
  ru: { open: 'Создать счёт V2', cancel: 'Закрыть', title: 'Название счёта', single: 'Один счёт', timeline: 'Групповой счёт', currency: 'Валюта', members: 'Участники', member: 'Имя участника', addMember: 'Добавить участника', me: 'Я', expense: 'Название расхода', time: 'Время', mode: 'Тип счёта', addExpense: 'Добавить расход', payer: 'Кто оплатил', name: 'Название позиции', price: 'Цена', quantity: 'Количество', addItem: 'Добавить позицию', tax: 'Налог (%)', service: 'Сервис (%)', base: 'База налога', subtotal: 'Сумма позиций', plus: 'Сумма + сервис', assigned: 'Разделить между', remove: 'Удалить', total: 'Итого', invalid: 'Заполните поля, проверьте суммы и участников.', save: 'Сохранить счёт V2', saving: 'Сохранение…', failed: 'Создание не подтверждено. Проверьте синхронизацию.', note: 'До сохранения черновик теряется при закрытии или обновлении.' },
  zh: { open: '创建 V2 账单', cancel: '关闭', title: '账单名称', single: '单笔账单', timeline: '群组账单', currency: '货币', members: '成员', member: '成员名称', addMember: '添加成员', me: '我', expense: '支出名称', time: '时间', mode: '账单类型', addExpense: '添加支出', payer: '付款人', name: '项目名称', price: '单价', quantity: '数量', addItem: '添加项目', tax: '税率 (%)', service: '服务费 (%)', base: '计税基础', subtotal: '小计', plus: '小计 + 服务费', assigned: '分摊成员', remove: '删除', total: '合计', invalid: '请完成字段并检查金额、付款人及分摊成员。', save: '保存 V2 账单', saving: '保存中…', failed: '创建尚未确认，请先检查同步状态。', note: '关闭或刷新会丢失未提交的草稿，仅点击保存才会发送。' },
} satisfies Record<Locale, Record<string, string>>;

type Copy = typeof COPY.en;
function Field({ label, value, update, decimal = false }: { label: string; value: string; update: (value: string) => void; decimal?: boolean }) {
  return <label className="block text-sm">{label}<input className="input w-full" required maxLength={decimal ? 128 : 500}
    inputMode={decimal ? 'decimal' : 'text'} value={value} onChange={event => update(event.target.value)} /></label>;
}

function ExpenseFields({ expense, members, update, copy, timeline }: { expense: CreateExpense; members: FinancialCreateDraft['members']; update: (value: CreateExpense) => void; copy: Copy; timeline: boolean }) {
  const changeLine = (id: string, patch: Partial<CreateLine>) =>
    update({ ...expense, items: expense.items.map(item => item.id === id ? { ...item, ...patch } : item) });
  return <div className="rounded-xl border border-line p-3 space-y-3">
    {timeline && <div className="grid grid-cols-2 gap-3">
      <Field label={copy.expense} value={expense.title} update={title => update({ ...expense, title })} />
      <label className="block text-sm">{copy.time}<input type="time" required className="input w-full" value={expense.time} onChange={event => update({ ...expense, time: event.target.value })} /></label>
    </div>}
    <label className="block text-sm">{copy.payer}<select className="input w-full" value={expense.payerId} onChange={event => update({ ...expense, payerId: event.target.value })}>
      {members.map(member => <option key={member.id} value={member.id}>{member.name || copy.member}</option>)}
    </select></label>
    <div className="grid grid-cols-2 gap-3">
      <Field label={copy.tax} value={expense.taxPercent} update={taxPercent => update({ ...expense, taxPercent })} decimal />
      <Field label={copy.service} value={expense.tipPercent} update={tipPercent => update({ ...expense, tipPercent })} decimal />
    </div>
    <label className="block text-sm">{copy.base}<select className="input w-full" value={expense.taxBase} onChange={event => update({ ...expense, taxBase: event.target.value === 'SUBTOTAL_PLUS_SERVICE' ? 'SUBTOTAL_PLUS_SERVICE' : 'SUBTOTAL' })}>
      <option value="SUBTOTAL">{copy.subtotal}</option><option value="SUBTOTAL_PLUS_SERVICE">{copy.plus}</option>
    </select></label>
    {expense.items.map(item => <div key={item.id} className="rounded-lg border border-line p-3 space-y-2">
      <Field label={copy.name} value={item.name} update={name => changeLine(item.id, { name })} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={copy.price} value={item.price} update={price => changeLine(item.id, { price })} decimal />
        <Field label={copy.quantity} value={item.quantity} update={quantity => changeLine(item.id, { quantity })} decimal />
      </div>
      <p className="text-sm">{copy.assigned}</p>
      <div className="flex flex-wrap gap-3">{members.map(member => <label key={member.id} className="flex items-center gap-1 text-sm">
        <input type="checkbox" checked={item.assignedMemberIds.includes(member.id)} onChange={event => changeLine(item.id, {
          assignedMemberIds: event.target.checked ? [...item.assignedMemberIds, member.id] : item.assignedMemberIds.filter(id => id !== member.id),
        })} />{member.name || copy.member}</label>)}</div>
      {expense.items.length > 1 && <button className="btn btn-secondary" type="button" onClick={() => update({ ...expense, items: expense.items.filter(line => line.id !== item.id) })}>{copy.remove}</button>}
    </div>)}
    <button className="btn btn-secondary" type="button" onClick={() => update({ ...expense, items: [...expense.items, newCreateLine(members.map(member => member.id))] })}>{copy.addItem}</button>
  </div>;
}

/** A separate, explicit creation form. Never takes a legacy bill as its payload. */
export function VersionedBillCreate({ bill, owner, locale }: { bill: BillSession; owner: string; locale: Locale }) {
  const copy = COPY[locale];
  const [draft, setDraft] = useState<FinancialCreateDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  const preview = useMemo(() => draft ? buildCreateDocument(draft, owner, 'preview') : null, [draft, owner]);
  const start = () => {
    const profile = useProfileStore.getState().profile;
    setDraft(newFinancialDraft(owner, profile?.id === owner ? profile.display_name || copy.me : copy.me,
      bill.mode === 'TIMELINE' ? 'TIMELINE' : 'SINGLE', bill.currency === 'RUB' ? 'RUB' : 'VND'));
    setFailed(false);
  };
  if (!draft) return <button type="button" className="btn btn-secondary mb-3" onClick={start}>{copy.open}</button>;
  const update = (patch: Partial<FinancialCreateDraft>) => setDraft({ ...draft, ...patch });
  const removeMember = (id: string) => update({
    members: draft.members.filter(member => member.id !== id),
    expenses: draft.expenses.map(expense => ({ ...expense, payerId: expense.payerId === id ? owner : expense.payerId,
      items: expense.items.map(item => ({ ...item, assignedMemberIds: item.assignedMemberIds.filter(memberId => memberId !== id) })) })),
  });
  const submit = async () => {
    if (active.current || !preview || useBillStore.getState().currentBill !== bill) return;
    active.current = true; setBusy(true); setFailed(false);
    try {
      // The store publishes the exact new document after persisting the outbox.
      // Workspace remount then exposes its existing retry/verification panel.
      await useBillStore.getState().createVersionedBill(bill, draft);
      if (useBillStore.getState().currentBill === bill) setFailed(true);
    } catch { if (useBillStore.getState().currentBill === bill) setFailed(true); }
    finally { active.current = false; if (useBillStore.getState().currentBill === bill) setBusy(false); }
  };
  return <section className="card p-4 mb-4 space-y-3" aria-label={copy.open}>
    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{copy.open}</h3>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDraft(null)}>{copy.cancel}</button></div>
    <p className="text-sm text-ink-3">{copy.note}</p>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={busy} className="space-y-3">
        <Field label={copy.title} value={draft.title} update={title => update({ title })} />
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">{copy.mode}<select className="input w-full" value={draft.mode} disabled={draft.expenses.length > 1} onChange={event => update({ mode: event.target.value === 'TIMELINE' ? 'TIMELINE' : 'SINGLE' })}>
            <option value="SINGLE">{copy.single}</option><option value="TIMELINE">{copy.timeline}</option></select></label>
          <label className="block text-sm">{copy.currency}<select className="input w-full" value={draft.currency} onChange={event => update({ currency: event.target.value as CurrencyCode })}>
            <option value="VND">VND</option><option value="RUB">RUB</option></select></label>
        </div>
        <h4 className="font-semibold">{copy.members}</h4>
        {draft.members.map(member => <div key={member.id} className="flex items-end gap-2">
          <div className="flex-1 min-w-0"><Field label={copy.member} value={member.name} update={name => update({ members: draft.members.map(m => m.id === member.id ? { ...m, name } : m) })} /></div>
          {member.id !== owner && <button type="button" className="btn btn-secondary" onClick={() => removeMember(member.id)}>{copy.remove}</button>}
        </div>)}
        <button type="button" className="btn btn-secondary" onClick={() => update({ members: [...draft.members, { id: crypto.randomUUID(), name: '' }] })}>{copy.addMember}</button>
        {import.meta.env.VITE_FINANCIAL_PAYMENT_V2_PREVIEW === 'true' && import.meta.env.VITE_FINANCIAL_PAYMENT_V2_ACTIONS === 'true' &&
          <VersionedLinkedFriends key={owner} owner={owner} members={draft.members} locale={locale}
            add={member => update({ members: [...draft.members, member] })} />}
        {draft.expenses.map((expense, index) => <div key={expense.id}>
          <ExpenseFields expense={expense} members={draft.members} copy={copy} timeline={draft.mode === 'TIMELINE'}
            update={value => update({ expenses: draft.expenses.map((e, at) => at === index ? value : e) })} />
          {draft.expenses.length > 1 && <button type="button" className="btn btn-secondary mt-2" onClick={() => update({ expenses: draft.expenses.filter(e => e.id !== expense.id) })}>{copy.remove}</button>}
        </div>)}
        {draft.mode === 'TIMELINE' && <button type="button" className="btn btn-secondary" onClick={() => update({ expenses: [...draft.expenses, newCreateExpense(draft.members.map(member => member.id))] })}>{copy.addExpense}</button>}
        <p role="status" className="font-semibold">{copy.total}: {preview?.result.totals ? formatMinorUnits(preview.result.totals.total, draft.currency, locale) : '—'}</p>
        {!preview && <p className="text-sm text-ink-3">{copy.invalid}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !preview}>{busy ? copy.saving : copy.save}</button>
      </fieldset>
    </form>
    {failed && <p role="alert" className="text-sm text-warn">{copy.failed}</p>}
  </section>;
}
