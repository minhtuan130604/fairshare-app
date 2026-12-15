import type { KeyboardEvent, RefObject } from 'react';
import { Check, CheckCircle2, RefreshCw, ShieldCheck, Upload, User } from 'lucide-react';
import { t, type Locale } from '../../hooks/useLocale';

interface ProfileIdentityEditorProps {
  locale: Locale;
  displayName: string;
  setDisplayName: (value: string) => void;
  handleKeyDownDisplayName: (event: KeyboardEvent<HTMLInputElement>) => void;
  namePlaceholder: string;
  handleSaveDisplayName: () => Promise<void>;
  isSavingName: boolean;
  isUploadingImage: boolean;
  nameSuccess: boolean;
  getSuccessLabel: () => string;
  username: string;
  setUsername: (value: string) => void;
  setUsernameMessage: (value: string) => void;
  usernameBusy: boolean;
  savedUsername: string | null | undefined;
  handleSaveUsername: () => Promise<void>;
  usernameMessage: string;
  email: string | undefined;
  avatarUrl: string;
  avatarAlt: string;
  avatarInputRef: RefObject<HTMLInputElement | null>;
  handleAvatarChange: (file: File) => Promise<void>;
  createdAt: string | undefined;
  labels: { saveHint: string };
}

export function ProfileIdentityEditor({
  locale,
  displayName,
  setDisplayName,
  handleKeyDownDisplayName,
  namePlaceholder,
  handleSaveDisplayName,
  isSavingName,
  isUploadingImage,
  nameSuccess,
  getSuccessLabel,
  username,
  setUsername,
  setUsernameMessage,
  usernameBusy,
  savedUsername,
  handleSaveUsername,
  usernameMessage,
  email,
  avatarUrl,
  avatarAlt,
  avatarInputRef,
  handleAvatarChange,
  createdAt,
  labels,
}: ProfileIdentityEditorProps) {
  return (
    <div className="neo-profile-edit-fields">
      <div className="neo-profile-editor-card">
        <h3 className="flex items-center gap-2 text-xl font-bold text-ink-1">
          <User className="text-primary" />
          {t('tabAccount', locale)}
        </h3>

        <div className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink-3">
              {t('displayNameLabel', locale)}
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                className="field flex-1 text-xs"
                value={displayName}
                data-testid="profile-display-name"
                onChange={(e) => setDisplayName(e.target.value)}
                onKeyDown={handleKeyDownDisplayName}
                placeholder={namePlaceholder}
              />
              <button
                type="button"
                onClick={() => void handleSaveDisplayName()}
                disabled={isSavingName || isUploadingImage}
                className={`btn text-xs px-3.5 shrink-0 transition-all cursor-pointer ${nameSuccess
                    ? 'bg-primary text-on-primary font-bold'
                    : 'btn-secondary text-primary border-primary/30 hover:bg-primary/10'
                  }`}
              >
                {nameSuccess ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{getSuccessLabel()}</span>
                  </>
                ) : isSavingName ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span>{t('saveDisplayName', locale) || 'Lưu tên'}</span>
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-3">@username</label>
            <div className="mt-1.5 flex gap-2">
              <div className="relative min-w-0 flex-1">
                <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2 font-semibold text-xs">@</span>
                <input
                  className="field w-full text-xs"
                  style={{ paddingLeft: '24px' }}
                  autoComplete="username"
                  value={username}
                  onChange={event => { setUsername(event.target.value.toLowerCase().replace(/^@/, '')); setUsernameMessage(''); }}
                  maxLength={24}
                  placeholder="your_name"
                  aria-label="Username"
                />
              </div>
              <button type="button" className="btn btn-secondary text-xs px-3 shrink-0"
                disabled={usernameBusy || !username.trim() || username === savedUsername}
                onClick={() => void handleSaveUsername()}>
                {usernameBusy ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                {locale === 'vi' ? 'Lưu' : locale === 'ru' ? 'Сохранить' : locale === 'zh' ? '保存' : 'Save'}
              </button>
            </div>
            <p className="text-[11px] text-ink-3 mt-1">{locale === 'vi' ? 'Dùng để bạn bè tìm thấy bạn. 3–24 ký tự: a–z, 0–9, _.' : locale === 'ru' ? 'Для поиска аккаунта. 3–24 символа: a–z, 0–9, _.' : locale === 'zh' ? '方便好友查找，3–24 位：a–z、0–9、_。' : 'Lets people find your account. 3–24 characters: a–z, 0–9, _.'}</p>
            {usernameMessage && <p className="text-xs text-ink-2 mt-1" role="status">{usernameMessage}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-3">Email</label>
            <input
              disabled
              className="field mt-1.5 w-full text-xs opacity-60"
              value={email || ''}
            />
          </div>

          <div className="flex items-center gap-4 pt-2">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={avatarAlt}
                className="h-16 w-16 shrink-0 rounded-full border-2 border-primary/30 object-cover object-center"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-xl font-bold text-primary border border-primary/30">
                {(displayName || email || 'U')[0].toUpperCase()}
              </div>
            )}

            <div className="space-y-1">
              <input
                ref={avatarInputRef}
                disabled={isUploadingImage || isSavingName}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (file) void handleAvatarChange(file);
                }}
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={isUploadingImage || isSavingName}
                className="btn btn-secondary cursor-pointer text-xs"
              >
                <Upload className="h-3.5 w-3.5" />
                {t('changeAvatar', locale)}
              </button>
              <p className="text-[11px] text-ink-3">JPG, PNG, WebP</p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 text-xs text-ink-3">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span>
              {t('joinedDate', locale)}:{' '}
              {createdAt ? new Date(createdAt).toLocaleDateString() : 'N/A'}
            </span>
          </div>
        </div>
      </div>
      <p className="neo-profile-dialog-note">{labels.saveHint}</p>
    </div>
  );
}
