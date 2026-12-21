import { resolveFinancialBill } from './financialAdapter';
import { minorUnitsToCheckedNumber } from './financialMoney';

function validatedOwnMemberId(document: unknown, accountId: string | undefined, members: unknown[], timelineMembers: unknown[] | undefined) {
  const bill = document as { user_id?: string };
  if (bill.user_id && bill.user_id !== accountId) return null;
  const claims = new Map<string, boolean>();
  for (const raw of [...members, ...(timelineMembers ?? [])]) {
    const member = raw as { id: string; userId?: unknown; user_id?: unknown };
    const a = member.userId, b = member.user_id;
    if ((a != null && typeof a !== 'string') || (b != null && typeof b !== 'string') || (a && b && a !== b)) return null;
    const claim = a || b;
    const own = accountId ? claim === accountId || (!claim && member.id === accountId) : !claim && member.id === 'member_me_default';
    if (claims.has(member.id) && claims.get(member.id) !== own) return null;
    claims.set(member.id, own);
  }
  const ownIds = [...claims].filter(([, own]) => own).map(([id]) => id);
  return ownIds.length === 1 ? ownIds[0] : null;
}

/** Report-only identity resolution: never infer a share from a display name. */
export function versionedReportMetrics(document: unknown, accountId: string | undefined) {
  const resolved = resolveFinancialBill(document);
  if (resolved.kind !== 'v2') return null;
  const { result } = resolved;
  if (result.status !== 'complete' || !result.totals || !result.memberBreakdowns) return null;
  const bill = document as { members: unknown[]; timelineMembers?: unknown[] };
  const ownId = validatedOwnMemberId(document, accountId, bill.members, bill.timelineMembers);
  if (!ownId) return null;
  const row = result.memberBreakdowns.find(row => row.memberId === ownId);
  if (!row) return null;
  try {
    return { currency: result.currency, total: minorUnitsToCheckedNumber(result.totals.total, result.currency), share: minorUnitsToCheckedNumber(row.owed, result.currency) };
  } catch { return null; }
}

export function versionedReportMinorMetrics(document: unknown, accountId: string | undefined) {
  const resolved = resolveFinancialBill(document);
  if (resolved.kind !== 'v2' || resolved.result.status !== 'complete' || !resolved.result.totals || !resolved.result.memberBreakdowns) return null;
  const bill = document as { members: unknown[]; timelineMembers?: unknown[] };
  const ownId = validatedOwnMemberId(document, accountId, bill.members, bill.timelineMembers);
  const row = ownId ? resolved.result.memberBreakdowns.find(item => item.memberId === ownId) : null;
  return row ? { currency: resolved.result.currency, totalMinor: resolved.result.totals.total, shareMinor: row.owed } : null;
}
