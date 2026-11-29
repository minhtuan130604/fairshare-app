import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Search, Send, Users } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useBillStore } from '../../store/useBillStore';
import { supabase } from '../../lib/supabase';
import type { BillSession, MemberGroup } from '../../types/bill';
import type { Locale } from '../../hooks/useLocale';
import { isValidUUID } from '../../utils/isValidUUID';

interface Friend { id: string; display_name: string; avatar_url: string | null }
interface DirectoryAccount extends Friend { username: string }
interface GroupIdentity { userId?: string; user_id?: string }
type Tab = 'friends' | 'groups';

type CachedResult<T> = { value?: T; expiresAt: number; inFlight?: Promise<T> };
const CACHE_MS = 60_000;
const friendCache = new Map<string, CachedResult<Friend[]>>();
const verifiedProfileCache = new Map<string, CachedResult<Set<string>>>();

// Deduplicate StrictMode/remount fetches without reusing another user's data.
function cachedQuery<T>(cache: Map<string, CachedResult<T>>, key: string, fetcher: () => Promise<T>): Promise<T> {
  const entry = cache.get(key);
  if (entry?.value !== undefined && Date.now() < entry.expiresAt) return Promise.resolve(entry.value);
  if (entry?.inFlight) return entry.inFlight;
  const promise = fetcher().then(value => {
    if (cache.get(key)?.inFlight === promise) cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
    return value;
  }, error => {
    if (cache.get(key)?.inFlight === promise) cache.delete(key);
    throw error;
  });
  cache.set(key, { expiresAt: 0, inFlight: promise });
  return promise;
}


const words = {
  vi: { friends: 'Bạn bè', groups: 'Nhóm', search: 'Tên bạn bè hoặc @username đầy đủ', view: 'Xem tất cả', less: 'Thu gọn', choose: 'Chọn thành viên trong nhóm', available: 'Tài khoản', guest: 'Chưa có tài khoản liên kết', selected: 'Đã chọn', send: 'Gửi hóa đơn', sending: 'Đang xử lý…', empty: 'Không có bạn bè phù hợp', emptyGroups: 'Chưa có nhóm nào', unauth: 'Đăng nhập để gửi trực tiếp; vẫn có thể chia sẻ bằng link bên dưới.', note: 'Chỉ tài khoản FairShare đã xác minh mới nhận được lời mời. Người chưa liên kết tài khoản sẽ không được gửi. Chia sẻ không thay đổi người phải trả tiền.', success: 'Đã gửi hóa đơn cho tài khoản được chọn.', fail: 'Không thể chia sẻ. Kiểm tra quyền truy cập và thử lại.', noSelection: 'Chọn ít nhất một người nhận.' },
  en: { friends: 'Friends', groups: 'Groups', search: 'Friend name or full @username', view: 'View all', less: 'Show less', choose: 'Choose group members', available: 'Account', guest: 'No linked account', selected: 'Selected', send: 'Send bill', sending: 'Working…', empty: 'No matching friends', emptyGroups: 'No groups yet', unauth: 'Sign in to share directly, or use the link below.', note: 'Direct sharing is available only for verified FairShare accounts. Unlinked people cannot receive an invite. Sharing never changes who owes money.', success: 'Bill shared with the selected account holders.', fail: 'Sharing failed. Check access permissions and retry.', noSelection: 'Choose at least one recipient.' },
  ru: { friends: 'Друзья', groups: 'Группы', search: 'Друг или полный @username', view: 'Показать всех', less: 'Свернуть', choose: 'Выберите участников группы', available: 'Аккаунт', guest: 'Нет привязанного аккаунта', selected: 'Выбрано', send: 'Отправить счёт', sending: 'Обработка…', empty: 'Нет подходящих друзей', emptyGroups: 'Групп пока нет', unauth: 'Для прямой отправки войдите в аккаунт, либо используйте ссылку.', note: 'Прямая отправка доступна только подтверждённым аккаунтам FairShare. Участники без привязки не получат приглашение. Распределение расходов не меняется.', success: 'Счёт отправлен выбранным аккаунтам.', fail: 'Не удалось отправить. Проверьте права и повторите.', noSelection: 'Выберите хотя бы одного получателя.' },
  zh: { friends: '好友', groups: '群组', search: '好友名称或完整 @username', view: '查看全部', less: '收起', choose: '选择群组成员', available: '账号', guest: '未关联账号', selected: '已选', send: '发送账单', sending: '处理中…', empty: '没有匹配的好友', emptyGroups: '暂无群组', unauth: '登录后可直接发送，也可使用下方链接。', note: '只能直接发送给已验证的 FairShare 账号。未关联账号的成员不可发送。分享不会修改费用分摊。', success: '已向选定账号发送账单。', fail: '分享失败，请检查权限后重试。', noSelection: '请至少选择一名收件人。' },
} as const;

