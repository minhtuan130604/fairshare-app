import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { BillSession } from '../../types/bill';
import type { Locale } from '../../hooks/useLocale';
import { readFinancialEditableLines, type FinancialEditableLine } from '../../lib/financialEditV2';
import { FINANCIAL_RECOVERY_CHANGE_EVENT } from '../../lib/financialSaveRecovery';
import { captureBillSession, isBillSessionCurrent, useBillStore } from '../../store/useBillStore';

const COPY = {
  vi: { heading: 'Chỉnh sửa hóa đơn', note: 'Thay đổi chỉ được gửi khi bấm Lưu. Nội dung chưa bấm Lưu không được lưu bền vững.', title: 'Tên hóa đơn', price: 'Đơn giá', quantity: 'Số lượng', save: 'Lưu thay đổi', saving: 'Đang lưu…', blocked: 'Hãy xử lý yêu cầu lưu trước trong mục Đồng bộ hóa đơn.', invalid: 'Không thể chỉnh sửa dữ liệu này.', stale: 'Dữ liệu hóa đơn đã thay đổi. Bản chỉnh sửa chưa lưu được giữ lại; không thể gửi lên cloud.', reset: 'Bỏ chỉnh sửa và đọc lại hóa đơn', saved: 'Server đã xác nhận. Hãy đối chiếu với cloud.', pending: 'Chưa xác nhận lưu. Kiểm tra mục Đồng bộ hóa đơn.', failed: 'Không lưu được. Kiểm tra dữ liệu, kết nối và phiên bản cloud.', noChange: 'Không có thay đổi mới hoặc hóa đơn chưa sẵn sàng.' },
  en: { heading: 'Edit bill', note: 'Changes are sent only when you press Save. Unsaved form edits are not stored durably.', title: 'Bill title', price: 'Unit price', quantity: 'Quantity', save: 'Save changes', saving: 'Saving…', blocked: 'Resolve the outstanding request in Bill sync first.', invalid: 'This document cannot be edited.', stale: 'The bill has changed. Your unsaved edits are retained, but cannot be sent to cloud.', reset: 'Discard edits and reload bill', saved: 'Server acknowledged the save. Verify against cloud.', pending: 'Save not confirmed. Check Bill sync.', failed: 'Could not save. Check the data, connection and cloud version.', noChange: 'No new changes or the bill is not ready.' },
  ru: { heading: 'Редактировать счёт', note: 'Изменения отправляются только после нажатия «Сохранить». Несохранённые изменения могут быть потеряны.', title: 'Название счёта', price: 'Цена', quantity: 'Количество', save: 'Сохранить', saving: 'Сохранение…', blocked: 'Сначала обработайте запрос в разделе синхронизации.', invalid: 'Этот документ нельзя редактировать.', stale: 'Счёт изменился. Ваши правки сохранены в форме, но отправка недоступна.', reset: 'Отменить правки и перечитать счёт', saved: 'Сохранение подтверждено сервером. Сверьте с облаком.', pending: 'Сохранение не подтверждено. Проверьте синхронизацию.', failed: 'Не удалось сохранить. Проверьте данные, связь и облачную версию.', noChange: 'Нет изменений или счёт не готов.' },
  zh: { heading: '编辑账单', note: '仅在点击保存后发送更改。未保存的编辑不会持久保存。', title: '账单名称', price: '单价', quantity: '数量', save: '保存更改', saving: '正在保存…', blocked: '请先在账单同步中处理待完成的请求。', invalid: '无法编辑此账单。', stale: '账单已更改。未保存的编辑已保留，但无法发送到云端。', reset: '放弃编辑并重新读取账单', saved: '服务器已确认保存，请核对云端账单。', pending: '保存尚未确认，请检查账单同步。', failed: '无法保存，请检查数据、连接和云端版本。', noChange: '没有新更改或账单尚未就绪。' },
} satisfies Record<Locale, Record<string, string>>;

type Draft = { source: BillSession; title: string; lines: FinancialEditableLine[] };
function makeDraft(bill: BillSession): Draft | null {
  try { return { source: bill, title: bill.title || '', lines: readFinancialEditableLines(bill) }; }
  catch { return null; }
}

// Preserve unsent edits when another snapshot arrives. Rebase only a clean
// form, or one whose editable fields already match the new snapshot (our own
// staged save). Never silently attach a stale edited form to a new revision.
function sameEditableFields(a: Draft, b: Draft): boolean {
  return a.title.trim() === b.title.trim() && a.lines.length === b.lines.length &&
    a.lines.every((line, index) => {
      const other = b.lines[index];
      return line.expenseId === other.expenseId && line.itemId === other.itemId &&
        line.price === other.price && line.quantity === other.quantity;
    });
}

/** Feature-gated pilot. Inputs are exact decimal strings; the legacy editor is
 * never mounted for these documents. A save is explicit, never on mount/focus. */
