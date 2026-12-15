import { POPULAR_BANKS } from '../../constants/banks';
import { t, type Locale } from '../../hooks/useLocale';
import { BankPickerField } from './BankPickerField';
import { PaymentMethodFields } from './PaymentMethodFields';

interface VietQrProfileFieldsProps {
  locale: Locale;
  isUploadingImage: boolean;
  onRemove: () => void;
  bankName: string;
  setBankName: (value: string) => void;
  accountNumber: string;
  setAccountNumber: (value: string) => void;
  accountHolder: string;
  setAccountHolder: (value: string) => void;
  bankSearchPlaceholder: string;
  bankEmptyText: string;
}

export function VietQrProfileFields({
  locale,
  isUploadingImage,
  onRemove,
  bankName,
  setBankName,
  accountNumber,
  setAccountNumber,
  accountHolder,
  setAccountHolder,
  bankSearchPlaceholder,
  bankEmptyText,
}: VietQrProfileFieldsProps) {
  const vietBankOptions = POPULAR_BANKS.map(bank => ({ value: bank.id, label: bank.name }));
  return (
    <PaymentMethodFields locale={locale} title={`🇻🇳 ${t('methodVietQR', locale)}`} isUploadingImage={isUploadingImage} onRemove={onRemove}>
      <div>
        <label className="block text-xs text-ink-3">{t('bankCodeLabel', locale)}</label>
        <div className="mt-1">
          <BankPickerField
            label={t('bankCodeLabel', locale)}
            value={bankName}
            options={vietBankOptions}
            onChange={setBankName}
            searchPlaceholder={bankSearchPlaceholder}
            emptyText={bankEmptyText}
          />
        </div>
      </div>
      <div>
        <label className="block text-xs text-ink-3">{t('accountNumberLabel', locale)}</label>
        <input
          className="field mt-1 w-full text-xs font-mono"
          value={accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
          placeholder=""
        />
      </div>
      <div>
        <label className="block text-xs text-ink-3">{t('accountHolderLabel', locale)}</label>
        <input
          className="field mt-1 w-full text-xs uppercase font-mono"
          value={accountHolder}
          onChange={(e) => setAccountHolder(e.target.value.toUpperCase())}
          placeholder=""
        />
      </div>
    </PaymentMethodFields>
  );
}
