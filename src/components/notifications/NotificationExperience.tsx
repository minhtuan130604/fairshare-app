import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useAuthStore } from '../../store/useAuthStore';
import { useNotificationStore, type AppNotification } from '../../store/useNotificationStore';
import { notificationCopy, notificationPresentation } from '../../lib/notificationPresentation';
import './NotificationExperience.css';

function readSeen(userId: string): Set<string> {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(`fairshare_notification_toasts_${userId}`) || '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(-200) : []);
  } catch { return new Set(); }
}

// One host in Header. Account-keyed mounting prevents old dialogs/timers leaking into a new account.
export function NotificationExperience({ userId, selectedId, onClose }: { userId: string; selectedId: string | null; onClose: () => void }) {
  const { locale } = useLocale();
  const copy = notificationCopy[locale];
  const rows = useNotificationStore(s => s.notifications);
  const ownerId = useNotificationStore(s => s.ownerId);
  const markRead = useNotificationStore(s => s.markAsRead);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [toastHovered, setToastHovered] = useState(false);
  const [toastFocused, setToastFocused] = useState(false);
  const [toastId, setToastId] = useState<string | null>(null);
  const [seen] = useState(() => readSeen(userId));
  const owned = ownerId === userId && useAuthStore.getState().user?.id === userId;
  const notifications = owned ? rows : [];
  const selected = notifications.find(n => n.id === (selectedId ?? detailId));
  const pending = notifications.filter(n => {
    const p = notificationPresentation(n, locale);
    return p.v2 && !dismissed.has(n.id) && (p.display === 'critical' ? !n.acknowledgedAt : p.display === 'important' && !n.isRead);
  }).sort((a, b) => Number(notificationPresentation(b, locale).display === 'critical') - Number(notificationPresentation(a, locale).display === 'critical'));
  const banner = pending[0];
  useEffect(() => {
    if (!owned || toastId) return;
    const next = rows.find(n => notificationPresentation(n, locale).display === 'announcement' && !n.isRead && !seen.has(n.id));
    if (next) {
      seen.add(next.id);
      setToastHovered(false);
      setToastFocused(false);
      try { sessionStorage.setItem(`fairshare_notification_toasts_${userId}`, JSON.stringify([...seen].slice(-200))); } catch { /* Memory dedup still works when storage is unavailable. */ }
      setToastId(next.id);
    }
  }, [owned, rows, locale, toastId, seen, userId]);
  useEffect(() => {
    if (!toastId || toastHovered || toastFocused) return;
    const timer = setTimeout(() => setToastId(null), 8000);
    return () => clearTimeout(timer);
  }, [toastId, toastHovered, toastFocused]);
  const toast = notifications.find(n => n.id === toastId);
  const open = (n: AppNotification) => { markRead(n.id); setDetailId(n.id); setToastId(null); };
  const close = () => { setDetailId(null); onClose(); };
  const notice = (n: AppNotification, transient: boolean) => {
    const p = notificationPresentation(n, locale);
    return <section className={`fs-notice ${transient ? 'fs-notice--toast' : `fs-notice--${p.display}`}`} onMouseEnter={() => transient && setToastHovered(true)} onMouseLeave={() => transient && setToastHovered(false)} onFocusCapture={() => transient && setToastFocused(true)} onBlurCapture={e => { if (transient && !e.currentTarget.contains(e.relatedTarget)) setToastFocused(false); }} aria-label={p.display === 'critical' ? copy.critical : copy.announcement}>
      <div role="status" aria-live="polite" className="fs-notice__content"><strong>{p.title}</strong><p>{p.description}</p></div>
      <button type="button" className="fs-notice__close icon-btn" aria-label={copy.close} onClick={() => transient ? setToastId(null) : setDismissed(old => new Set(old).add(n.id))}><X size={18} /></button>
      <button type="button" className="fs-notice__link" onClick={() => open(n)}>{p.display === 'critical' ? copy.critical : copy.detail} →</button>
    </section>;
  };
  return <>
    {banner && notice(banner, false)}
    {toast && !selected && notice(toast, true)}
    {selected && <NotificationDetail key={selected.id} notification={selected} onClose={close} />}
  </>;
}

function NotificationDetail({ notification: n, onClose }: { notification: AppNotification; onClose: () => void }) {
  const { locale } = useLocale();
  const copy = notificationCopy[locale];
  const p = notificationPresentation(n, locale);
  const ref = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const acknowledge = useNotificationStore(s => s.acknowledgeNotification);
  const markRead = useNotificationStore(s => s.markAsRead);
  useEffect(() => {
    mounted.current = true;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { mounted.current = false; dialog?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  const confirm = async () => {
    if (busy.current) return;
    busy.current = true; setPending(true); setError(false);
    try { await acknowledge(n.id); }
    catch { if (mounted.current) setError(true); }
    finally { busy.current = false; if (mounted.current) setPending(false); }
  };
  const sentAt = new Date(n.createdAt);
  const hasSentAt = Number.isFinite(sentAt.getTime());
  return <dialog ref={ref} className={n.type === 'support_reply' ? 'fs-notification-dialog fs-notification-dialog--reply' : 'fs-notification-dialog'} aria-labelledby="fs-notification-title" onCancel={e => { e.preventDefault(); onClose(); }}>
    <article className="fs-notification-article">
      <div className="fs-notification-meta"><span>FAIRSHARE · {n.type === 'support_reply' ? copy.title : p.display === 'critical' ? copy.critical : p.display === 'important' ? copy.important : copy.announcement}</span><button type="button" className="icon-btn" onClick={onClose} aria-label={copy.close}><X size={20} /></button></div>
      <header className="fs-notification-heading">
        <h2 id="fs-notification-title">{p.title}</h2>
        {hasSentAt && (
          <time dateTime={n.createdAt} className="fs-notification-timestamp">
            <span>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(sentAt)}</span>
            <span className="fs-notification-timestamp__separator" aria-hidden="true" />
            <span>{new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(sentAt)}</span>
          </time>
        )}
      </header>
      {p.artwork && <div className="fs-notification-art"><img src={p.artwork} alt="" width={180} height={180} /></div>}
      <p className="fs-notification-body">{p.description}</p>
      {p.requiresAcknowledgment && <p className="text-sm text-ink-2">{copy.note}</p>}
      {error && <p role="alert" className="text-sm text-danger">{copy.error}</p>}
      {p.requiresAcknowledgment ? <button type="button" className="btn btn-primary" disabled={pending || !!n.acknowledgedAt} onClick={() => void confirm()}>{n.acknowledgedAt ? copy.acknowledged : pending ? copy.pending : copy.ack}</button> : n.type !== 'support_reply' && <button type="button" className="btn btn-primary" onClick={() => { markRead(n.id); onClose(); }}>{copy.read}</button>}
      <button type="button" className="btn fs-notification-back" onClick={onClose}>{copy.back}</button>
    </article>
  </dialog>;
}
