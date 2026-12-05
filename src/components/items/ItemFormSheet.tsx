import { useShallow } from 'zustand/react/shallow';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly, type ExpenseItem, type Member } from '../../types/bill';
import { useLocale, t, type Locale } from '../../hooks/useLocale';
import { formatCurrency } from '../../utils/formatters';
import { Avatar } from '../ui/Avatar';
import { CategorySelector } from '../bill/CategorySelector';
import './ItemFormSheet.css';

export interface ItemFormSheetProps {
  mode: 'add' | 'edit';
  item?: ExpenseItem;
  members: Member[];
  onClose: () => void;
  onSaved?: () => void;
}

const MAX_QUANTITY = 10_000;
const MAX_PRICE = 1_000_000_000_000;

type Field = 'name' | 'quantity' | 'price';
type FieldErrors = Partial<Record<Field, string>>;

const validationMessages: Record<Locale, Record<Field, { required: string; invalid: string; range: string }>> = {
  vi: { name: { required: 'Vui lòng nhập tên món.', invalid: 'Tên món không hợp lệ.', range: 'Tên món không hợp lệ.' }, quantity: { required: 'Vui lòng nhập số lượng.', invalid: 'Số lượng phải là số nguyên.', range: 'Số lượng phải từ 1 đến 10000.' }, price: { required: 'Vui lòng nhập đơn giá.', invalid: 'Đơn giá phải là số hợp lệ.', range: 'Đơn giá phải lớn hơn 0 và không quá 1000000000000.' } },
  en: { name: { required: 'Enter an item name.', invalid: 'Enter a valid item name.', range: 'Enter a valid item name.' }, quantity: { required: 'Enter a quantity.', invalid: 'Quantity must be a whole number.', range: 'Quantity must be between 1 and 10000.' }, price: { required: 'Enter a unit price.', invalid: 'Enter a valid unit price.', range: 'Price must be greater than 0 and no more than 1000000000000.' } },
  ru: { name: { required: 'Введите название блюда.', invalid: 'Введите допустимое название блюда.', range: 'Введите допустимое название блюда.' }, quantity: { required: 'Введите количество.', invalid: 'Количество должно быть целым числом.', range: 'Количество должно быть от 1 до 10000.' }, price: { required: 'Введите цену за единицу.', invalid: 'Введите допустимую цену.', range: 'Цена должна быть больше 0 и не превышать 1000000000000.' } },
  zh: { name: { required: '请输入项目名称。', invalid: '请输入有效的项目名称。', range: '请输入有效的项目名称。' }, quantity: { required: '请输入数量。', invalid: '数量必须是整数。', range: '数量必须在 1 到 10000 之间。' }, price: { required: '请输入单价。', invalid: '请输入有效的单价。', range: '单价必须大于 0 且不超过 1000000000000。' } },
};

