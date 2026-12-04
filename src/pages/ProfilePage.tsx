import { readDefaultCurrency } from '../utils/currencyPreference';
import { useEffect, useLayoutEffect, useState, useRef, type FormEvent, type KeyboardEvent } from 'react';
import { 
  Check, 
  CreditCard, 
  LockKeyhole, 
  ShieldCheck, 
  User, 
  Pencil, Languages, Moon, Bell, ChevronRight, Wallet, X, ArrowLeft, LifeBuoy,
  Trash2,
  LogOut, UserRoundCheck, 
  Upload, 
  RefreshCw, 
  Plus, 
  ChevronDown, 
  CheckCircle2,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useBillStore } from '../store/useBillStore';
import { useProfileStore } from '../store/useProfileStore';
import { useLocale, t } from '../hooks/useLocale';
import { supabase } from '../lib/supabase';
import { invalidateSocialCache } from '../lib/socialCache';
import { uploadProfileImage } from '../lib/storage';
import { captureIdentitySession } from '../lib/accountIdentity';
import { isPrivatePaymentQrReference } from '../lib/paymentQrReference';
import { PrivatePaymentQrImage } from '../components/summary/PrivatePaymentQrImage';
import { POPULAR_BANKS } from '../components/profile/ProfileModal';
import { RUSSIA_BANKS } from '../constants/banks';
import { SettingsPreferences } from '../components/profile/SettingsPreferences';
import './ProfilePage.css';


type ProfileDialog = 'profile' | 'preferences' | 'payments' | 'security';
const profileCopy = {
  vi: {
    title: 'Hồ sơ', subtitle: 'Tài khoản của bạn. Cuộc sống chung dễ dàng hơn.', kicker: 'FAIRSHARE / MAKE IT YOURS',
    editProfile: 'Chỉnh sửa hồ sơ', accountHint: 'Tài khoản · Tên hiển thị của bạn', preferences: 'TÙY CHỈNH',
    language: 'Ngôn ngữ', languageHint: 'VI / EN / RU / ZH', appearance: 'Giao diện', appearanceHint: 'Sáng / Tối',
    notifications: 'Thông báo', notificationHint: 'Lời mời, hóa đơn và hỗ trợ', payments: 'THÔNG TIN THANH TOÁN',
    paymentTitle: 'Ngân hàng & mã QR', noPayment: 'Chưa thiết lập · Có thể thêm sau', methods: 'phương thức đã thiết lập',
    managePayment: 'Quản lý thanh toán', payOutside: 'Các giao dịch được thực hiện bên ngoài FairShare.',
    support: 'Trợ giúp & hỗ trợ', trustTitle: 'Tiền của bạn luôn ở trong ngân hàng.', trustHint: 'FairShare chỉ lưu thông tin chia tiền.',
    security: 'Bảo mật & mật khẩu', securityHint: 'Đổi mật khẩu hoặc gửi email khôi phục',
    editorHint: 'Tên và ảnh của bạn hiển thị với người cùng chia hóa đơn.', paymentHint: 'Chỉnh sửa VietQR và SBP.',
    preferencesHint: 'Chọn ngôn ngữ, giao diện và đơn vị tiền tệ.', close: 'Đóng', back: 'Quay về chia hóa đơn',
    nameRequired: 'Tên hiển thị không được để trống.', namePlaceholder: 'Tên hiển thị', avatarAlt: 'Ảnh hồ sơ',
    notificationInfo: 'FairShare hiện hiển thị thông báo trong ứng dụng qua biểu tượng chuông. Tùy chọn tắt theo từng loại chưa được hỗ trợ.',
    saveHint: 'Các thay đổi được lưu theo phương thức lưu hồ sơ hiện tại của bạn.',
  },
  en: {
    title: 'Profile', subtitle: 'Your account. Your shared life.', kicker: 'FAIRSHARE / MAKE IT YOURS',
    editProfile: 'Edit profile', accountHint: 'Account · Your display name', preferences: 'PREFERENCES',
    language: 'Language', languageHint: 'VI / EN / RU / ZH', appearance: 'Appearance', appearanceHint: 'Light / Dark',
    notifications: 'Notifications', notificationHint: 'Invites, bills and support', payments: 'PAYMENT PREFERENCES',
    paymentTitle: 'Bank accounts & QR', noPayment: 'No method added · Set up when needed', methods: 'methods set up',
    managePayment: 'Manage payment methods', payOutside: 'Payments happen outside FairShare.',
    support: 'Help & support', trustTitle: 'Your money stays in your bank.', trustHint: 'FairShare keeps the shared record.',
    security: 'Security & password', securityHint: 'Change your password or request a reset email',
    editorHint: 'Your name and photo appear to people you split with.', paymentHint: 'Edit VietQR and SBP information.',
    preferencesHint: 'Choose your language, appearance and default currency.', close: 'Close', back: 'Back to split',
    nameRequired: 'Display name is required.', namePlaceholder: 'Your display name', avatarAlt: 'Profile photo',
    notificationInfo: 'FairShare shows in-app alerts through the bell. Per-type notification switches are not supported yet.',
    saveHint: 'Changes use your current profile save mode.',
  },
  ru: {
    title: 'Профиль', subtitle: 'Ваш аккаунт. Всё об общих расходах.', kicker: 'FAIRSHARE / MAKE IT YOURS',
    editProfile: 'Редактировать профиль', accountHint: 'Аккаунт · Ваше имя', preferences: 'НАСТРОЙКИ',
    language: 'Язык', languageHint: 'VI / EN / RU / ZH', appearance: 'Оформление', appearanceHint: 'Светлая / Тёмная',
    notifications: 'Уведомления', notificationHint: 'Приглашения, счета и поддержка', payments: 'ПЛАТЁЖНЫЕ РЕКВИЗИТЫ',
    paymentTitle: 'Банковские счета и QR', noPayment: 'Нет реквизитов · Можно добавить позже', methods: 'способов настроено',
    managePayment: 'Управлять реквизитами', payOutside: 'Переводы выполняются вне FairShare.',
    support: 'Помощь и поддержка', trustTitle: 'Ваши деньги остаются в банке.', trustHint: 'FairShare хранит только данные о разделении расходов.',
    security: 'Безопасность и пароль', securityHint: 'Изменить пароль или запросить письмо для восстановления',
    editorHint: 'Ваше имя и фото видны участникам общих счетов.', paymentHint: 'Редактировать VietQR и СБП.',
    preferencesHint: 'Выберите язык, тему и валюту по умолчанию.', close: 'Закрыть', back: 'Назад к счёту',
    nameRequired: 'Укажите отображаемое имя.', namePlaceholder: 'Отображаемое имя', avatarAlt: 'Фото профиля',
    notificationInfo: 'Уведомления FairShare доступны через значок колокольчика. Отключение отдельных типов пока не поддерживается.',
    saveHint: 'Изменения сохраняются в соответствии с текущим режимом сохранения профиля.',
  },
  zh: {
    title: '个人资料', subtitle: '你的账户，你的共享生活。', kicker: 'FAIRSHARE / MAKE IT YOURS',
    editProfile: '编辑资料', accountHint: '账户 · 你的显示名称', preferences: '偏好设置',
    language: '语言', languageHint: 'VI / EN / RU / ZH', appearance: '外观', appearanceHint: '浅色 / 深色',
    notifications: '通知', notificationHint: '邀请、账单与支持', payments: '收款设置',
    paymentTitle: '银行账户与二维码', noPayment: '未设置 · 可稍后添加', methods: '个已设置方式',
    managePayment: '管理收款方式', payOutside: '转账在 FairShare 之外完成。',
    support: '帮助与支持', trustTitle: '资金始终留在你的银行。', trustHint: 'FairShare 只保存共同记账信息。',
    security: '安全与密码', securityHint: '更改密码或发送重置邮件',
    editorHint: '你的姓名与头像将显示给共同分账的人。', paymentHint: '编辑 VietQR 和 SBP。',
    preferencesHint: '选择语言、外观和默认货币。', close: '关闭', back: '返回分账',
    nameRequired: '显示名称不能为空。', namePlaceholder: '显示名称', avatarAlt: '个人头像',
    notificationInfo: 'FairShare 通过铃铛显示应用内通知，目前暂不支持单独关闭通知类型。',
    saveHint: '更改将使用当前资料保存模式。',
  },
} as const;