export function VersionedBillEditor({ bill, ownerId, locale }: { bill: BillSession; ownerId: string; locale: Locale }) {
  const copy = COPY[locale];
  const [draft, setDraft] = useState<Draft | null>(() => makeDraft(bill));
  const [blocked, setBlocked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<'saved' | 'pending' | 'failed' | 'noChange' | null>(null);
  const scope = useRef<{ valid: () => boolean; busy: boolean } | null>(null);
  useEffect(() => {
    setDraft(previous => {
      if (previous?.source === bill) return previous;
      const next = makeDraft(bill);
      if (!previous) return next;
      const original = makeDraft(previous.source);
      if (original && sameEditableFields(previous, original)) return next;
      return next && sameEditableFields(previous, next) ? next : previous;
    });
  }, [bill]);
  useEffect(() => {
    const session = captureBillSession();
    let mounted = true;
    const valid = () => {
      const current = useBillStore.getState().currentBill;
      return mounted && isBillSessionCurrent(session, ownerId) && current?.id === bill.id && current.user_id === ownerId && !current.isSharedBill;
    };
    const active = { valid, busy: false };
    scope.current = active;
    setBusy(false); setMessage(null);
    const refresh = () => {
      if (!valid()) return;
      try { setBlocked(Boolean(useBillStore.getState().readVersionedSaveRecovery(bill.id))); }
      catch { setBlocked(true); }
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener(FINANCIAL_RECOVERY_CHANGE_EVENT, refresh);
    return () => {
      mounted = false;
      scope.current = null;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
      window.removeEventListener(FINANCIAL_RECOVERY_CHANGE_EVENT, refresh);
    };
  }, [bill.id, ownerId]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const active = scope.current;
    if (!active || !active.valid() || active.busy || blocked || !draft || draft.source !== bill || useBillStore.getState().currentBill !== bill) return;
    active.busy = true; setBusy(true); setMessage(null);
    try {
      const result = await useBillStore.getState().editVersionedBill(bill, { title: draft.title, lines: draft.lines });
      if (active.valid()) setMessage(!result ? 'noChange' : result.status === 'saved' ? 'saved' : result.status === 'unknown' || result.status === 'busy' || result.status === 'cancelled' ? 'pending' : 'failed');
    } catch { if (active.valid()) setMessage('failed'); }
    finally {
      active.busy = false;
      if (active.valid()) {
        setBusy(false);
        try { setBlocked(Boolean(useBillStore.getState().readVersionedSaveRecovery(bill.id))); }
        catch { setBlocked(true); }
      }
    }
  };
  const setLine = (index: number, field: 'price' | 'quantity', value: string) => setDraft(previous => previous && ({ ...previous, lines: previous.lines.map((line, at) => at === index ? { ...line, [field]: value } : line) }));
  if (!draft) return <p role="status" className="text-sm">{copy.invalid}</p>;
  const stale = draft.source !== bill;
  return <section className="card p-4 mt-3 space-y-3" aria-label={copy.heading}>
    <h3 className="font-semibold">{copy.heading}</h3>
    <p className="text-sm text-ink-3">{copy.note}</p>
    {blocked && <p role="status" className="text-sm text-warn">{copy.blocked}</p>}
    {stale && <div className="space-y-2">
      <p role="status" className="text-sm text-warn">{copy.stale}</p>
      <button type="button" className="btn btn-secondary" disabled={busy || blocked} onClick={() => {
        if (scope.current?.valid() && useBillStore.getState().currentBill === bill) {
          setDraft(makeDraft(bill)); setMessage(null);
        }
      }}>{copy.reset}</button>
    </div>}
    <form onSubmit={event => { void submit(event); }}>
      <fieldset disabled={busy || blocked || stale} className="space-y-3">
        <label className="block text-sm">{copy.title}<input required maxLength={500} className="input w-full" value={draft.title} onChange={event => setDraft(previous => previous && ({ ...previous, title: event.target.value }))} /></label>
        {draft.lines.map((line, index) => <div className="rounded-xl border border-line p-3 space-y-2" key={JSON.stringify([line.expenseId, line.itemId])}>
          <p className="text-sm font-semibold">{line.expenseLabel ? `${line.expenseLabel} · ` : ''}{line.label}</p>
          <div className="grid grid-cols-2 gap-3">
            {(['price', 'quantity'] as const).map(field => <label key={field} className="text-sm">{copy[field]}<input required maxLength={128} type="text" inputMode="decimal" className="input w-full" value={line[field]} onChange={event => setLine(index, field, event.target.value)} /></label>)}
          </div>
        </div>)}
        <button type="submit" className="btn btn-primary" disabled={busy || blocked || stale}>{busy ? copy.saving : copy.save}</button>
      </fieldset>
    </form>
    {message && <p role="status" className="text-sm">{copy[message]}</p>}
  </section>;
}
