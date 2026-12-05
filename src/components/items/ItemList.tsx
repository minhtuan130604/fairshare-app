import { useShallow } from 'zustand/react/shallow';
import { ShoppingBag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly, type Member } from '../../types/bill';
import { ItemCard } from './ItemCard';
import { AnimatePresence } from 'framer-motion';
import { useLocale, t } from '../../hooks/useLocale';
import './ItemList.css';

export function ItemList({ workspace = false, workspaceMembers }: { workspace?: boolean; workspaceMembers?: Member[] } = {}) {
  const { user } = useAuthStore();
  const { currentBill, clearAllItems } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    clearAllItems: state.clearAllItems,
  })));
  const { locale } = useLocale();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  if (!currentBill) return null;

  // Đảm bảo items luôn là một mảng an toàn
  const items = Array.isArray(currentBill.items) ? currentBill.items : [];
  const itemCount = items.length;
  const unassigned = items.filter(
    (item) => !Array.isArray(item.assignedMemberIds) || item.assignedMemberIds.length === 0
  ).length;

  const isReadOnly = isBillReadOnly(currentBill, user?.id);

  const clearAllLabel = t('itemDeleteAll', locale);

  const handleClearAll = () => {
    if (itemCount === 0 || isReadOnly) return;

    setConfirmClearOpen(true);
  };

  return (
    <section className={`item-list card p-4 sm:p-5${workspace ? " item-list--workspace" : ""}`}>
      <div className="mb-4" hidden={workspace && unassigned === 0}>
        <div className="item-list-heading" hidden={workspace}>
          <ShoppingBag size={20} aria-hidden="true" />
          <h2 className="text-base font-semibold">
            {t('itemsTitle', locale, { count: itemCount })}
          </h2>

        </div>

        <p className="item-list-hint" data-warning={unassigned > 0}>
          {unassigned > 0
            ? t('unassignedItemsHint', locale, { count: unassigned })
            : t('itemAssignmentHint', locale)}
        </p>
      </div>

      {itemCount === 0 ? (
        <div className="text-center py-10 text-ink-3">
          <ShoppingBag className="w-10 h-10 mx-auto mb-3 opacity-60" />
          <p className="text-sm">
            {t('noItems', locale)} {t('firstItemHint', locale)}
          </p>
        </div>
      ) : (
        <div className="item-list-rows">
          <AnimatePresence initial={false}>
            {items.map((item, index) => (
              <ItemCard key={item.id} itemId={item.id} workspaceIndex={workspace ? index : undefined} workspaceMembers={workspaceMembers} />
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* Chỉ hiển thị nút xóa tất cả món nếu không phải hóa đơn chỉ xem */}
      {!isReadOnly && (!workspace || itemCount > 0) && (
        <div className="mt-4 border-t border-line pt-4">
          <button
            type="button"
            onClick={handleClearAll}
            disabled={itemCount === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger transition-colors hover:bg-danger/10 focus:outline-none focus:ring-2 focus:ring-danger/40 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={`${clearAllLabel} (${itemCount})`}
            title={clearAllLabel}
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{clearAllLabel}</span>
            <span className="rounded-full bg-danger/10 px-2 py-0.5 text-xs tabular-nums">
              {itemCount}
            </span>
          </button>
        </div>
      )}
      <Modal
        isOpen={confirmClearOpen && itemCount > 0 && !isReadOnly}
        onClose={() => setConfirmClearOpen(false)}
        title={clearAllLabel}
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" className="rounded-xl border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-ink-1 hover:bg-surface-2" onClick={() => setConfirmClearOpen(false)}>
              {locale === 'vi' ? 'Hủy' : locale === 'ru' ? 'Отмена' : locale === 'zh' ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-danger px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
              onClick={() => {
                if (itemCount > 0 && !isReadOnly) clearAllItems();
                setConfirmClearOpen(false);
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
              {clearAllLabel} ({itemCount})
            </button>
          </div>
        }
      >
        <p className="text-sm leading-6 text-ink-2">
          {t('itemConfirmDeleteAll', locale, { count: itemCount })}
        </p>
      </Modal>
    </section>
  );
}