import { useState } from 'react';
import { Coins, Languages, Moon } from 'lucide-react';
import { useLocale, type Locale } from '../../hooks/useLocale';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { canChangeBillCurrency, readDefaultCurrency, writeDefaultCurrency } from '../../utils/currencyPreference';
import type { CurrencyCode } from '../../types/bill';
import './SettingsPreferences.css';

const copy = {
  vi: { language: 'NGÔN NGỮ', theme: 'GIAO DIỆN', light: 'Sáng', dark: 'Tối', currency: 'TIỀN TỆ MẶC ĐỊNH', currencyHint: 'Chọn là áp dụng ngay. Hóa đơn mới sẽ dùng đơn vị này.', current: 'Hóa đơn đang mở', currentAuto: 'Thay đổi mặc định không ảnh hưởng hóa đơn đang mở.', blocked: 'Hóa đơn hiện tại giữ nguyên tiền tệ.', failed: 'Không thể lưu lựa chọn tiền tệ trên thiết bị.' },
  en: { language: 'LANGUAGE', theme: 'APPEARANCE', light: 'Light', dark: 'Dark', currency: 'DEFAULT CURRENCY', currencyHint: 'Pick once and it applies instantly to new bills.', current: 'Current bill', currentAuto: 'Changing the default does not modify the current bill.', blocked: 'The current bill keeps its original currency.', failed: 'Could not save the currency preference on this device.' },
  ru: { language: 'ЯЗЫК', theme: 'ОФОРМЛЕНИЕ', light: 'Светлая', dark: 'Тёмная', currency: 'ВАЛЮТА ПО УМОЛЧАНИЮ', currencyHint: 'Выбор применяется сразу. Новые счета будут использовать эту валюту.', current: 'Текущий счёт', currentAuto: 'Изменение валюты по умолчанию не меняет текущий счёт.', blocked: 'Текущий счёт сохраняет свою валюту.', failed: 'Не удалось сохранить валюту на устройстве.' },
  zh: { language: '语言', theme: '外观', light: '浅色', dark: '深色', currency: '默认货币', currencyHint: '选择后立即生效，新账单将使用此货币。', current: '当前账单', currentAuto: '更改默认货币不会修改当前账单。', blocked: '当前账单保留原来的货币。', failed: '无法在此设备上保存货币设置。' },
} as const;
const languages: { code: Locale; name: string }[] = [
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
  { code: 'zh', name: '中文' },
];
const currencies: CurrencyCode[] = ['VND', 'RUB'];
const labelCurrency = (currency: CurrencyCode) => currency === 'VND' ? 'VND (₫)' : 'RUB (₽)';

export function SettingsPreferences() {
  const { locale, setLocale } = useLocale();
  const { theme, toggleTheme, currentBill } = useBillStore();
  const { user } = useAuthStore();
  const [currency, setCurrency] = useState(readDefaultCurrency);
  const [failed, setFailed] = useState(false);
  const labels = copy[locale];
  const allowed = canChangeBillCurrency(currentBill, user?.id);

  const changeCurrency = (next: CurrencyCode) => {
    const ok = writeDefaultCurrency(next);

    if (!ok) {
      setFailed(true);
      return;
    }

    setFailed(false);
    setCurrency(next);

    // Default preference only.
    // Never modify an existing bill from Settings.
  };

  return (
    <section className="neo-settings" aria-label={labels.language}>
      <div className="neo-settings-choice">
        <span><Languages size={18} aria-hidden="true" />{labels.language}</span>
        <div role="group" aria-label={labels.language} className="neo-settings-language">
          {languages.map(lang => <button type="button" key={lang.code} aria-pressed={locale === lang.code} onClick={() => setLocale(lang.code)}>{lang.name}</button>)}
        </div>
      </div>
      <div className="neo-settings-choice">
        <span><Moon size={18} aria-hidden="true" />{labels.theme}</span>
        <div role="group" aria-label={labels.theme} className="neo-settings-theme">
          {(['light', 'dark'] as const).map(value => <button type="button" key={value} aria-pressed={theme === value} onClick={() => { if (theme !== value) toggleTheme(); }}>{labels[value]}</button>)}
        </div>
      </div>
      <div className="neo-settings-choice">
        <span><Coins size={18} aria-hidden="true" />{labels.currency}</span>
        <div className="neo-settings-currency">
          <div role="group" aria-label={labels.currency} className="neo-settings-currency-grid">
            {currencies.map(code => (
              <button
                type="button"
                key={code}
                aria-pressed={currency === code}
                onClick={() => changeCurrency(code)}
              >
                {labelCurrency(code)}
              </button>
            ))}
          </div>
          <p className="neo-settings-hint">{labels.currencyHint}</p>
          {failed && <p role="alert" className="neo-settings-hint text-danger">{labels.failed}</p>}
          {currentBill && (
            <div className="neo-settings-current">
              <span>{labels.current}: <b>{labelCurrency(currentBill.currency)}</b></span>
              <p className="neo-settings-hint">{allowed ? labels.currentAuto : labels.blocked}</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
