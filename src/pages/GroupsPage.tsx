import { PipEmptyArtwork } from '../components/mascot/PipEmptyArtwork';
import './GroupsPage.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, Plus, Search, Trash2, UserPlus, Users, X, ImagePlus, Pencil, LogOut, Camera } from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import { useLocale, t } from '../hooks/useLocale';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useProfileStore } from '../store/useProfileStore';
import { useBillStore } from '../store/useBillStore';
import type { Member } from '../types/bill';
import { uploadProfileImage } from '../lib/storage';
import { captureIdentitySession } from '../lib/accountIdentity';
import { getCachedFriendProfiles, getCachedFriendships, invalidateSocialCache } from '../lib/socialCache';
import { sendFriendRequest, respondFriendRequest, removeFriendship, friendshipErrorMessage } from '../lib/friendshipService';

interface FriendProfile {
  id: string;
  email: string;
  display_name: string;
  avatar_url?: string;
  friendship_id: string;
  friend_id?: string;
}

type PendingRequest = {
  id: string;
  email: string;
};

export function GroupsPage(_props: { onBack: () => void }) {
  const { savedGroups, saveCurrentMembersAsGroup, deleteGroup, removeMemberFromGroup, addMemberToGroup, updateGroupDetails, fetchUserGroups, syncError } = useBillStore();
  const { user } = useAuthStore();
  const profile = useProfileStore(state => state.profile);
  const { locale } = useLocale();

  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [pending, setPending] = useState<PendingRequest[]>([]);
  const [friendEmail, setFriendEmail] = useState('');
  const [friendSearch, setFriendSearch] = useState('');
  const [groupSearch, setGroupSearch] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const currentUserMember: Omit<Member, 'id'> = {
    name: profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'Tôi',
    avatarColor: 'bg-blue-500',
    avatar_url: profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '',
  };
  const [openGroupIds, setOpenGroupIds] = useState<string[]>([]);
  const [activeView, setActiveView] = useState<'groups' | 'friends'>('groups');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [memberEntry, setMemberEntry] = useState('');
  const [guestNames, setGuestNames] = useState<string[]>([]);
  const [groupGuestInputs, setGroupGuestInputs] = useState<Record<string, string>>({});
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [pendingGroupPhoto, setPendingGroupPhoto] = useState<File | null>(null);
  const [pendingGroupPhotoPreview, setPendingGroupPhotoPreview] = useState('');
  const [clearGroupPhoto, setClearGroupPhoto] = useState(false);
  const [groupSaving, setGroupSaving] = useState(false);
  const groupSaveRef = useRef(false);
  const groupOperationRef = useRef(0);
  const groupPhotoRef = useRef(0);
  const groupOwnerRef = useRef(user?.id);
  const [groupRemovalId, setGroupRemovalId] = useState<string | null>(null);
  const [memberRemoval, setMemberRemoval] = useState<{ groupId: string; memberName: string } | null>(null);
  const [friendRemoval, setFriendRemoval] = useState<FriendProfile | null>(null);
  const [friendMutationKeys, setFriendMutationKeys] = useState<Set<string>>(() => new Set());
  const friendMutationKeysRef = useRef(new Set<string>());
  const friendsLoadGeneration = useRef(0);
  const mountedRef = useRef(true);
  const friendsOwnerId = useRef(user?.id);

  const operationKey = (operation: string, id: string) => `${operation}:${id}`;
  const beginFriendMutation = (key: string) => {
    if (friendMutationKeysRef.current.has(key)) return false;
    friendMutationKeysRef.current.add(key);
    setFriendMutationKeys(new Set(friendMutationKeysRef.current));
    return true;
  };
  const endFriendMutation = (key: string) => {
    friendMutationKeysRef.current.delete(key);
    if (mountedRef.current) setFriendMutationKeys(new Set(friendMutationKeysRef.current));
  };

  const groupForm = {
    vi: { create: 'Tạo nhóm mới', edit: 'Chỉnh sửa nhóm', photo: 'Ảnh hoặc biểu tượng nhóm', upload: 'Chọn ảnh nhóm', default: 'Dùng biểu tượng mặc định', optional: 'Ảnh không bắt buộc · PNG/JPG/WebP, tối đa 2 MB', save: 'Lưu thay đổi', createAction: 'Tạo nhóm', cancel: 'Hủy', photoFail: 'Không thể tải ảnh nhóm lên. Nhóm chưa được lưu.', note: 'Đổi tên và ảnh không làm thay đổi hóa đơn hoặc số dư.', leave: 'Rời nhóm đã lưu', confirmTitle: 'Bỏ nhóm khỏi danh sách?', confirmBody: 'Nhóm sẽ được xóa khỏi danh sách đã lưu của riêng tài khoản này. Hóa đơn và dữ liệu của người khác không bị xóa.', confirm: 'Bỏ khỏi danh sách', preview: 'Xem trước', change: 'Chỉnh sửa', defaultName: 'Nhóm chưa đặt tên' },
    en: { create: 'Create a group', edit: 'Edit group', photo: 'Group photo or icon', upload: 'Choose group photo', default: 'Use default icon', optional: 'Optional · PNG/JPG/WebP, max 2 MB', save: 'Save changes', createAction: 'Create group', cancel: 'Cancel', photoFail: 'Could not upload the group photo. Group not saved.', note: 'Changing name and photo does not alter bills or balances.', leave: 'Leave saved group', confirmTitle: 'Remove saved group?', confirmBody: 'This only removes the group from your saved list. Other accounts and shared bills are not deleted.', confirm: 'Remove from my list', preview: 'Preview', change: 'Edit', defaultName: 'Unnamed group' },
    ru: { create: 'Создать группу', edit: 'Изменить группу', photo: 'Фото или значок группы', upload: 'Выбрать фото группы', default: 'Оставить стандартный значок', optional: 'Необязательно · PNG/JPG/WebP до 2 МБ', save: 'Сохранить', createAction: 'Создать группу', cancel: 'Отмена', photoFail: 'Не удалось загрузить фото. Группа не сохранена.', note: 'Изменение названия и фото не влияет на счета и балансы.', leave: 'Покинуть сохранённую группу', confirmTitle: 'Убрать группу из списка?', confirmBody: 'Группа исчезнет только из вашего списка. Общие счета и данные других пользователей не удаляются.', confirm: 'Убрать из моего списка', preview: 'Предпросмотр', change: 'Изменить', defaultName: 'Группа без названия' },
    zh: { create: '创建群组', edit: '编辑群组', photo: '群组照片或图标', upload: '选择群组照片', default: '使用默认图标', optional: '可选 · PNG/JPG/WebP，最大2MB', save: '保存更改', createAction: '创建群组', cancel: '取消', photoFail: '无法上传群组照片，群组未保存。', note: '更改名称和照片不会更改账单或余额。', leave: '离开已保存的群组', confirmTitle: '从列表移除群组？', confirmBody: '仅从你的已保存列表中移除，不会删除其他账户或共享账单的数据。', confirm: '从我的列表移除', preview: '预览', change: '编辑', defaultName: '未命名群组' },
  }[locale];

  const resetGroupPhoto = () => {
    groupPhotoRef.current += 1;
    setPendingGroupPhoto(null); setPendingGroupPhotoPreview(''); setClearGroupPhoto(false);
  };
  const cancelGroupSave = () => {
    groupOperationRef.current += 1;
    groupSaveRef.current = false;
    setGroupSaving(false);
  };
  const closeCreateGroup = () => { cancelGroupSave(); resetGroupPhoto(); setShowCreateModal(false); };
  const closeEditGroup = () => { cancelGroupSave(); resetGroupPhoto(); setEditingGroupId(null); };
  useLayoutEffect(() => {
    if (groupOwnerRef.current !== user?.id) {
      groupOwnerRef.current = user?.id;
      groupSaveRef.current = false;
      setGroupSaving(false);
      setShowCreateModal(false); setEditingGroupId(null);
      setPendingGroupPhoto(null); setPendingGroupPhotoPreview(''); setClearGroupPhoto(false);
      setMessage('');
    }
    return () => { groupOperationRef.current += 1; groupPhotoRef.current += 1; };
  }, [user?.id]);
  const beginGroupSave = () => {
    const identity = captureIdentitySession();
    const owner = user?.id;
    if (groupSaveRef.current || identity.owner !== owner || !identity.current() || useAuthStore.getState().isTransitioning) return null;
    const operation = ++groupOperationRef.current;
    groupSaveRef.current = true;
    setGroupSaving(true);
    return {
      current: () => groupOperationRef.current === operation && identity.current() && !useAuthStore.getState().isTransitioning,
      finish: () => {
        if (groupOperationRef.current !== operation) return;
        groupSaveRef.current = false;
        setGroupSaving(false);
      },
    };
  };
  const chooseGroupPhoto = (file?: File) => {
    if (!file || groupSaveRef.current) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size === 0 || file.size > 2 * 1024 * 1024) {
      setMessage(locale === 'vi' ? 'Chỉ hỗ trợ ảnh PNG/JPG/WebP dưới 2 MB.' : locale === 'ru' ? 'Поддерживаются только PNG/JPG/WebP до 2 МБ.' : locale === 'zh' ? '仅支持2MB以下的PNG/JPG/WebP图片。' : 'Only PNG/JPG/WebP images under 2 MB are supported.');
      return;
    }
    const identity = captureIdentitySession();
    if (identity.owner !== user?.id || !identity.current()) return;
    const selection = ++groupPhotoRef.current;
    setPendingGroupPhoto(file); setPendingGroupPhotoPreview(''); setClearGroupPhoto(false);
    const reader = new FileReader();
    reader.onload = () => {
      if (groupPhotoRef.current === selection && identity.current()) {
        setPendingGroupPhotoPreview(String(reader.result || ''));
      }
    };
    reader.readAsDataURL(file);
  };
  const showCreateGroup = () => { cancelGroupSave(); resetGroupPhoto(); setNewGroupName(''); setMemberEntry(''); setGuestNames([]); setSelectedFriendIds([]); setShowCreateModal(true); };
  const showEditGroup = (groupId: string) => {
    const group = savedGroups.find(g => g.id === groupId);
    if (!group) return;
    cancelGroupSave(); resetGroupPhoto(); setEditGroupName(group.name); setEditingGroupId(group.id);
  };
  const handleSaveGroupEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingGroupId || !editGroupName.trim() || groupSaving) return;
    const operation = beginGroupSave();
    if (!operation) return;
    try {
      let avatarUrl: string | undefined;
      if (pendingGroupPhoto) {
        const uploaded = await uploadProfileImage(pendingGroupPhoto, `group_${editingGroupId}`);
        if (!operation.current()) return;
        if (!uploaded) throw new Error('Empty image URL');
        avatarUrl = uploaded;
      } else if (clearGroupPhoto) avatarUrl = '';
      if (!operation.current()) return;
      updateGroupDetails(editingGroupId, { name: editGroupName.trim(), ...(avatarUrl !== undefined ? { avatar_url: avatarUrl } : {}) });
      setEditingGroupId(null); resetGroupPhoto();
    } catch { if (operation.current()) setMessage(groupForm.photoFail); }
    finally { operation.finish(); }
  };


  const loadFriends = useCallback(async () => {
    if (!user || !supabase) return;
    const requestedUserId = user.id;
    const generation = ++friendsLoadGeneration.current;
    const isCurrentRequest = () => mountedRef.current && friendsLoadGeneration.current === generation && useAuthStore.getState().user?.id === requestedUserId;
    setLoading(true);
    try {
      const data = await getCachedFriendships();
      if (!isCurrentRequest()) return;

      const incoming: PendingRequest[] = [];
      const accepted: { id: string; friendshipId: string; email: string }[] = [];

      for (const f of data ?? []) {
        if (
          f.status === 'pending' &&
          (f.friend_email?.toLowerCase() === user.email?.toLowerCase() || f.friend_id === user.id)
        ) {
          incoming.push({ id: f.id, email: f.friend_email });
        }
        if (f.status === 'accepted') {
          accepted.push({
            id: f.user_id === user.id ? f.friend_id : f.user_id,
            friendshipId: f.id,
            email: f.user_id === user.id ? f.friend_email : user.email || f.friend_email,
          });
        }
      }
      setPending(incoming);

      const ids = accepted.map((x) => x.id).filter(Boolean);
      const allProfiles = ids.length ? await getCachedFriendProfiles() : [];
      if (!isCurrentRequest()) return;
      const idSet = new Set(ids);
      const profiles = allProfiles.filter((profile) => idSet.has(profile.id));
      const profileMap = new Map(profiles.map((p) => [p.id, p]));
      setFriends(accepted.map((x) => {
        const p = profileMap.get(x.id);
        return {
          id: x.id,
          email: x.email,
          friendship_id: x.friendshipId,
          display_name: p?.display_name || x.email.split('@')[0],
          avatar_url: p?.avatar_url ?? undefined,
        };
      }));
    } catch {
      if (isCurrentRequest()) setMessage(t('unableLoadFriends', locale));
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [user, locale]);

  useEffect(() => {
    mountedRef.current = true;
    if (friendsOwnerId.current !== user?.id) {
      friendsOwnerId.current = user?.id;
      setFriends([]);
      setPending([]);
    }
    if (!user) setLoading(false);

    void loadFriends();
    return () => {
      mountedRef.current = false;
      friendsLoadGeneration.current++;
    };
  }, [loadFriends]);

  useEffect(() => {
    if (user) void fetchUserGroups();
  }, [user?.id, fetchUserGroups]);

  const uniqueFriends = useMemo(
    () => Array.from(new Map(friends.map((f) => [f.friend_id || f.email || f.id, f])).values()),
    [friends]
  );

  const filteredFriends = useMemo(() => {
    return uniqueFriends.filter((f) =>
      `${f.display_name} ${f.email}`.toLowerCase().includes(friendSearch.toLowerCase())
    );
  }, [uniqueFriends, friendSearch]);

  const filteredGroups = useMemo(() => {
    return savedGroups.filter((g) =>
      g.name.toLowerCase().includes(groupSearch.toLowerCase())
    );
  }, [savedGroups, groupSearch]);

  // Reuse the same friend identity/payment fields for both create and edit flows.
  // Manual names are kept as local members; choosing a suggestion preserves the account avatar.
  const memberFromFriend = (friend: FriendProfile): Omit<Member, 'id'> => ({
    name: friend.display_name,
    userId: friend.id,
    avatarColor: 'bg-emerald-500',
    avatar_url: friend.avatar_url,
  });

  const memberSuggestions = useMemo(() => {
    const term = memberEntry.trim().toLocaleLowerCase();
    if (!term) return [];
    return uniqueFriends.filter(friend =>
      `${friend.display_name} ${friend.email}`.toLocaleLowerCase().includes(term) &&
      !selectedFriendIds.includes(friend.id) &&
      friend.display_name.toLocaleLowerCase() !== currentUserMember.name.toLocaleLowerCase() &&
      !guestNames.some(name => name.toLocaleLowerCase() === friend.display_name.toLocaleLowerCase())
    ).slice(0, 4);
  }, [memberEntry, uniqueFriends, selectedFriendIds, currentUserMember.name, guestNames]);

  const selectMemberFriend = (friend: FriendProfile) => {
    if (!selectedFriendIds.includes(friend.id)) setSelectedFriendIds(ids => [...ids, friend.id]);
    setMemberEntry('');
  };

  const addMemberEntry = () => {
    const name = memberEntry.trim();
    if (!name || name.toLocaleLowerCase() === currentUserMember.name.toLocaleLowerCase()) return;
    const exact = uniqueFriends.find(friend =>
      friend.display_name.toLocaleLowerCase() === name.toLocaleLowerCase() ||
      friend.email.toLocaleLowerCase() === name.toLocaleLowerCase()
    );
    if (exact) {
      selectMemberFriend(exact);
      return;
    }
    if (!guestNames.some(entry => entry.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setGuestNames(names => [...names, name]);
    }
    setMemberEntry('');
  };

  const savedGroupSuggestions = (groupId: string) => {
    const term = (groupGuestInputs[groupId] || '').trim().toLocaleLowerCase();
    const group = savedGroups.find(entry => entry.id === groupId);
    if (!term || !group) return [];
    return uniqueFriends.filter(friend =>
      `${friend.display_name} ${friend.email}`.toLocaleLowerCase().includes(term) &&
      !group.members.some(member => member.userId === friend.id || member.name.toLocaleLowerCase() === friend.display_name.toLocaleLowerCase())
    ).slice(0, 4);
  };

  const addSavedGroupFriend = (groupId: string, friend: FriendProfile) => {
    const group = savedGroups.find(entry => entry.id === groupId);
    if (!group || group.members.some(member => member.userId === friend.id || member.name.toLocaleLowerCase() === friend.display_name.toLocaleLowerCase())) return;
    addMemberToGroup(groupId, memberFromFriend(friend));
    setGroupGuestInputs(previous => ({ ...previous, [groupId]: '' }));
  };

  const addMemberToSavedGroup = (groupId: string) => {
    const name = (groupGuestInputs[groupId] || '').trim();
    const group = savedGroups.find(entry => entry.id === groupId);
    if (!name || !group) return;
    const matches = uniqueFriends.filter(friend => friend.display_name.toLocaleLowerCase() === name.toLocaleLowerCase() || friend.email.toLocaleLowerCase() === name.toLocaleLowerCase());
    // Never link an ambiguous display name to an account automatically.
    const exact = matches.length === 1 ? matches[0] : undefined;
    const member = exact ? memberFromFriend(exact) : { name, avatarColor: 'bg-blue-500' };
    if (group.members.some(existing => existing.userId && existing.userId === exact?.id || existing.name.toLocaleLowerCase() === member.name.toLocaleLowerCase())) return;
    addMemberToGroup(groupId, member);
    setGroupGuestInputs(previous => ({ ...previous, [groupId]: '' }));
  };

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || groupSaving) return;
    const finalGuestNames = [...guestNames];
    const draft = memberEntry.trim();
    const exact = uniqueFriends.find(friend => friend.display_name.toLocaleLowerCase() === draft.toLocaleLowerCase() || friend.email.toLocaleLowerCase() === draft.toLocaleLowerCase());
    const finalFriendIds = [...selectedFriendIds];
    if (draft && exact && !finalFriendIds.includes(exact.id)) finalFriendIds.push(exact.id);
    if (draft && !exact && !finalGuestNames.some(name => name.toLocaleLowerCase() === draft.toLocaleLowerCase())) finalGuestNames.push(draft);

    const membersToSave: Omit<Member, 'id'>[] = [
      currentUserMember,
      ...finalGuestNames.filter(name => name.toLocaleLowerCase() !== currentUserMember.name.toLocaleLowerCase()).map(name => ({ name, avatarColor: 'bg-blue-500' })),
      ...finalFriendIds.map(id => uniqueFriends.find(friend => friend.id === id)).filter((friend): friend is FriendProfile => Boolean(friend)).map(memberFromFriend),
    ].filter((member, index, all) => all.findIndex(entry => entry.name.toLocaleLowerCase() === member.name.toLocaleLowerCase()) === index);

    const operation = beginGroupSave();
    if (!operation) return;
    try {
      let imageUrl: string | undefined;
      if (pendingGroupPhoto) {
        const uploaded = await uploadProfileImage(pendingGroupPhoto, `group_${Date.now()}`);
        if (!operation.current()) return;
        if (!uploaded) throw new Error('Empty image URL');
        imageUrl = uploaded;
      }
      if (!operation.current()) return;
      saveCurrentMembersAsGroup(newGroupName.trim(), membersToSave, imageUrl);
      setNewGroupName(''); setSelectedFriendIds([]); setMemberEntry(''); setGuestNames([]); resetGroupPhoto(); setShowCreateModal(false);
    } catch { if (operation.current()) setMessage(groupForm.photoFail); }
    finally { operation.finish(); }
  };

  const handleSendRequest = async (e: FormEvent) => {
    e.preventDefault();
    const email = friendEmail.trim().toLowerCase();
    if (!email || !user || !supabase) return;
    const mutationKey = operationKey('invite', `${user.id}:${email}`);
    if (!beginFriendMutation(mutationKey)) return;

    try {
      if (email === user.email?.toLowerCase()) {
        setMessage(t('cannotInviteSelf', locale));
        return;
      }
      await sendFriendRequest(email);
      if (!mountedRef.current || useAuthStore.getState().user?.id !== user.id) return;
      invalidateSocialCache();
      setMessage(t('friendRequestSent', locale));
      setFriendEmail('');
      void loadFriends();
    } catch (error) {
      if (mountedRef.current && useAuthStore.getState().user?.id === user.id) setMessage(friendshipErrorMessage(error, locale));
    } finally {
      endFriendMutation(mutationKey);
    }
  };

  const handleRespond = async (id: string, status: 'accepted' | 'rejected') => {
    if (!supabase || !user) return;
    const mutationKey = operationKey('respond', id);
    if (!beginFriendMutation(mutationKey)) return;
    try {
      await respondFriendRequest(id, status);
      if (!mountedRef.current || useAuthStore.getState().user?.id !== user.id) return;
      invalidateSocialCache();
      void loadFriends();
    } catch (error) {
      if (mountedRef.current && useAuthStore.getState().user?.id === user.id) setMessage(friendshipErrorMessage(error, locale));
    } finally {
      endFriendMutation(mutationKey);
    }
  };

  const handleRemoveFriend = async (friendshipId: string) => {
    if (!supabase || !user) return;
    const mutationKey = operationKey('remove', friendshipId);
    if (!beginFriendMutation(mutationKey)) return;
    try {
      await removeFriendship(friendshipId);
      if (!mountedRef.current || useAuthStore.getState().user?.id !== user.id) return;
      invalidateSocialCache();
      void loadFriends();
      setFriendRemoval(null);
    } catch (error) {
      if (mountedRef.current && useAuthStore.getState().user?.id === user.id) setMessage(friendshipErrorMessage(error, locale));
    } finally {
      endFriendMutation(mutationKey);
    }
  };

  const ui = {
    vi: { eyebrow: 'CỘNG ĐỒNG', subtitle: 'Những người bạn và nhóm chi tiêu của bạn', groups: 'Nhóm đã lưu', friends: 'Bạn bè', groupsCount: 'nhóm', friendsCount: 'bạn bè', members: 'thành viên', searchGroups: 'Tìm nhóm...', searchFriends: 'Tìm bạn bè...', removeGroup: 'Xóa nhóm', removeMember: 'Xóa thành viên', groupEmpty: 'Chưa có nhóm nào', groupEmptyHint: 'Tạo một nhóm để sử dụng lại thành viên khi chia hóa đơn.', friendEmpty: 'Chưa tìm thấy bạn bè', syncFail: 'Không thể đồng bộ nhóm lên cloud. Dữ liệu cục bộ đã được giữ lại.', addGuest: 'Thêm khách bằng tên', guestPlaceholder: 'Tên khách...', createGroup: 'Tạo nhóm mới', apply: 'Dùng nhóm này', pending: 'Yêu cầu đang chờ', invite: 'Mời bạn bè', dismiss: 'Đóng' },
    en: { eyebrow: 'YOUR CIRCLE', subtitle: 'Your people and shared-expense groups, together', groups: 'Saved groups', friends: 'Friends', groupsCount: 'groups', friendsCount: 'friends', members: 'members', searchGroups: 'Search groups...', searchFriends: 'Search friends...', removeGroup: 'Delete group', removeMember: 'Remove member', groupEmpty: 'No groups yet', groupEmptyHint: 'Create a group to reuse members when splitting expenses.', friendEmpty: 'No friends found', syncFail: 'Could not sync groups to the cloud. Your local changes are retained.', addGuest: 'Add guest by name', guestPlaceholder: 'Guest name...', createGroup: 'Create group', apply: 'Use this group', pending: 'Pending requests', invite: 'Invite a friend', dismiss: 'Close' },
    ru: { eyebrow: 'ВАШИ КОНТАКТЫ', subtitle: 'Ваши друзья и группы для совместных расходов', groups: 'Сохранённые группы', friends: 'Друзья', groupsCount: 'групп', friendsCount: 'друзей', members: 'участников', searchGroups: 'Найти группу...', searchFriends: 'Найти друга...', removeGroup: 'Удалить группу', removeMember: 'Удалить участника', groupEmpty: 'Групп пока нет', groupEmptyHint: 'Создайте группу, чтобы повторно использовать участников при разделении счёта.', friendEmpty: 'Друзья не найдены', syncFail: 'Не удалось сохранить группы в облако. Локальные изменения сохранены.', addGuest: 'Добавить гостя по имени', guestPlaceholder: 'Имя гостя...', createGroup: 'Создать группу', apply: 'Использовать группу', pending: 'Ожидающие запросы', invite: 'Пригласить друга', dismiss: 'Закрыть' },
    zh: { eyebrow: '好友与群组', subtitle: '管理好友和共同消费群组', groups: '已保存的群组', friends: '好友', groupsCount: '个群组', friendsCount: '位好友', members: '位成员', searchGroups: '搜索群组...', searchFriends: '搜索好友...', removeGroup: '删除群组', removeMember: '移除成员', groupEmpty: '还没有群组', groupEmptyHint: '创建群组以便下次分摊账单时复用成员。', friendEmpty: '未找到好友', syncFail: '无法将群组同步到云端，本地更改已保留。', addGuest: '按姓名添加访客', guestPlaceholder: '访客姓名...', createGroup: '创建群组', apply: '使用此群组', pending: '待处理请求', invite: '邀请好友', dismiss: '关闭' },
  }[locale];

  const friendRemovalCopy = {
    vi: { title: 'Xóa khỏi danh sách bạn bè?', description: 'Hai tài khoản sẽ không còn là bạn bè trên FairShare. Các hóa đơn và lịch sử thanh toán sẽ không bị xóa.', confirm: 'Xóa bạn bè', cancel: 'Hủy' },
    en: { title: 'Remove this friend?', description: 'You will no longer be friends on FairShare. Bills and payment history will not be deleted.', confirm: 'Remove friend', cancel: 'Cancel' },
    ru: { title: 'Удалить из друзей?', description: 'Вы больше не будете друзьями в FairShare. Счета и история платежей сохранятся.', confirm: 'Удалить друга', cancel: 'Отмена' },
    zh: { title: '从好友列表移除？', description: '你们将不再是 FairShare 好友，账单和付款记录不会被删除。', confirm: '移除好友', cancel: '取消' },
  }[locale];
  const memberEntryCopy = {
    vi: { label: 'Thêm thành viên', hint: 'Chọn một tài khoản được gợi ý hoặc thêm khách chỉ bằng tên.', guest: 'Thêm khách', suggestions: 'Bạn bè phù hợp' },
    en: { label: 'Add member', hint: 'Choose a suggested account or add a guest by name.', guest: 'Add guest', suggestions: 'Matching friends' },
    ru: { label: 'Добавить участника', hint: 'Выберите аккаунт из подсказок или добавьте гостя по имени.', guest: 'Добавить гостя', suggestions: 'Подходящие друзья' },
    zh: { label: '添加成员', hint: '选择推荐的账户，或按姓名添加访客。', guest: '添加访客', suggestions: '匹配的好友' },
  }[locale];

  const memberUi = {
    vi: { input: 'Tên hoặc @username', help: 'Chọn bạn bè được gợi ý hoặc nhập tên để thêm người chưa có tài khoản.', members: 'Thành viên nhóm', add: 'Thêm thành viên', searchHint: 'Bạn bè phù hợp', remove: 'Bỏ khỏi danh sách' },
    en: { input: 'Name or @username', help: 'Choose a matching friend or enter a name for someone without an account.', members: 'Group members', add: 'Add member', searchHint: 'Matching friends', remove: 'Remove from list' },
    ru: { input: 'Имя или @username', help: 'Выберите друга из подсказок или введите имя без аккаунта.', members: 'Участники группы', add: 'Добавить участника', searchHint: 'Подходящие друзья', remove: 'Убрать из списка' },
    zh: { input: '姓名或 @用户名', help: '选择匹配的好友，或直接输入没有账号的成员姓名。', members: '群组成员', add: '添加成员', searchHint: '匹配的好友', remove: '从列表移除' },
  }[locale];

  const invitePending = Boolean(user && friendMutationKeys.has(operationKey('invite', `${user.id}:${friendEmail.trim().toLowerCase()}`)));
  const responsePending = (id: string) => friendMutationKeys.has(operationKey('respond', id));
  const removalPending = (id: string) => friendMutationKeys.has(operationKey('remove', id));

  return (
    <section className="groups-neo" aria-label={t('groupsTitle', locale)}>
      <header className="groups-neo__header">
        <div className="groups-neo__intro">
          <div className="groups-neo__eyebrow">{ui.eyebrow}</div>
          <h1>{t('groupsTitle', locale)}</h1>
          <p>{ui.subtitle}</p>
        </div>
      </header>

      {message && <div className="groups-neo__message" role="status">{message}</div>}
      {syncError?.includes('sync saved groups') && <div className="groups-neo__message" role="alert">{ui.syncFail}</div>}

      <div className="groups-neo__switch" role="tablist" aria-label={t('groupsTitle', locale)}>
        <button type="button" role="tab" aria-selected={activeView === 'groups'} className={activeView === 'groups' ? 'is-active' : ''} onClick={() => setActiveView('groups')}>
          <Users size={17} aria-hidden="true" />{ui.groups}<span>{savedGroups.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={activeView === 'friends'} className={activeView === 'friends' ? 'is-active' : ''} onClick={() => setActiveView('friends')}>
          <UserPlus size={17} aria-hidden="true" />{ui.friends}<span>{uniqueFriends.length}</span>
        </button>
      </div>

      <div className="groups-neo__columns">
        <section className={`groups-neo__panel ${activeView === 'groups' ? 'is-visible' : ''}`} aria-label={ui.groups}>
          <div className="groups-neo__panel-heading">
            <div><h2>{ui.groups}</h2><p>{savedGroups.length} {ui.groupsCount}</p></div>
            <button className="groups-neo__primary" type="button" onClick={showCreateGroup}>
              <Plus size={17} aria-hidden="true" />{t('newGroupBtn', locale)}
            </button>
          </div>
          <label className="groups-neo__search">
            <Search size={18} aria-hidden="true" />
            <input value={groupSearch} onChange={e => setGroupSearch(e.target.value)} placeholder={ui.searchGroups} aria-label={ui.searchGroups}/>
          </label>
          {filteredGroups.length === 0 ? (
            <div className="groups-neo__empty">
              <div className="groups-neo__empty-icon"><PipEmptyArtwork scene="groups" fallback={<Users size={28} aria-hidden="true" />} /></div>
              <strong>{groupSearch ? t('noSavedGroups', locale) : ui.groupEmpty}</strong>
              <p>{ui.groupEmptyHint}</p>

            </div>
          ) : (
            <div className="groups-neo__group-list">
              {filteredGroups.map(g => {
                const expanded = openGroupIds.includes(g.id);
                return (
                  <article className="groups-neo__group" key={g.id}>
                    <button className="groups-neo__group-top" type="button" aria-expanded={expanded} onClick={() => setOpenGroupIds(ids => expanded ? ids.filter(id => id !== g.id) : [...ids, g.id])}>
                      <span className="groups-neo__group-icon">{g.avatar_url ? <img src={g.avatar_url} alt="" className="groups-neo__group-photo" /> : <Users size={20} aria-hidden="true" />}</span>
                      <span className="groups-neo__group-summary"><strong>{g.name}</strong><small>{g.members.length} {ui.members}</small></span>
                      <ChevronDown className={expanded ? 'is-open' : ''} size={18} aria-hidden="true" />
                    </button>
                    <div className="groups-neo__group-avatars" aria-label={`${g.members.length} ${ui.members}`}>
                      {g.members.slice(0, 4).map((m, idx) => <Avatar key={`${g.id}-avatar-${idx}`} avatarColor={m.avatarColor} avatarUrl={m.name === currentUserMember.name ? currentUserMember.avatar_url : m.avatar_url} name={m.name} size="sm"/>)}
                      {g.members.length > 4 && <span className="groups-neo__avatar-more">+{g.members.length - 4}</span>}
                    </div>
                    {expanded && (
                      <div className="groups-neo__group-details">
                        <div className="groups-neo__avatar-editor groups-neo__avatar-editor--single-action">
                          <button type="button" className="groups-neo__avatar-upload" onClick={() => showEditGroup(g.id)}><Pencil size={16}/>{groupForm.change}</button>
                        </div>
                        <div className="groups-neo__member-list">{g.members.map((m,idx) => (
                          <div className="groups-neo__member" key={`${g.id}-${idx}`}>
                            <Avatar avatarColor={m.avatarColor} avatarUrl={m.name === currentUserMember.name ? currentUserMember.avatar_url : m.avatar_url} name={m.name} size="sm"/>
                            <span>{m.name}</span>
                            {m.name !== currentUserMember.name && <button type="button" aria-label={`${ui.removeMember}: ${m.name}`} title={ui.removeMember} onClick={() => setMemberRemoval({ groupId: g.id, memberName: m.name })}><Trash2 size={17}/></button>}
                          </div>
                        ))}</div>
                        <div className="groups-neo__group-manage">
                          <label className="groups-neo__manage-label" htmlFor={`group-member-${g.id}`}>{memberEntryCopy.label}</label>
                          <div className="groups-neo__member-entry groups-neo__member-entry--inline">
                            <input
                              id={`group-member-${g.id}`}
                              placeholder={memberUi.input}
                              value={groupGuestInputs[g.id] || ''}
                              onChange={event => setGroupGuestInputs(previous => ({ ...previous, [g.id]: event.target.value }))}
                              onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addMemberToSavedGroup(g.id); } }}
                            />
                            <button type="button" className="groups-neo__add-icon" onClick={() => addMemberToSavedGroup(g.id)} disabled={!(groupGuestInputs[g.id] || '').trim()} aria-label={memberUi.add} title={memberUi.add}><Plus size={19}/></button>
                          </div>
                          {savedGroupSuggestions(g.id).length > 0 && <div className="groups-neo__suggestions groups-neo__saved-suggestions" aria-label={memberEntryCopy.suggestions}>
                            {savedGroupSuggestions(g.id).map(friend => <button key={friend.id} type="button" onClick={() => addSavedGroupFriend(g.id, friend)}>
                              <Avatar avatarUrl={friend.avatar_url} name={friend.display_name} size="sm" />
                              <span><strong>{friend.display_name}</strong><small>{friend.email}</small></span>
                              <Plus size={17} aria-hidden="true" />
                            </button>)}
                          </div>}
                          <p className="groups-neo__member-hint">{memberEntryCopy.hint}</p>
                          <div className="groups-neo__group-actions">
                            <button type="button" className="groups-neo__delete-link" onClick={() => setGroupRemovalId(g.id)}><LogOut size={15}/>{groupForm.leave}</button>
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className={`groups-neo__panel ${activeView === 'friends' ? 'is-visible' : ''}`} aria-label={ui.friends}>
          <div className="groups-neo__panel-heading"><div><h2>{ui.friends}</h2><p>{uniqueFriends.length} {ui.friendsCount}</p></div></div>
          <form onSubmit={handleSendRequest} className="groups-neo__invite">
            <input type="email" required value={friendEmail} onChange={e=>setFriendEmail(e.target.value)} placeholder={t('friendEmailPlaceholder', locale)} aria-label={t('friendEmailPlaceholder', locale)} />
            <button type="submit" className="groups-neo__primary" disabled={!user || !supabase || invitePending}><UserPlus size={16}/>{t('sendFriendRequest', locale)}</button>
          </form>
          {pending.length > 0 && (
            <div className="groups-neo__requests"><h3>{ui.pending}</h3>
              {pending.map(req => <div className="groups-neo__request" key={req.id}>
                <span>{req.email}</span>
                <button type="button" disabled={responsePending(req.id)} onClick={() => void handleRespond(req.id, 'accepted')} aria-label={t('acceptFriend', locale)}><Check size={18}/></button>
                <button type="button" disabled={responsePending(req.id)} onClick={() => void handleRespond(req.id, 'rejected')} aria-label={ui.dismiss}><X size={18}/></button>
              </div>)}
            </div>
          )}
          <label className="groups-neo__search"><Search size={18} aria-hidden="true"/><input value={friendSearch} onChange={e=>setFriendSearch(e.target.value)} placeholder={ui.searchFriends} aria-label={ui.searchFriends}/></label>
          <div className="groups-neo__friends-list">
            {loading ? <p className="groups-neo__muted">{t('loading', locale)}</p> : filteredFriends.length === 0 ? <p className="groups-neo__muted">{ui.friendEmpty}</p> : filteredFriends.map(f => (
              <div className="groups-neo__friend" key={f.friendship_id}>
                <Avatar avatarUrl={f.avatar_url} name={f.display_name} size="md"/>
                <div className="groups-neo__friend-info"><strong>{f.display_name}</strong><small>{f.email}</small></div>
                <button type="button" className="groups-neo__friend-remove" disabled={removalPending(f.friendship_id)} onClick={() => setFriendRemoval(f)} title={t('removeFriend', locale)} aria-label={`${t('removeFriend', locale)}: ${f.display_name}`}><X size={17}/></button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {showCreateModal && (
        <div className="groups-neo__overlay" onMouseDown={e => { if(e.target===e.currentTarget) closeCreateGroup(); }}>
          <form className="groups-neo__dialog" onSubmit={handleCreateGroup} role="dialog" aria-modal="true" aria-labelledby="groups-neo-dialog-title">
            <div className="groups-neo__dialog-head"><h2 id="groups-neo-dialog-title">{t('createNewGroup', locale)}</h2><button type="button" onClick={closeCreateGroup} aria-label={ui.dismiss}><X size={20}/></button></div>
            <label className="groups-neo__field-label" htmlFor="groups-new-name">{t('groupNameInput', locale)}</label>
            <input id="groups-new-name" required autoFocus value={newGroupName} onChange={e => setNewGroupName(e.target.value)} placeholder={t('groupNameInput', locale)} />
            <div className="groups-neo__photo-field">
              <span className="groups-neo__field-label">{groupForm.photo}</span>
              <div className="groups-neo__photo-preview"><span>{pendingGroupPhotoPreview ? <img src={pendingGroupPhotoPreview} alt={groupForm.preview} /> : <Users size={28}/>}</span><div><strong>{groupForm.photo}</strong><small>{groupForm.optional}</small></div></div>
              <label className="groups-neo__avatar-upload"><Camera size={17}/>{groupForm.upload}<input type="file" disabled={groupSaving} accept="image/png,image/jpeg,image/webp" onChange={e => {chooseGroupPhoto(e.currentTarget.files?.[0]);e.currentTarget.value='';}} /></label>
              {pendingGroupPhoto && <button type="button" className="groups-neo__link-btn" disabled={groupSaving} onClick={resetGroupPhoto}>{groupForm.default}</button>}
            </div>
            <div className="groups-neo__dialog-section-head"><h3>{memberUi.members}</h3><span>{1 + guestNames.length + selectedFriendIds.length}</span></div>
            <div className="groups-neo__member-entry">
              <input
                value={memberEntry}
                onChange={event => setMemberEntry(event.target.value)}
                placeholder={memberUi.input}
                aria-label={memberUi.input}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addMemberEntry(); } }}
              />
              <button type="button" className="groups-neo__add-icon" disabled={!memberEntry.trim()} onClick={addMemberEntry} aria-label={memberUi.add} title={memberUi.add}><Plus size={20}/></button>
            </div>
            <p className="groups-neo__member-hint">{memberUi.help}</p>
            {memberSuggestions.length > 0 && <div className="groups-neo__suggestions" aria-label={memberUi.searchHint}>
              {memberSuggestions.map(friend => (
                <button key={friend.id} type="button" onClick={() => selectMemberFriend(friend)}>
                  <Avatar avatarUrl={friend.avatar_url} name={friend.display_name} size="sm" />
                  <span><strong>{friend.display_name}</strong><small>{friend.email}</small></span>
                  <Plus size={17} aria-hidden="true" />
                </button>
              ))}
            </div>}
            <div className="groups-neo__chosen-members">
              <div className="groups-neo__chosen-member">
                <Avatar avatarUrl={currentUserMember.avatar_url} avatarColor={currentUserMember.avatarColor} name={currentUserMember.name} size="sm" />
                <span>{currentUserMember.name}</span><Check size={16} className="groups-neo__chosen-self" aria-hidden="true" />
              </div>
              {selectedFriendIds.map(id => {
                const friend = uniqueFriends.find(f => f.id === id);
                if (!friend) return null;
                return <div key={id} className="groups-neo__chosen-member">
                  <Avatar avatarUrl={friend.avatar_url} name={friend.display_name} size="sm" />
                  <span>{friend.display_name}</span>
                  <button type="button" onClick={() => setSelectedFriendIds(ids => ids.filter(entry => entry !== id))} aria-label={`${memberUi.remove}: ${friend.display_name}`}><X size={16}/></button>
                </div>;
              })}
              {guestNames.map(name => (
                <div key={name} className="groups-neo__chosen-member">
                  <Avatar name={name} size="sm" /><span>{name}</span>
                  <button type="button" onClick={() => setGuestNames(names => names.filter(entry => entry !== name))} aria-label={`${memberUi.remove}: ${name}`}><X size={16}/></button>
                </div>
              ))}
            </div>
            <div className="groups-neo__dialog-actions"><button type="button" className="groups-neo__secondary" onClick={closeCreateGroup}>{t('cancelBtn', locale)}</button><button type="submit" className="groups-neo__primary" disabled={groupSaving}>{groupSaving ? t('loading', locale) : groupForm.createAction}</button></div>
          </form>
        </div>
      )}
      {editingGroupId && (() => {
        const group = savedGroups.find(g => g.id === editingGroupId);
        return group ? <div className="groups-neo__overlay" onMouseDown={e => {if(e.target === e.currentTarget) closeEditGroup();}}>
          <form className="groups-neo__dialog" role="dialog" aria-modal="true" aria-labelledby="groups-edit-title" onSubmit={handleSaveGroupEdit}>
            <div className="groups-neo__dialog-grip" aria-hidden="true" />
            <div className="groups-neo__dialog-head"><h2 id="groups-edit-title">{groupForm.edit}</h2><button type="button" onClick={closeEditGroup} aria-label={ui.dismiss}><X size={20}/></button></div>
            <p className="groups-neo__member-hint">{groupForm.note}</p>
            <label htmlFor="groups-edit-name" className="groups-neo__field-label">{t('groupNameInput', locale)}</label>
            <input id="groups-edit-name" required maxLength={80} value={editGroupName} onChange={e=>setEditGroupName(e.target.value)} />
            <div className="groups-neo__photo-field"><span className="groups-neo__field-label">{groupForm.photo}</span>
              <div className="groups-neo__photo-preview"><span>{!clearGroupPhoto && (pendingGroupPhotoPreview || group.avatar_url) ? <img src={pendingGroupPhotoPreview || group.avatar_url} alt="" /> : <Users size={28}/>}</span><div><strong>{group.name}</strong><small>{groupForm.optional}</small></div></div>
              <label className="groups-neo__avatar-upload"><ImagePlus size={16}/>{groupForm.upload}<input type="file" disabled={groupSaving} accept="image/png,image/jpeg,image/webp" onChange={e=>{chooseGroupPhoto(e.currentTarget.files?.[0]);e.currentTarget.value='';}} /></label>
              <button type="button" className="groups-neo__link-btn" disabled={groupSaving} onClick={() => {resetGroupPhoto();setClearGroupPhoto(true);}}>{groupForm.default}</button>
            </div>
            <div className="groups-neo__dialog-actions"><button type="button" className="groups-neo__secondary" onClick={closeEditGroup}>{groupForm.cancel}</button><button type="submit" className="groups-neo__primary" disabled={groupSaving || !editGroupName.trim()}>{groupSaving ? t('loading',locale) : groupForm.save}</button></div>
          </form>
        </div> : null;
      })()}
      {friendRemoval && <div className="groups-neo__overlay" onMouseDown={event => { if (event.target === event.currentTarget) setFriendRemoval(null); }}>
        <div className="groups-neo__dialog groups-neo__confirm groups-neo__member-confirm" role="alertdialog" aria-modal="true" aria-labelledby="groups-friend-remove-title" aria-describedby="groups-friend-remove-description" onKeyDown={event => { if (event.key === 'Escape') {event.stopPropagation();setFriendRemoval(null);} }}>
          <div className="groups-neo__dialog-head">
            <h2 id="groups-friend-remove-title">{friendRemovalCopy.title}</h2>
            <button type="button" onClick={() => setFriendRemoval(null)} aria-label={ui.dismiss}><X size={20}/></button>
          </div>
          <div className="groups-neo__member-confirm-target">
            <Avatar avatarUrl={friendRemoval.avatar_url} name={friendRemoval.display_name} size="md" />
            <div><strong>{friendRemoval.display_name}</strong><small>{friendRemoval.email}</small></div>
          </div>
          <p id="groups-friend-remove-description">{friendRemovalCopy.description}</p>
          <div className="groups-neo__dialog-actions">
            <button type="button" className="groups-neo__secondary" onClick={() => setFriendRemoval(null)}>{friendRemovalCopy.cancel}</button>
            <button type="button" className="groups-neo__danger" disabled={removalPending(friendRemoval.friendship_id)} onClick={() => void handleRemoveFriend(friendRemoval.friendship_id)}><Trash2 size={16} aria-hidden="true" />{friendRemovalCopy.confirm}</button>
          </div>
        </div>
      </div>}
      {memberRemoval && (() => {
        const group = savedGroups.find(g => g.id === memberRemoval.groupId);
        if (!group || !group.members.some(m => m.name === memberRemoval.memberName)) return null;
        const wording = {
          vi: { title: 'Xóa thành viên khỏi nhóm?', description: 'Thành viên sẽ được bỏ khỏi nhóm đã lưu của bạn. Việc này không xóa tài khoản, hóa đơn hay lịch sử thanh toán của họ.', cancel: 'Hủy', confirm: 'Xóa thành viên' },
          en: { title: 'Remove member from group?', description: 'This person will be removed from your saved group. Their account, bills, and payment history will not be deleted.', cancel: 'Cancel', confirm: 'Remove member' },
          ru: { title: 'Удалить участника из группы?', description: 'Участник будет удалён из вашей сохранённой группы. Его аккаунт, счета и история платежей не удаляются.', cancel: 'Отмена', confirm: 'Удалить участника' },
          zh: { title: '从群组移除成员？', description: '此成员将从你的已保存群组中移除，不会删除其账户、账单或付款记录。', cancel: '取消', confirm: '移除成员' },
        }[locale];
        const close = () => setMemberRemoval(null);
        const confirm = () => {
          removeMemberFromGroup(memberRemoval.groupId, memberRemoval.memberName);
          close();
        };
        return <div className="groups-neo__overlay" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
          <div className="groups-neo__dialog groups-neo__confirm groups-neo__member-confirm" role="alertdialog" aria-modal="true" aria-labelledby="groups-member-remove-title" aria-describedby="groups-member-remove-description" onKeyDown={event => { if (event.key === 'Escape') {event.stopPropagation();close();} }}>
            <span className="groups-neo__dialog-grip" aria-hidden="true" />
            <div className="groups-neo__dialog-head">
              <h2 id="groups-member-remove-title">{wording.title}</h2>
              <button type="button" onClick={close} aria-label={ui.dismiss}><X size={20}/></button>
            </div>
            <div className="groups-neo__member-confirm-target">
              <Avatar avatarUrl={group.members.find(m => m.name === memberRemoval.memberName)?.avatar_url} avatarColor={group.members.find(m => m.name === memberRemoval.memberName)?.avatarColor} name={memberRemoval.memberName} size="md" />
              <div><strong>{memberRemoval.memberName}</strong><small>{group.name}</small></div>
            </div>
            <p id="groups-member-remove-description">{wording.description}</p>
            <div className="groups-neo__dialog-actions">
              <button type="button" className="groups-neo__secondary" onClick={close}>{wording.cancel}</button>
              <button type="button" className="groups-neo__danger" onClick={confirm}><Trash2 size={16} aria-hidden="true"/>{wording.confirm}</button>
            </div>
          </div>
        </div>;
      })()}
      {groupRemovalId && (() => {
        const group = savedGroups.find(g => g.id === groupRemovalId);
        return group ? <div className="groups-neo__overlay" onMouseDown={e => {if(e.target === e.currentTarget) setGroupRemovalId(null);}}>
          <div className="groups-neo__dialog groups-neo__confirm" role="alertdialog" aria-modal="true" aria-labelledby="groups-remove-title" aria-describedby="groups-remove-desc">
            <div className="groups-neo__dialog-head"><h2 id="groups-remove-title">{groupForm.confirmTitle}</h2><button type="button" onClick={() => setGroupRemovalId(null)} aria-label={ui.dismiss}><X size={20}/></button></div>
            <strong>{group.name}</strong><p id="groups-remove-desc">{groupForm.confirmBody}</p>
            <div className="groups-neo__dialog-actions"><button type="button" className="groups-neo__secondary" onClick={() => setGroupRemovalId(null)}>{groupForm.cancel}</button><button type="button" className="groups-neo__danger" onClick={() => {deleteGroup(group.id);setGroupRemovalId(null);}}>{groupForm.confirm}</button></div>
          </div>
        </div> : null;
      })()}
    </section>
  );
}
