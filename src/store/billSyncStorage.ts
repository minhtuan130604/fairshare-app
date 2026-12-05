import type { MemberGroup } from '../types/bill';
import { sanitizeGroups, stripBase64Images } from './billSnapshot';

const GROUPS_PENDING_KEY_PREFIX = 'fairshare_groups_pending:';
export const readPendingGroups = (userId: string): MemberGroup[] | null => {
  try {
    const raw = localStorage.getItem(GROUPS_PENDING_KEY_PREFIX + userId);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? sanitizeGroups(parsed as MemberGroup[]) : null;
  } catch { return null; }
};
export const setGroupsPending = (userId: string, snapshot: MemberGroup[] | null) => {
  try {
    if (snapshot !== null) localStorage.setItem(GROUPS_PENDING_KEY_PREFIX + userId, JSON.stringify(stripBase64Images(snapshot)));
    else localStorage.removeItem(GROUPS_PENDING_KEY_PREFIX + userId);
  } catch { /* Storage might be unavailable; in-memory group state is retained. */ }
};
export const getSessionSyncTime = (key: string, userId: string): number => {
  try {
    return Number(sessionStorage.getItem(`${key}:${userId}`) || 0);
  } catch {
    return 0;
  }
};

export const setSessionSyncTime = (key: string, userId: string): void => {
  try {
    sessionStorage.setItem(`${key}:${userId}`, String(Date.now()));
  } catch {
    // sessionStorage có thể bị chặn trong private browsing.
  }
};
