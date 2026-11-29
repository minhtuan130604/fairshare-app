import { Plus, Trash2, Crown, Users, BookmarkPlus, X, Check, ChevronDown, ChevronRight, Link2 } from 'lucide-react';
import { useBillStore } from '../../store/useBillStore';
import { useAuthStore } from '../../store/useAuthStore';
import { isBillReadOnly } from '../../types/bill';
import { useProfileStore } from '../../store/useProfileStore';
import { motion, AnimatePresence } from 'framer-motion';
import { useState, useEffect, useMemo, type FormEvent } from 'react';
import { Avatar } from '../ui/Avatar';
import { useLocale, t } from '../../hooks/useLocale';
import { supabase } from '../../lib/supabase';
import { getCachedFriendProfiles, getCachedFriendships } from '../../lib/socialCache';
import './MemberManager.css';
// Hàm chuẩn hóa chuỗi tiếng Việt không dấu để tìm kiếm chính xác
function normalizeString(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}
interface CloudProfileCandidate {
  name: string;
  id: string;
  username?: string;

  avatar_url?: string;
  bank_name?: string;
  account_number?: string;
  accountHolder?: string;
  phone_number?: string;
  russia_bank?: string;
  custom_qr_url?: string;
  russia_account_holder?: string;
  russia_qr_url?: string;
}

interface MemberManagerProps {
  mobilePresentation?: boolean;
  desktopPresentation?: boolean;
  onClose?: () => void;
}