const usernameCopy = {
  vi: {
    invalid: 'Tên người dùng phải có 3–24 ký tự, bắt đầu bằng chữ a–z và chỉ gồm a–z, 0–9, _.',
    signIn: 'Vui lòng đăng nhập để đổi tên người dùng.',
    taken: 'Tên người dùng này đã được sử dụng.',
    missing: 'Không tìm thấy hồ sơ tài khoản. Vui lòng tải lại trang hoặc liên hệ hỗ trợ.',
    failed: 'Không thể lưu tên người dùng. Vui lòng thử lại.',
    saved: 'Đã lưu tên người dùng thành công.',
    passwordFailed: 'Không thể cập nhật mật khẩu. Vui lòng thử lại.',
    resetFailed: 'Không thể gửi email khôi phục. Vui lòng thử lại.',
  },
  en: {
    invalid: 'Username must be 3–24 characters, start with a–z, and contain only a–z, 0–9, _.',
    signIn: 'Please sign in to change your username.',
    taken: 'This username is already taken.',
    missing: 'Your profile could not be found. Reload the page or contact support.',
    failed: 'Could not save your username. Please try again.',
    saved: 'Username saved successfully.',
    passwordFailed: 'Could not update your password. Please try again.',
    resetFailed: 'Could not send the recovery email. Please try again.',
  },
  ru: {
    invalid: 'Имя пользователя: 3–24 символа, начинается с a–z; допустимы только a–z, 0–9, _.',
    signIn: 'Войдите в аккаунт, чтобы изменить имя пользователя.',
    taken: 'Это имя пользователя уже занято.',
    missing: 'Профиль не найден. Обновите страницу или обратитесь в поддержку.',
    failed: 'Не удалось сохранить имя пользователя. Попробуйте ещё раз.',
    saved: 'Имя пользователя сохранено.',
    passwordFailed: 'Не удалось обновить пароль. Попробуйте ещё раз.',
    resetFailed: 'Не удалось отправить письмо для восстановления. Попробуйте ещё раз.',
  },
  zh: {
    invalid: '用户名应为 3–24 个字符，以 a–z 开头，仅使用 a–z、0–9、_。',
    signIn: '请先登录，再修改用户名。',
    taken: '该用户名已被使用。',
    missing: '找不到账户资料。请刷新页面或联系支持团队。',
    failed: '无法保存用户名，请重试。',
    saved: '用户名已成功保存。',
    passwordFailed: '无法更新密码，请重试。',
    resetFailed: '无法发送恢复邮件，请重试。',
  },
} as const;

type PaymentMethodType = 'vietqr' | 'sbp';
type BankOption = { value: string; label: string };

