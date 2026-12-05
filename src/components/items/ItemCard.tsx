import { useShallow } from 'zustand/react/shallow';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

import { Trash2, AlertCircle, Check, ChevronDown, Pencil, Users } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly, type Member } from '../../types/bill';
import { formatCurrency } from '../../utils/formatters';
import { motion, useReducedMotion } from 'framer-motion';
import { Avatar } from '../ui/Avatar';
import { useLocale, t } from '../../hooks/useLocale';
import './ItemList.css';

type DeleteDialogCopy = { title: string; explanation: string; cancel: string; confirm: string };

const deleteDialogCopy: Record<'vi' | 'en' | 'ru' | 'zh', DeleteDialogCopy> = {
  vi: { title: 'Xóa món ăn?', explanation: 'Món ăn này sẽ bị xóa khỏi hóa đơn và không thể hoàn tác.', cancel: 'Hủy', confirm: 'Xóa món' },
  en: { title: 'Delete item?', explanation: 'This item will be removed from the bill and cannot be undone.', cancel: 'Cancel', confirm: 'Delete item' },
  ru: { title: 'Удалить блюдо?', explanation: 'Блюдо будет удалено из счёта. Это действие нельзя отменить.', cancel: 'Отмена', confirm: 'Удалить блюдо' },
  zh: { title: '删除项目？', explanation: '此项目将从账单中移除，且无法撤销。', cancel: '取消', confirm: '删除项目' },
};

import { ItemFormSheet } from './ItemFormSheet';

interface ItemCardProps { itemId: string; workspaceIndex?: number; workspaceMembers?: Member[] }

