export interface AdminStats {
  totalUsers: number;
  totalBills: number;
  totalShares: number;
  totalAmountVnd: number;
  totalAmountRub: number;
  pendingMessages: number;
}

export interface AdminUserRow {
  id: string;
  email: string;
  display_name: string;
  role: string;
  is_admin: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  bill_count: number;
  bills_count: number;
  shared_count: number;
  has_qr: boolean;
}

export interface SupportMessage {
  id: string;
  user_id: string | null;
  user_email: string;
  user_name: string;
  type: 'support' | 'feedback' | 'bug';
  message: string;
  rating: number | null;
  status: 'pending' | 'resolved';
  admin_reply: string | null;
  replied_at: string | null;
  created_at: string;
}

export const normalizeOverviewStats = (raw: Record<string, unknown>, pendingMessages: number): AdminStats => ({ totalUsers: Number(raw.total_users ?? 0), totalBills: Number(raw.total_bills ?? raw.totalBills ?? 0), totalShares: Number(raw.total_shares ?? 0), totalAmountVnd: Number(raw.total_amount_vnd ?? raw.total_volume_vnd ?? raw.totalAmountVnd ?? 0), totalAmountRub: Number(raw.total_amount_rub ?? raw.total_volume_rub ?? raw.totalAmountRub ?? 0), pendingMessages: Number(raw.pending_messages ?? pendingMessages ?? 0) });
export const normalizeUserRow = (raw: Record<string, unknown>): AdminUserRow => ({ id: String(raw.id ?? ''), email: String(raw.email ?? ''), display_name: String(raw.display_name ?? raw.name ?? raw.email ?? ''), role: String(raw.role ?? 'unknown'), is_admin: raw.is_admin !== false, created_at: String(raw.created_at ?? new Date().toISOString()), last_sign_in_at: raw.last_sign_in_at ? String(raw.last_sign_in_at) : null, bill_count: Number(raw.bills_count ?? 0), bills_count: Number(raw.bills_count ?? 0), shared_count: Number(raw.shared_count ?? 0), has_qr: Boolean(raw.has_qr) });
