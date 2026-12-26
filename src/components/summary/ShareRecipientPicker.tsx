import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Search, Send, Users } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { billSaveRevision, useBillStore } from '../../store/useBillStore';
import { supabase } from '../../lib/supabase';
import { captureIdentitySession, getAccountIdentities } from '../../lib/accountIdentity';
import { getCachedFriendProfiles } from '../../lib/socialCache';
import type { BillSession, MemberGroup } from '../../types/bill';
import type { Locale } from '../../hooks/useLocale';
import { grantSharedPaymentAccess } from '../../lib/sharePaymentAccess';
import { isVersionedBill } from '../../utils/billFinancialLifecycle';
import { paymentV2Preview } from '../../lib/paymentReviewV2';
import { isValidUUID } from '../../utils/isValidUUID';

interface Friend { id: string; display_name: string; avatar_url: string | null }
interface DirectoryAccount extends Friend { username: string }
interface GroupIdentity { userId?: string; user_id?: string }
type Tab = 'friends' | 'groups';

const words = {
  vi: { friends: 'Bạn bè', groups: 'Nhóm', search: 'Tên bạn bè hoặc @username đầy đủ', view: 'Xem tất cả', less: 'Thu gọn', choose: 'Chọn thành viên trong nhóm', available: 'Tài khoản', guest: 'Chưa có tài khoản liên kết', selected: 'Đã chọn', send: 'Gửi hóa đơn', sending: 'Đang xử lý…', empty: 'Không có bạn bè phù hợp', emptyGroups: 'Chưa có nhóm nào', unauth: 'Đăng nhập để gửi trực tiếp; vẫn có thể chia sẻ bằng link bên dưới.', note: 'Chỉ tài khoản FairShare đã xác minh mới nhận được lời mời. Người chưa liên kết tài khoản sẽ không được gửi. Chia sẻ không thay đổi người phải trả tiền.', success: 'Đã gửi hóa đơn cho tài khoản được chọn', fail: 'Không thể chia sẻ. Kiểm tra quyền truy cập và thử lại.', noSelection: 'Chọn ít nhất một người nhận.' },
  en: { friends: 'Friends', groups: 'Groups', search: 'Friend name or full @username', view: 'View all', less: 'Show less', choose: 'Choose group members', available: 'Account', guest: 'No linked account', selected: 'Selected', send: 'Send bill', sending: 'Working…', empty: 'No matching friends', emptyGroups: 'No groups yet', unauth: 'Sign in to share directly, or use the link below.', note: 'Direct sharing is available only for verified FairShare accounts. Unlinked people cannot receive an invite. Sharing never changes who owes money.', success: 'Bill shared with the selected account holders', fail: 'Sharing failed. Check access permissions and retry.', noSelection: 'Choose at least one recipient.' },
  ru: { friends: 'Друзья', groups: 'Группы', search: 'Друг или полный @username', view: 'Показать всех', less: 'Свернуть', choose: 'Выберите участников группы', available: 'Аккаунт', guest: 'Нет привязанного аккаунта', selected: 'Выбрано', send: 'Отправить счёт', sending: 'Обработка…', empty: 'Нет подходящих друзей', emptyGroups: 'Групп пока нет', unauth: 'Для прямой отправки войдите в аккаунт, либо используйте ссылку.', note: 'Прямая отправка доступна только подтверждённым аккаунтам FairShare. Участники без привязки не получат приглашение. Распределение расходов не меняется.', success: 'Счёт отправлен выбранным аккаунтам', fail: 'Не удалось отправить. Проверьте права и повторите.', noSelection: 'Выберите хотя бы одного получателя.' },
  zh: { friends: '好友', groups: '群组', search: '好友名称或完整 @username', view: '查看全部', less: '收起', choose: '选择群组成员', available: '账号', guest: '未关联账号', selected: '已选', send: '发送账单', sending: '处理中…', empty: '没有匹配的好友', emptyGroups: '暂无群组', unauth: '登录后可直接发送，也可使用下方链接。', note: '只能直接发送给已验证的 FairShare 账号。未关联账号的成员不可发送。分享不会修改费用分摊。', success: '已向选定账号发送账单', fail: '分享失败，请检查权限后重试。', noSelection: '请至少选择一名收件人。' },
} as const;