function BankPickerField({
  label,
  value,
  options,
  onChange,
  searchPlaceholder,
  emptyText,
}: {
  label: string;
  value: string;
  options: BankOption[];
  onChange: (value: string) => void;
  searchPlaceholder: string;
  emptyText: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find(option => option.value === value);
  const filtered = query.trim()
    ? options.filter(option => option.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  return (
    <div className="neo-picker" ref={rootRef}>
      <button
        type="button"
        className={`neo-picker-trigger field ${open ? 'is-open' : ''}`}
        onClick={() => setOpen(prev => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="neo-picker-trigger-text">{selected?.label || label}</span>
        <ChevronDown size={16} className="neo-picker-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div className="neo-picker-panel">
          <input
            type="text"
            className="field neo-picker-search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={searchPlaceholder}
          />
          <div className="neo-picker-list" role="listbox" aria-label={label}>
            {filtered.length ? filtered.map(option => {
              const active = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`neo-picker-option ${active ? 'is-active' : ''}`}
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <span>{option.label}</span>
                  {active && <Check size={16} aria-hidden="true" />}
                </button>
              );
            }) : <div className="neo-picker-empty">{emptyText}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

export function ProfilePage({ onBack, onOpenSupport, onSwitchAccount }: { onBack: () => void; onOpenSupport: () => void; onSwitchAccount: () => void }) {
  const { user, signOut } = useAuthStore();
  const { profile, saveProfile, isLoading } = useProfileStore();
  const { locale } = useLocale();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [usernameMessage, setUsernameMessage] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [russiaBank, setRussiaBank] = useState('');
  const [russiaAccountHolder, setRussiaAccountHolder] = useState('');
  const [russiaQrUrl, setRussiaQrUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [message, setMessage] = useState('');
  const [activeDialog, setActiveDialog] = useState<ProfileDialog | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const hydratedAccountIdRef = useRef<string | null>(null);
  const activeDialogRef = useRef<ProfileDialog | null>(null);
  const profileSaveSessionRef = useRef(0);
  const imageUploadOperationRef = useRef(0);
  const imageUploadBusyRef = useRef(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const cancelImageUpload = () => {
    imageUploadOperationRef.current += 1;
    imageUploadBusyRef.current = false;
    setIsUploadingImage(false);
  };
  useLayoutEffect(() => () => { imageUploadOperationRef.current += 1; }, []);
  const isSavingNameRef = useRef(false);
  const nameSaveOperationRef = useRef(0);
  const nameSavingOperationRef = useRef<number | null>(null);
  const isSavingPaymentRef = useRef(false);
  const paymentSaveOperationRef = useRef(0);
  const paymentSavingOperationRef = useRef<number | null>(null);

  // Trạng thái lưu tên riêng biệt
  const [isSavingName, setIsSavingName] = useState(false);
  const [nameSuccess, setNameSuccess] = useState(false);

  // Trạng thái lưu thanh toán
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  const [activeMethods, setActiveMethods] = useState<PaymentMethodType[]>([]);
  const [pendingRemoveMethod, setPendingRemoveMethod] = useState<PaymentMethodType | null>(null);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const qrInputRef = useRef<HTMLInputElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);

  const hydrateDraftFromProfile = (sourceProfile = profile, sourceUser = user) => {
    const ownedProfile = sourceProfile?.id === sourceUser?.id ? sourceProfile : null;
    setDisplayName(ownedProfile?.display_name || sourceUser?.user_metadata?.display_name || '');
    setUsername(ownedProfile?.username || sourceUser?.user_metadata?.fairshare_username || '');
    setBankName(ownedProfile?.bank_name || '');
    setAccountNumber(ownedProfile?.account_number || '');
    setAccountHolder(ownedProfile?.account_holder || '');
    setPhoneNumber(ownedProfile?.phone_number || '');
    setRussiaBank(ownedProfile?.russia_bank || '');
    setRussiaAccountHolder(ownedProfile?.russia_account_holder || '');
    setRussiaQrUrl(ownedProfile?.russia_qr_url || '');
    setAvatarUrl(ownedProfile?.avatar_url || '');

    const initialMethods: PaymentMethodType[] = [];
    if (ownedProfile?.account_number || ownedProfile?.account_holder) initialMethods.push('vietqr');
    if (ownedProfile?.phone_number || ownedProfile?.russia_account_holder || ownedProfile?.russia_qr_url) initialMethods.push('sbp');
    setActiveMethods(initialMethods);
  };

  useEffect(() => {
    const accountId = user?.id || null;
    const accountChanged = hydratedAccountIdRef.current !== accountId;
    if (accountChanged) {
      hydratedAccountIdRef.current = accountId;
      cancelImageUpload();
      profileSaveSessionRef.current += 1;
      nameSaveOperationRef.current += 1;
      paymentSaveOperationRef.current += 1;
      activeDialogRef.current = null;
      setActiveDialog(null);
      setPendingRemoveMethod(null);
      setMessage('');
      setUsernameMessage('');
      setPasswordMessage('');
      setNameSuccess(false);
      setSaveSuccess(false);
      hydrateDraftFromProfile(profile, user);
      return;
    }

    // Same-account profile updates refresh only the inactive draft. An open dialog owns its draft.
    if (activeDialogRef.current === null) hydrateDraftFromProfile(profile, user);
  }, [profile, user]);

  const handleSaveUsername = async () => {
    const normalized = username.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z][a-z0-9_]{2,23}$/.test(normalized)) {
      setUsernameMessage(usernameCopy[locale].invalid);
      return;
    }
    const client = supabase;
    const accountId = user?.id;
    if (!client || !accountId) {
      setUsernameMessage(usernameCopy[locale].signIn);
      return;
    }
    setUsernameBusy(true);
    setUsernameMessage('');
    try {
      const { data, error } = await client.rpc('fairshare_set_username', { p_username: normalized });
      if (error) {
        const reason = String(error.message || '').toLowerCase();
        setUsernameMessage(error.code === '23505' || reason.includes('already taken') || reason.includes('unique')
          ? usernameCopy[locale].taken
          : reason.includes('profile not found') ? usernameCopy[locale].missing : usernameCopy[locale].failed);
        return;
      }
      if (typeof data === 'string') {
        useProfileStore.setState(s => ({ profile: s.profile?.id === accountId ? { ...s.profile, username: data } : s.profile }));
        setUsername(data);
        invalidateSocialCache();
        setUsernameMessage(usernameCopy[locale].saved);
      }
    } catch {
      setUsernameMessage(usernameCopy[locale].failed);
    } finally { setUsernameBusy(false); }
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setIsAddMenuOpen(false);
      }
    }
    if (isAddMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isAddMenuOpen]);


  const openDialog = (dialog: ProfileDialog) => {
    cancelImageUpload();
    setMessage('');
    if (dialog === 'profile' || dialog === 'payments') {
      hydrateDraftFromProfile(profile, user);
    }
    activeDialogRef.current = dialog;
    profileSaveSessionRef.current += 1;
    setActiveDialog(dialog);
  };

  const closeDialog = () => {
    cancelImageUpload();
    setPendingRemoveMethod(null);
    activeDialogRef.current = null;
    profileSaveSessionRef.current += 1;
    nameSaveOperationRef.current += 1;
    paymentSaveOperationRef.current += 1;
    setActiveDialog(null);
    setIsAddMenuOpen(false);
  };

  useEffect(() => {
    if (!activeDialog) return;
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (pendingRemoveMethod) { setPendingRemoveMethod(null); return; }
        closeDialog();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
      )).filter(el => el.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusId = window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(focusId);
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [activeDialog, pendingRemoveMethod]);

  // Cập nhật tên cascaded vào tất cả bill và nhóm hiện có
  const cascadeNameUpdate = (newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;

    useBillStore.setState((state: any) => {
      const myId = user?.id || profile?.id || 'member_me_default';
      const myEmail = user?.email?.toLowerCase().trim();

      // Cập nhật trong currentBill
      let updatedCurrentBill = state.currentBill;
      if (updatedCurrentBill && Array.isArray(updatedCurrentBill.members)) {
        const updatedMembers = updatedCurrentBill.members.map((m: any) => {
          const isMe =
            m.id === myId ||
            (myEmail && m.email?.toLowerCase().trim() === myEmail) ||
            m.name === 'Tôi' ||
            (profile?.display_name && m.name === profile.display_name);

          return isMe ? { ...m, name: trimmed } : m;
        });

        // Cập nhật tên trong các chặng chi tiêu (TIMELINE)
        const updatedExpenses = Array.isArray(updatedCurrentBill.expenses)
          ? updatedCurrentBill.expenses.map((exp: any) => ({
              ...exp,
              items: Array.isArray(exp.items)
                ? exp.items.map((it: any) => ({ ...it }))
                : [],
            }))
          : [];

        updatedCurrentBill = {
          ...updatedCurrentBill,
          members: updatedMembers,
          expenses: updatedExpenses,
        };
      }

      // Cập nhật trong lịch sử bills
      const updatedHistory = Array.isArray(state.history)
        ? state.history.map((bill: any) => ({
            ...bill,
            members: Array.isArray(bill.members)
              ? bill.members.map((m: any) => {
                  const isMe =
                    m.id === myId ||
                    (myEmail && m.email?.toLowerCase().trim() === myEmail) ||
                    m.name === 'Tôi' ||
                    (profile?.display_name && m.name === profile.display_name);
                  return isMe ? { ...m, name: trimmed } : m;
                })
              : [],
          }))
        : [];

      // Cập nhật trong nhóm đã lưu
      const updatedGroups = Array.isArray(state.savedGroups)
        ? state.savedGroups.map((g: any) => ({
            ...g,
            members: Array.isArray(g.members)
              ? g.members.map((m: any) => {
                  const isMe =
                    (myEmail && m.email?.toLowerCase().trim() === myEmail) ||
                    m.name === 'Tôi' ||
                    (profile?.display_name && m.name === profile.display_name);
                  return isMe ? { ...m, name: trimmed } : m;
                })
              : [],
          }))
        : [];

      return {
        currentBill: updatedCurrentBill,
        history: updatedHistory,
        savedGroups: updatedGroups,
      };
    });
  };

  // Hàm lưu riêng tên hiển thị
  const handleSaveDisplayName = async () => {
    if (isSavingNameRef.current || imageUploadBusyRef.current) return;
    isSavingNameRef.current = true;
    const saveSession = profileSaveSessionRef.current;
    const operation = ++nameSaveOperationRef.current;
    nameSavingOperationRef.current = operation;
    const accountId = useAuthStore.getState().user?.id;
    const isCurrent = () => operation === nameSaveOperationRef.current &&
      saveSession === profileSaveSessionRef.current &&
      useAuthStore.getState().user?.id === accountId &&
      activeDialogRef.current === 'profile';
    const trimmed = displayName.trim();
    if (!trimmed) {
      setMessage(profileCopy[locale].nameRequired);
      isSavingNameRef.current = false;
      return;
    }

    setIsSavingName(true);
    setNameSuccess(false);

    try {
      const ok = await saveProfile({
        display_name: trimmed,
        bank_name: profile?.bank_name || bankName,
        account_number: profile?.account_number || accountNumber,
        account_holder: profile?.account_holder || accountHolder,
        phone_number: profile?.phone_number || phoneNumber,
        russia_bank: profile?.russia_bank || russiaBank,
        russia_account_holder: profile?.russia_account_holder || russiaAccountHolder,
        russia_qr_url: profile?.russia_qr_url || russiaQrUrl,
        custom_qr_url: profile?.custom_qr_url || '',
        avatar_url: avatarUrl,
      });
      if (!isCurrent()) return;
      if (!ok) {
        setMessage(t('saveError', locale));
        return;
      }

      if (supabase && useProfileStore.getState().saveMode === 'cloud') {
        if (!isCurrent()) return;
        const { error } = await supabase.auth.updateUser({
          data: { display_name: trimmed, full_name: trimmed },
        });
        if (!isCurrent()) return;
        if (error) throw error;
      }

      if (!isCurrent()) return;
      if (!isCurrent()) return;
      cascadeNameUpdate(trimmed);
      if (!isCurrent()) return;
      setMessage(getSuccessLabel());
      setNameSuccess(true);
      closeDialog();
      setTimeout(() => setNameSuccess(false), 2200);
      if (nameSavingOperationRef.current === operation) {
        nameSavingOperationRef.current = null;
        isSavingNameRef.current = false;
        setIsSavingName(false);
      }
    } catch {
      if (isCurrent()) setMessage(t('saveError', locale));
    } finally {
      if (nameSavingOperationRef.current === operation) {
        nameSavingOperationRef.current = null;
        isSavingNameRef.current = false;
        setIsSavingName(false);
      }
    }
  };

  const handleKeyDownDisplayName = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleSaveDisplayName();
    }
  };

  const beginImageUpload = (dialog: ProfileDialog) => {
    if (imageUploadBusyRef.current || isSavingNameRef.current || isSavingPaymentRef.current) return null;
    const identity = captureIdentitySession();
    const dialogSession = profileSaveSessionRef.current;
    const operation = ++imageUploadOperationRef.current;
    const current = () => Boolean(identity.owner && identity.owner === user?.id && identity.current() &&
      !useAuthStore.getState().isTransitioning && imageUploadOperationRef.current === operation &&
      profileSaveSessionRef.current === dialogSession && activeDialogRef.current === dialog);
    if (!current()) return null;
    imageUploadBusyRef.current = true;
    setIsUploadingImage(true);
    return {
      current,
      finish: () => {
        if (imageUploadOperationRef.current !== operation) return;
        imageUploadBusyRef.current = false;
        setIsUploadingImage(false);
      },
    };
  };

  const handleAvatarChange = async (file: File) => {
    const operation = beginImageUpload('profile');
    if (!operation) return;
    const { current, finish } = operation;
    try {
      const newUrl = await uploadProfileImage(file, 'avatar');
      if (!newUrl || !current()) return;
      setAvatarUrl(newUrl);
      const ok = await saveProfile({
          display_name: displayName,
          bank_name: bankName,
          account_number: accountNumber,
          account_holder: accountHolder,
          phone_number: phoneNumber,
          russia_bank: russiaBank,
          russia_account_holder: russiaAccountHolder,
          russia_qr_url: russiaQrUrl,
          custom_qr_url: profile && profile.id === user?.id ? profile.custom_qr_url || '' : '',
          avatar_url: newUrl,
        });
      if (!current()) return;
      setMessage(ok ? (useProfileStore.getState().saveMode === 'local' ? t('savedLocally', locale) : t('avatarSuccess', locale)) : t('avatarError', locale));
    } catch {
      if (current()) setMessage(t('avatarError', locale));
    } finally {
      finish();
    }
  };

  const handleQrChange = async (file: File) => {
    const operation = beginImageUpload('payments');
    if (!operation) return;
    const { current, finish } = operation;
    try {
      const newUrl = await uploadProfileImage(file, 'russia_qr');
      if (!newUrl || !current()) return;
      setRussiaQrUrl(newUrl);
      const ok = await saveProfile({
        display_name: displayName,
        bank_name: bankName,
        account_number: accountNumber,
        account_holder: accountHolder,
        phone_number: phoneNumber,
        russia_bank: russiaBank,
        russia_account_holder: russiaAccountHolder,
        russia_qr_url: newUrl,
        custom_qr_url: profile && profile.id === user?.id ? profile.custom_qr_url || '' : '',
        avatar_url: avatarUrl,
      });
      if (!current()) return;
      setMessage(ok ? (useProfileStore.getState().saveMode === 'local' ? t('savedLocally', locale) : t('updateProfileSuccess', locale)) : t('avatarError', locale));
    } catch {
      if (current()) setMessage(t('avatarError', locale));
    } finally {
      finish();
    }
  };

  const handleRemoveMethod = (type: PaymentMethodType) => {
    if (imageUploadBusyRef.current) return;
    setActiveMethods((prev) => prev.filter((m) => m !== type));
    if (type === 'vietqr') {
      setAccountNumber('');
      setAccountHolder('');
      setBankName('');
    } else if (type === 'sbp') {
      cancelImageUpload();
      setPhoneNumber('');
      setRussiaBank('');
      setRussiaAccountHolder('');
      setRussiaQrUrl('');
      if (qrInputRef.current) qrInputRef.current.value = '';
    }
  };

  const handleAddMethod = (type: PaymentMethodType) => {
    if (!activeMethods.includes(type)) {
      setActiveMethods((prev) => [...prev, type]);
    }
    setIsAddMenuOpen(false);
  };

  const handleSavePaymentProfile = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (isSavingPaymentRef.current || imageUploadBusyRef.current) return;
    isSavingPaymentRef.current = true;
    const saveSession = profileSaveSessionRef.current;
    const operation = ++paymentSaveOperationRef.current;
    paymentSavingOperationRef.current = operation;
    const accountId = useAuthStore.getState().user?.id;
    const isCurrent = () => operation === paymentSaveOperationRef.current &&
      saveSession === profileSaveSessionRef.current &&
      useAuthStore.getState().user?.id === accountId &&
      activeDialogRef.current === 'payments';
    setIsSavingPayment(true);
    setSaveSuccess(false);

    try {
      const ok = await saveProfile({
        display_name: displayName,
        bank_name: activeMethods.includes('vietqr') ? bankName : '',
        account_number: activeMethods.includes('vietqr') ? accountNumber : '',
        account_holder: activeMethods.includes('vietqr') ? accountHolder : '',
        phone_number: activeMethods.includes('sbp') ? phoneNumber : '',
        russia_bank: activeMethods.includes('sbp') ? russiaBank : '',
        russia_account_holder: activeMethods.includes('sbp') ? russiaAccountHolder : '',
        russia_qr_url: activeMethods.includes('sbp') ? russiaQrUrl : '',
        custom_qr_url: profile?.custom_qr_url || '', // preserve legacy QR; editing it is retired
        avatar_url: avatarUrl,
      });
      if (!isCurrent()) return;
      if (!ok) {
        setSaveSuccess(false);
        setMessage(t('saveError', locale));
        return;
      }
      if (!isCurrent()) return;
      setMessage(getSuccessLabel());
      setSaveSuccess(true);
      if (paymentSavingOperationRef.current === operation) {
        paymentSavingOperationRef.current = null;
        isSavingPaymentRef.current = false;
        setIsSavingPayment(false);
      }
      closeDialog();
      setTimeout(() => setSaveSuccess(false), 2200);
    } catch {
      if (isCurrent()) {
        setSaveSuccess(false);
        setMessage(t('saveError', locale));
      }
    } finally {
      if (paymentSavingOperationRef.current === operation) {
        paymentSavingOperationRef.current = null;
        isSavingPaymentRef.current = false;
        setIsSavingPayment(false);
      }
    }
  };

  const isGoogleUser =
    user?.app_metadata?.provider === 'google' ||
    Boolean(user?.identities?.some((i) => i.provider === 'google'));

  const handleUpdatePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setPasswordMessage(t('minPasswordLen', locale));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage(t('passwordsDoNotMatch', locale));
      return;
    }
    if (!supabase) return;

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPasswordMessage(usernameCopy[locale].passwordFailed);
    } else {
      setPasswordMessage(t('updatePasswordSuccess', locale));
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const handleSendResetEmail = async () => {
    if (!user?.email || !supabase) return;
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${window.location.origin}/`,
    });
    if (error) {
      setPasswordMessage(usernameCopy[locale].resetFailed);
    } else {
      setPasswordMessage(t('passwordResetEmailSent', locale));
    }
  };

  const availableMethods: { type: PaymentMethodType; label: string; icon: string }[] = [
    { type: 'vietqr', label: t('methodVietQR', locale), icon: '🇻🇳' },
    { type: 'sbp', label: t('methodRussiaSBP', locale), icon: '🇷🇺' },
  ];

  const unaddedMethods = availableMethods.filter((item) => !activeMethods.includes(item.type));

  const getSuccessLabel = () => {
    if (useProfileStore.getState().saveMode === 'local') return t('savedLocally', locale);
    if (locale === 'ru') return 'Сохранено!';
    if (locale === 'en') return 'Saved!';
    if (locale === 'zh') return '已保存！';
    return 'Đã lưu thành công!';
  };


  const labels = profileCopy[locale];
  const shownName = profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || t('tabAccount', locale);
  const initials = shownName.split(/\s+/).filter(Boolean).slice(0, 2).map((part: string) => part.charAt(0)).join('').toUpperCase();
  const shownAvatar = profile?.avatar_url || user?.user_metadata?.avatar_url || '';
  const configuredMethods = Number(Boolean(profile?.account_number || profile?.account_holder)) +
    Number(Boolean(profile?.phone_number || profile?.russia_account_holder || profile?.russia_qr_url));
  const dialogTitle = activeDialog === 'profile' ? labels.editProfile
    : activeDialog === 'preferences' ? labels.preferences
    : activeDialog === 'payments' ? labels.paymentTitle : labels.security;
  const dialogSubtitle = activeDialog === 'profile' ? labels.editorHint
    : activeDialog === 'preferences' ? labels.preferencesHint
    : activeDialog === 'payments' ? labels.paymentHint : labels.securityHint;
  const bankSearchPlaceholder = locale === 'ru' ? 'Поиск банка' : locale === 'vi' ? 'Tìm ngân hàng' : locale === 'zh' ? '搜索银行' : 'Search bank';
  const bankEmptyText = locale === 'ru' ? 'Ничего не найдено' : locale === 'vi' ? 'Không tìm thấy ngân hàng phù hợp' : locale === 'zh' ? '未找到匹配的银行' : 'No matching bank found';
  const vietBankOptions: BankOption[] = POPULAR_BANKS.map(bank => ({ value: bank.id, label: bank.name }));
  const russiaBankOptions: BankOption[] = RUSSIA_BANKS.map(bank => ({ value: bank.value, label: bank.label }));

  return (
    <main className="neo-profile-page" aria-labelledby="neo-profile-heading">
      <header className="neo-profile-heading">
        <div>
          <p className="neo-profile-kicker">{labels.kicker}</p>
          <h1 id="neo-profile-heading">{labels.title}</h1>
          <p className="neo-profile-muted">{labels.subtitle}</p>
        </div>
      </header>

      {message && (
        <div className="neo-profile-message" role="status">
          <span>{message}</span>
          <button type="button" aria-label={labels.close} onClick={() => setMessage('')}><X size={16}/></button>
        </div>
      )}

      <section className="neo-profile-hero" aria-label={labels.title}>
        <div className="neo-profile-hero-identity">
          <div className="neo-profile-avatar">
            {shownAvatar ? <img src={shownAvatar} alt={labels.avatarAlt} className="neo-profile-avatar-image" /> : <span>{initials || 'U'}</span>}
          </div>
          <div className="neo-profile-hero-name"><h2>{shownName}</h2><p>{labels.accountHint}</p></div>
        </div>
        <button type="button" className="neo-profile-edit-trigger" onClick={() => openDialog('profile')}>
          <Pencil size={16} aria-hidden="true" />{labels.editProfile}
        </button>
      </section>

      <div className="neo-profile-columns">
        <section className="neo-profile-pref-group" aria-labelledby="neo-profile-preferences">
          <h2 id="neo-profile-preferences" className="neo-profile-section-label">{labels.preferences}</h2>
          <div className="neo-profile-panel neo-profile-pref-list">
            <button type="button" className="neo-profile-row" onClick={() => openDialog('preferences')}>
              <span className="neo-profile-row-icon"><Languages size={21}/></span>
              <span className="neo-profile-row-text"><strong>{labels.language}</strong><small>{labels.languageHint}</small></span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
            <button type="button" className="neo-profile-row" onClick={() => openDialog('preferences')}>
              <span className="neo-profile-row-icon"><Moon size={21}/></span>
              <span className="neo-profile-row-text"><strong>{labels.appearance}</strong><small>{labels.appearanceHint}</small></span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
            <button type="button" className="neo-profile-row" onClick={() => openDialog('preferences')}>
              <span className="neo-profile-row-icon"><Wallet size={21}/></span>
              <span className="neo-profile-row-text">
                <strong>
                  {locale === 'vi' ? 'Tiền tệ mặc định'
                    : locale === 'ru' ? 'Валюта по умолчанию'
                    : locale === 'zh' ? '默认货币'
                    : 'Default currency'}
                </strong>
                <small>
                  {readDefaultCurrency() === 'RUB' ? 'RUB (₽)' : 'VND (₫)'}
                </small>
              </span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
            <button type="button" className="neo-profile-row" onClick={() => openDialog('preferences')}>
              <span className="neo-profile-row-icon neo-profile-row-icon--green"><Bell size={21}/></span>
              <span className="neo-profile-row-text"><strong>{labels.notifications}</strong><small>{labels.notificationHint}</small></span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          </div>
          <button type="button" className="neo-profile-security-link" onClick={() => openDialog('security')}>
            <LockKeyhole size={18} aria-hidden="true" />
            <span><strong>{labels.security}</strong><small>{labels.securityHint}</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </section>

        <section className="neo-profile-payment-group" aria-labelledby="neo-profile-payments">
          <h2 id="neo-profile-payments" className="neo-profile-section-label">{labels.payments}</h2>
          <div className="neo-profile-panel neo-profile-payment-preview">
            <button type="button" className="neo-profile-payment-row" onClick={() => openDialog('payments')}>
              <span className="neo-profile-row-icon"><Wallet size={21}/></span>
              <span className="neo-profile-row-text"><strong>{labels.paymentTitle}</strong>
                <small>{configuredMethods ? `${configuredMethods} ${labels.methods}` : labels.noPayment}</small>
              </span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
            <button type="button" className="neo-profile-payment-action" onClick={() => openDialog('payments')}>
              {labels.managePayment}
            </button>
            <p className="neo-profile-payment-footnote">{labels.payOutside}</p>
          </div>
        </section>
      </div>

      <section className="neo-profile-support-group">
        <h2 className="neo-profile-section-label">{labels.support}</h2>
        <button type="button" className="neo-profile-panel neo-profile-support" onClick={onOpenSupport}>
          <span className="neo-profile-row-icon"><LifeBuoy size={21} /></span>
          <span className="neo-profile-row-text"><strong>{labels.support}</strong><small>{labels.trustHint}</small></span>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
      </section>

      {user && (
        <section className="neo-profile-account-actions" aria-label={locale === 'vi' ? 'Tài khoản' : locale === 'ru' ? 'Аккаунт' : locale === 'zh' ? '账户' : 'Account'}>
          <h2 className="neo-profile-section-label">{locale === 'vi' ? 'TÀI KHOẢN' : locale === 'ru' ? 'АККАУНТ' : locale === 'zh' ? '账户' : 'ACCOUNT'}</h2>
          <div className="neo-profile-panel neo-profile-pref-list">
            <button type="button" className="neo-profile-row" onClick={onSwitchAccount}>
              <span className="neo-profile-row-icon"><UserRoundCheck size={20}/></span>
              <span className="neo-profile-row-text"><strong>{locale === 'vi' ? 'Đổi tài khoản' : locale === 'ru' ? 'Сменить аккаунт' : locale === 'zh' ? '切换账户' : 'Switch account'}</strong><small>{locale === 'vi' ? 'Mở đăng nhập tài khoản khác mà chưa đăng xuất' : locale === 'ru' ? 'Войти в другой аккаунт без предварительного выхода' : locale === 'zh' ? '登录其他账户前保持当前登录状态' : 'Sign in to another account without signing out first'}</small></span>
              <ChevronRight size={19}/>
            </button>
            <button type="button" className="neo-profile-row neo-profile-signout" onClick={() => void signOut()}>
              <span className="neo-profile-row-icon"><LogOut size={20}/></span>
              <span className="neo-profile-row-text"><strong>{locale === 'vi' ? 'Đăng xuất' : locale === 'ru' ? 'Выйти' : locale === 'zh' ? '退出登录' : 'Sign out'}</strong></span>
              <ChevronRight size={19}/>
            </button>
          </div>
        </section>
      )}

      <aside className="neo-profile-trust" aria-label={labels.trustTitle}>
        <ShieldCheck size={22} aria-hidden="true" />
        <span><strong>{labels.trustTitle}</strong><small>{labels.trustHint}</small></span>
      </aside>
      <button type="button" className="neo-profile-back" onClick={onBack}><ArrowLeft size={16}/>{labels.back}</button>

      {activeDialog && (
        <div className="neo-profile-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog(); }}>
          <div className="neo-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="neo-profile-dialog-title" tabIndex={-1} ref={dialogRef}>
            <div className="neo-profile-dialog-grip" aria-hidden="true" />
            <div className="neo-profile-dialog-heading">
              <div><h2 id="neo-profile-dialog-title">{dialogTitle}</h2><p>{dialogSubtitle}</p></div>
              <button type="button" aria-label={labels.close} className="neo-profile-close" onClick={closeDialog}><X size={21} /></button>
            </div>
            <div className="neo-profile-dialog-content">
              {message && <div className="neo-profile-message" role="status"><span>{message}</span><button type="button" aria-label={labels.close} onClick={() => setMessage('')}><X size={16}/></button></div>}
              {activeDialog === 'profile' && (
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
                    placeholder={profileCopy[locale].namePlaceholder}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveDisplayName()}
                    disabled={isSavingName || isUploadingImage}
                    className={`btn text-xs px-3.5 shrink-0 transition-all cursor-pointer ${
                      nameSuccess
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
                    disabled={usernameBusy || !username.trim() || username === profile?.username}
                    onClick={() => void handleSaveUsername()}>
                    {usernameBusy ? <RefreshCw size={14} className="animate-spin"/> : <Check size={14}/>}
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
                  value={user?.email || ''}
                />
              </div>

              <div className="flex items-center gap-4 pt-2">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={profileCopy[locale].avatarAlt}
                    className="h-16 w-16 shrink-0 rounded-full border-2 border-primary/30 object-cover object-center"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-xl font-bold text-primary border border-primary/30">
                    {(displayName || user?.email || 'U')[0].toUpperCase()}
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
                  {user?.created_at ? new Date(user.created_at).toLocaleDateString() : 'N/A'}
                </span>
              </div>
            </div>
          </div>
                  <p className="neo-profile-dialog-note">{labels.saveHint}</p>
                </div>
              )}
              {activeDialog === 'preferences' && (
                <div className="neo-profile-preferences-fields">
                  <SettingsPreferences/>
                  <div className="neo-profile-notification-note"><Bell size={18}/><p>{labels.notificationInfo}</p></div>
                </div>
              )}
              {activeDialog === 'payments' && (
                <div className="neo-profile-payment-fields">
                          <div className="neo-profile-editor-card neo-profile-payment-form">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-ink-1">
              <CreditCard className="text-primary" />
              {t('tabPayment', locale)}
            </h2>

            <div className="mt-5 space-y-5">
              {/* 1. VietQR */}
              {activeMethods.includes('vietqr') && (
                <div className="rounded-2xl border border-line bg-surface-2/40 p-4 relative">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-primary">
                      🇻🇳 {t('methodVietQR', locale)}
                    </p>
                    <button
                      type="button"
                      disabled={isUploadingImage} onClick={() => setPendingRemoveMethod('vietqr')}
                      className="text-neutral-500 hover:text-rose-400 transition p-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                      title={t('removePaymentMethod', locale)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('removePaymentMethod', locale)}</span>
                    </button>
                  </div>

                  <div className="mt-3 space-y-3">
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
                  </div>
                </div>
              )}

              {/* 2. SBP Nga */}
              {activeMethods.includes('sbp') && (
                <div className="rounded-2xl border border-line bg-surface-2/40 p-4 relative">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-primary">
                      🇷🇺 {t('methodRussiaSBP', locale)}
                    </p>
                    <button
                      type="button"
                      disabled={isUploadingImage} onClick={() => setPendingRemoveMethod('sbp')}
                      className="text-neutral-500 hover:text-rose-400 transition p-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                      title={t('removePaymentMethod', locale)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('removePaymentMethod', locale)}</span>
                    </button>
                  </div>

                  <div className="mt-3 space-y-3">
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
                        isPrivatePaymentQrReference(russiaQrUrl) ? <PrivatePaymentQrImage reference={russiaQrUrl} ownerId={user?.id} alt="Russia SBP QR" className="h-20 w-20 rounded-xl border border-white/10 bg-white object-contain p-1" /> : <img src={russiaQrUrl} alt="Russia SBP QR" className="h-20 w-20 rounded-xl border border-white/10 bg-white object-contain p-1" />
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
                          <button type="button" disabled={isUploadingImage} onClick={() => { if (!imageUploadBusyRef.current) { cancelImageUpload(); setRussiaQrUrl(''); } }} className="px-2.5 py-1 text-xs text-neutral-400 hover:text-rose-400 transition inline-flex items-center gap-1 cursor-pointer">
                            <Trash2 className="h-3 w-3" />
                            <span>{t('deleteQrImg', locale)}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Nút thêm phương thức mới */}
              {unaddedMethods.length > 0 && (
                <div className="relative" ref={addMenuRef}>
                  <button
                    type="button"
                    onClick={() => setIsAddMenuOpen((prev) => !prev)}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/30 bg-primary/5 py-3 text-xs font-semibold text-primary hover:bg-primary/10 hover:border-primary/60 transition cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t('addPaymentMethod', locale)}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isAddMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isAddMenuOpen && (
                    <div className="absolute left-0 right-0 top-full mt-2 z-50 rounded-2xl border border-line bg-surface p-2 shadow-2xl shadow-black/90">
                      <p className="px-3 py-1.5 text-[11px] font-medium text-ink-3">
                        {t('selectPaymentRegion', locale)}
                      </p>
                      <div className="space-y-1">
                        {unaddedMethods.map((item) => (
                          <button
                            key={item.type}
                            type="button"
                            onClick={() => handleAddMethod(item.type)}
                            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-ink-1 hover:bg-surface-2 hover:text-primary transition cursor-pointer"
                          >
                            <span className="text-base">{item.icon}</span>
                            <span>{item.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Nút lưu thông tin thanh toán */}
          <div className="pt-6">
            <button
              type="button"
              onClick={() => void handleSavePaymentProfile()}
              disabled={isLoading || isSavingPayment || isUploadingImage}
              className={`w-full py-3 text-xs font-bold rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                saveSuccess
                  ? 'bg-primary text-on-primary font-extrabold'
                  : 'btn btn-primary'
              }`}
            >
              {saveSuccess ? (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{getSuccessLabel()}</span>
                </>
              ) : isLoading ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>{t('savingProfile', locale)}</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>{t('saveProfileBtn', locale)}</span>
                </>
              )}
            </button>
          </div>
        </div>
                </div>
              )}
              {activeDialog === 'security' && (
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
              )}
            </div>
            {pendingRemoveMethod && (
              <div className="neo-profile-method-confirm-overlay">
                <div role="alertdialog" aria-modal="true" aria-labelledby="neo-profile-method-confirm-title" aria-describedby="neo-profile-method-confirm-desc" className="neo-profile-method-confirm">
                  <div className="neo-profile-method-confirm-icon"><Trash2 size={21}/></div>
                  <h3 id="neo-profile-method-confirm-title">{{
                    vi: 'Xóa phương thức thanh toán?', en: 'Remove payment method?', ru: 'Удалить платёжные реквизиты?', zh: '移除付款方式？'
                  }[locale]}</h3>
                  <p id="neo-profile-method-confirm-desc">{{
                    vi: 'Thông tin VietQR hoặc SBP sẽ bị xóa khỏi bản chỉnh sửa này. Hãy lưu hồ sơ sau đó để áp dụng thay đổi.',
                    en: 'VietQR or SBP details will be cleared from this edit. Save your profile afterwards to apply the change.',
                    ru: 'Данные VietQR или СБП будут удалены из этой формы. Затем сохраните профиль, чтобы применить изменения.',
                    zh: '此表单中的 VietQR 或 SBP 信息将被清除。随后请保存资料以应用更改。'
                  }[locale]}</p>
                  <strong>{pendingRemoveMethod === 'vietqr' ? 'VietQR' : 'SBP'}</strong>
                  <div className="neo-profile-method-confirm-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setPendingRemoveMethod(null)} autoFocus>{t('cancelBtn', locale)}</button>
                    <button type="button" className="btn neo-profile-method-danger" onClick={() => { handleRemoveMethod(pendingRemoveMethod); setPendingRemoveMethod(null); }}>{t('removePaymentMethod', locale)}</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
