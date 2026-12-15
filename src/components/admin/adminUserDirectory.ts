import type { AdminUserRow } from '../../lib/adminModels';
import type { Locale } from '../../hooks/useLocale';

// Directory filters operate only on the already-authorized rows supplied by the page.
export function filterAdminUsers(
  usersList: readonly AdminUserRow[],
  { userSearch, userRole, userActivity, userSort, locale }: {
    userSearch: string; userRole: string; userActivity: string; userSort: string; locale: Locale;
  },
  now: number,
): AdminUserRow[] {
  const query = userSearch.trim().toLocaleLowerCase();
  const time = (value: string) => Date.parse(value) || 0;
  return usersList.filter((u) => {
    if (query && !u.email.toLocaleLowerCase().includes(query) && !u.display_name.toLocaleLowerCase().includes(query)) return false;
    if (userRole === 'admin' && !u.is_admin) return false;
    if (userRole === 'member' && u.is_admin) return false;
    if (userActivity === 'never' && u.last_sign_in_at !== null) return false;
    if (userActivity === 'recent') {
      const signedIn = u.last_sign_in_at ? Date.parse(u.last_sign_in_at) : NaN;
      if (!Number.isFinite(signedIn) || signedIn > now || now - signedIn > 7 * 86400000) return false;
    }
    return true;
  }).sort((a, b) => {
    const comparison = userSort === 'name' ? a.display_name.localeCompare(b.display_name, locale)
      : userSort === 'bills' ? b.bills_count - a.bills_count
      : userSort === 'oldest' ? time(a.created_at) - time(b.created_at)
      : time(b.created_at) - time(a.created_at);
    return comparison || a.id.localeCompare(b.id);
  });
}

export function paginateAdminUsers(filteredUsers: readonly AdminUserRow[], userPage: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const visiblePage = Math.min(userPage, pageCount);
  const pageStart = (visiblePage - 1) * pageSize;
  const visibleUsers = filteredUsers.slice(pageStart, pageStart + pageSize);
  return { pageCount, visiblePage, pageStart, visibleUsers };
}
