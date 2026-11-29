import type { Locale } from '../hooks/useLocale';

// Translate recognized authentication errors at the UI boundary. Avoid showing raw
// vendor strings (and accidentally leaking implementation details) to end users.
const COPY = {
  vi: { invalid: 'Email hoặc mật khẩu không chính xác.', confirm: 'Vui lòng xác nhận email trước khi đăng nhập.', exists: 'Email này đã được sử dụng.', weak: 'Mật khẩu không đáp ứng yêu cầu. Vui lòng chọn mật khẩu khác.', missing: 'Vui lòng nhập email và mật khẩu.', network: 'Không thể kết nối. Kiểm tra mạng và thử lại.', rate: 'Bạn thử quá nhiều lần. Vui lòng đợi một chút.', generic: 'Không thể xác thực tài khoản. Vui lòng thử lại.' },
  en: { invalid: 'Incorrect email or password.', confirm: 'Please verify your email before signing in.', exists: 'This email is already in use.', weak: 'The password does not meet the requirements. Please choose another one.', missing: 'Please enter your email and password.', network: 'Could not connect. Check your connection and try again.', rate: 'Too many attempts. Please try again later.', generic: 'Could not authenticate your account. Please try again.' },
  ru: { invalid: 'Неверный email или пароль.', confirm: 'Подтвердите адрес электронной почты перед входом.', exists: 'Этот email уже используется.', weak: 'Пароль не соответствует требованиям. Выберите другой пароль.', missing: 'Введите email и пароль.', network: 'Не удалось подключиться. Проверьте сеть и повторите попытку.', rate: 'Слишком много попыток. Попробуйте позже.', generic: 'Не удалось выполнить авторизацию. Попробуйте ещё раз.' },
  zh: { invalid: '邮箱或密码不正确。', confirm: '请先验证邮箱后再登录。', exists: '该邮箱已被使用。', weak: '密码不符合要求，请更换密码。', missing: '请输入邮箱和密码。', network: '连接失败，请检查网络后重试。', rate: '尝试次数过多，请稍后再试。', generic: '账户验证失败，请重试。' },
} as const;

export function localizeAuthError(message: string | null | undefined, locale: Locale): string {
  if (!message) return '';
  const s = message.trim().toLowerCase();
  const copy = COPY[locale] || COPY.en;
  if (/invalid login credentials|invalid credentials|incorrect (email|password)|wrong password|email hoặc mật khẩu|неверн(ый|ая).*парол|邮箱或密码/.test(s)) return copy.invalid;
  if (/email not confirmed|email.*not verified|confirm.*email|verify.*email/.test(s)) return copy.confirm;
  if (/already registered|already exists|user already registered|email.*in use|email.*đã được/.test(s)) return copy.exists;
  if (/weak password|password.*(at least|minimum|too short|should contain)|mật khẩu phải có ít nhất/.test(s)) return copy.weak;
  if (/vui lòng nhập|missing.*email|missing.*password|email.*required|password.*required/.test(s)) return copy.missing;
  if (/failed to fetch|network|connection|fetch failed|không thể kết nối|supabase.*cấu hình/.test(s)) return copy.network;
  if (/too many|rate limit|429|over_email_send_rate_limit|sms.*limit/.test(s)) return copy.rate;
  return copy.generic;
}
