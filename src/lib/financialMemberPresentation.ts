import type { Locale } from '../hooks/useLocale';
import type { FriendIdentityProfile } from './socialCache';

const labels = {
  vi: { self: 'Tôi', owner: 'Chủ hóa đơn', member: 'Thành viên', friend: 'Bạn FairShare' },
  en: { self: 'Me', owner: 'Bill owner', member: 'Member', friend: 'FairShare friend' },
  ru: { self: 'Я', owner: 'Владелец счёта', member: 'Участник', friend: 'Друг FairShare' },
  zh: { self: '我', owner: '账单创建者', member: '成员', friend: 'FairShare 好友' },
} as const;

// Presentation only. Never infer a payment identity from a name or email.
export function linkedFriendName(profile: FriendIdentityProfile, locale: Locale, fallback = '') {
  return profile.display_name?.trim() || (profile.username?.trim() ? '@' + profile.username.trim() : '') ||
    fallback.trim() || labels[locale].friend;
}

/** friend_email identifies the recipient, not the sender. Never return the full email. */
export function outgoingFriendAlias(rows: readonly Record<string, unknown>[], owner: string, friend: string) {
  const match = rows.find(row => row.status === 'accepted' && row.user_id === owner &&
    row.friend_id === friend && typeof row.friend_email === 'string');
  return typeof match?.friend_email === 'string' ? match.friend_email.trim().split('@')[0] : '';
}

export function financialMemberLabel(id: string, name: string | undefined, locale: Locale,
  options: { self?: boolean; owner?: boolean; shared?: boolean } = {}) {
  const copy = labels[locale];
  if (options.self) return copy.self;
  const value = name?.trim();
  const selfPlaceholder = Object.values(labels).some(label => label.self === value);
  if (options.shared && options.owner && selfPlaceholder) return copy.owner;
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
  if (!value || (uuid && [id.toLowerCase(), id.slice(0, 8).toLowerCase()].includes(value.toLowerCase()))) {
    return options.owner ? copy.owner : copy.member;
  }
  return value;
}
