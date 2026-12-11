import { useShallow } from 'zustand/react/shallow';
import { buildFinancialViewModel } from '../../utils/financialViewModel';
import { VersionedBillPreview } from '../singleBill/VersionedBillPreview';
import { AlertCircle, Pencil, Check, ChevronDown, Clock3, Plus, ScanLine, Trash2, Users, Tag } from 'lucide-react';
import { useId, useState, useRef, useEffect, type FormEvent } from 'react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { useLocale, t } from '../../hooks/useLocale';
import { formatCurrency, formatShortDate } from '../../utils/formatters';
import { Avatar } from '../ui/Avatar';
import { DeferredScanReceiptModal } from '../layout/DeferredWorkspaceModals';
import { CategorySelector } from '../bill/CategorySelector';
import { CategoryPickerTrigger } from '../bill/CategoryPickerSheet';
import type { BillExpense, ExpenseItem } from '../../types/bill';
import './TimelineExpenseList.css';
import { TimelineAssignmentRepair } from '../summary/TimelineAssignmentRepair';

interface DraftItem {
  name: string;
  price: string;
  quantity: string;
  category: string;
}
const EMPTY_DRAFT: DraftItem = { name: '', price: '', quantity: '1', category: 'dining' };

function ExpenseItemRow({ expense, item }: { expense: BillExpense; item: ExpenseItem }) {
  const { currentBill, updateExpenseItem, removeExpenseItem } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    updateExpenseItem: state.updateExpenseItem,
    removeExpenseItem: state.removeExpenseItem,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [editDraft, setEditDraft] = useState<Pick<DraftItem, 'name' | 'price' | 'quantity'> | null>(null);
  if (!currentBill) return null;

  // Timeline members can be stored separately, while participantIds may refer to
  // members from the main bill. Merge both sources so every selected participant
  // remains available when assigning an individual item.
  const allMembers = [
    ...(Array.isArray(currentBill.members) ? currentBill.members : []),
    ...(Array.isArray(currentBill.timelineMembers) ? currentBill.timelineMembers : []),
  ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);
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

function ExpenseCard({ expense, index }: { expense: BillExpense; index: number }) {
  const { currentBill, updateExpense, removeExpense, addItemToExpense, addMember, savedGroups, applyGroupToBill } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    updateExpense: state.updateExpense,
    removeExpense: state.removeExpense,
    addItemToExpense: state.addItemToExpense,
    addMember: state.addMember,
    savedGroups: state.savedGroups,
    applyGroupToBill: state.applyGroupToBill,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  const [draft, setDraft] = useState<DraftItem>(EMPTY_DRAFT);
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [isCollapsed, setIsCollapsed] = useState(true);

  const [isEditParticipantsOpen, setIsEditParticipantsOpen] = useState(false);
  const [showAddItem, setShowAddItem] = useState(false);
  const [showTaxTip, setShowTaxTip] = useState(false);

  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsEditParticipantsOpen(false);
      }
    }
    if (isEditParticipantsOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isEditParticipantsOpen]);

  if (!currentBill) return null;
  const members = [
    ...(Array.isArray(currentBill.members) ? currentBill.members : []),
    ...(Array.isArray(currentBill.timelineMembers) ? currentBill.timelineMembers : []),
  ].filter((member, index, list) => list.findIndex((candidate) => candidate.id === member.id) === index);
  const items = Array.isArray(expense.items) ? expense.items : [];
  const subtotal = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0), 0);
  const tip = subtotal * ((Number(expense.tipPercent) || 0) / 100);
  const tax = subtotal * ((Number(expense.taxPercent) || 0) / 100);
  const totalExpense = subtotal + tip + tax;
  const isReadOnly = isBillReadOnly(currentBill, user?.id);

  const submitItem = (event: FormEvent) => {
    event.preventDefault();
    const price = Number(draft.price);
    if (!draft.name.trim() || price <= 0 || isReadOnly) return;

    addItemToExpense(expense.id, {
      name: draft.name.trim(),
      price,
      quantity: Math.max(1, Math.floor(Number(draft.quantity)) || 1),
      assignedMemberIds: expense.participantIds || [],
      category: draft.category || 'dining',
    } as any);

    setDraft(EMPTY_DRAFT);
    setShowAddItem(false);
  };

  const toggleParticipant = (memberId: string) => {
    const participants = Array.isArray(expense.participantIds) ? expense.participantIds : [];
    updateExpense(expense.id, {
      participantIds: participants.includes(memberId)
        ? participants.filter((id) => id !== memberId)
        : [...participants, memberId],
    });
  };

  const setAllParticipants = (selected: boolean) => {
    updateExpense(expense.id, {
      participantIds: selected ? members.map((member) => member.id) : (expense.payerId ? [expense.payerId] : []),
    });
  };

  const currentParticipants = members.filter((m) => (expense.participantIds || []).includes(m.id));
  const unknownParticipantIds = (expense.participantIds || []).filter(id => !members.some(m => m.id === id));
  const collapseLabel = {
    vi: isCollapsed ? 'Mở rộng chặng' : 'Thu gọn chặng',
    en: isCollapsed ? 'Expand leg' : 'Collapse leg',
    ru: isCollapsed ? 'Развернуть этап' : 'Свернуть этап',
    zh: isCollapsed ? '展开行程' : '收起行程',
  }[locale];

  const payer = members.find(member => member.id === expense.payerId);
  const expenseContentId = `group-expense-content-${expense.id}`;
  return (
    <article className="group-bills-expense-card rounded-2xl border border-line bg-surface text-ink" data-expanded={!isCollapsed}>
      <div className="group-bills-expense-card__header">
      <button
        type="button"
        className="group-bills-expense-card__summary"
        aria-expanded={!isCollapsed}
        aria-controls={expenseContentId}
        aria-label={`${collapseLabel}: ${expense.title}`}
        onClick={() => setIsCollapsed(value => !value)}
      >
        <span className="group-bills-expense-card__time num">{expense.time}</span>
        <span className="group-bills-expense-card__main">
          <strong className="group-bills-expense-card__title" title={expense.title}>{expense.title}</strong>
          <small className="group-bills-expense-card__meta">
            {payer?.name || t('payerLabel', locale)} · {items.length} {t('itemsNav', locale)}
          </small>
        </span>
        <strong className="group-bills-expense-card__total num">{formatCurrency(totalExpense, currentBill.currency, locale)}</strong>
        <ChevronDown className="group-bills-expense-card__chevron" size={18} aria-hidden="true" />
      </button>
      <div className="group-bills-expense-card__category-action">
        <CategoryPickerTrigger
          value={expense.category}
          onChange={category => {
            if (!isReadOnly) updateExpense(expense.id, { category });
          }}
          disabled={isReadOnly}
        />
      </div>
      </div>
      {isCollapsed ? <div id={expenseContentId} hidden /> : <div id={expenseContentId} className="group-bills-expense-card__details">
      {/* Existing editor, payer selector, participant controls and receipt scan remain unchanged. */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Clock3 className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <input
            type="time"
            value={expense.time}
            onChange={(e) => updateExpense(expense.id, { time: e.target.value })}
            disabled={isReadOnly}
            aria-label={`${t('timeLabel', locale)} ${index + 1}`}
            className="field h-9 min-w-0 w-24 shrink-0 px-2 text-sm num sm:w-32"
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(t('deleteExpenseConfirm', locale))) removeExpense(expense.id);
              }}
              className="icon-btn h-9 w-9 rounded-lg text-danger hover:bg-danger-soft hover:text-danger cursor-pointer"
              aria-label={t('deleteExpenseConfirm', locale)}
              title={t('deleteExpenseConfirm', locale)}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <input
        value={expense.title}
        title={expense.title}
        onChange={(e) => updateExpense(expense.id, { title: e.target.value })}
        disabled={isReadOnly}
        placeholder={t('expenseTitlePlaceholder', locale)}
        aria-label={t('expenseTitlePlaceholder', locale)}
        className="field mt-2 h-9 w-full px-2 text-sm font-semibold"
      />

          <div className="mt-4 grid gap-3 sm:grid-cols-2 items-start">
            <label className="text-xs font-medium text-ink-2">
              {t('payerLabel', locale)}
              <select
                value={expense.payerId}
                onChange={(e) => updateExpense(expense.id, { payerId: e.target.value })}
                disabled={isReadOnly}
                className="field mt-1 h-10 w-full px-2 text-sm"
              >
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="relative" ref={popoverRef}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-ink-2">
                  {t('selectedMembersCount', locale, { count: currentParticipants.length, total: members.length })}
                </span>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setIsEditParticipantsOpen((prev) => !prev)}
                    className="text-accent hover:text-accent-strong font-medium transition cursor-pointer"
                  >
                    {isEditParticipantsOpen ? t('close', locale) : t('editParticipants', locale)}
                  </button>
                )}
              </div>

              {unknownParticipantIds.length > 0 && (
                <div role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-ink-2 flex flex-wrap gap-2 items-center">
                  <AlertCircle size={15} aria-hidden="true" className="text-amber-600" />
                  <span>{locale === 'vi' ? `${unknownParticipantIds.length} thành viên cũ vẫn đang trong chặng.` : locale === 'ru' ? `${unknownParticipantIds.length} неизвестных участников сохранены в этапе.` : locale === 'zh' ? `此阶段仍包含 ${unknownParticipantIds.length} 名未知成员。` : `${unknownParticipantIds.length} missing members are still attached to this stage.`}</span>
                  {!isReadOnly && <button type="button" className="underline font-semibold text-accent" disabled={currentParticipants.length === 0}
                    onClick={() => {
                      if (window.confirm(locale === 'vi' ? 'Xóa các ID thành viên không còn trong chặng? Hãy kiểm tra lại danh sách chia món sau đó.' : locale === 'ru' ? 'Удалить неизвестные ID из этапа? Затем проверьте распределение позиций.' : locale === 'zh' ? '从阶段中移除未知 ID？随后请检查项目分配。' : 'Remove missing IDs from this stage? Review each item assignment afterward.')) {
                        updateExpense(expense.id, { participantIds: currentParticipants.map(m => m.id) });
                      }
                    }}>{locale === 'vi' ? 'Xóa ID cũ' : locale === 'ru' ? 'Убрать ID' : locale === 'zh' ? '移除 ID' : 'Remove IDs'}</button>}
                </div>
              )}
              <div className="mt-2 flex items-center gap-1 overflow-hidden">
                <div className="flex -space-x-1.5 overflow-hidden">
                  {currentParticipants.slice(0, 5).map((m) => (
                    <Avatar key={m.id} member={m} size="sm" className="!bg-accent-soft !text-accent" />
                  ))}
                </div>
                {currentParticipants.length > 5 && (
                  <span className="text-xs text-ink-2 font-medium pl-1">
                    +{currentParticipants.length - 5}
                  </span>
                )}
              </div>

              {isEditParticipantsOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-full rounded-2xl border border-line bg-surface p-3 shadow-[var(--shadow-overlay)] sm:max-w-[calc(100vw-4rem)]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAllParticipants(true)}
                        className="rounded-lg bg-surface-2 hover:bg-accent-soft px-2 py-1 text-xs text-ink-2 transition cursor-pointer"
                      >
                        {t('selectAll', locale)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllParticipants(false)}
                        className="rounded-lg bg-surface-2 hover:bg-accent-soft px-2 py-1 text-xs text-ink-2 transition cursor-pointer"
                      >
                        {t('deselectAll', locale)}
                      </button>
                    </div>

                    {savedGroups.length > 0 && (
                      <div className="flex items-center gap-1 text-xs">
                        <Users className="h-3.5 w-3.5 text-ink-2" />
                        <select
                          onChange={(e) => {
                            if (e.target.value) {
                              applyGroupToBill(e.target.value);
                              e.target.value = '';
                            }
                          }}
                          defaultValue=""
                          className="max-w-full bg-surface-2 text-accent rounded-lg px-2 py-1 text-xs cursor-pointer border border-line"
                        >
                          <option value="" disabled>{t('groupsTitle', locale)}</option>
                          {savedGroups.map((g) => (
                            <option key={g.id} value={g.id} className="bg-surface text-ink">
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {members.map((member) => {
                      const selected = (expense.participantIds || []).includes(member.id);
                      return (
                        <div
                          key={member.id}
                          className={`w-full flex items-center justify-between rounded-xl p-1.5 text-xs border transition ${
                            selected
                              ? 'bg-accent-soft border-accent/40 text-accent'
                              : 'bg-surface border-line text-ink-2'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleParticipant(member.id)}
                            className="flex-1 flex items-center gap-2 text-left min-w-0 hover:text-ink transition cursor-pointer"
                          >
                            <Avatar member={member} size="sm" className="!bg-accent-soft !text-accent" />
                            <span className="min-w-0 break-words font-medium">{member.name}</span>
                            {selected && <Check className="h-3.5 w-3.5 text-accent shrink-0 ml-auto" />}
                          </button>

                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (window.confirm(`Xóa thành viên "${member.name}" khỏi hóa đơn?`)) {
                                  useBillStore.getState().removeMember(member.id);
                                }
                              }}
                              className="ml-2 p-1 text-ink-2 hover:text-danger hover:bg-danger-soft rounded-lg transition shrink-0 cursor-pointer"
                              title={`${t('removeMember', locale)}: ${member.name}`}
                              aria-label={`${t('removeMember', locale)}: ${member.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      const name = newMemberName.trim();
                      if (name) {
                        addMember(name);
                        setNewMemberName('');
                      }
                    }}
                    className="mt-3 flex gap-1.5 border-t border-line pt-2.5"
                  >
                    <input
                      value={newMemberName}
                      onChange={(event) => setNewMemberName(event.target.value)}
                      placeholder={t('newMemberPlaceholder', locale)}
                      className="field h-9 min-w-0 flex-1 px-2.5 text-sm"
                    />
                    <button type="submit" className="btn btn-secondary h-8 px-2.5 text-xs cursor-pointer">
                      <Plus className="h-3.5 w-3.5" />
                      {t('add', locale)}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-line">
            {items.map((item) => (
              <ExpenseItemRow key={item.id} expense={expense} item={item} />
            ))}

            {!isReadOnly && (
              <div className="pt-1">
                {showAddItem ? (
                  <form onSubmit={submitItem} className="rounded-xl border border-line bg-surface-2 p-3 space-y-3">
                    <div>
                      <input
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        placeholder={t('itemNamePlaceholder', locale)}
                        className="field h-9 px-2 text-sm w-full"
                        autoFocus
                      />
                    </div>

                    {/* Bộ chọn danh mục cho từng món trong chặng */}
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-ink-2">
                        {locale === 'vi' ? 'Danh mục' : locale === 'ru' ? 'Категория' : locale === 'zh' ? '类别' : 'Category'}
                      </label>
                      <CategorySelector
                        value={draft.category}
                        onChange={(cat) => setDraft((prev) => ({ ...prev, category: cat }))}
                      />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
                      <div>
                        <label className="block text-xs text-ink-2 mb-1">{t('pricePlaceholder', locale) || 'Giá tiền'}</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={draft.price}
                          onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                          placeholder="0"
                          className="field h-9 px-2 text-sm num w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-ink-2 mb-1">{t('quantity', locale)}</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={draft.quantity}
                          onChange={(e) => setDraft({ ...draft, quantity: e.target.value })}
                          placeholder="1"
                          className="field h-9 px-2 text-sm num w-full"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowAddItem(false)}
                        className="px-3 py-1.5 text-xs text-ink-2 hover:text-ink cursor-pointer"
                      >
                        {t('cancelBtn', locale)}
                      </button>
                      <button type="submit" className="btn btn-primary h-8 px-3 text-xs cursor-pointer">
                        <Plus className="h-3.5 w-3.5" />
                        {t('confirmAdd', locale)}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="group-bills-expense-card__quick-actions">
                    <button
                      type="button"
                      onClick={() => setIsScanOpen(true)}
                      className="group-bills-expense-card__scan"
                    >
                      <ScanLine size={16} aria-hidden="true" />
                      {t('scanBill', locale)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddItem(true)}
                      className="group-bills-expense-card__add-item"
                    >
                      <Plus size={16} aria-hidden="true" />
                      {t('addItem', locale)}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <DeferredScanReceiptModal isOpen={isScanOpen} onClose={() => setIsScanOpen(false)} expenseId={expense.id} />

          <div className="mt-4 border-t border-line/60 pt-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <button
                  type="button"
                  onClick={() => setShowTaxTip((prev) => !prev)}
                  className="text-xs text-accent hover:underline cursor-pointer"
                >
                  {showTaxTip ? t('hideTaxTip', locale) : t('addTaxTip', locale)}
                </button>
                <div className="text-xs text-ink-2 mt-0.5">
                  {t('subtotal', locale)}: <strong className="text-ink">{formatCurrency(subtotal, currentBill.currency, locale)}</strong>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs text-ink-2 block">{t('totalExpense', locale)}</span>
                <strong className="text-lg text-accent font-bold num break-words">
                  {formatCurrency(totalExpense, currentBill.currency, locale)}
                </strong>
              </div>
            </div>

            {showTaxTip && (
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-2.5">
                <label className="text-xs text-ink-2">
                  {t('taxPercent', locale)}
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={expense.taxPercent}
                    onChange={(e) => updateExpense(expense.id, { taxPercent: Number(e.target.value) || 0 })}
                    disabled={isReadOnly}
                    className="field mt-1 h-8 w-full px-2 text-xs num"
                  />
                </label>
                <label className="text-xs text-ink-2">
                  {t('tipPercent', locale)}
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={expense.tipPercent}
                    onChange={(e) => updateExpense(expense.id, { tipPercent: Number(e.target.value) || 0 })}
                    disabled={isReadOnly}
                    className="field mt-1 h-8 w-full px-2 text-xs num"
                  />
                </label>
              </div>
            )}
          </div>
      </div>}
    </article>
  );
}

export function TimelineExpenseList() {
  const { currentBill, addExpense, clearAllExpenses } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    addExpense: state.addExpense,
    clearAllExpenses: state.clearAllExpenses,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  if (!currentBill) return null;

  // Versioned documents are preview-only until server parity and lifecycle gates pass.
  if ('calculationVersion' in currentBill && currentBill.calculationVersion !== undefined) {
    const view = buildFinancialViewModel(currentBill);
    if (view.kind === 'v2' || view.kind === 'invalid') {
      return <VersionedBillPreview bill={currentBill} view={view} locale={locale} />;
    }
    return null;
  }


  const expenses = Array.isArray(currentBill.expenses) ? currentBill.expenses : [];
  const isReadOnly = isBillReadOnly(currentBill, user?.id);

  const handleAddFirstExpense = () => {
    addExpense({
      title: t('legTitle', locale, { index: 1 }),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
    });
  };

  return (
    <section className="timeline-expense-list group-bills-expense-section min-w-0 rounded-2xl border border-line bg-canvas p-3 text-ink sm:p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="group-bills-timeline-mobile-label text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            {t('timelineBadge', locale)}
          </p>
          <h2 className="group-bills-timeline-mobile-label mt-1 text-lg font-semibold">{t('billModeTimeline', locale)}</h2>
          <h2 className="group-bills-timeline-desktop-title">
            {locale === 'vi' ? 'Các chặng chi tiêu' : locale === 'ru' ? 'Этапы расходов' : locale === 'zh' ? '支出阶段' : 'Expense timeline'}
          </h2>
        </div>

        {!isReadOnly && expenses.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t('confirmClearAllExpenses', locale))) clearAllExpenses();
            }}
            className="btn btn-secondary shrink-0 px-3 py-2 text-xs hover:text-danger cursor-pointer"
          >
            {t('clearAllExpenses', locale)}
          </button>
        )}
      </div>

      <TimelineAssignmentRepair />
      {expenses.length > 0 && <p className="group-bills-expenses-date">{formatShortDate(currentBill.date, locale)}</p>}
      {expenses.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line/60 bg-surface-2/40 p-8 text-center">
          <Clock3 className="mb-2 h-8 w-8 text-accent" />
          <p className="text-sm text-ink-2">{t('noExpensesYet', locale)}</p>
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleAddFirstExpense}
              className="btn btn-primary mt-4 px-4 py-2 text-xs cursor-pointer"
              data-pip-guide="group-add-expense"
            >
              <Plus className="h-4 w-4" />
              {t('addFirstExpense', locale)}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="group-bills-expenses space-y-3">
            {expenses.map((expense, index) => (
              <ExpenseCard key={expense.id} expense={expense} index={index} />
            ))}
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() =>
                addExpense({
                  title: t('legTitle', locale, { index: expenses.length + 1 }),
                  time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
                })
              }
              data-pip-guide="group-add-expense"
              className="btn btn-primary mt-5 w-full py-3 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {t('addExpenseBtn', locale)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
