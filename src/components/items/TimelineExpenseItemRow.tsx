import { useShallow } from 'zustand/react/shallow';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { useLocale, t } from '../../hooks/useLocale';
import { formatCurrency } from '../../utils/formatters';
import { Avatar } from '../ui/Avatar';
import { getBillPresentationMembers } from '../../utils/billPresentationMembers';
import { AlertCircle, Pencil, Check, ChevronDown, Trash2, Users, Tag } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import type { BillExpense, ExpenseItem } from '../../types/bill';

export function ExpenseItemRow({ expense, item }: { expense: BillExpense; item: ExpenseItem }) {
  const { currentBill, updateExpenseItem, removeExpenseItem } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    updateExpenseItem: state.updateExpenseItem,
    removeExpenseItem: state.removeExpenseItem,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [editDraft, setEditDraft] = useState<{ name: string; price: string; quantity: string } | null>(null);
  if (!currentBill) return null;

  // Timeline members can be stored separately, while participantIds may refer to
  // members from the main bill. Merge both sources so every selected participant
  // remains available when assigning an individual item.
  const allMembers = getBillPresentationMembers(currentBill.members, currentBill.timelineMembers);
  const participantIds = Array.isArray(expense.participantIds) ? expense.participantIds : [];
  const members = participantIds.length > 0
    ? allMembers.filter((member) => participantIds.includes(member.id))
    : allMembers;
  const assigned = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
  const total = (Number(item.price) || 0) * (Number(item.quantity) || 0);
  const isReadOnly = isBillReadOnly(currentBill, user?.id);

  const selectAll = () => {
    const targetIds = (expense.participantIds && expense.participantIds.length > 0)
      ? expense.participantIds
      : members.map((m) => m.id);
    updateExpenseItem(expense.id, item.id, { assignedMemberIds: targetIds });
  };

  const deselectAll = () => {
    updateExpenseItem(expense.id, item.id, { assignedMemberIds: [] });
  };

  const getCategoryLabel = (cat?: string) => {
    if (!cat) return null;
    const map: Record<string, { vi: string; ru: string; en: string; zh: string }> = {
      dining: { vi: 'Ăn uống', ru: 'Еда', en: 'Dining', zh: '餐饮' },
      shopping: { vi: 'Mua sắm', ru: 'Покупки', en: 'Shopping', zh: '购物' },
      transport: { vi: 'Di chuyển', ru: 'Транспорт', en: 'Transport', zh: '交通' },
      entertainment: { vi: 'Giải trí', ru: 'Отдых', en: 'Entertainment', zh: '娱乐' },
      travel: { vi: 'Du lịch', ru: 'Поездки', en: 'Travel', zh: '旅游' },
      other: { vi: 'Khác', ru: 'Другое', en: 'Other', zh: '其他' },
    };
    const found = map[cat];
    if (found) {
      return found[locale as 'vi' | 'ru' | 'en' | 'zh'] || found.en;
    }
    return cat;
  };

  const itemCat = (item as ExpenseItem & { category?: string }).category;
  const assignedMembers = allMembers.filter((member) => assigned.includes(member.id));
  const isUnassigned = assigned.length === 0;
  const unknownAssignedIds = assigned.filter(id => !allMembers.some(member => member.id === id));
  const knownAssignedIds = assigned.filter(id => allMembers.some(member => member.id === id));
  const money = (value: number) => formatCurrency(value, currentBill.currency, locale);
  const validDraft = editDraft && editDraft.name.trim().length > 0 && editDraft.price.trim() !== '' &&
    Number.isFinite(Number(editDraft.price)) && Number(editDraft.price) >= 0 &&
    Number.isFinite(Number(editDraft.quantity)) && Number(editDraft.quantity) > 0;

  const saveEdit = (event: FormEvent) => {
    event.preventDefault();
    if (isReadOnly || !editDraft || !validDraft) return;
    updateExpenseItem(expense.id, item.id, {
      name: editDraft.name.trim(), price: Number(editDraft.price), quantity: Number(editDraft.quantity),
    });
    setEditDraft(null);
  };

  return (
    <article className="timeline-item" data-unassigned={isUnassigned} data-expanded={expanded}>
      <h3>
        <button type="button" className="timeline-item-summary" aria-expanded={expanded} aria-controls={panelId}
          onClick={() => setExpanded((previous) => !previous)}>
          <span className="timeline-item-name" title={item.name}>{item.name}</span>
          <span className="timeline-item-breakdown num">{item.quantity} × {money(item.price)}</span>
          <strong className="timeline-item-total num">{money(total)}</strong>
          <span className="timeline-item-preview">
            {isUnassigned ? (
              <span className="timeline-item-warning" title={t('unassignedWarning', locale)}>
                <AlertCircle size={14} aria-hidden="true" />{t('itemUnassigned', locale)}
              </span>
            ) : (
              <span className="timeline-item-avatars" role="img"
                aria-label={t('itemAssignedTo', locale, { names: assignedMembers.map((member) => member.name).join(', '), count: assigned.length })}>
                <span aria-hidden="true" className="timeline-item-avatar-stack">
                  {assignedMembers.slice(0, 3).map((member) => <Avatar key={member.id} member={member} size="sm" className="!bg-accent-soft !text-accent" />)}
                </span>
                <span className="timeline-item-count"><Users size={12} aria-hidden="true" />{assigned.length}</span>
              </span>
            )}
          </span>
          <ChevronDown size={18} className="timeline-item-chevron" aria-hidden="true" />
        </button>
      </h3>
      <div id={panelId} hidden={!expanded} className="timeline-item-details">
        {itemCat && <span className="timeline-item-category"><Tag size={12} aria-hidden="true" />{getCategoryLabel(itemCat)}</span>}
        {isUnassigned && <p className="timeline-item-warning-detail"><AlertCircle size={16} aria-hidden="true" />{t('unassignedWarning', locale)}</p>}
        {unknownAssignedIds.length > 0 && (
          <div role="alert" className="timeline-item-warning-detail flex flex-wrap items-center gap-2">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{locale === 'vi' ? `${unknownAssignedIds.length} thành viên không còn tên vẫn đang được tính tiền.` : locale === 'ru' ? `${unknownAssignedIds.length} участников без имени всё ещё учитываются в расчёте.` : locale === 'zh' ? `${unknownAssignedIds.length} 名没有姓名的成员仍计入分账。` : `${unknownAssignedIds.length} unnamed members are still included in the split.`}</span>
            {!isReadOnly && (
              <button type="button" className="underline font-semibold text-accent" disabled={knownAssignedIds.length === 0}
                title={knownAssignedIds.length === 0 ? (locale === 'ru' ? 'Сначала выберите действительного участника' : 'Select a valid participant first') : undefined}
                onClick={() => {
                  if (window.confirm(locale === 'vi' ? 'Xóa các ID thành viên không còn trong danh sách khỏi món này? Số tiền phải trả sẽ được tính lại.' : locale === 'ru' ? 'Удалить неизвестных участников из этой позиции? Суммы будут пересчитаны.' : locale === 'zh' ? '从此项目移除未知成员 ID？金额将重新计算。' : 'Remove missing member IDs from this item? Shares will be recalculated.')) {
                    updateExpenseItem(expense.id, item.id, { assignedMemberIds: knownAssignedIds });
                  }
                }}>
                {locale === 'vi' ? 'Xóa ID không hợp lệ' : locale === 'ru' ? 'Удалить неизвестных' : locale === 'zh' ? '移除未知 ID' : 'Remove unknown IDs'}
              </button>
            )}
          </div>
        )}
        <div className="timeline-item-toolbar">
          <p>{t('shareToCount', locale, { assigned: assigned.length, total: members.length })}</p>
          {!isReadOnly && members.length > 0 && <div className="timeline-item-actions">
            <button type="button" onClick={selectAll} disabled={members.every((member) => assigned.includes(member.id))}>{t('selectAllItems', locale)}</button>
            <button type="button" onClick={deselectAll} disabled={isUnassigned}>{t('deselectAllItems', locale)}</button>
          </div>}
        </div>
        <div className="timeline-item-members" role="group" aria-label={t('participantsLabel', locale)}>
        {members.length === 0 && <p className="text-sm text-ink-2">{t('addMembersFirst', locale)}</p>}
        {members.map((member) => {
          const selected = assigned.includes(member.id);
          return (
            <button
              key={member.id}
              type="button"
              disabled={isReadOnly}
              onClick={() => {
                if (!isReadOnly) updateExpenseItem(expense.id, item.id, {
                  assignedMemberIds: selected
                    ? assigned.filter((id) => id !== member.id)
                    : [...assigned, member.id],
                });
              }}
              aria-pressed={selected}
              className="timeline-item-chip"
            >
              <Avatar member={member} size="sm" className="!bg-accent-soft !text-accent" />
              <span>{member.name}</span>
              {selected && <Check size={14} aria-hidden="true" />}
            </button>
          );
        })}
        </div>
        {!isReadOnly && (editDraft ? (
          <form className="timeline-item-edit" onSubmit={saveEdit}>
            <label className="timeline-item-edit-name">{t('itemName', locale)}
              <input className="field" autoFocus required value={editDraft.name} onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })} />
            </label>
            <label>{t('unitPrice', locale)} ({currentBill.currency})
              <input className="field num" type="number" inputMode="decimal" min="0" step="any" required value={editDraft.price} onChange={(event) => setEditDraft({ ...editDraft, price: event.target.value })} />
            </label>
            <label>{t('quantity', locale)}
              <input className="field num" type="number" inputMode="decimal" min="0" step="any" required value={editDraft.quantity} onChange={(event) => setEditDraft({ ...editDraft, quantity: event.target.value })} />
            </label>
            <div className="timeline-item-edit-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditDraft(null)}>{t('cancelBtn', locale)}</button>
              <button type="submit" className="btn btn-primary" disabled={!validDraft}>{t('itemSave', locale)}</button>
            </div>
          </form>
        ) : (
          <div className="timeline-item-footer timeline-item-actions">
            <button type="button" onClick={() => setEditDraft({ name: item.name, price: String(item.price), quantity: String(item.quantity) })}><Pencil size={15} aria-hidden="true" />{t('itemEdit', locale)}</button>
            <button type="button" className="timeline-item-delete" aria-label={`${t('removeItem', locale)}: ${item.name}`} onClick={() => removeExpenseItem(expense.id, item.id)}><Trash2 size={15} aria-hidden="true" />{t('removeItem', locale)}</button>
          </div>
        ))}
      </div>
    </article>
  );
}
