import { supabase } from './supabase';
import { bounded } from '../store/saveQueue';
import type { Locale } from '../i18n/locale';

type ResponseStatus = 'accepted' | 'rejected';

class FriendshipError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

async function callFriendship(name: string, args: Record<string, string>, expectId = false): Promise<void> {
  if (!supabase) throw new FriendshipError('unavailable');
  const { data, error } = await bounded(supabase.rpc(name, args));
  if (error) throw new FriendshipError(error.code || 'unavailable');
  if (expectId ? typeof data !== 'string' || !data : data !== true) {
    throw new FriendshipError('unavailable');
  }
}

export function sendFriendRequest(email: string): Promise<void> {
  return callFriendship('fairshare_send_friend_request', { p_email: email.trim().toLowerCase() }, true);
}

export function respondFriendRequest(id: string, status: ResponseStatus): Promise<void> {
  return callFriendship('fairshare_respond_friend_request', { p_request_id: id, p_status: status });
}

export function removeFriendship(id: string): Promise<void> {
  return callFriendship('fairshare_remove_friendship', { p_friendship_id: id });
}

export function friendshipErrorMessage(error: unknown, locale: Locale): string {
  const code = error instanceof FriendshipError ? error.code : 'unavailable';
  const copy = {
    vi: { duplicate: 'Lời mời hoặc quan hệ bạn bè đã tồn tại.', invalid: 'Lời mời hoặc phản hồi không hợp lệ.', denied: 'Không thể thực hiện. Hãy kiểm tra tài khoản và quyền truy cập.', unavailable: 'Không thể cập nhật bạn bè. Vui lòng tải lại và thử lại.' },
    en: { duplicate: 'An invitation or friendship already exists.', invalid: 'Invalid invitation or response.', denied: 'Action not allowed. Check your account and access.', unavailable: 'Could not update friends. Refresh and try again.' },
    ru: { duplicate: 'Запрос или дружба уже существует.', invalid: 'Некорректный запрос или ответ.', denied: 'Действие недоступно. Проверьте аккаунт и права доступа.', unavailable: 'Не удалось обновить список друзей. Обновите страницу и повторите попытку.' },
    zh: { duplicate: '好友关系或邀请已存在。', invalid: '邀请或回复无效。', denied: '无法操作，请检查账户及访问权限。', unavailable: '无法更新好友，请刷新后重试。' },
  }[locale];
  return code === '23505' ? copy.duplicate : code === '22023' ? copy.invalid : code === '42501' ? copy.denied : copy.unavailable;
}
