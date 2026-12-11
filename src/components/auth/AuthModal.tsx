import { localizeAuthError } from '../../lib/localizeAuthError';
import { useEffect, useState, type FormEvent } from 'react';
import { Mail, Lock, User, AlertCircle, Loader2, Phone, ArrowLeft, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { useAuthStore } from '../../store/useAuthStore';
import { useLocale } from '../../hooks/useLocale';
import { supabase } from '../../lib/supabase';
import { SignupConsent, AuthPolicyLinks } from './SignupConsent';
import { FairShareBrandMark } from '../ui/FairShareBrandMark';
import './AuthFigma.css';

const PHONE_LOGIN_ENABLED = false; // Phone OTP is not available in FairShare yet.

const AUTH_TEXT = {
  vi: {
    loginPassword: 'Mật khẩu',
    switchTitle: 'Đổi tài khoản', switchSub: 'Đăng nhập tài khoản khác. Đóng cửa sổ sẽ giữ nguyên tài khoản hiện tại.', loginTitle: 'Chào mừng bạn quay lại', loginSub: 'Đăng nhập để đồng bộ hóa đơn và nhóm của bạn.', registerTitle: 'Tạo tài khoản FairShare', registerSub: 'Miễn phí để bắt đầu chia chi phí cùng nhau.', forgot: 'Quên mật khẩu?', forgotTitle: 'Khôi phục mật khẩu', forgotSub: 'Nhập email để nhận liên kết đặt lại mật khẩu.', reset: 'Gửi liên kết khôi phục', checkTitle: 'Kiểm tra email của bạn', checkSub: 'Nếu email được liên kết với một tài khoản, liên kết đặt lại mật khẩu sẽ được gửi đến hộp thư.', tryAnother: 'Thử email khác', back: 'Quay lại đăng nhập', trust: 'Đăng nhập an toàn · Không nhập mật khẩu ngân hàng', showPassword: 'Hiện mật khẩu', hidePassword: 'Ẩn mật khẩu',
    modalTitle: 'Tài khoản FairShare',
    login: 'Đăng nhập',
    signup: 'Đăng ký',
    displayName: 'Tên hiển thị của bạn',
    usernameLabel: '@username (tên tài khoản)', usernameHelp: '3–24 ký tự: a–z, 0–9, _. Username được xác nhận sau khi bạn đăng nhập lần đầu.', usernameInvalid: 'Username phải có 3–24 ký tự, bắt đầu bằng chữ cái và chỉ gồm a–z, 0–9, _.',
    email: 'Địa chỉ Email',
    password: 'Mật khẩu (tối thiểu 6 ký tự)',
    signInBtn: 'Đăng nhập ngay',
    signUpBtn: 'Tạo tài khoản mới',
    or: 'Hoặc tiếp tục với',
    google: 'Tiếp tục với Google',
    phone: 'Tiếp tục với số điện thoại', phoneTitle: 'Đăng nhập bằng số điện thoại', phonePlaceholder: 'Số điện thoại', sendCode: 'Gửi mã OTP', verifyCode: 'Xác thực mã OTP', otpPlaceholder: 'Nhập mã 6 chữ số', resend: 'Gửi lại mã', resendIn: 'Gửi lại mã sau {seconds}s', changePhone: 'Đổi số điện thoại khác', phoneInvalid: 'Vui lòng nhập số điện thoại hợp lệ.', otpInvalid: 'Mã OTP sai hoặc đã hết hạn. Vui lòng thử lại.', smsLimit: 'Đã vượt quá giới hạn gửi SMS. Vui lòng chờ trước khi thử lại.', phoneError: 'Không thể gửi mã xác thực. Vui lòng thử lại.', supabaseMissing: 'Đăng nhập bằng số điện thoại hiện chưa được cấu hình.',
  },
  en: {
    loginPassword: 'Password',
    switchTitle: 'Switch account', switchSub: 'Sign in to another account. Closing this window keeps your current session.', loginTitle: 'Welcome back', loginSub: 'Sign in to sync your shared bills and groups.', registerTitle: 'Create your FairShare account', registerSub: 'Free to get started. Split expenses together.', forgot: 'Forgot password?', forgotTitle: 'Reset your password', forgotSub: 'Enter your email to receive a password reset link.', reset: 'Send reset link', checkTitle: 'Check your email', checkSub: 'If an account matches this email, a password reset link will be sent to your inbox.', tryAnother: 'Try another email', back: 'Back to sign in', trust: 'Secure sign-in · Never enter bank passwords', showPassword: 'Show password', hidePassword: 'Hide password',
    modalTitle: 'FairShare Account',
    login: 'Log In',
    signup: 'Sign Up',
    displayName: 'Your Display Name',
    usernameLabel: '@username', usernameHelp: '3–24 characters: a–z, 0–9, _. Your username is claimed when you first sign in.', usernameInvalid: 'Username must be 3–24 characters, start with a letter, and contain only a–z, 0–9, _.',
    email: 'Email address',
    password: 'Password (min 6 chars)',
    signInBtn: 'Sign In',
    signUpBtn: 'Create Account',
    or: 'Or continue with',
    google: 'Continue with Google',
    phone: 'Continue with Phone', phoneTitle: 'Sign in with phone', phonePlaceholder: 'Phone number', sendCode: 'Send OTP code', verifyCode: 'Verify OTP code', otpPlaceholder: 'Enter 6-digit code', resend: 'Resend code', resendIn: 'Resend code in {seconds}s', changePhone: 'Use a different phone number', phoneInvalid: 'Please enter a valid phone number.', otpInvalid: 'The OTP is incorrect or expired. Please try again.', smsLimit: 'SMS sending limit reached. Please wait before trying again.', phoneError: 'Could not send the verification code. Please try again.', supabaseMissing: 'Phone sign-in is not configured yet.',
  },
  ru: {
    loginPassword: 'Пароль',
    switchTitle: 'Сменить аккаунт', switchSub: 'Войдите в другой аккаунт. Закрытие окна сохранит текущую сессию.', loginTitle: 'С возвращением!', loginSub: 'Войдите, чтобы синхронизировать счета и группы.', registerTitle: 'Создать аккаунт FairShare', registerSub: 'Начните бесплатно и делите расходы вместе.', forgot: 'Забыли пароль?', forgotTitle: 'Восстановление пароля', forgotSub: 'Введите email, чтобы получить ссылку для восстановления.', reset: 'Отправить ссылку', checkTitle: 'Проверьте почту', checkSub: 'Если аккаунт с таким адресом существует, письмо со ссылкой будет отправлено.', tryAnother: 'Другой email', back: 'Вернуться ко входу', trust: 'Безопасный вход · Не вводите банковские пароли', showPassword: 'Показать пароль', hidePassword: 'Скрыть пароль',
    modalTitle: 'Аккаунт FairShare',
    login: 'Вход',
    signup: 'Регистрация',
    displayName: 'Ваше имя',
    usernameLabel: '@username', usernameHelp: '3–24 символа: a–z, 0–9, _. Username подтверждается после первого входа.', usernameInvalid: 'Username должен содержать 3–24 символа, начинаться с буквы и включать только a–z, 0–9, _.',
    email: 'Электронная почта',
    password: 'Пароль (мин. 6 символов)',
    signInBtn: 'Войти',
    signUpBtn: 'Создать аккаунт',
    or: 'Или продолжить через',
    google: 'Войти через Google',
    phone: 'Продолжить по номеру телефона', phoneTitle: 'Вход по номеру телефона', phonePlaceholder: 'Номер телефона', sendCode: 'Отправить код OTP', verifyCode: 'Подтвердить код OTP', otpPlaceholder: 'Введите 6-значный код', resend: 'Отправить код повторно', resendIn: 'Повторная отправка через {seconds} с', changePhone: 'Изменить номер телефона', phoneInvalid: 'Введите корректный номер телефона.', otpInvalid: 'Неверный или просроченный код. Попробуйте ещё раз.', smsLimit: 'Достигнут лимит отправки SMS. Повторите попытку позже.', phoneError: 'Не удалось отправить код подтверждения. Попробуйте ещё раз.', supabaseMissing: 'Вход по номеру телефона ещё не настроен.',
  },
  zh: {
    loginPassword: '密码',
    switchTitle: '切换账户', switchSub: '登录其他账户。关闭窗口将保留当前登录状态。', loginTitle: '欢迎回来', loginSub: '登录以同步账单和群组。', registerTitle: '创建 FairShare 账户', registerSub: '免费开始，一起分摊开支。', forgot: '忘记密码？', forgotTitle: '重置密码', forgotSub: '请输入电子邮箱以接收重置链接。', reset: '发送重置链接', checkTitle: '请检查邮箱', checkSub: '如果该邮箱关联账户，我们会发送重置密码链接。', tryAnother: '使用其他邮箱', back: '返回登录', trust: '安全登录 · 请勿输入银行密码', showPassword: '显示密码', hidePassword: '隐藏密码',
    modalTitle: 'FairShare 账户',
    login: '登录',
    signup: '注册',
    displayName: '您的显示名称',
    usernameLabel: '@username', usernameHelp: '3–24 个字符：a–z、0–9、_。首次登录后确认用户名。', usernameInvalid: '用户名应为 3–24 个字符，以字母开头，仅包含 a–z、0–9、_。',
    email: '电子邮箱',
    password: '密码（至少6位）',
    signInBtn: '立即登录',
    signUpBtn: '创建新账户',
    or: '或通过以下方式继续',
    google: '使用 Google 继续',
    phone: '使用手机号继续', phoneTitle: '使用手机号登录', phonePlaceholder: '手机号码', sendCode: '发送 OTP 验证码', verifyCode: '验证 OTP 验证码', otpPlaceholder: '输入 6 位验证码', resend: '重新发送验证码', resendIn: '{seconds} 秒后重新发送', changePhone: '更换手机号码', phoneInvalid: '请输入有效的手机号码。', otpInvalid: '验证码错误或已过期，请重试。', smsLimit: '短信发送次数已超限，请稍后再试。', phoneError: '无法发送验证码，请重试。', supabaseMissing: '手机号登录尚未配置。',
  },
} as const;

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSignIn?: () => void;
  initialMode?: 'login' | 'signup';
  switchAccountMode?: boolean;
}

