import { resolveFinancialBill } from './financialAdapter';
import { minorUnitsToCheckedNumber } from './financialMoney';

/** Report-only identity resolution: never infer a share from a display name. */
export function versionedReportMetrics(document: unknown, accountId: string | undefined) {
  const resolved = resolveFinancialBill(document);
  if (resolved.kind !== 'v2') return null;
  const { result } = resolved;
  if (result.status !== 'complete' || !result.totals || !result.memberBreakdowns) return null;
  const bill = document as { user_id?: string; members: unknown[]; timelineMembers?: unknown[] };
  if (bill.user_id && bill.user_id !== accountId) return null;
  const claims = new Map<string, boolean>();
  for (const raw of [...bill.members, ...(bill.timelineMembers ?? [])]) {
    const member = raw as { id: string; userId?: unknown; user_id?: unknown };
    const a = member.userId, b = member.user_id;
    if ((a != null && typeof a !== 'string') || (b != null && typeof b !== 'string') || (a && b && a !== b)) return null;
    const claim = a || b;
    const own = accountId ? claim === accountId || (!claim && member.id === accountId) : !claim && member.id === 'member_me_default';
    if (claims.has(member.id) && claims.get(member.id) !== own) return null;
    claims.set(member.id, own);
  }
  const ownIds = [...claims].filter(([, own]) => own).map(([id]) => id);
  if (ownIds.length !== 1) return null;
  const row = result.memberBreakdowns.find(row => row.memberId === ownIds[0]);
  if (!row) return null;
  try {
    return { currency: result.currency, total: minorUnitsToCheckedNumber(result.totals.total, result.currency), share: minorUnitsToCheckedNumber(row.owed, result.currency) };
  } catch { return null; }
}