export function ItemFormSheet({ mode, item, members, onClose, onSaved }: ItemFormSheetProps) {
  const { currentBill, addItem, updateItem } = useBillStore(useShallow(state => ({
    currentBill: state.currentBill,
    addItem: state.addItem,
    updateItem: state.updateItem,
  })));
  const { user } = useAuthStore();
  const { locale } = useLocale();
  const titleId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const nameErrorId = useId();
  const quantityErrorId = useId();
  const priceErrorId = useId();
  const lastFocusRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // A mounted sheet edits a local draft; the store changes only on Save.
  const [name, setName] = useState(item?.name ?? '');
  const [price, setPrice] = useState(item ? String(item.price) : '');
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
  const [assignedMemberIds, setAssignedMemberIds] = useState<string[]>(
    () => [...(item?.assignedMemberIds ?? [])],
  );
  const [category, setCategory] = useState(item?.category ?? '');
  const [categorySelected, setCategorySelected] = useState(Boolean(item?.category?.trim()));
  const hydratedItemIdRef = useRef(item?.id);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (hydratedItemIdRef.current === item?.id) return;
    hydratedItemIdRef.current = item?.id;
    setCategory(item?.category ?? '');
    setCategorySelected(Boolean(item?.category?.trim()));
  }, [item?.id]);

  useEffect(() => {
    lastFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    nameRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      lastFocusRef.current?.focus();
    };
  }, []);

  const isReadOnly = !currentBill || isBillReadOnly(currentBill, user?.id);
  const messages = validationMessages[locale];
  const validate = (field: Field, value: string): string | undefined => {
    if (field === 'name') return value.trim() ? undefined : messages.name.required;
    if (value.trim() === '') return messages[field].required;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return messages[field].invalid;
    if (field === 'quantity') {
      if (!Number.isInteger(parsed)) return messages.quantity.invalid;
      return parsed >= 1 && parsed <= MAX_QUANTITY ? undefined : messages.quantity.range;
    }
    return parsed > 0 && parsed <= MAX_PRICE ? undefined : messages.price.range;
  };
  const validationErrors: FieldErrors = { name: validate('name', name), quantity: validate('quantity', quantity), price: validate('price', price) };
  const showError = (field: Field) => submitted || touched[field] ? validationErrors[field] : undefined;
  const valid = !validationErrors.name && !validationErrors.quantity && !validationErrors.price && (mode !== 'edit' || Boolean(item));
  const quantityValue = Number(quantity);
  const priceValue = Number(price);
  const rawTotal = valid ? priceValue * quantityValue : 0;
  const total = Number.isFinite(rawTotal) ? rawTotal : 0;
  const perPerson = assignedMemberIds.length > 0 ? total / assignedMemberIds.length : 0;
  const money = (value: number) => currentBill ? formatCurrency(Number.isFinite(value) ? value : 0, currentBill.currency, locale) : '0';
  const subtitle = currentBill?.title ?? '';

  const updateField = (field: Field, value: string) => {
    const setters: Record<Field, (next: string) => void> = { name: setName, quantity: setQuantity, price: setPrice };
    setters[field](value);
  };
  const blurField = (field: Field) => {
    setTouched(previous => ({ ...previous, [field]: true }));
  };

  const toggleMember = (memberId: string) => {
    setAssignedMemberIds(previous =>
      previous.includes(memberId)
        ? previous.filter(id => id !== memberId)
        : [...previous, memberId],
    );
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || isReadOnly) return;
    setSubmitted(true);
    const nextErrors: FieldErrors = { name: validate('name', name), quantity: validate('quantity', quantity), price: validate('price', price) };
    const firstInvalid = nextErrors.name ? nameRef : nextErrors.quantity ? quantityRef : nextErrors.price ? priceRef : null;
    if (firstInvalid) {
      firstInvalid.current?.focus();
      return;
    }
    if (!valid) return;
    setSaving(true);

    const values: Omit<ExpenseItem, 'id'> = {
      name: name.trim(),
      price: priceValue,
      quantity: quantityValue,
      assignedMemberIds,
      ...(categorySelected && category.trim() ? { category: category.trim() } : {}),
    };

    try {
      if (mode === 'edit' && item) {
        updateItem(item.id, values);
      } else {
        addItem(values);
      }
      onSaved?.();
      onClose();
    } catch (error) {
      setSaving(false);
      // Preserve the sheet and draft if a store action rejects the save.
      console.error('Unable to save item', error);
    }
  };

  if (!currentBill) return null;

  const sheet = (
    <div
      className="item-sheet-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section ref={dialogRef} className="item-form-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="item-sheet-handle" aria-hidden="true" />
        <header className="item-sheet-header">
          <div>
            <h2 id={titleId}>{mode === 'edit' ? t('itemEdit', locale) : t('addItemTitle', locale)}</h2>
            <p>{subtitle}</p>
          </div>
          <button type="button" className="item-sheet-close" onClick={onClose} aria-label={t('close', locale)}>
            <X size={18} />
          </button>
        </header>
        <form className="item-sheet-form" onSubmit={save} noValidate>
          <div className="item-sheet-scroll">
            <label htmlFor={`${titleId}-name`}>
              {t('itemName', locale)}
              <input id={`${titleId}-name`} ref={nameRef} value={name} onChange={event => updateField('name', event.target.value)} onBlur={() => blurField('name')} aria-invalid={Boolean(showError('name'))} aria-describedby={showError('name') ? nameErrorId : undefined} autoComplete="off" disabled={isReadOnly} />
              {showError('name') && <span id={nameErrorId} className="item-field-error" role="alert">{showError('name')}</span>}
            </label>
            <div className="item-sheet-row">
              <label htmlFor={`${titleId}-quantity`}>
                {t('quantity', locale)}
                <input id={`${titleId}-quantity`} ref={quantityRef} type="number" min="1" max={MAX_QUANTITY} step="1" inputMode="numeric" value={quantity} onChange={event => updateField('quantity', event.target.value)} onBlur={() => blurField('quantity')} aria-invalid={Boolean(showError('quantity'))} aria-describedby={showError('quantity') ? quantityErrorId : undefined} disabled={isReadOnly} />
                {showError('quantity') && <span id={quantityErrorId} className="item-field-error" role="alert">{showError('quantity')}</span>}
              </label>
              <label htmlFor={`${titleId}-price`}>
                {t('unitPrice', locale)}
                <input id={`${titleId}-price`} ref={priceRef} type="number" min="0.01" max={MAX_PRICE} step="any" inputMode="decimal" value={price} onChange={event => updateField('price', event.target.value)} onBlur={() => blurField('price')} aria-invalid={Boolean(showError('price'))} aria-describedby={showError('price') ? priceErrorId : undefined} disabled={isReadOnly} />
                {showError('price') && <span id={priceErrorId} className="item-field-error" role="alert">{showError('price')}</span>}
              </label>
            </div>
            <div className="item-sheet-category">
              <CategorySelector
                value={categorySelected ? category : undefined}
                onChange={value => {
                  setCategory(value);
                  setCategorySelected(true);
                }}
              />
            </div>
            <fieldset className="item-sheet-members" disabled={isReadOnly}>
              <legend>{t('shareToCount', locale, { assigned: assignedMemberIds.length, total: members.length })}</legend>
              <div>
                {members.map(member => {
                  const selected = assignedMemberIds.includes(member.id);
                  return (
                    <button key={member.id} type="button" className="item-member-chip" aria-pressed={selected} onClick={() => toggleMember(member.id)}>
                      <Avatar member={member} size="sm" />
                      <span>{member.name}</span>
                      {selected && <Check size={14} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="item-sheet-total">
              <span>{t('total', locale)}</span>
              <strong>{money(total)}</strong>
              {assignedMemberIds.length > 0 && <small>{money(perPerson)} / {t('perPerson', locale)}</small>}
            </div>
          </div>
          <footer className="item-sheet-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>{t('cancelBtn', locale)}</button>
            <button type="submit" className="btn btn-primary" disabled={saving || isReadOnly}>{t('itemSave', locale)}</button>
          </footer>
        </form>
      </section>
    </div>
  );

  return createPortal(sheet, document.body);
}