type PickerProps = {
  bill: BillSession; groups: MemberGroup[]; locale: Locale; active: boolean; blocked?: boolean;
};

export function ShareRecipientPicker(props: PickerProps) {
  const owner = useAuthStore(state => state.user?.id);
  return <RecipientPickerSession key={JSON.stringify([owner, props.bill.id, props.active])} {...props} />;
}

function RecipientPickerSession({ bill, groups, locale, active, blocked = false }: PickerProps) {
  const label = words[locale];
  const unavailableAccount = { vi: 'Chưa thể xác minh tài khoản', en: 'Account unavailable', ru: 'Аккаунт недоступен', zh: '账号暂不可用' }[locale];
  const userId = useAuthStore(state => state.user?.id);
  const shareBillWithFriends = useBillStore(state => state.shareBillWithFriends);
  const [tab, setTab] = useState<Tab>('friends');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [directoryAccounts, setDirectoryAccounts] = useState<DirectoryAccount[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState(false);
  const [verifiedDirectoryIds, setVerifiedDirectoryIds] = useState<Set<string>>(new Set());
  const [groupVerification, setGroupVerification] = useState<{ key: string; ids: Set<string> } | null>(null);
  const [loading, setLoading] = useState(false);
  const [groupLoading, setGroupLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedFriends, setExpandedFriends] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState(false);
  const [groupId, setGroupId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [grantPayment, setGrantPayment] = useState(true);
  const canGrant = !isVersionedBill(bill) && !paymentV2Preview && !bill.isSharedBill &&
    (!bill.user_id || bill.user_id === userId);
  const grantCopy = {
    vi: { label: 'Cho phép người nhận bill có khoản nợ trả cho tôi xem thông tin nhận tiền của tôi', failed: 'Đã gửi hóa đơn, nhưng chưa cấp được đầy đủ quyền xem thông tin chuyển khoản. Hãy gửi lại hoặc cấp quyền trong phần Chuyển khoản.' },
    en: { label: 'Let selected payers who owe me see my payment details', failed: 'Bill sent, but some payment access could not be granted. Resend or manage access in Transfers.' },
    ru: { label: 'Разрешить выбранным должникам видеть мои реквизиты', failed: 'Счёт отправлен, но не все права на реквизиты выданы. Отправьте повторно или настройте доступ в переводах.' },
    zh: { label: '允许选中的欠款人查看我的收款信息', failed: '账单已发送，但部分收款信息权限未授予。请重新发送或在转账中管理权限。' },
  }[locale];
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
  const groupAccountKey = [...new Set(linkedGroupIds.map(id => id.toLowerCase()))].sort().join(',');

  const verifiedGroupProfiles = groupVerification?.key === groupAccountKey ? groupVerification.ids : new Set<string>();

  useEffect(() => {
    if (!active) return;
    setTab('friends'); setQuery(''); setExpandedGroups(false); setExpandedFriends(false);
    setGroupId(''); setSelectedIds([]); setNotice(''); setError('');
    setDirectoryAccounts([]); setVerifiedDirectoryIds(new Set()); setDirectoryError(false);
    if (!userId || !supabase) { setFriends([]); setLoading(false); return; }
    let live = true;
    setLoading(true);
    const session = captureIdentitySession();
    void getCachedFriendProfiles().then(rows => {
      if (live && session.current()) setFriends(rows.filter(p => p.id !== userId).map(p => ({
        id: p.id, display_name: p.display_name || p.username || p.id.slice(0, 8), avatar_url: p.avatar_url,
      })));
    }).catch(() => { if (live && session.current()) setError(label.fail); })
      .finally(() => { if (live && session.current()) setLoading(false); });
    return () => { live = false; };
  }, [active, userId]);

  useEffect(() => {
    if (!active || !userId || !supabase || !groupAccountKey) {
      setGroupVerification(null);
      setGroupLoading(false);
      return;
    }
    let live = true;
    setGroupVerification(null);
    setGroupLoading(true);
    const session = captureIdentitySession();
    void getAccountIdentities(groupAccountKey.split(',')).then(rows => {
      if (live && session.current()) setGroupVerification({ key: groupAccountKey, ids: new Set(rows.map(row => row.id)) });
    }).catch(() => { if (live && session.current()) setError(label.fail); })
      .finally(() => { if (live && session.current()) setGroupLoading(false); });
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
    const session = captureIdentitySession();
    let cancelled = false;
    setDirectoryLoading(false);
    const timer = setTimeout(async () => {
      if (cancelled || !session.current()) return;
      setDirectoryLoading(true);
      try {
        const { data, error } = await client.rpc('fairshare_search_accounts', {
          p_query: raw,
          p_limit: 1,
        });
        if (error) throw error;
        if (cancelled || !session.current()) return;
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
        if (!cancelled && session.current()) { setDirectoryAccounts([]); setDirectoryError(true); }
      } finally {
        if (!cancelled && session.current()) setDirectoryLoading(false);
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

  const sendingRef = useRef(false);
  const send = async () => {
    if (sendingRef.current || !active || useAuthStore.getState().user?.id !== userId || useBillStore.getState().currentBill?.id !== bill.id) return;
    const session = captureIdentitySession();
    const revision = billSaveRevision(bill);
    setError(''); setNotice('');
    // Revalidate selection at click time after any account/group changes.
    if (blocked) { setError(label.fail); return; }
    const recipients = selectedIds.filter(isVerifiedRecipient);
    if (!recipients.length) { setError(label.noSelection); return; }
    if (!userId) { setError(label.unauth); return; }
    sendingRef.current = true;
    setSending(true);
    try {
      const success = await shareBillWithFriends(bill.id, recipients);
      if (!session.current()) return;
      if (!success) { setError(useBillStore.getState().syncError || label.fail); return; }
      setNotice(label.success);
      if (grantPayment && canGrant) {
        const current = () => {
          const activeBill = useBillStore.getState().currentBill;
          return session.current() && activeBill?.id === bill.id && billSaveRevision(activeBill) === revision;
        };
        try { await grantSharedPaymentAccess(bill.id, userId, recipients, current); }
        catch { if (current()) setError(grantCopy.failed); }
      }
    } catch (caught) { console.error('Share action failed:', caught); if (session.current()) setError(label.fail); }
    finally { sendingRef.current = false; if (session.current()) setSending(false); }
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
              const accountId = (linked.userId || linked.user_id || '').toLowerCase();
              const valid = isValidUUID(accountId) && accountId !== userId && (friendIds.has(accountId) || verifiedGroupProfiles.has(accountId));
              const selected = valid && selectedIds.includes(accountId);
              return <div className="fs-recipient-linked-row" key={guestKey}>
                <button type="button" className={`fs-recipient-person ${selected ? 'is-selected' : ''} ${!valid ? 'fs-recipient-person--unlinked' : ''}`}
                  disabled={!valid} aria-pressed={selected} onClick={() => { if (valid) toggleId(accountId); }}>
                  {member.avatar_url ? <img src={member.avatar_url} alt="" /> : <span className="fs-recipient-avatar">{(member.name || '•').charAt(0).toUpperCase()}</span>}
                  <span className="fs-recipient-person-name">{member.name || '—'}<small>{valid ? label.available : groupLoading && isValidUUID(accountId) ? label.sending : isValidUUID(accountId) ? unavailableAccount : label.guest}</small></span>
                  <span className="fs-recipient-check">{selected && <Check size={15} />}</span>
                </button>

              </div>;
            })}
          </div>}
        </>}
      </div>}
      <p className="fs-recipient-note">{label.note}</p>
      {canGrant && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-accent" checked={grantPayment}
          disabled={sending} onChange={event => setGrantPayment(event.target.checked)} />
        <span>{grantCopy.label}</span>
      </label>}
      <div className="fs-recipient-footer"><span>{label.selected}: {directCount}</span>
        <button type="button" disabled={sending || directCount === 0 || blocked} onClick={() => void send()} className="fs-share-link-button"><Send size={16} /> {sending ? label.sending : label.send}</button>
      </div>
      {notice && <p role="status" className="fs-recipient-success"><Check size={15} />{notice}</p>}
      {error && <p role="alert" className="fs-recipient-error">{error}</p>}
    </div>
  );
}