export function ItemCard({ itemId, workspaceIndex, workspaceMembers }: ItemCardProps) {
  const { user } = useAuthStore();
  const { currentBill, removeItem, updateItem, toggleMemberOnItem, assignAllMembersToItem } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    removeItem: state.removeItem,
    updateItem: state.updateItem,
    toggleMemberOnItem: state.toggleMemberOnItem,
    assignAllMembersToItem: state.assignAllMembersToItem,
  })));
  const { locale } = useLocale();
  const panelId = useId();
  const workspace = workspaceIndex !== undefined;
  const [expanded, setExpanded] = useState(() => !workspace && typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  const [editing, setEditing] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  const deleteConfirmRef = useRef<HTMLButtonElement | null>(null);
  const deleteHandledRef = useRef(false);
  const reducedMotion = useReducedMotion();

  
useEffect(() => {
  if (!deleteDialogOpen) return;

  deleteHandledRef.current = false;

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  deleteConfirmRef.current?.focus();

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setDeleteDialogOpen(false);
      return;
    }

    if (event.key !== 'Tab') return;

    const dialog = deleteDialogRef.current;
    if (!dialog) return;

    const buttons = Array.from(
      dialog.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)'
      )
    );

    if (buttons.length === 0) {
      event.preventDefault();
      return;
    }

    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else {
      if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  document.addEventListener('keydown', handleKeyDown);

  return () => {
    document.removeEventListener('keydown', handleKeyDown);

    if (deleteTriggerRef.current?.isConnected) {
      deleteTriggerRef.current.focus();
    } else if (previousFocus?.isConnected) {
      previousFocus.focus();
    }
  };
}, [deleteDialogOpen]);


  useEffect(() => {
    if (!deleteDialogOpen) deleteTriggerRef.current?.focus();
  }, [deleteDialogOpen]);

  if (!currentBill) return null;
  const items = Array.isArray(currentBill.items) ? currentBill.items : [];
  const members = workspaceMembers ?? (Array.isArray(currentBill.members) ? currentBill.members : []);
  const item = items.find((entry) => entry.id === itemId);
  if (!item) return null;

  const assignedMemberIds = Array.isArray(item.assignedMemberIds) ? item.assignedMemberIds : [];
  const assignedMembers = members.filter(member => assignedMemberIds.includes(member.id));
  const totalPrice = (Number(item.price) || 0) * (Number(item.quantity) || 0);
  const isUnassigned = assignedMemberIds.length === 0;
  const pricePerPerson = isUnassigned ? 0 : totalPrice / assignedMemberIds.length;
  const isReadOnly = isBillReadOnly(currentBill, user?.id);
  const money = (value: number) => formatCurrency(value, currentBill.currency, locale);

  return (
    <motion.article
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: reducedMotion ? 0 : 0.18 }}
      className={`assignment-item${workspace ? " assignment-item--workspace" : ""}`} data-unassigned={isUnassigned} data-expanded={expanded}
    >
      <h3>
        <button type="button" className="assignment-summary" aria-expanded={expanded} aria-controls={panelId}
          onClick={() => { setExpanded(!expanded); setEditing(false); }}>
          <span className="assignment-name" title={item.name}>{workspace && <span className="assignment-order" aria-hidden="true">{String((workspaceIndex ?? 0) + 1).padStart(2, "0")}</span>}<span className="assignment-name-text">{item.name}</span></span>
          <span className="assignment-amount num"><span className="assignment-quantity">×{item.quantity}</span>{money(totalPrice)}</span>
          <span className="assignment-preview" hidden={workspace && expanded}>
            {isUnassigned ? (
              <span className="assignment-warning" title={t('unassignedWarning', locale)}><AlertCircle size={14} aria-hidden="true" />{t('itemUnassigned', locale)}</span>
            ) : (
              <span className="assignment-avatars" role="img" aria-label={t('itemAssignedTo', locale, { names: assignedMembers.map(member => member.name).join(', '), count: assignedMemberIds.length })}>
                <span aria-hidden="true" className="assignment-avatar-stack">{assignedMembers.slice(0, 3).map(member => <Avatar key={member.id} member={member} size="sm" />)}</span>
                <span className="assignment-assigned-count"><Users size={12} aria-hidden="true" />{assignedMemberIds.length}</span>
              </span>
            )}
          </span>
          <ChevronDown size={18} className="assignment-chevron" aria-hidden="true" />
        </button>
      </h3>

      <div id={panelId} hidden={!expanded} className="assignment-details">
        <div className="assignment-breakdown num">{item.quantity} × {money(item.price)} = {money(totalPrice)}</div>
        {isUnassigned && <p className="assignment-warning-detail"><AlertCircle size={16} aria-hidden="true" />{t('unassignedWarning', locale)}</p>}
        <div className="assignment-toolbar">
          <p className="assignment-share num">{t('shareToCount', locale, { assigned: assignedMemberIds.length, total: members.length })}
            {pricePerPerson > 0 && <span>{money(pricePerPerson)}/{t('perPerson', locale)}</span>}
          </p>
          {!isReadOnly && members.length > 0 && <div className="assignment-actions">
            <button type="button" disabled={members.every(member => assignedMemberIds.includes(member.id))} onClick={() => assignAllMembersToItem(item.id)}>{t('selectAllItems', locale)}</button>
            <button type="button" disabled={isUnassigned} onClick={() => updateItem(item.id, { assignedMemberIds: [] })}>{t('deselectAllItems', locale)}</button>
          </div>}
        </div>
        <div className="assignment-members">
          {members.length === 0 ? <p className="text-sm text-ink-2">{t('addMembersFirst', locale)}</p> : members.map(member => {
            const isAssigned = assignedMemberIds.includes(member.id);
            return <button key={member.id} type="button" className="assignment-chip" aria-pressed={isAssigned} disabled={isReadOnly}
              onClick={() => { if (!isReadOnly) toggleMemberOnItem(item.id, member.id); }}>
              <Avatar member={member} size="sm" /><span>{member.name}</span>{isAssigned && <Check size={14} aria-hidden="true" />}
            </button>;
          })}
        </div>
        {!isReadOnly && <div className="assignment-item-actions">
         <button type="button" onClick={() => setEditing(true)}>
  <Pencil size={15} aria-hidden="true" />
  {t('itemEdit', locale)}
</button>
          <button type="button" className="assignment-delete" aria-label={t('removeItem', locale) + ': ' + item.name} ref={deleteTriggerRef} onClick={() => { if (!isReadOnly) setDeleteDialogOpen(true); }}><Trash2 size={15} aria-hidden="true" />{t('removeItem', locale)}</button>
        </div>}
      </div>
      {editing && <ItemFormSheet mode="edit" item={item} members={members} onClose={() => setEditing(false)} />}
      {deleteDialogOpen && createPortal((() => {
        const copy = deleteDialogCopy[locale];
        const closeDeleteDialog = () => setDeleteDialogOpen(false);
        const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
          if (event.target === event.currentTarget) closeDeleteDialog();
        };
        const confirmDelete = () => {
          if (isReadOnly || deleteHandledRef.current) return;
          deleteHandledRef.current = true;
          closeDeleteDialog();
          removeItem(item.id);
        };
        return (
          <div className="item-delete-dialog-backdrop" role="presentation" onMouseDown={handleBackdropClick}>
            <div
  ref={deleteDialogRef}
  className="item-delete-dialog"
  role="dialog"
  aria-modal="true"
  aria-labelledby={`${panelId}-delete-title`}
  aria-describedby={`${panelId}-delete-description`}
>
              <h2 id={`${panelId}-delete-title`}>{copy.title}</h2>
              <p className="item-delete-dialog-name">{item.name}</p>
              <p id={`${panelId}-delete-description`} className="item-delete-dialog-explanation">{copy.explanation}</p>
              <div className="item-delete-dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={closeDeleteDialog}>{copy.cancel}</button>
                <button type="button" className="btn item-delete-dialog-confirm" ref={deleteConfirmRef} disabled={isReadOnly} onClick={confirmDelete}>{copy.confirm}</button>
              </div>
            </div>
          </div>
        );
            })(), document.body)}
    </motion.article>
  );
}
