import { ChevronDown } from 'lucide-react';
import { t, type Locale } from '../../hooks/useLocale';

function FeePercentInput({ label, percent, readOnly, onChange }: {
  label: string;
  percent: number;
  readOnly: boolean;
  onChange: (percent: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        className="field"
        type="number"
        inputMode="decimal"
        min="0"
        max="100"
        step="any"
        value={percent || ''}
        placeholder="0"
        disabled={readOnly}
        onChange={event => onChange(Number(event.target.value))}
      />
    </label>
  );
}

interface SingleBillFeesProps {
  taxPercent: number;
  tipPercent: number;
  subtotal: number;
  tax: number;
  tip: number;
  labels: Record<string, string>;
  locale: Locale;
  formatMoney: (amount: number) => string;
  readOnly: boolean;
  onTaxChange: (percent: number) => void;
  onTipChange: (percent: number) => void;
}

export function SingleBillFees({
  taxPercent, tipPercent, subtotal, tax, tip, labels, locale, formatMoney, readOnly, onTaxChange, onTipChange,
}: SingleBillFeesProps) {
  return (
    <details className="single-bill-fee-details">
      <summary>
        <span>
          {labels.tax} <b>{formatMoney(tax)}</b>
        </span>

        <span>
          {labels.tip} <b>{formatMoney(tip)}</b>
        </span>

        <span className="single-bill-fee-label">
          {labels.editFees}
          <ChevronDown
            size={16}
            aria-hidden="true"
          />
        </span>
      </summary>

      <div className="single-bill-fee-inputs">
        <div className="single-bill-fee-subtotal">
          <span>{labels.subtotal}</span>
          <b>{formatMoney(subtotal)}</b>
        </div>

        <FeePercentInput label={t('taxLabel', locale)} percent={taxPercent} readOnly={readOnly} onChange={onTaxChange} />
        <FeePercentInput label={t('serviceLabel', locale)} percent={tipPercent} readOnly={readOnly} onChange={onTipChange} />
      </div>
    </details>
  );
}
