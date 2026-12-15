import type { RefObject } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { RUSSIA_BANKS } from '../../constants/banks';
import { isPrivatePaymentQrReference } from '../../lib/paymentQrReference';
import { PrivatePaymentQrImage } from '../summary/PrivatePaymentQrImage';
import { t, type Locale } from '../../hooks/useLocale';
import { BankPickerField } from './BankPickerField';
import { PaymentMethodFields } from './PaymentMethodFields';

interface SbpProfileFieldsProps {
  locale: Locale;
  isUploadingImage: boolean;
  isSavingPayment: boolean;
  onRemove: () => void;
  phoneNumber: string;
  setPhoneNumber: (value: string) => void;
  russiaAccountHolder: string;
  setRussiaAccountHolder: (value: string) => void;
  russiaBank: string;
  setRussiaBank: (value: string) => void;
  bankSearchPlaceholder: string;
  bankEmptyText: string;
  russiaQrUrl: string;
  ownerId: string | undefined;
  qrInputRef: RefObject<HTMLInputElement | null>;
  handleQrChange: (file: File) => Promise<void>;
  onClearQr: () => void;
}

export function SbpProfileFields({
  locale,
  isUploadingImage,
  isSavingPayment,
  onRemove,
  phoneNumber,
  setPhoneNumber,
  russiaAccountHolder,
  setRussiaAccountHolder,
  russiaBank,
  setRussiaBank,
  bankSearchPlaceholder,
  bankEmptyText,
  russiaQrUrl,
  ownerId,
  qrInputRef,
  handleQrChange,
  onClearQr,
}: SbpProfileFieldsProps) {
  const russiaBankOptions = RUSSIA_BANKS.map(bank => ({ value: bank.value, label: bank.label }));
  return (
    <PaymentMethodFields locale={locale} title={`🇷🇺 ${t('methodRussiaSBP', locale)}`} isUploadingImage={isUploadingImage} onRemove={onRemove}>
      <div>
        <label className="block text-xs text-ink-3">{t('phoneSbpLabel', locale)}</label>
        <input
          className="field mt-1 w-full text-xs font-mono"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
          placeholder="+7 ..."
        />
      </div>
      <div>
        <label className="block text-xs text-ink-3">{t('russiaAccountHolderLabel', locale)}</label>
        <input
          className="field mt-1 w-full text-xs"
          value={russiaAccountHolder}
          onChange={(e) => setRussiaAccountHolder(e.target.value)}
          placeholder="IVAN I."
        />
      </div>
      <div>
        <label className="block text-xs text-ink-3">{t('bankRuLabel', locale)}</label>
        <div className="mt-1">
          <BankPickerField
            label={t('bankRuLabel', locale)}
            value={russiaBank}
            options={russiaBankOptions}
            onChange={setRussiaBank}
            searchPlaceholder={bankSearchPlaceholder}
            emptyText={bankEmptyText}
          />
        </div>
      </div>
      <div className="mt-3 flex items-center gap-4">
        {russiaQrUrl ? (
          isPrivatePaymentQrReference(russiaQrUrl) ? <PrivatePaymentQrImage reference={russiaQrUrl} ownerId={ownerId} alt="Russia SBP QR" className="h-20 w-20 rounded-xl border border-white/10 bg-white object-contain p-1" /> : <img src={russiaQrUrl} alt="Russia SBP QR" className="h-20 w-20 rounded-xl border border-white/10 bg-white object-contain p-1" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-white/20 text-xs text-ink-3">Chưa có</div>
        )}
        <div className="flex flex-col gap-2">
          <input ref={qrInputRef} disabled={isUploadingImage || isSavingPayment} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => {
            const file = e.target.files?.[0];
            e.currentTarget.value = '';
            if (file) void handleQrChange(file);
          }} />
          <button type="button" onClick={() => qrInputRef.current?.click()} disabled={isUploadingImage || isSavingPayment} className="btn btn-secondary text-xs cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            <span>{t('uploadRussiaQr', locale)}</span>
          </button>
          {russiaQrUrl && (
            <button type="button" disabled={isUploadingImage} onClick={onClearQr} className="px-2.5 py-1 text-xs text-neutral-400 hover:text-rose-400 transition inline-flex items-center gap-1 cursor-pointer">
              <Trash2 className="h-3 w-3" />
              <span>{t('deleteQrImg', locale)}</span>
            </button>
          )}
        </div>
      </div>
    </PaymentMethodFields>
  );
}
