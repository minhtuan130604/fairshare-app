import { useEffect, useState } from 'react';
import { captureIdentitySession, getAccountIdentities } from '../../lib/accountIdentity';
import { getCachedFriendProfiles, getCachedFriendships, type FriendIdentityProfile } from '../../lib/socialCache';
import { linkedFriendName, outgoingFriendAlias } from '../../lib/financialMemberPresentation';
import { isValidUUID } from '../../utils/isValidUUID';
import type { Locale } from '../../hooks/useLocale';
import type { FinancialCreateDraft } from '../../lib/financialCreateV2';

export function VersionedLinkedFriends({ owner, members, locale, add }: {
  owner: string; members: FinancialCreateDraft['members']; locale: Locale;
  add: (member: FinancialCreateDraft['members'][number]) => void;
}) {
  const copy = {
    vi: ['Thêm bạn bè có tài khoản', 'Không có bạn bè khả dụng', 'Không thể tải bạn bè'],
    en: ['Add linked friend', 'No available friends', 'Could not load friends'],
    ru: ['Добавить друга с аккаунтом', 'Нет доступных друзей', 'Не удалось загрузить друзей'],
    zh: ['添加已关联好友', '暂无可用好友', '无法加载好友'],
  }[locale];
  const [profiles, setProfiles] = useState<FriendIdentityProfile[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const session = captureIdentitySession();
    if (session.owner !== owner) return;
    void getCachedFriendProfiles().then(async rows => {
      if (!active || !session.current()) return;
      const missing = rows.filter(p => !p.display_name?.trim() && !p.username?.trim());
      const [identities, friendships] = missing.length ? await Promise.all([
        getAccountIdentities(missing.map(p => p.id)).catch(() => []),
        getCachedFriendships().catch(() => []),
      ]) : [[], []];
      if (!active || !session.current()) return;
      const resolved = new Map(identities.map(p => [p.id, p]));
      setProfiles(rows.map(p => {
        const identity = resolved.get(p.id);
        return identity ? { ...p, display_name: identity.display_name?.trim() || p.display_name,
          username: identity.username?.trim() || p.username } : p;
      }));
      setAliases(Object.fromEntries(missing.map(p => [p.id, outgoingFriendAlias(friendships, owner, p.id)])));
    }).catch(() => { if (active && session.current()) setFailed(true); });
    return () => { active = false; };
  }, [owner]);
  const choices = profiles.filter(p => isValidUUID(p.id) && p.id !== owner && !members.some(m => m.id === p.id));
  return <label className="block text-sm">{copy[0]}
    <select className="input w-full" value="" disabled={failed || !choices.length} onChange={event => {
      const session = captureIdentitySession();
      const friend = choices.find(p => p.id === event.target.value);
      if (friend && session.owner === owner && session.current()) add({ id: friend.id, accountId: friend.id,
        name: linkedFriendName(friend, locale, aliases[friend.id]) });
    }}>
      <option value="">{failed ? copy[2] : choices.length ? copy[0] : copy[1]}</option>
      {choices.map(p => <option key={p.id} value={p.id}>{linkedFriendName(p, locale, aliases[p.id])}{p.display_name?.trim() && p.username ? ' (@' + p.username + ')' : ''}</option>)}
    </select>
  </label>;
}
