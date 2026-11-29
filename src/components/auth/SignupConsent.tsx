import type { Locale } from '../../hooks/useLocale';
import './SignupConsent.css';

const LABELS = {
  vi: { prefix: 'Tôi đồng ý với', terms: 'Điều khoản sử dụng', middle: 'và đã đọc', privacy: 'Chính sách bảo mật' },
  en: { prefix: 'I agree to the', terms: 'Terms of service', middle: 'and have read the', privacy: 'Privacy policy' },
  ru: { prefix: 'Я принимаю', terms: 'Условия использования', middle: 'и ознакомился(-ась) с', privacy: 'Политикой конфиденциальности' },
  zh: { prefix: '我同意', terms: '服务条款', middle: '并已阅读', privacy: '隐私政策' },
} as const;

export function SignupConsent({ locale, checked, onChange, id }: { locale: Locale; checked: boolean; onChange: (value: boolean) => void; id: string }) {
  const copy = LABELS[locale] ?? LABELS.en;
  return (
    <div className="fs-signup-consent">
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} required />
      <label htmlFor={id}>
        {copy.prefix}{' '}
        <a href="/terms" target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>{copy.terms}</a>{' '}
        {copy.middle}{' '}
        <a href="/privacy" target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>{copy.privacy}</a>.
      </label>
    </div>
  );
}

export function AuthPolicyLinks({ locale }: { locale: Locale }) {
  const copy = LABELS[locale] ?? LABELS.en;
  return (
    <div className="fs-auth-policy-links">
      <a href="/terms" target="_blank" rel="noopener noreferrer">{copy.terms}</a>
      <span aria-hidden="true">·</span>
      <a href="/privacy" target="_blank" rel="noopener noreferrer">{copy.privacy}</a>
    </div>
  );
}
