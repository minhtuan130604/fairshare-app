import { describe, expect, it } from 'vitest';
import { notificationPresentation as present } from './notificationPresentation';
import type { AppNotification } from '../store/useNotificationStore';
const base: AppNotification = { id: 'n', type: 'system_announcement', title: 'Legacy', description: 'Body', isRead: false, createdAt: '', data: { source: 'admin_broadcast_v2', display_type: 'critical', requires_acknowledgment: true, fallback_locale: 'ru', i18n: { en: { title: 'English' }, ru: { title: 'Русский', description: 'Текст' } } } };
describe('notification presentation contract', () => {
  it('uses locale, explicit fallback, then legacy independently for each field', () => {
    expect(present(base, 'en')).toMatchObject({ title: 'English', description: 'Текст', requiresAcknowledgment: true });
    expect(present(base, 'vi').title).toBe('Русский');
    expect(present({ ...base, data: {} }, 'zh')).toMatchObject({ title: 'Legacy', description: 'Body', display: 'standard' });
  });
  it.each([null, [], 'invalid', { i18n: { en: { title: 9, description: {} } } }])('handles malformed payload %j safely', data => {
    expect(present({ ...base, data: data as never }, 'en')).toMatchObject({ title: 'Legacy', description: 'Body', display: 'standard', requiresAcknowledgment: false });
  });
  it('does not infer severity or acknowledgment from title or legacy metadata', () => {
    expect(present({ ...base, title: 'CRITICAL', data: { display_type: 'critical', requires_acknowledgment: true } }, 'en').requiresAcknowledgment).toBe(false);
    expect(present({ ...base, data: { ...base.data, display_type: 'unknown' } }, 'en').display).toBe('standard');
  });
  it.each(['important', 'critical'])('uses Guardian for %s regardless of scope', display_type => {
    expect(present({ ...base, data: { ...base.data, display_type, recipient_scope: 'selected' } }, 'en').artwork).toContain('guardian');
  });
  it('maps all and selected audiences to approved assets', () => {
    expect(present({ ...base, data: { ...base.data, display_type: 'standard', recipient_scope: 'all' } }, 'en').artwork).toContain('broadcast');
    expect(present({ ...base, data: { ...base.data, display_type: 'announcement', recipient_scope: 'selected' } }, 'en').artwork).toContain('messenger');
  });
});

it('localizes a share in EN and RU while retaining the actual bill and sender names', () => {
  const share = { ...base, type: 'bill_shared' as const, description: 'Ouranos đã chia sẻ hóa đơn',
    data: { billTitle: 'Пятёрочка', senderName: 'Ouranos' } };
  expect(present(share, 'en').description).toBe('Ouranos shared “Пятёрочка” with you.');
  expect(present(share, 'ru').description).toBe('Ouranos открывает вам доступ к счёту «Пятёрочка».');
});

it('localizes previously stored Vietnamese events without requiring new database metadata', () => {
  const share = { ...base, type: 'bill_shared' as const, data: undefined,
    description: 'Bạn được chia sẻ hóa đơn "Пятёрочка".' };
  const transfer = { ...base, type: 'transfer_reported' as const, data: undefined,
    description: 'Có thành viên đã báo chuyển tiền cho hóa đơn "Hóa đơn".' };
  expect(present(share, 'en').description).toBe('“Пятёрочка” was shared with you.');
  expect(present(transfer, 'ru').description).not.toContain('Hóa đơn');
  expect(present({ ...base, type: 'support_reply', description: 'Nội dung hỗ trợ gốc' }, 'en').description)
    .toBe('Nội dung hỗ trợ gốc');
});
