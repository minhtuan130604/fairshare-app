import { useState } from 'react';
import { usePrivateBillAvatar } from './usePrivateBillAvatar';
import { useLinkedAccountAvatar } from './useLinkedAccountAvatar';
import { UserRound } from 'lucide-react';
import type { Member } from '../../types/bill';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';

export interface AvatarProps {
  member?: Member | null;
  name?: string;
  avatarColor?: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

// Bảng màu hex tương ứng hỗ trợ vòng quay may mắn (LuckyRoulette) và các thành phần CSS
const COLOR_MAP: Record<string, string> = {
  'bg-emerald-500': '#10b981',
  'bg-blue-500': '#3b82f6',
  'bg-purple-500': '#a855f7',
  'bg-pink-500': '#ec4899',
  'bg-orange-500': '#f97316',
  'bg-cyan-500': '#06b6d4',
  'bg-rose-500': '#f43f5e',
  'bg-indigo-500': '#6366f1',
  'bg-amber-500': '#f59e0b',
  'bg-teal-500': '#14b8a6',
};

const PALETTE = Object.values(COLOR_MAP);

export function avatarBackground(
  target?: { avatarColor?: string; name?: string; id?: string } | string | null
): string {
  if (!target) return PALETTE[0];

  // Nếu truyền vào chuỗi (ví dụ: member.id hoặc class màu Tailwind)
  if (typeof target === 'string') {
    if (COLOR_MAP[target]) return COLOR_MAP[target];
    if (target.startsWith('#') || target.startsWith('rgb')) return target;

    // Băm ID ra một mã màu hex cố định trong bảng màu
    let hash = 0;
    for (let i = 0; i < target.length; i++) {
      hash = target.charCodeAt(i) + ((hash << 5) - hash);
    }
    return PALETTE[Math.abs(hash) % PALETTE.length];
  }

  // Nếu truyền vào object Member
  if (target.avatarColor && COLOR_MAP[target.avatarColor]) {
    return COLOR_MAP[target.avatarColor];
  }
  if (target.avatarColor) return target.avatarColor;

  return PALETTE[0];
}

export function Avatar({
  member,
  name,
  avatarColor,
  avatarUrl,
  size = 'md',
  className = '',
}: AvatarProps) {
  const sizeClasses = {
    sm: 'w-6 h-6 text-xs',
    md: 'w-8 h-8 text-sm',
    lg: 'w-10 h-10 text-base',
  };

  const currentSize = sizeClasses[size];
  const user = useAuthStore((state) => state.user);
  const profile = useProfileStore((state) => state.profile);
  const memberIdentity = member as (Member & { userId?: string; user_id?: string }) | undefined;
  const isCurrentUser = Boolean(
    user && (memberIdentity?.id === user.id || memberIdentity?.userId === user.id || memberIdentity?.user_id === user.id ||
      (memberIdentity?.email && memberIdentity.email.toLowerCase().trim() === user.email?.toLowerCase().trim())),
  );
  // A bill member's local id is NOT proof of account identity. Only a verified
  // linked userId/user_id may resolve a remote profile, never a matching name.
  const linkedId = memberIdentity?.userId || memberIdentity?.user_id || '';
  const linkedAccountAvatar = useLinkedAccountAvatar(
    user?.id ?? '', !isCurrentUser && linkedId && linkedId !== user?.id ? linkedId : '',
  );
  const ownProfileAvatar = isCurrentUser && profile?.id === user?.id ? profile?.avatar_url?.trim() : undefined;
  const rawMetadataAvatar = isCurrentUser ? (user?.user_metadata?.avatar_url || user?.user_metadata?.picture) : undefined;
  const ownMetadataAvatar = typeof rawMetadataAvatar === 'string' ? rawMetadataAvatar.trim() : undefined;
  const savedAvatar = avatarUrl?.trim() || member?.avatar_url?.trim() || '';
  // Current account profile is authoritative over any snapshot in a bill.
  // Linked accounts use the latest profile when RLS allows it; otherwise show
  // the saved avatar as fallback. Unlinked guests retain their original image.
  const resolvedAvatarUrl = isCurrentUser
    ? (ownProfileAvatar || ownMetadataAvatar || savedAvatar)
    : (linkedAccountAvatar || savedAvatar);
  const privateAvatar = usePrivateBillAvatar(resolvedAvatarUrl, member);
  const displayAvatarUrl = resolvedAvatarUrl.startsWith('bill-avatar:') ? privateAvatar.url : resolvedAvatarUrl;
  const resolvedName = name || member?.name || '';
  const initial = resolvedName.trim() ? resolvedName.trim().charAt(0).toUpperCase() : ''; 
  const [failedUrl, setFailedUrl] = useState('');

  if (displayAvatarUrl && failedUrl !== displayAvatarUrl) {
    return (
      <img
        src={displayAvatarUrl}
        alt={resolvedName || 'Avatar'}
        onError={() => { privateAvatar.invalidate(); setFailedUrl(displayAvatarUrl); }}
        className={`${currentSize} rounded-full object-cover border border-line shrink-0 ${className}`}
      />
    );
  }

  const bgClass = avatarColor || member?.avatarColor || 'bg-emerald-500';

  return (
    <div
      className={`${currentSize} rounded-full flex items-center justify-center font-semibold text-slate-950 shrink-0 ${bgClass} ${className}`}
    >
      {initial || <UserRound size={size === 'sm' ? 13 : size === 'md' ? 17 : 20} aria-hidden="true" />}
    </div>
  );
}