export function ShareRecipientPicker({ bill, groups, locale, active, blocked = false }: {
  bill: BillSession; groups: MemberGroup[]; locale: Locale; active: boolean; blocked?: boolean;
}) {
  const label = words[locale];
  const userId = useAuthStore(state => state.user?.id);
  const [manualLinks, setManualLinks] = useState<Record<string, string>>({});
  const shareBillWithFriends = useBillStore(state => state.shareBillWithFriends);
  const linkGroupMemberAccount = useBillStore(state => state.linkGroupMemberAccount);
  const [tab, setTab] = useState<Tab>('friends');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [directoryAccounts, setDirectoryAccounts] = useState<DirectoryAccount[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState(false);
  const [verifiedDirectoryIds, setVerifiedDirectoryIds] = useState<Set<string>>(new Set());
  const [verifiedGroupProfiles, setVerifiedGroupProfiles] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [groupLoading, setGroupLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedFriends, setExpandedFriends] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState(false);
  const [groupId, setGroupId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Never infer an account from a display name or avatar. Only a verified
  // profile row, linked to an exact ID, can be a direct-share recipient.
  const availableGroups = Array.isArray(groups) ? groups : [];
  const linkedGroupIds = availableGroups.flatMap(group => (group.members || []).map(member => {
    const linked = member as typeof member & GroupIdentity;
    return linked.userId || linked.user_id || '';
  })).filter((id): id is string => isValidUUID(id));
  const groupAccountKey = [...new Set(linkedGroupIds)].sort().join(',');

  useEffect(() => {
    if (!active) return;
    setTab('friends'); setQuery(''); setExpandedGroups(false); setExpandedFriends(false);
    setGroupId(''); setSelectedIds([]); setNotice(''); setError(''); setManualLinks({});
    setDirectoryAccounts([]); setVerifiedDirectoryIds(new Set()); setDirectoryError(false);
    if (!userId || !supabase) { setFriends([]); setLoading(false); return; }
    let live = true;
    setLoading(true);
    void cachedQuery(friendCache, userId, async () => {
      const client = supabase!;
      const { data: friendships, error: friendshipError } = await client
        .from('friendships').select('user_id, friend_id').eq('status', 'accepted')
        .or(`user_id.eq.${userId},friend_id.eq.${userId}`);
      if (friendshipError) throw friendshipError;
      const ids = [...new Set((friendships || []).map(item => item.user_id === userId ? item.friend_id : item.user_id)
        .filter((id): id is string => isValidUUID(id) && id !== userId))];
      if (!ids.length) return [];
      const { data, error: profileError } = await client.from('profiles')
        .select('id, display_name, avatar_url').in('id', ids);
      if (profileError) throw profileError;
      return (data || []).map(profile => ({
        id: profile.id,
        display_name: profile.display_name || profile.id.slice(0, 8),
        avatar_url: profile.avatar_url || null,
      }));
    }).then(result => { if (live) setFriends(result); })
      .catch(caught => {
        console.warn('Unable to load share recipients:', caught);
        if (live) setError(label.fail);
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [active, userId]);

  useEffect(() => {
    if (!active || !userId || !supabase || !groupAccountKey) {
      setVerifiedGroupProfiles(new Set());
      setGroupLoading(false);
      return;
    }
    let live = true;
    setVerifiedGroupProfiles(new Set());
    setGroupLoading(true);
    const cacheKey = `${userId}:${groupAccountKey}`;
    void cachedQuery(verifiedProfileCache, cacheKey, async () => {
      const { data, error } = await supabase!.from('profiles').select('id').in('id', groupAccountKey.split(','));
      if (error) throw error;
      return new Set((data || []).map(item => item.id));
    }).then(ids => { if (live) setVerifiedGroupProfiles(ids); })
      .catch(error => { console.warn('Unable to verify group account IDs:', error); })
      .finally(() => { if (live) setGroupLoading(false); });
    return () => { live = false; };
  }, [active, userId, groupAccountKey]);

  // An exact @username is required for non-friend lookups. The RPC enforces
  // the same rule server-side; never search accounts by partial name.
  useEffect(() => {
    const raw = query.trim().toLowerCase();
    const client = supabase;
    setDirectoryAccounts([]);
    setDirectoryError(false);
    if (!active || tab !== 'friends' || !userId || !client || !/^@[a-z][a-z0-9_]{2,23}$/.test(raw)) {
      setDirectoryLoading(false);
      return;
    }
    let cancelled = false;
    setDirectoryLoading(false);
    const timer = setTimeout(async () => {
      if (cancelled) return;
      setDirectoryLoading(true);
      try {
        const { data, error } = await client.rpc('fairshare_search_accounts', {
          p_query: raw,
          p_limit: 1,
        });
        if (error) throw error;
        if (cancelled) return;
        const matches: DirectoryAccount[] = (Array.isArray(data) ? data : [])
          .filter((entry: unknown): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
          .filter(entry => typeof entry.id === 'string' && isValidUUID(entry.id)
            && entry.id !== userId && typeof entry.username === 'string'
            && entry.username.toLowerCase() === raw.slice(1))
          .map(entry => ({
            id: entry.id as string,
            username: entry.username as string,
            display_name: typeof entry.display_name === 'string' && entry.display_name.trim()
              ? entry.display_name : `@${entry.username}`,
            avatar_url: typeof entry.avatar_url === 'string' && /^https:\/\//.test(entry.avatar_url)
              ? entry.avatar_url : null,
          }));
        setDirectoryAccounts(matches);
      } catch {
        if (!cancelled) { setDirectoryAccounts([]); setDirectoryError(true); }
      } finally {
        if (!cancelled) setDirectoryLoading(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, tab, query, userId]);

  const group = availableGroups.find(item => item.id === groupId);
  const filteredFriends = useMemo(() => friends.filter(friend => friend.display_name.toLocaleLowerCase().includes(query.toLocaleLowerCase())), [friends, query]);
  const displayedFriends = expandedFriends ? filteredFriends : filteredFriends.slice(0, 5);
  const displayedGroups = expandedGroups ? availableGroups : availableGroups.slice(0, 4);
  const friendIds = useMemo(() => new Set(friends.map(item => item.id)), [friends]);
  const isOwnSavedMember = (member: { name: string; userId?: string; user_id?: string }) => {
    const accountId = member.userId || member.user_id;
    if (accountId && accountId === userId) return true;
    // Unlinked guests are not proof of the current user's identity.
    return false;
  };
  const groupMembers = (group?.members || []).map((member, index) => ({ member, index })).filter(({ member }) => !isOwnSavedMember(member));
  const toggleId = (id: string) => setSelectedIds(before => before.includes(id) ? before.filter(value => value !== id) : [...before, id]);
  const isVerifiedRecipient = (id: string) => id !== userId && (friendIds.has(id) || verifiedGroupProfiles.has(id) || verifiedDirectoryIds.has(id));
  const directCount = selectedIds.filter(isVerifiedRecipient).length;

  const send = async () => {
    setError(''); setNotice('');
    // Revalidate selection at click time after any account/group changes.
    if (blocked) { setError(label.fail); return; }
    const recipients = selectedIds.filter(isVerifiedRecipient);
    if (!recipients.length) { setError(label.noSelection); return; }
    if (!userId) { setError(label.unauth); return; }
    setSending(true);
    try {
      const success = await shareBillWithFriends(bill.id, recipients);
      if (!success) { setError(useBillStore.getState().syncError || label.fail); return; }
      setNotice(label.success);
    } catch (caught) { console.error('Share action failed:', caught); setError(label.fail); }
    finally { setSending(false); }
  };

  return (
    <div className="fs-recipient-picker">
      <div className="fs-share-tabs fs-recipient-tabs" role="tablist" aria-label={locale === 'ru' ? 'Выберите получателей' : 'Recipients'}>
        <button type="button" role="tab" aria-selected={tab === 'friends'} className={tab === 'friends' ? 'is-active' : ''} onClick={() => setTab('friends')}>{label.friends}</button>
        <button type="button" role="tab" aria-selected={tab === 'groups'} className={tab === 'groups' ? 'is-active' : ''} onClick={() => setTab('groups')}>{label.groups}</button>
      </div>
      {tab === 'friends' && <div className="fs-recipient-body">
        <label className="fs-recipient-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={label.search} aria-label={label.search} /></label>
        {loading ? <Loader2 className="animate-spin mx-auto" aria-label={label.sending} /> : filteredFriends.length ?
          displayedFriends.map(friend => <button type="button" className={`fs-recipient-person ${selectedIds.includes(friend.id) ? 'is-selected' : ''}`} key={friend.id}
            aria-pressed={selectedIds.includes(friend.id)} onClick={() => toggleId(friend.id)}>
            {friend.avatar_url ? <img src={friend.avatar_url} alt="" /> : <span className="fs-recipient-avatar">{friend.display_name.charAt(0).toUpperCase()}</span>}
            <span className="fs-recipient-person-name">{friend.display_name}<small>{label.available}</small></span>
            <span className="fs-recipient-check">{selectedIds.includes(friend.id) && <Check size={15} />}</span>
          </button>) : <p className="fs-recipient-hint">{label.empty}</p>}
        {directoryLoading && <p className="fs-recipient-hint" role="status">{label.sending}</p>}
        {directoryError && <p className="fs-recipient-hint" role="alert">{label.fail}</p>}
        {directoryAccounts.filter(account => !friendIds.has(account.id)).map(account => (
          <button type="button" className={`fs-recipient-person ${selectedIds.includes(account.id) ? 'is-selected' : ''}`}
            key={account.id} aria-pressed={selectedIds.includes(account.id)} onClick={() => {
              setVerifiedDirectoryIds(previous => new Set(previous).add(account.id));
              toggleId(account.id);
            }}>
            {account.avatar_url ? <img src={account.avatar_url} alt="" /> : <span className="fs-recipient-avatar">{account.display_name.charAt(0).toUpperCase()}</span>}
            <span className="fs-recipient-person-name">{account.display_name}<small>@{account.username}</small></span>
            <span className="fs-recipient-check">{selectedIds.includes(account.id) && <Check size={15} />}</span>
          </button>
        ))}
        {filteredFriends.length > 5 && <button type="button" className="fs-recipient-more" onClick={() => setExpandedFriends(value => !value)}>{expandedFriends ? label.less : `${label.view} (${filteredFriends.length})`}</button>}
      </div>}
      {tab === 'groups' && <div className="fs-recipient-body">
        {availableGroups.length === 0 ? <p className="fs-recipient-hint">{label.emptyGroups}</p> : <>
          <div className="fs-recipient-groups">
            {displayedGroups.map(item => <button type="button" key={item.id} aria-pressed={groupId === item.id} className={groupId === item.id ? 'is-selected' : ''} onClick={() => setGroupId(item.id)}>
              <span className="fs-share-icon"><Users size={17} /></span><strong>{item.name}</strong><small>{item.members?.length || 0}</small>
            </button>)}
          </div>
          {availableGroups.length > 4 && <button type="button" className="fs-recipient-more" onClick={() => setExpandedGroups(value => !value)}>{expandedGroups ? label.less : `${label.view} (${availableGroups.length})`}</button>}
          {group && <div className="fs-recipient-group-members">
            <p className="fs-recipient-hint">{label.choose} · {group.name}</p>
            {groupMembers.map(({ member, index }) => {
              const linked = member as typeof member & GroupIdentity;
              const guestKey = `${group.id}:${index}`;
              const accountId = manualLinks[guestKey] || linked.userId || linked.user_id || '';
              const valid = isValidUUID(accountId) && accountId !== userId && (friendIds.has(accountId) || verifiedGroupProfiles.has(accountId));
              const selected = valid && selectedIds.includes(accountId);
              const exactMatches = friends.filter(friend => friend.display_name.trim().toLocaleLowerCase() === member.name.trim().toLocaleLowerCase());
              const candidate = exactMatches.length === 1 ? exactMatches[0] : null;
              return <div className="fs-recipient-linked-row" key={guestKey}>
                <button type="button" className={`fs-recipient-person ${selected ? 'is-selected' : ''} ${!valid ? 'fs-recipient-person--unlinked' : ''}`}
                  disabled={!valid} aria-pressed={selected} onClick={() => { if (valid) toggleId(accountId); }}>
                  {member.avatar_url ? <img src={member.avatar_url} alt="" /> : <span className="fs-recipient-avatar">{(member.name || '•').charAt(0).toUpperCase()}</span>}
                  <span className="fs-recipient-person-name">{member.name || '—'}<small>{valid ? label.available : groupLoading && isValidUUID(accountId) ? label.sending : label.guest}</small></span>
                  <span className="fs-recipient-check">{selected && <Check size={15} />}</span>
                </button>
                {!valid && candidate && <button type="button" className="fs-recipient-manual-link" onClick={() => {
                  const prompt = locale === 'ru' ? `Подтвердить, что ${member.name} — это аккаунт ${candidate.display_name}?` : locale === 'vi' ? `Xác nhận ${member.name} là tài khoản ${candidate.display_name}?` : locale === 'zh' ? `确认 ${member.name} 是账号 ${candidate.display_name}？` : `Confirm ${member.name} belongs to ${candidate.display_name}'s account?`;
                  if (window.confirm(prompt)) {
                    setManualLinks(before => ({ ...before, [guestKey]: candidate.id }));
                    linkGroupMemberAccount(group.id, index, candidate.id);
                  }
                }}>{locale === 'ru' ? 'Подтвердить аккаунт' : locale === 'vi' ? 'Xác nhận tài khoản' : locale === 'zh' ? '确认账号' : 'Confirm account'}</button>}
              </div>;
            })}
          </div>}
        </>}
      </div>}
      <p className="fs-recipient-note">{label.note}</p>
      <div className="fs-recipient-footer"><span>{label.selected}: {directCount}</span>
        <button type="button" disabled={sending || directCount === 0 || blocked} onClick={() => void send()} className="fs-share-link-button"><Send size={16} /> {sending ? label.sending : label.send}</button>
      </div>
      {notice && <p role="status" className="fs-recipient-success"><Check size={15} />{notice}</p>}
      {error && <p role="alert" className="fs-recipient-error">{error}</p>}
    </div>
  );
}
