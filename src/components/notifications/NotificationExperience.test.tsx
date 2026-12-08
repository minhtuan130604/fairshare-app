// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import type { AppNotification } from '../../store/useNotificationStore';
const auth = vi.hoisted(() => ({ user: { id: 'a' } }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: { getState: () => auth } }));
vi.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en' }) }));
const state = create<{ notifications: AppNotification[]; ownerId: string; markAsRead: (id: string) => void; acknowledgeNotification: (id: string) => Promise<void> }>(() => ({ notifications: [], ownerId: 'a', markAsRead: vi.fn(), acknowledgeNotification: vi.fn() }));
vi.mock('../../store/useNotificationStore', () => ({ useNotificationStore: (selector: (s: unknown) => unknown) => state(selector) }));
import { NotificationExperience } from './NotificationExperience';
let host: HTMLDivElement, root: Root;
const close = vi.fn();
const row = (id: string, display_type: string): AppNotification => ({ id, type: 'system_announcement', title: id, description: '<script>plain text</script>', createdAt: '', isRead: false, data: { source: 'admin_broadcast_v2', display_type, requires_acknowledgment: display_type === 'critical' } });
const render = (selectedId: string | null = null, userId = 'a') => act(async () => root.render(<NotificationExperience key={userId} userId={userId} selectedId={selectedId} onClose={close} />));
const click = async (label: string) => { const b = [...host.querySelectorAll('button')].find(x => x.textContent?.includes(label)); expect(b).toBeTruthy(); await act(async () => b!.click()); };
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers(); sessionStorage.clear(); auth.user = { id: 'a' }; close.mockClear();
  state.setState({ notifications: [], ownerId: 'a', markAsRead: vi.fn(), acknowledgeNotification: vi.fn().mockResolvedValue(undefined) });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); });
it('shows a toast once across refresh and read changes; dismissal does not mark read', async () => {
  state.setState({ notifications: [row('toast', 'announcement')] }); await render();
  expect(host.querySelector('.fs-notice--toast')).not.toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(8000));
  await act(async () => state.setState({ notifications: [row('toast', 'announcement')] }));
  expect(host.querySelector('.fs-notice--toast')).toBeNull(); expect(state.getState().markAsRead).not.toHaveBeenCalled();
});
it('prioritizes critical, supports several notices, and leaves account controls unblocked', async () => {
  state.setState({ notifications: [row('important', 'important'), row('critical1', 'critical'), row('critical2', 'critical')] }); await render();
  expect(host.querySelector('.fs-notice strong')?.textContent).toBe('critical1');
  expect(host.querySelector('dialog')).toBeNull();
  await act(async () => (host.querySelector('[aria-label="Close"]') as HTMLButtonElement).click());
  expect(host.querySelector('.fs-notice strong')?.textContent).toBe('critical2');
  expect(state.getState().acknowledgeNotification).not.toHaveBeenCalled();
});
it('keeps ack explicit, retries failure, and renders body as text', async () => {
  const ack = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(undefined);
  state.setState({ notifications: [row('critical', 'critical')], acknowledgeNotification: ack }); await render('critical');
  expect(host.querySelector('script')).toBeNull(); expect(host.textContent).toContain('<script>plain text</script>');
  expect(ack).not.toHaveBeenCalled(); await click('I understand');
  expect(host.querySelector('[role="alert"]')).not.toBeNull(); await click('I understand'); expect(ack).toHaveBeenCalledTimes(2);
  await click('Back to notifications'); expect(close).toHaveBeenCalled(); expect(ack).toHaveBeenCalledTimes(2);
});
it('hides old-account data immediately and starts clean after switching accounts', async () => {
  state.setState({ notifications: [row('private-a', 'critical')] }); await render('private-a');
  auth.user = { id: 'b' }; await render(null, 'b'); expect(host.textContent).not.toContain('private-a');
  await act(async () => state.setState({ ownerId: 'b', notifications: [row('b-toast', 'announcement')] }));
  expect(host.textContent).toContain('b-toast');
});
it('read-all does not remove a pending critical confirmation and server ack does', async () => {
  state.setState({ notifications: [{ ...row('critical', 'critical'), isRead: true }] }); await render();
  expect(host.textContent).toContain('Acknowledgment required');
  await act(async () => state.setState({ notifications: [{ ...row('critical', 'critical'), isRead: true, acknowledgedAt: '2026-12-08T00:00:00Z' }] }));
  expect(host.querySelector('.fs-notice')).toBeNull();
});

it('retains toast dedup across remounts within the same browser session', async () => {
  state.setState({ notifications: [row('session-toast', 'announcement')] }); await render();
  expect(host.querySelector('.fs-notice--toast')).not.toBeNull();
  await act(async () => root.unmount()); root = createRoot(host); await render();
  expect(host.querySelector('.fs-notice--toast')).toBeNull();
});
