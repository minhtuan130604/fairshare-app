import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { t, type Locale } from '../../hooks/useLocale';

interface PaymentMethodFieldsProps {
  locale: Locale;
  title: string;
  isUploadingImage: boolean;
  onRemove: () => void;
  children: ReactNode;
}

export function PaymentMethodFields({ locale, title, isUploadingImage, onRemove, children }: PaymentMethodFieldsProps) {
  return (
    <div className="rounded-2xl border border-line bg-surface-2/40 p-4 relative">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">{title}</p>
        <button
          type="button"
          disabled={isUploadingImage} onClick={onRemove}
          className="text-neutral-500 hover:text-rose-400 transition p-1 text-xs inline-flex items-center gap-1 cursor-pointer"
          title={t('removePaymentMethod', locale)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t('removePaymentMethod', locale)}</span>
        </button>
      </div>
      <div className="mt-3 space-y-3">{children}</div>
    </div>
  );
}
