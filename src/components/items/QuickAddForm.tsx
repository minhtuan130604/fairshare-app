import { useShallow } from 'zustand/react/shallow';
import { useState, type FormEvent } from 'react';
import { Plus, ScanLine } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { useLocale, t } from '../../hooks/useLocale';
import { ItemFormSheet } from './ItemFormSheet';
import './QuickAddForm.css';

interface QuickAddFormProps {
  onScan: () => void;
  onAdded?: () => void;
  sheet?: boolean;
  onClose?: () => void;
}

export function QuickAddForm({
  onScan,
  onAdded,
  sheet = false,
  onClose,
}: QuickAddFormProps) {
  const { currentBill, addItem } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    addItem: state.addItem,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  const [showSheet, setShowSheet] = useState(true);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');

  // All hooks are declared unconditionally, before any early return.
  if (!currentBill) return null;

  const isReadOnly = isBillReadOnly(currentBill, user?.id);
  const members = Array.isArray(currentBill.members) ? currentBill.members : [];
  const numericPrice = Number(price);
  const numericQuantity = Number(quantity);
  const canSubmit =
    !isReadOnly &&
    name.trim().length > 0 &&
    price.trim().length > 0 &&
    Number.isFinite(numericPrice) &&
    numericPrice > 0 &&
    numericPrice <= 1_000_000_000_000 &&
    Number.isInteger(numericQuantity) &&
    numericQuantity >= 1 &&
    numericQuantity <= 10_000;

  if (sheet) {
    return showSheet && !isReadOnly ? (
      <ItemFormSheet
        mode="add"
        members={members}
        onClose={() => {
          setShowSheet(false);
          onClose?.();
        }}
        onSaved={onAdded}
      />
    ) : null;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;

    addItem({
      name: name.trim(),
      price: numericPrice,
      quantity: numericQuantity,
      assignedMemberIds: [],
    });

    setName('');
    setPrice('');
    setQuantity('1');
    onAdded?.();
  };

  return (
    <section id="manual-entry" className="quick-add-form card min-w-0 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="text-base font-bold tracking-tight text-ink">
            {t('addItemTitle', locale)}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">
            {t('addItemSubtitle', locale)}
          </p>
        </div>
        <button
          type="button"
          onClick={onScan}
          disabled={isReadOnly}
          className="btn btn-secondary min-h-11 max-w-full rounded-xl px-3 py-2 text-xs cursor-pointer"
        >
          <ScanLine aria-hidden="true" className="w-4 h-4 shrink-0 text-accent" />
          {t('scanReceipt', locale)}
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="item-name" className="mb-1 block text-xs font-medium text-ink-2">
            {t('itemName', locale)}
          </label>
          <input
            id="item-name"
            type="text"
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder={t('itemNamePlaceholder', locale)}
            className="field min-w-0 rounded-xl disabled:opacity-60"
            autoComplete="off"
            disabled={isReadOnly}
            required
          />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
          <div>
            <label htmlFor="item-price" className="mb-1 block text-xs font-medium text-ink-2">
              {t('unitPrice', locale)}
            </label>
            <input
              id="item-price"
              type="number"
              value={price}
              onChange={event => setPrice(event.target.value)}
              placeholder="0"
              min="0.01"
              max="1000000000000"
              step="any"
              inputMode="decimal"
              className="field num min-w-0 rounded-xl disabled:opacity-60"
              disabled={isReadOnly}
              required
            />
          </div>
          <div>
            <label htmlFor="item-qty" className="mb-1 block text-xs font-medium text-ink-2">
              {t('quantity', locale)}
            </label>
            <input
              id="item-qty"
              type="number"
              value={quantity}
              onChange={event => setQuantity(event.target.value)}
              min="1"
              max="10000"
              step="1"
              inputMode="numeric"
              className="field num min-w-0 rounded-xl disabled:opacity-60"
              disabled={isReadOnly}
              required
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="btn btn-primary min-h-11 w-full rounded-xl cursor-pointer disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4" />
          {t('addItem', locale)}
        </button>
      </form>
    </section>
  );
}
