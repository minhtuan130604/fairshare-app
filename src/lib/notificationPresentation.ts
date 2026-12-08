import type { AppNotification } from '../store/useNotificationStore';
import type { DisplayType, Locale } from './adminExpansionService';

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string | undefined => typeof v === 'string' && v.trim() ? v : undefined;
export function notificationPresentation(n: AppNotification, locale: Locale) {
  const data = object(n.data) ? n.data : {};
  const supportReply = n.type === 'support_reply';
  const v2 = n.type === 'system_announcement' && data.source === 'admin_broadcast_v2';
  const translations: Record<string, unknown> = object(data.i18n) ? data.i18n : {};
  const local = object(translations[locale]) ? translations[locale] : {};
  const fallbackKey = typeof data.fallback_locale === 'string' && ['vi', 'en', 'ru', 'zh'].includes(data.fallback_locale) ? data.fallback_locale : '';
  const fallback = v2 && object(translations[fallbackKey]) ? translations[fallbackKey] : {};
  const display: DisplayType = v2 && ['standard', 'announcement', 'important', 'critical'].includes(String(data.display_type)) ? data.display_type as DisplayType : 'standard';
  return {
    v2, display,
    title: supportReply ? notificationCopy[locale].supportReply : text(local.title) ?? text(fallback.title) ?? text(n.title) ?? '',
    description: text(local.description) ?? text(fallback.description) ?? text(n.description) ?? '',
    requiresAcknowledgment: v2 && display === 'critical' && data.requires_acknowledgment === true,
    artwork: supportReply ? null : `/mascots/pip-${display === 'important' || display === 'critical' ? 'guardian' : data.recipient_scope === 'selected' ? 'messenger' : 'broadcast'}.png`,
  };
}

export const notificationCopy = {
  vi: { title: 'Thông báo', supportReply: 'Phản hồi từ bộ phận hỗ trợ', detail: 'Xem chi tiết', close: 'Đóng', back: 'Quay lại thông báo', read: 'Đánh dấu đã đọc', ack: 'Tôi đã hiểu', acknowledged: 'Đã xác nhận', pending: 'Đang xác nhận…', error: 'Chưa thể xác nhận. Vui lòng thử lại.', note: 'Xác nhận độc lập với trạng thái đã đọc.', critical: 'Cần xác nhận', important: 'Quan trọng', announcement: 'Thông báo từ FairShare' },
  en: { title: 'Notifications', supportReply: 'Support replied to your message', detail: 'View details', close: 'Close', back: 'Back to notifications', read: 'Mark as read', ack: 'I understand', acknowledged: 'Acknowledged', pending: 'Confirming…', error: 'Could not confirm. Please try again.', note: 'Acknowledgment is separate from read status.', critical: 'Acknowledgment required', important: 'Important', announcement: 'FairShare announcement' },
  ru: { title: 'Уведомления', supportReply: 'Ответ службы поддержки', detail: 'Подробнее', close: 'Закрыть', back: 'К уведомлениям', read: 'Отметить прочитанным', ack: 'Мне понятно', acknowledged: 'Подтверждено', pending: 'Подтверждение…', error: 'Не удалось подтвердить. Повторите попытку.', note: 'Подтверждение не зависит от статуса прочтения.', critical: 'Нужно подтверждение', important: 'Важно', announcement: 'Объявление FairShare' },
  zh: { title: '通知', supportReply: '支持团队回复了你的消息', detail: '查看详情', close: '关闭', back: '返回通知', read: '标记为已读', ack: '我已了解', acknowledged: '已确认', pending: '正在确认…', error: '无法确认，请重试。', note: '确认与已读状态相互独立。', critical: '需要确认', important: '重要', announcement: 'FairShare 公告' },
} as const;