export function AuthModal({ isOpen, onClose, onSignIn, initialMode = 'login', switchAccountMode = false }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [authView, setAuthView] = useState<'auth' | 'forgot' | 'check-email'>('auth');
  const [revealPassword, setRevealPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [signupUsername, setSignupUsername] = useState('');
  const [signupError, setSignupError] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [phoneStep, setPhoneStep] = useState<'closed' | 'phone' | 'otp'>('closed');
  const [phone, setPhone] = useState('');
  const [formattedPhone, setFormattedPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);

  const { signInWithEmail, signUpWithEmail, signInWithGoogle, requestPasswordReset, isLoading, error, clearError } = useAuthStore();
  const { locale } = useLocale();
  const copy = AUTH_TEXT[locale as keyof typeof AUTH_TEXT] || AUTH_TEXT.vi;

  useEffect(() => {
    if (!isOpen) { setAcceptedTerms(false); return; }
    setMode(switchAccountMode ? 'login' : initialMode);
    setAuthView('auth');
    setPhoneStep('closed');
    clearError();
  }, [isOpen, initialMode, switchAccountMode, clearError]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const formatPhone = (value: string) => {
    const trimmed = value.trim();
    const digits = trimmed.replace(/\D/g, '');
    if (trimmed.startsWith('+')) return `+${digits}`;
    if (digits.startsWith('0')) return `+84${digits.slice(1)}`;
    return `+${digits}`;
  };

  const friendlyPhoneError = (message: string, step: 'phone' | 'otp') => {
    const normalized = message.toLowerCase();
    if (/rate.?limit|too many|sms.*limit|over.*sms/.test(normalized)) return copy.smsLimit;
    if (/invalid.*phone|phone.*invalid/.test(normalized)) return copy.phoneInvalid;
    if (/token|otp|code|expired/.test(normalized)) return copy.otpInvalid;
    return step === 'phone' ? copy.phoneError : copy.otpInvalid;
  };

  const sendPhoneCode = async (number = formattedPhone) => {
    if (!supabase) {
      setPhoneError(copy.supabaseMissing);
      return;
    }
    setPhoneBusy(true);
    setPhoneError('');
    try {
      const { error: sendError } = await supabase.auth.signInWithOtp({ phone: number });
      if (sendError) throw sendError;
      setFormattedPhone(number);
      setPhoneStep('otp');
      setOtp('');
      setResendSeconds(60);
    } catch (err) {
      setPhoneError(friendlyPhoneError(err instanceof Error ? err.message : '', 'phone'));
    } finally {
      setPhoneBusy(false);
    }
  };

  const handlePhoneSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const number = formatPhone(phone);
    if (!/^\+[1-9]\d{7,14}$/.test(number)) {
      setPhoneError(copy.phoneInvalid);
      return;
    }
    await sendPhoneCode(number);
  };

  const handleOtpSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) {
      setPhoneError(copy.supabaseMissing);
      return;
    }
    setPhoneBusy(true);
    setPhoneError('');
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({ phone: formattedPhone, token: otp.trim(), type: 'sms' });
      if (verifyError) throw verifyError;
      onSignIn?.();
      onClose();
      setPhoneStep('closed');
    } catch (err) {
      setPhoneError(friendlyPhoneError(err instanceof Error ? err.message : '', 'otp'));
    } finally {
      setPhoneBusy(false);
    }
  };

  const startPhoneAuth = () => {
    if (switchAccountMode && mode !== 'login') return;
    if (mode === 'signup' && !acceptedTerms) return;
    setPhoneStep('phone');
    setPhoneError('');
    clearError();
  };

  const changePhone = () => {
    setPhoneStep('phone');
    setOtp('');
    setPhoneError('');
    setResendSeconds(0);
  };

  const switchMode = (newMode: 'login' | 'signup') => {
    if (switchAccountMode && newMode !== 'login') return;
    setMode(newMode);
    setAuthView('auth');
    clearError();
    setSignupError('');
    setAcceptedTerms(false);
    setPassword('');
    setRevealPassword(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSignupError('');
    if (mode === 'signup' && !acceptedTerms) return;
    const cleanUsername = signupUsername.trim().replace(/^@/, '').toLowerCase();
    if (mode === 'signup' && cleanUsername && !/^[a-z][a-z0-9_]{2,23}$/.test(cleanUsername)) {
      setSignupError(copy.usernameInvalid);
      return;
    }
    const ok = mode === 'login' ? await signInWithEmail(email, password) : await signUpWithEmail(email, password, displayName, cleanUsername);
    if (ok) {
      if (mode === 'login') {
        setPassword('');
        onSignIn?.();
        onClose();
      } else {
        setMode('login');
        setAcceptedTerms(false);
        setSignupError('');
        setAuthView('auth');
        setSignupError(copy.checkSub);
      }
    }
  };

  const handleResetEmail = async (e: FormEvent) => {
    e.preventDefault();
    clearError();
    if (await requestPasswordReset(email)) setAuthView('check-email');
  };

  const returnToLogin = () => {
    setAuthView('auth');
    setMode('login');
    clearError();
  };

  const handleGoogle = async () => {
    if (switchAccountMode && mode !== 'login') return;
    if (mode === 'signup' && !acceptedTerms) return;
    const ok = await signInWithGoogle();
    if (ok) onClose();
  };

  const phoneContent = phoneStep !== 'closed' ? (
    <div className="space-y-4">
      <button type="button" onClick={() => { setPhoneStep('closed'); setPhoneError(''); }} className="flex items-center gap-2 text-xs text-ink-2 hover:text-ink"><ArrowLeft className="w-4 h-4" /> {copy.login}</button>
      <h3 className="text-lg font-semibold text-ink">{copy.phoneTitle}</h3>
      {phoneError && <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs font-medium"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /><span>{phoneError}</span></div>}
      {phoneStep === 'phone' ? (
        <form onSubmit={handlePhoneSubmit} className="space-y-3"><div className="relative"><Phone className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" /><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={copy.phonePlaceholder} className="field pl-10 w-full" autoComplete="tel" required /></div><button type="submit" disabled={phoneBusy} className="btn btn-primary w-full py-2.5 justify-center">{phoneBusy && <Loader2 className="w-4 h-4 animate-spin" />}{copy.sendCode}</button></form>
      ) : (
        <form onSubmit={handleOtpSubmit} className="space-y-3"><p className="text-sm text-ink-2">{formattedPhone}</p><input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} placeholder={copy.otpPlaceholder} className="field w-full text-center tracking-[0.4em] text-lg" autoComplete="one-time-code" required /><button type="submit" disabled={phoneBusy || otp.length !== 6} className="btn btn-primary w-full py-2.5 justify-center">{phoneBusy && <Loader2 className="w-4 h-4 animate-spin" />}{copy.verifyCode}</button><div className="flex items-center justify-between gap-3 text-xs"><button type="button" disabled={resendSeconds > 0 || phoneBusy} onClick={() => void sendPhoneCode()} className="text-accent disabled:text-ink-3">{resendSeconds > 0 ? copy.resendIn.replace('{seconds}', String(resendSeconds)) : copy.resend}</button><button type="button" onClick={changePhone} className="text-ink-2 hover:text-ink">{copy.changePhone}</button></div></form>
      )}
    </div>
  ) : null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={authView === 'auth' ? copy.modalTitle : copy.forgotTitle} variant="auth">
      <button type="button" className="fs-auth-close" aria-label={copy.back} onClick={onClose}>×</button>
      <div className="fs-auth-brand"><FairShareBrandMark decorative size={54}/></div>
      <div className="fs-auth-copy">
        <h2>{authView === 'forgot' ? copy.forgotTitle : authView === 'check-email' ? copy.checkTitle : switchAccountMode ? copy.switchTitle : mode === 'signup' ? copy.registerTitle : copy.loginTitle}</h2>
        <p>{authView === 'forgot' ? copy.forgotSub : authView === 'check-email' ? copy.checkSub : switchAccountMode ? copy.switchSub : mode === 'signup' ? copy.registerSub : copy.loginSub}</p>
      </div>
      {authView === 'check-email' ? (
        <div className="fs-auth-recovery-state">
          <div className="fs-auth-check-icon"><Mail size={28}/></div>
          <button type="button" className="btn btn-primary w-full justify-center" onClick={returnToLogin}>{copy.back}</button>
          <button type="button" className="btn btn-secondary w-full justify-center" onClick={() => {setAuthView('forgot');clearError();}}>{copy.tryAnother}</button>
        </div>
      ) : authView === 'forgot' ? (
        <form className="fs-auth-forgot-form" onSubmit={handleResetEmail}>
          {error && <p className="fs-auth-error" role="alert"><AlertCircle size={16}/> {localizeAuthError(error, locale)}</p>}
          <div className="relative"><Mail className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"/><input type="email" autoComplete="email" value={email} onChange={(e)=>setEmail(e.target.value)} placeholder={copy.email} className="field pl-10 w-full" required /></div>
          <button type="submit" disabled={isLoading} className="btn btn-primary w-full justify-center">{isLoading && <Loader2 className="w-4 h-4 animate-spin"/>}{copy.reset}<ArrowRight size={17}/></button>
          <button type="button" className="btn btn-secondary w-full justify-center" onClick={returnToLogin}><ArrowLeft size={16}/>{copy.back}</button>
        </form>
      ) : phoneStep !== 'closed' ? phoneContent : <div className="fs-auth-form-flow">

        {!switchAccountMode && <div className="fs-auth-tabs grid grid-cols-2 gap-1 p-1 bg-surface-2 rounded-xl">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`py-2 rounded-lg text-sm font-semibold transition-all ${
              mode === 'login' ? 'bg-surface text-accent shadow-sm' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {copy.login}
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`py-2 rounded-lg text-sm font-semibold transition-all ${
              mode === 'signup' ? 'bg-surface text-accent shadow-sm' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {copy.signup}
          </button>
        </div>}

        {(error || signupError) && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{signupError || localizeAuthError(error, locale)}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="fs-auth-main-form space-y-3">
          {mode === 'signup' && (
            <div className="relative">
              <User className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={copy.displayName}
                className="field pl-10 w-full"
                required
              />
            </div>
          )}

          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-ink-2">{copy.usernameLabel}</label>
              <div className="relative">
                <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2 font-semibold">@</span>
              <input
                type="text"
                autoComplete="username"
                value={signupUsername}
                onChange={(e) => { setSignupUsername(e.target.value.toLowerCase().replace(/^@/, '')); setSignupError(''); }}
                placeholder="your_name"
                className="field w-full"
                style={{ paddingLeft: '24px' }}
                minLength={3}
                maxLength={24}
                pattern="[a-z][a-z0-9_]{2,23}"
                required
              />
              </div>
              <p className="text-xs text-ink-3">{copy.usernameHelp}</p>
            </div>
          )}

          <div className="relative">
            <Mail className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={copy.email}
              className="field pl-10 w-full"
              required
            />
          </div>

          <div className="relative">
            <Lock className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={revealPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? copy.password : copy.loginPassword}
              className="field pl-10 pr-12 w-full"
              minLength={mode === 'signup' ? 6 : undefined}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
            />
            <button type="button" className="fs-auth-eye" onClick={() => setRevealPassword(p=>!p)} aria-label={revealPassword ? copy.hidePassword : copy.showPassword}>
              {revealPassword ? <EyeOff size={19}/> : <Eye size={19}/>}
            </button>
          </div>
          {mode === 'login' && <button type="button" className="fs-auth-forgot-link" onClick={() => {setAuthView('forgot');clearError();}}>{copy.forgot}</button>}

          {mode === 'signup' && <SignupConsent locale={locale} id="fs-auth-signup-consent" checked={acceptedTerms} onChange={setAcceptedTerms} />}
          <button type="submit" disabled={isLoading || (mode === 'signup' && !acceptedTerms)} className="btn btn-primary w-full py-2.5 justify-center">
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'login' ? copy.signInBtn : copy.signUpBtn}
          </button>
        </form>

        <div className="relative flex py-1 items-center">
          <div className="flex-grow border-t border-line" />
          <span className="flex-shrink mx-3 text-xs text-ink-3">{copy.or}</span>
          <div className="flex-grow border-t border-line" />
        </div>

        <button type="button" onClick={handleGoogle} disabled={isLoading || phoneBusy || (mode === 'signup' && !acceptedTerms)} className="btn btn-secondary w-full py-2.5 justify-center">{copy.google}</button>
        {PHONE_LOGIN_ENABLED && <button type="button" onClick={startPhoneAuth} disabled={isLoading || phoneBusy || (mode === 'signup' && !acceptedTerms)} className="btn btn-secondary w-full py-2.5 justify-center gap-2"><Phone className="w-5 h-5" />{copy.phone}</button>}
        <p className="fs-auth-trust">{copy.trust}</p>
      </div>}
      <AuthPolicyLinks locale={locale} />
    </Modal>
  );
}
