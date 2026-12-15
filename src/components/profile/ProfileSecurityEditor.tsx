import type { FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { t, type Locale } from '../../hooks/useLocale';

interface ProfileSecurityEditorProps {
  locale: Locale;
  passwordMessage: string;
  isGoogleUser: boolean;
  handleUpdatePassword: (event: FormEvent) => Promise<void>;
  newPassword: string;
  setNewPassword: (value: string) => void;
  confirmPassword: string;
  setConfirmPassword: (value: string) => void;
  handleSendResetEmail: () => Promise<void>;
}

export function ProfileSecurityEditor({
  locale,
  passwordMessage,
  isGoogleUser,
  handleUpdatePassword,
  newPassword,
  setNewPassword,
  confirmPassword,
  setConfirmPassword,
  handleSendResetEmail,
}: ProfileSecurityEditorProps) {
  return (
    <div className="neo-profile-security-fields">          <div className="neo-profile-editor-card">
      <h2 className="flex items-center gap-2 text-base font-bold text-ink-1">
        <LockKeyhole className="text-primary" />
        {t('securityPassword', locale)}
      </h2>

      {passwordMessage && (
        <div className="mt-3 rounded-xl border border-emerald-500/20 bg-primary/10 p-2.5 text-xs text-primary">
          {passwordMessage}
        </div>
      )}

      {isGoogleUser ? (
        <div className="mt-4 rounded-xl border border-line bg-surface-2/60 p-4 text-xs text-ink-2">
          <p className="font-semibold text-ink-1">
            {t('googleAccountBadge', locale)}
          </p>
          <p className="mt-1 text-ink-3">
            {locale === 'vi'
              ? 'Bạn đang đăng nhập qua Google. Mật khẩu được quản lý trực tiếp bởi tài khoản Google của bạn.'
              : locale === 'ru'
                ? 'Вы вошли через Google. Пароль управляется напрямую вашей учетной записью Google.'
                : locale === 'zh'
                  ? '您已通过 Google 登录。密码由您的 Google 账户直接管理。'
                  : 'You are signed in via Google. Password is managed directly by Google.'}
          </p>
        </div>
      ) : (
        <form onSubmit={handleUpdatePassword} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-ink-3">
              {t('newPassword', locale)}
            </label>
            <input
              type="password"
              className="field mt-1.5 w-full text-xs"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-3">
              {t('confirmPassword', locale)}
            </label>
            <input
              type="password"
              className="field mt-1.5 w-full text-xs"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button type="submit" className="btn btn-primary text-xs cursor-pointer">
              {t('changePassword', locale)}
            </button>
            <button
              type="button"
              onClick={handleSendResetEmail}
              className="btn btn-secondary text-xs cursor-pointer"
            >
              {t('sendResetEmail', locale)}
            </button>
          </div>
        </form>
      )}
    </div></div>
  );
}