export function MemberManager({ mobilePresentation = false, desktopPresentation = false, onClose }: MemberManagerProps) {
  const neoPresentation = mobilePresentation || desktopPresentation;
  const {
    currentBill,
    addMember,
    removeMember,
    updatePayer,
    savedGroups,
    saveCurrentMembersAsGroup,
    applyGroupToBill,
    deleteGroup,
  } = useBillStore();

  const { user } = useAuthStore();
  const { profile } = useProfileStore();
  const [newMemberName, setNewMemberName] = useState('');
  const [isSavingGroup, setIsSavingGroup] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [memberToRemove, setMemberToRemove] = useState<{ id: string; name: string } | null>(null);
  const [groupsExpanded, setGroupsExpanded] = useState(false);
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<Set<string>>(new Set());
  const { locale } = useLocale();
  const isReadOnly = isBillReadOnly(currentBill, user?.id);

  const [cloudFriends, setCloudFriends] = useState<CloudProfileCandidate[]>([]);
  const [directoryAccounts, setDirectoryAccounts] = useState<Array<CloudProfileCandidate & { username: string }>>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState(false);
  const [linkingMemberId, setLinkingMemberId] = useState<string | null>(null);
  const [accountQuery, setAccountQuery] = useState('');

  // Tải danh sách bạn bè & profiles từ Supabase và tự động đồng bộ tên mới nhất vào Nhóm & Bill
  useEffect(() => {
    let active = true;
    async function fetchAndSyncProfiles() {
      if (!user || !supabase) return;
      try {
        // Autocomplete is reserved for accepted friends only. The public
        // directory remains available through an explicit, exact @username.
        const [friendships, profiles] = await Promise.all([
          getCachedFriendships(),
          getCachedFriendProfiles(),
        ]);
        if (!active) return;
        const acceptedFriendIds = new Set(
          friendships
            .filter((f) => f.status === 'accepted' && (f.user_id === user.id || f.friend_id === user.id))
            .map((f) => f.user_id === user.id ? f.friend_id : f.user_id)
            .filter((id): id is string => typeof id === 'string'),
        );

        const candidates: CloudProfileCandidate[] = profiles
          .filter((p: any) => acceptedFriendIds.has(p.id) && p.id !== user.id && (p.display_name?.trim() || p.username?.trim()))
          .map((p: any) => ({
            id: p.id,
            name: p.display_name?.trim() || ({ vi: 'Người dùng', en: 'Account', ru: 'Пользователь', zh: '用户' } as const)[locale],
            username: p.username || '',
            avatar_url: p.avatar_url || '',
            bank_name: p.bank_name || '',
            account_number: p.account_number || '',
            accountHolder: p.account_holder || '',
            phone_number: p.phone_number || '',
            russia_bank: p.russia_bank || '',
            custom_qr_url: p.custom_qr_url || '',
            russia_account_holder: p.russia_account_holder || '',
            russia_qr_url: p.russia_qr_url || '',
          }));

        setCloudFriends(candidates);

        // No automatic matching by display name or avatar. A user explicitly links
        // a verified friend's UUID below, without changing the local bill member ID.
      } catch (err) {
        console.error('Lỗi đồng bộ danh sách bạn bè:', err);
      }
    }

    void fetchAndSyncProfiles();
    return () => { active = false; };
  }, [user, locale]);

  // Opt-in directory: only users who claimed a public @username can appear.
  // Debounced, bounded response; no payment fields are requested or stored.
  useEffect(() => {
    const raw = newMemberName.trim().toLowerCase();
    // Directory lookup requires an explicit @; guest/friend name entry must not enumerate accounts.
    const query = raw.startsWith('@') ? raw.slice(1) : '';
    const client = supabase;
    if (!user || !client || isReadOnly || !raw.startsWith('@') || !/^@[a-z][a-z0-9_]{2,23}$/.test(raw)) {
      setDirectoryAccounts([]);
      setDirectoryLoading(false);
      setDirectoryError(false);
      return;
    }
    // Avoid showing results from the previous complete username while typing another.
    setDirectoryAccounts([]);
    let cancelled = false;
    const timer = setTimeout(async () => {
      setDirectoryLoading(true);
      setDirectoryError(false);
      try {
        const { data, error } = await client.rpc('fairshare_search_accounts', {
          p_query: raw,
          p_limit: 8,
        });
        if (error) throw error;
        if (!cancelled) {
          setDirectoryAccounts((Array.isArray(data) ? data : [])
            .filter((entry: unknown): entry is { id: string; display_name: string | null; avatar_url: string | null; username: string } => {
              if (!entry || typeof entry !== 'object') return false;
              const item = entry as Record<string, unknown>;
              return typeof item.id === 'string' && typeof item.username === 'string';
            })
            .filter(entry => entry.username.toLowerCase() === query)
            .map(entry => ({
              id: entry.id,
              name: entry.display_name?.trim() || ({ vi: 'Người dùng', en: 'Account', ru: 'Пользователь', zh: '用户' } as const)[locale],
              avatar_url: entry.avatar_url || '',
              username: entry.username,
            })));
        }
      } catch {
        if (!cancelled) { setDirectoryAccounts([]); setDirectoryError(true); }
      } finally {
        if (!cancelled) setDirectoryLoading(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [newMemberName, user?.id, isReadOnly]);

  // Danh sách ứng viên gợi ý khi gõ tìm kiếm
  const candidateList = useMemo(() => {
    const fromFriends = cloudFriends.map((f) => ({
      name: f.name,
      username: f.username || '',
      userId: f.id,
      avatarColor: 'bg-emerald-500',
      avatar_url: f.avatar_url,
      bank_name: f.bank_name,
      account_number: f.account_number,
      account_holder: f.accountHolder || '',
      phone_number: f.phone_number,
      russia_account_holder: f.russia_account_holder || '',
      russia_qr_url: f.russia_qr_url || '',
      russia_bank: f.russia_bank || '',
      custom_qr_url: f.custom_qr_url || '',
      bankInfo: '',
    }));

    // Saved-group participants may be guests or former collaborators; they
    // must not be presented as accepted friends. They remain selectable via
    // the dedicated "Saved groups" control below.
    return fromFriends.filter(f => f.userId !== user?.id);
  }, [cloudFriends, user?.id]);

  // Khử trùng lặp ID thành viên khi render để không bao giờ bị lỗi React Duplicate Key
  const uniqueBillMembers = useMemo(() => {
    if (!currentBill || !Array.isArray(currentBill.members)) return [];
    const seen = new Set<string>();
    return currentBill.members.filter((m) => {
      if (!m || !m.id) return false;
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [currentBill?.members]);

  if (!currentBill) return null;

  // Account identity is established only by selecting a verified profile result.
  // Free-form names must never silently become account UUIDs.
  const addVerifiedFriend = (candidate: CloudProfileCandidate) => {
    if (isReadOnly || uniqueBillMembers.some(m => m.userId === candidate.id || normalizeString(m.name) === normalizeString(candidate.name))) return;
    const before = new Set(useBillStore.getState().currentBill?.members.map(m => m.id) ?? []);
    addMember(candidate.name);
    const added = useBillStore.getState().currentBill?.members.find(m => !before.has(m.id));
    if (!added) return;
    useBillStore.getState().updateMember(added.id, {
      userId: candidate.id,
      avatar_url: candidate.avatar_url || '',
      bank_name: candidate.bank_name || '',
      account_number: candidate.account_number || '',
      account_holder: candidate.accountHolder || '',
      phone_number: candidate.phone_number || '',
      russia_bank: candidate.russia_bank || '',
      russia_account_holder: candidate.russia_account_holder || '',
      russia_qr_url: candidate.russia_qr_url || '',
      custom_qr_url: candidate.custom_qr_url || '',
    });
    setNewMemberName('');
  };

  const addGuestByName = (explicitName?: string) => {
    const name = (explicitName ?? newMemberName).trim();
    if (isReadOnly || !name) return;
    // Never create a duplicate member merely to work around an old link.
    if (uniqueBillMembers.some(m => normalizeString(m.name) === normalizeString(name))) {
      showFeedback(locale === 'ru' ? 'Участник уже добавлен' : locale === 'vi' ? 'Thành viên này đã có trong hóa đơn' : locale === 'zh' ? '成员已存在' : 'Member already exists');
      return;
    }
    addMember(name);
    setNewMemberName('');
  };

  const matchedFriends = cloudFriends.filter(f =>
    (normalizeString(f.name).includes(normalizeString(newMemberName)) || normalizeString(f.username || '').includes(normalizeString(newMemberName))) &&
    !uniqueBillMembers.some(m => m.userId === f.id || normalizeString(m.name) === normalizeString(f.name))
  );

  const handleAddMember = (event: FormEvent) => {
    event.preventDefault();
    if (isReadOnly || !newMemberName.trim()) return;
    if (matchedFriends.length > 0 || directoryAccounts.length > 0 || newMemberName.trim().startsWith('@')) {
      showFeedback(locale === 'ru' ? 'Выберите аккаунт в списке или добавьте гостя явно' : locale === 'vi' ? 'Chọn tài khoản từ danh sách hoặc chọn Thêm khách riêng' : locale === 'zh' ? '请从列表选择账号或明确添加访客' : 'Select an account result or explicitly add a guest');
      return;
    }
    addGuestByName();
  };

  const handleSaveGroup = (event: FormEvent) => {
    event.preventDefault();
    if (isReadOnly || !groupNameInput.trim()) return;

    saveCurrentMembersAsGroup(groupNameInput.trim());
    setGroupNameInput('');
    setIsSavingGroup(false);
    showFeedback(t('groupSavedSuccess', locale));
  };

  const getGroupMemberKey = (groupId: string, memberIndex: number) => `${groupId}:${memberIndex}`;

  const getExistingMemberNames = () => new Set(uniqueBillMembers.map(member => normalizeString(member.name)));

  const getEligibleGroupMemberKeys = (groupId: string) => {
    const group = savedGroups.find(candidate => candidate.id === groupId);
    if (!group) return [];
    // Saved groups do not retain member IDs, so display names cannot establish identity.
    return group.members.reduce<string[]>((keys, member, index) => {
      const me = profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '';
      if (member.name.trim() && member.userId !== user?.id &&
          (!me || normalizeString(member.name) !== normalizeString(me))) keys.push(getGroupMemberKey(groupId, index));
      return keys;
    }, []);
  };

  const handleApplyGroup = (groupId: string, groupName: string) => {
    if (isReadOnly) return;
    applyGroupToBill(groupId);
    showFeedback(t('groupAppliedSuccess', locale, { name: groupName }));
  };

  const handleConfirmSelectedGroupMembers = () => {
    if (isReadOnly || selectedGroupMembers.size === 0) return;
    const existingNames = getExistingMemberNames();
    savedGroups.forEach(group => {
      group.members.forEach((groupMember, index) => {
        const key = getGroupMemberKey(group.id, index);
        const normalizedName = normalizeString(groupMember.name);
        if (!selectedGroupMembers.has(key) || !normalizedName || existingNames.has(normalizedName)) return;
        addMember(groupMember.name.trim());
        const addedMember = useBillStore.getState().currentBill?.members.slice(-1)[0];
        if (addedMember) {
          useBillStore.getState().updateMember(addedMember.id, {
            avatarColor: groupMember.avatarColor,
            userId: groupMember.userId,
            avatar_url: groupMember.avatar_url,
            bank_name: groupMember.bank_name,
            account_number: groupMember.account_number,
            account_holder: groupMember.account_holder,
            phone_number: groupMember.phone_number,
            russia_bank: groupMember.russia_bank,
            custom_qr_url: groupMember.custom_qr_url,
            russia_account_holder: groupMember.russia_account_holder,
            russia_qr_url: groupMember.russia_qr_url,
            bankInfo: groupMember.bankInfo,
          });
        }
        existingNames.add(normalizedName);
      });
    });
    setSelectedGroupMembers(new Set());
    showFeedback(t('groupMembersAddedSuccess', locale, { count: selectedGroupMembers.size }));
  };

  const showFeedback = (msg: string) => {
    setFeedbackMessage(msg);
    setTimeout(() => {
      setFeedbackMessage('');
    }, 2500);
  };

  const currentUserId = user?.id || profile?.id || 'member_me_default';

  return (
    <section className={`member-manager${neoPresentation ? ' member-manager-mobile' : ' card p-3 space-y-3 sm:p-4'}${desktopPresentation ? ' member-manager-desktop' : ''}`}>
      {mobilePresentation && (
        <header className="member-mobile-header">
          <div className="member-mobile-heading">
            <h1>{t('manageMembersScreen', locale)}</h1>
            <p>{currentBill.title || t('untitled', locale)}</p>
          </div>
          <button type="button" className="member-mobile-close" onClick={onClose} aria-label={t('close', locale)}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
      )}
      {!mobilePresentation && <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold tracking-tight">
            {t('membersTitle', locale, { count: uniqueBillMembers.length })}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{t('membersSubtitle', locale)}</p>
        </div>

        {!isReadOnly && uniqueBillMembers.length >= 2 && !isSavingGroup && (
          <button
            type="button"
            onClick={() => setIsSavingGroup(true)}
            className="btn btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1.5 shrink-0 text-accent border-accent/30 hover:border-accent cursor-pointer"
            title={t('saveCurrentAsGroup', locale)}
            aria-label={t('saveCurrentAsGroup', locale)}
          >
            <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('saveCurrentAsGroup', locale)}</span>
          </button>
        )}
      </div>}

      {/* Form tạo nhóm mới */}
      <AnimatePresence>
        {isSavingGroup && !isReadOnly && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleSaveGroup}
            className="member-manager-save flex items-center gap-2 p-2.5 rounded-xl bg-surface-2 border border-line overflow-hidden"
          >
            <input
              type="text"
              value={groupNameInput}
              onChange={(e) => setGroupNameInput(e.target.value)}
              placeholder={t('groupNamePlaceholder', locale)}
              aria-label={t('groupNamePlaceholder', locale)}
              className="field flex-1 min-w-0 text-sm py-1.5"
              autoFocus
            />
            <button
              type="submit"
              disabled={!groupNameInput.trim()}
              className="btn btn-primary text-xs py-1.5 px-3 shrink-0 cursor-pointer"
            >
              {t('saveGroupBtn', locale)}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSavingGroup(false);
                setGroupNameInput('');
              }}
              className="icon-btn shrink-0 cursor-pointer"
              title={t('cancelBtn', locale)}
              aria-label={t('cancelBtn', locale)}
            >
              <X className="w-4 h-4" />
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Thông báo phản hồi ngắn */}
      <AnimatePresence>
        {feedbackMessage && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-medium"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{feedbackMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Form thêm thành viên & Ô tìm kiếm gợi ý */}
      <div className={`relative${neoPresentation ? ' member-mobile-add' : ''}`}>
        {neoPresentation && <label className="member-mobile-label" htmlFor="member-add-input">{t('addSomeone', locale)}</label>}
        <form onSubmit={handleAddMember} hidden={isReadOnly} className={`flex gap-2${neoPresentation ? ' member-mobile-add-form' : ''}`}>
          <input
            id={neoPresentation ? 'member-add-input' : undefined}
            type="text"
            value={newMemberName}
            onChange={(event) => setNewMemberName(event.target.value)}
            placeholder={neoPresentation ? t('memberNameOrUsername', locale) : t('memberNamePlaceholder', locale)}
            aria-label={t('memberNamePlaceholder', locale)}
            className={`field flex-1 min-w-0 tracking-normal${neoPresentation ? ' member-mobile-input' : ''}`}
          />
          <button
            type="submit"
            className={`btn btn-primary shrink-0 cursor-pointer${neoPresentation ? ' member-mobile-add-button' : ''}`}
            aria-label={t('add', locale)}
            disabled={!newMemberName.trim()}
          >
            <Plus className="w-4 h-4 shrink-0" />
            {!neoPresentation && t('add', locale)}
          </button>
        </form>

        {/* Verified @username directory; only explicit selection creates a linked account. */}
        {!isReadOnly && /^@[a-z][a-z0-9_]{2,23}$/.test(newMemberName.trim().toLowerCase()) && (
          <div className="relative z-30 mt-2 space-y-1">
            {directoryLoading && <p className="px-2 py-1 text-xs text-ink-3">{locale === 'vi' ? 'Đang tìm tài khoản…' : locale === 'ru' ? 'Поиск аккаунтов…' : locale === 'zh' ? '正在搜索账号…' : 'Searching accounts…'}</p>}
            {directoryError && <p className="px-2 py-1 text-xs text-danger">{locale === 'vi' ? 'Chưa thể tìm tài khoản, thử lại sau.' : locale === 'ru' ? 'Поиск недоступен.' : locale === 'zh' ? '暂时无法搜索。' : 'Account search unavailable.'}</p>}
            {directoryAccounts.filter(candidate => candidate.id !== user?.id && !uniqueBillMembers.some(member => member.userId === candidate.id)).map(candidate => (
              <button
                key={`directory-${candidate.id}`}
                type="button"
                className="w-full flex items-center gap-2 rounded-lg border border-line p-2 text-left hover:bg-surface-2"
                onClick={() => { addVerifiedFriend(candidate); setDirectoryAccounts([]); }}
              >
                {candidate.avatar_url ? <img src={candidate.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" /> : <span className="h-8 w-8 rounded-full bg-accent-soft text-accent grid place-items-center">{candidate.name[0]?.toUpperCase() || '?'}</span>}
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{candidate.name}</span><span className="block text-xs text-ink-3">@{candidate.username} · {locale === 'vi' ? 'Tài khoản' : locale === 'ru' ? 'Аккаунт' : locale === 'zh' ? '账号' : 'Account'}</span></span>
                <Plus className="w-4 h-4 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Dropdown gợi ý tìm kiếm không dấu */}
        {!isReadOnly && newMemberName.trim() && !newMemberName.trim().startsWith('@') && (
          <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-line shadow-xl rounded-xl overflow-hidden z-20 max-h-52 overflow-y-auto">
            {(() => {
              const keyword = normalizeString(newMemberName);
              const existingNames = new Set(uniqueBillMembers.map((bm) => normalizeString(bm.name)));

              const filtered = candidateList.filter((m, index, self) => {
                const normName = normalizeString(m.name);
                if (!normName) return false;
                const matches = normName.includes(keyword) || ('username' in m && typeof m.username === 'string' && normalizeString(m.username).includes(keyword));
                const accountKey = 'userId' in m && m.userId ? m.userId : '';
                const isFirst = self.findIndex((other) => accountKey ? ('userId' in other && other.userId === accountKey) : (!('userId' in other) || !other.userId) && normalizeString(other.name) === normName) === index;
                const notInBill = !existingNames.has(normName) && !('userId' in m && m.userId && uniqueBillMembers.some(bm => bm.userId === m.userId));
                return matches && isFirst && notInBill;
              });

              if (filtered.length === 0) return null;

              return <>{filtered.map((matchedMember, idx) => (
                <button
                  key={`${matchedMember.name}_${idx}`}
                  type="button"
                  onClick={() => {
                    // A cloud friend has a verified profile UUID. Saved-group entries
                    // are suggestions, not proof of account ownership.
                    const verified = cloudFriends.find(f => f.id === matchedMember.userId);
                    if (verified) addVerifiedFriend(verified);
                    else addGuestByName(matchedMember.name);
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-surface-2 flex items-center justify-between gap-2 border-b border-line/40 last:border-b-0 text-xs transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {matchedMember.avatar_url ? (
                      <img
                        src={matchedMember.avatar_url}
                        alt={matchedMember.name}
                        className="w-6 h-6 rounded-full object-cover border border-line shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] text-white shrink-0 font-bold ${
                          matchedMember.avatarColor || 'bg-accent'
                        }`}
                      >
                        {matchedMember.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="font-medium truncate text-ink">{matchedMember.name}</span>
                      {'username' in matchedMember && typeof matchedMember.username === 'string' && matchedMember.username.trim() ? (
                        <span className="text-[11px] text-ink-3 truncate">@{matchedMember.username.replace(/^@/, '')}</span>
                      ) : null}
                    </span>
                  </div>
                  <span className="text-[10px] text-accent shrink-0 font-medium">
                    {cloudFriends.some(f => f.id === matchedMember.userId) ? (locale === 'ru' ? 'Аккаунт' : locale === 'vi' ? 'Tài khoản' : locale === 'zh' ? '账号' : 'Account') : t('addMemberToBillQuick', locale)}
                  </span>
                </button>
              ))}
                <button type="button" className="w-full px-3 py-2 text-left border-t border-line text-xs text-ink-2 hover:bg-surface-2"
                  onClick={() => addGuestByName()}>
                  {locale === 'ru' ? `Добавить гостя «${newMemberName.trim()}» (без аккаунта)` : locale === 'vi' ? `Thêm khách “${newMemberName.trim()}” (không liên kết tài khoản)` : locale === 'zh' ? `添加访客“${newMemberName.trim()}”（不关联账号）` : `Add guest “${newMemberName.trim()}” (no account link)`}
                </button>
              </>;
            })()}
          </div>
        )}
      </div>
        {!isReadOnly && newMemberName.trim() && !newMemberName.trim().startsWith('@') && directoryAccounts.length > 0 && (
          <button type="button" className="mt-1 px-2 py-1 text-xs text-ink-3 hover:text-ink underline" onClick={() => addGuestByName(newMemberName.trim().replace(/^@/, ''))}>
            {locale === 'vi' ? 'Thêm khách (không liên kết tài khoản)' : locale === 'ru' ? 'Добавить гостя без аккаунта' : locale === 'zh' ? '添加访客（不关联账号）' : 'Add as guest (not linked)'}
          </button>
        )}
      {neoPresentation && <p className="member-mobile-helper">{t('guestHelper', locale)}</p>}

      {neoPresentation && savedGroups.length > 0 && (
        <button type="button" className="member-mobile-groups-trigger" onClick={() => setGroupsExpanded(value => !value)} aria-expanded={groupsExpanded}>
          <span>{t('savedGroupsShortcut', locale)}</span><span aria-hidden="true">›</span>
        </button>
      )}
      {neoPresentation && groupsExpanded && savedGroups.length > 0 && <div className="member-mobile-groups">{savedGroups.map(group => {
        const isExpanded = expandedGroupIds.has(group.id);
        const eligibleKeys = getEligibleGroupMemberKeys(group.id);
        const selectedEligibleCount = eligibleKeys.filter(key => selectedGroupMembers.has(key)).length;
        return <section className="member-mobile-group" key={group.id}>
          <button type="button" className="member-mobile-group-row" onClick={() => setExpandedGroupIds(previous => {
            const next = new Set(previous);
            if (next.has(group.id)) next.delete(group.id); else next.add(group.id);
            return next;
          })} aria-expanded={isExpanded}>
            <Users className="member-mobile-group-icon" aria-hidden="true" />
            <span className="member-mobile-group-name">{group.name}</span>
            <span className="member-mobile-group-count">{group.members.length}</span>
            {isExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </button>
          {isExpanded && <div className="member-mobile-group-members">
            <div className="member-mobile-group-actions">
              <button type="button" onClick={() => setSelectedGroupMembers(previous => new Set([...previous, ...eligibleKeys]))} disabled={isReadOnly || selectedEligibleCount === eligibleKeys.length}>{t('selectAll', locale)}</button>
              <button type="button" onClick={() => setSelectedGroupMembers(previous => {
                const next = new Set(previous);
                eligibleKeys.forEach(key => next.delete(key));
                return next;
              })} disabled={isReadOnly || selectedEligibleCount === 0}>{t('deselectAll', locale)}</button>
            </div>
            {group.members.map((groupMember, index) => {
              const key = getGroupMemberKey(group.id, index);
              const isSelected = selectedGroupMembers.has(key);
              const isExisting = !eligibleKeys.includes(key);
              return <label className={`member-mobile-group-member${isExisting ? ' is-existing' : ''}`} key={key}>
                <Avatar name={groupMember.name} avatarUrl={groupMember.avatar_url} avatarColor={groupMember.avatarColor} size="sm" />
                <span className="member-mobile-group-member-name">{groupMember.name}</span>
                <input type="checkbox" checked={isSelected} disabled={isReadOnly || isExisting} onChange={() => setSelectedGroupMembers(previous => {
                  const next = new Set(previous);
                  if (next.has(key)) next.delete(key); else next.add(key);
                  return next;
                })} />
              </label>;
            })}
          </div>}
        </section>;
      })}</div>}
      {neoPresentation && groupsExpanded && savedGroups.length > 0 && <button type="button" className="member-mobile-import" onClick={handleConfirmSelectedGroupMembers} disabled={isReadOnly || selectedGroupMembers.size === 0}>{t('groupMembersAddAction', locale, { count: selectedGroupMembers.size })}</button>}

      {/* Danh sách thành viên hiện tại của Bill */}
      {uniqueBillMembers.length === 0 ? (
        <p className="text-center py-3 text-sm text-ink-3">
          {t('noMembers', locale)} {t('addPeopleStart', locale)}
        </p>
      ) : (
        <>
        {neoPresentation && <h2 className="member-mobile-list-title">{t('membersListTitle', locale)}</h2>}
        <ul className={neoPresentation ? 'member-mobile-list' : 'space-y-1.5'}>
          <AnimatePresence initial={false}>
            {uniqueBillMembers.map((member) => {
              const isPayer = currentBill.paidByMemberId === member.id;
              const isMe = member.id === currentUserId || member.id === 'member_me_default' || Boolean(user?.id && member.userId === user.id);
              const displayName = isMe && profile?.display_name ? profile.display_name : member.name;

              return (
                <motion.li
                  key={member.id}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className={`member-manager-item${neoPresentation ? ' member-mobile-item' : ''}`}
                >
                  <div className={`member-manager-row${neoPresentation ? ' member-mobile-row' : ''} ${isPayer ? 'member-manager-row-payer' : ''}`}>
                    <div className="shrink-0">
                      <Avatar member={member} size={neoPresentation ? 'lg' : 'md'} className="member-manager-avatar" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="member-manager-name text-sm font-semibold">{displayName}</p>
                      {isPayer ? (
                        <p className={`member-manager-payer text-xs font-medium text-accent${neoPresentation ? ' member-mobile-payer' : ''}`}>{t('payer', locale)}</p>
                      ) : member.userId ? (
                        <p className="text-xs text-emerald-600 dark:text-emerald-400">{locale === 'ru' ? 'Аккаунт привязан' : locale === 'vi' ? 'Đã liên kết tài khoản' : locale === 'zh' ? '已关联账号' : 'Account linked'}</p>
                      ) : member.bankInfo ? (
                        <p className="text-xs text-ink-3 truncate num">{member.bankInfo}</p>
                      ) : null}
                    </div>
                    {!isReadOnly && !isMe && !member.userId && cloudFriends.length > 0 && (
                      <button type="button" className="btn btn-secondary text-[11px] px-2 py-1"
                        title={locale === 'ru' ? 'Привязать аккаунт' : locale === 'vi' ? 'Liên kết tài khoản' : locale === 'zh' ? '关联账号' : 'Link account'}
                        onClick={() => { setAccountQuery(''); setLinkingMemberId(previous => previous === member.id ? null : member.id); }}
                        aria-expanded={linkingMemberId === member.id}>
                        <Link2 className="h-4 w-4"/><span className="hidden sm:inline">{locale === 'ru' ? 'Привязать' : locale === 'vi' ? 'Liên kết' : locale === 'zh' ? '关联' : 'Link'}</span>
                      </button>
                    )}
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => updatePayer(member.id)}
                        aria-pressed={isPayer}
                        className={`icon-btn shrink-0 cursor-pointer ${isPayer ? 'bg-accent-soft text-accent' : ''}`}
                        title={isPayer ? t('payer', locale) : t('setPayerFor', locale, { name: displayName })}
                        aria-label={isPayer ? t('payer', locale) : t('setPayerFor', locale, { name: displayName })}
                      >
                        <Crown className="w-4 h-4" />
                      </button>
                    )}
                    {!isReadOnly && !isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          if (currentBill.mode === 'TIMELINE' && (currentBill.expenses || []).some(expense => expense.payerId === member.id)) {
                            showFeedback(locale === 'ru' ? 'Сначала смените плательщика этого этапа.' : locale === 'vi' ? 'Hãy đổi người trả trước của chặng trước khi xóa.' : locale === 'zh' ? '请先更改该阶段的付款人。' : 'Change the stage payer before removing this member.');
                            return;
                          }
                          setMemberToRemove({ id: member.id, name: displayName });
                        }}
                        className={neoPresentation ? 'member-mobile-remove' : 'icon-btn shrink-0 hover:bg-danger-soft hover:text-danger cursor-pointer'}
                        title={t('removeMember', locale)}
                        aria-label={`${t('removeMember', locale)}: ${displayName}`}
                      >
                        {mobilePresentation ? <Trash2 className="w-4 h-4" /> : neoPresentation ? t('removeMember', locale) : <Trash2 className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                  {linkingMemberId === member.id && !isReadOnly && (
                    <div className="p-3 rounded-xl border border-line bg-surface-2 mt-2 space-y-2 text-xs">
                      <p className="font-semibold text-ink">
                        {locale === 'ru' ? `Выберите настоящий аккаунт для ${displayName}. Не по имени автоматически.` : locale === 'vi' ? `Chọn tài khoản thật của ${displayName}. Không tự đoán theo tên.` : locale === 'zh' ? `为 ${displayName} 手动选择真实账号。` : `Choose the actual account for ${displayName}. No automatic name matching.`}
                      </p>
                      <input
                        type="search"
                        className="field w-full text-sm"
                        value={accountQuery}
                        onChange={event => setAccountQuery(event.target.value)}
                        placeholder={locale === 'ru' ? 'Поиск подтверждённого друга…' : locale === 'vi' ? 'Tìm bạn bè đã xác minh…' : locale === 'zh' ? '搜索已验证好友…' : 'Search verified friends…'}
                        aria-label={locale === 'ru' ? 'Поиск аккаунта' : locale === 'vi' ? 'Tìm tài khoản' : locale === 'zh' ? '搜索账号' : 'Search account'}
                      />
                      <div className="max-h-36 overflow-auto grid gap-1">
                        {accountQuery.trim().length > 0 && cloudFriends.filter(candidate => normalizeString(candidate.name).includes(normalizeString(accountQuery)) && !uniqueBillMembers.some(other => other.id !== member.id && other.userId === candidate.id)).map(candidate => (
                          <button key={candidate.id} type="button" className="flex items-center gap-2 p-2 rounded-lg border border-line bg-surface hover:border-accent text-left"
                            onClick={() => {
                              const confirmation = locale === 'ru' ? `Связать ${displayName} с аккаунтом ${candidate.name}?` : locale === 'vi' ? `Liên kết ${displayName} với tài khoản ${candidate.name}?` : locale === 'zh' ? `将 ${displayName} 关联到 ${candidate.name} 的账号？` : `Link ${displayName} to ${candidate.name}'s account?`;
                              if (!window.confirm(confirmation)) return;
                              useBillStore.getState().updateMember(member.id, {
                                userId: candidate.id,
                                avatar_url: candidate.avatar_url || member.avatar_url,
                                bank_name: candidate.bank_name || '', account_number: candidate.account_number || '',
                                account_holder: candidate.accountHolder || '', phone_number: candidate.phone_number || '',
                                russia_bank: candidate.russia_bank || '', russia_account_holder: candidate.russia_account_holder || '',
                                russia_qr_url: candidate.russia_qr_url || '', custom_qr_url: candidate.custom_qr_url || '',
                              });
                              setLinkingMemberId(null);
                              showFeedback(locale === 'ru' ? 'Аккаунт связан' : locale === 'vi' ? 'Đã liên kết tài khoản' : locale === 'zh' ? '账号已关联' : 'Account linked');
                            }}>
                            {candidate.avatar_url ? <img className="h-7 w-7 rounded-full object-cover" src={candidate.avatar_url} alt="" /> : <span className="h-7 w-7 rounded-full bg-accent-soft text-accent grid place-items-center">{candidate.name[0]}</span>}
                            <span>{candidate.name}</span>
                          </button>
                        ))}
                      </div>
                      {!accountQuery.trim() && <p className="text-ink-3">{locale === 'ru' ? 'Введите имя аккаунта, чтобы выбрать его явно.' : locale === 'vi' ? 'Gõ tên tài khoản để chủ động chọn đúng người.' : locale === 'zh' ? '输入账号名称后选择。' : 'Type an account name to choose explicitly.'}</p>}
                    </div>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
        </>
      )}

      {/* Danh sách các nhóm bạn đã lưu */}
      {!neoPresentation && savedGroups && savedGroups.length > 0 && (
        <div className="pt-3 border-t border-line/60 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-3"><Users className="w-3.5 h-3.5 shrink-0" /><span>{t('groupsTitle', locale)}</span></div>
          <div className="flex flex-wrap gap-2">
            {savedGroups.map(group => <div key={group.id} className="group max-w-full inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg bg-surface-2 hover:bg-surface-3 border border-line text-xs transition-colors">
              {!isReadOnly && <button type="button" onClick={() => handleApplyGroup(group.id, group.name)} className="inline-flex items-center gap-1.5 min-w-0 text-left text-ink hover:text-accent transition-colors cursor-pointer" title={t('applyGroupTitle', locale)}><span className="font-medium truncate max-w-[120px] sm:max-w-[160px]">{group.name}</span><span className="text-[10px] text-ink-3 shrink-0 bg-surface-1 px-1.5 py-0.5 rounded-full border border-line/50">{group.members.length}</span></button>}
              {!isReadOnly && <button type="button" onClick={event => { event.stopPropagation(); deleteGroup(group.id); }} className="p-1 rounded text-ink-3 hover:text-danger hover:bg-danger-soft transition-colors shrink-0 cursor-pointer" title={t('deleteGroupTitle', locale)} aria-label={`${t('deleteGroupTitle', locale)}: ${group.name}`}><Trash2 className="w-3 h-3" /></button>}
            </div>)}
          </div>
        </div>
      )}
      {mobilePresentation && <footer className="member-mobile-footer"><button type="button" onClick={onClose}>{t('done', locale)}</button></footer>}
      {memberToRemove && <div className="member-remove-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setMemberToRemove(null); }}><section className="member-remove-dialog" role="alertdialog" aria-modal="true" aria-labelledby="member-remove-title" aria-describedby="member-remove-message"><h2 id="member-remove-title">{t('removeMemberConfirmTitle', locale)}</h2><p id="member-remove-message">{t('removeMemberConfirmMessage', locale, { name: memberToRemove.name })}</p><div><button type="button" className="btn btn-secondary" onClick={() => setMemberToRemove(null)}>{t('cancelBtn', locale)}</button><button type="button" className="btn btn-primary" onClick={() => { removeMember(memberToRemove.id); setMemberToRemove(null); }}>{t('removeMember', locale)}</button></div></section></div>}
    </section>
  );
}
