import { CALCULATION_VERSION_V2, calculateFinancialV2, type FinancialInputV2 } from '../utils/financialEngineV2';
import { decodeMinorUnits, minorUnitsToDecimal, minorUnitScale } from '../utils/financialMoney';
import { financialTransferKeyV2 } from '../utils/financialTransferKey';

type Obj = Record<string, unknown>;
type Status = 'pending' | 'reported' | 'confirmed' | 'legacy_locked';
const fail = (): never => { throw new TypeError('Invalid Financial V2 payment contract'); };
function obj(v: unknown): Obj { if (!v || typeof v !== 'object' || Array.isArray(v)) return fail(); return v as Obj; }
function str(v: unknown): string { return typeof v === 'string' && v.trim() ? v : fail(); }
function bool(v: unknown): boolean { return typeof v === 'boolean' ? v : fail(); }
function uuid(v: unknown): string { const s = str(v); return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s) ? s : fail(); }
function account(v: unknown): string | null { return v === null ? null : uuid(v); }
function arr(v: unknown): unknown[] { return Array.isArray(v) ? v : fail(); }
// Object property order is irrelevant; array order and exact decimal strings are not.
function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v !== null && typeof v === 'object') { const o = obj(v); return '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}'; }
  if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return JSON.stringify(v);
  return fail();
}
export interface FinancialPaymentContext {
  billId: string;
  actorId: string;
  isOwner: boolean;
  // Must come from the trusted local strict save snapshot, not the RPC response.
  financialInput: FinancialInputV2;
}
export function parseFinancialPaymentLedgerV2(raw: unknown, context: FinancialPaymentContext) {
  const r = obj(raw), actor = uuid(context.actorId), input = context.financialInput;
  const currency = input.currency;
  if (r.billId !== context.billId || r.calculationVersion !== CALCULATION_VERSION_V2 ||
      input.calculationVersion !== CALCULATION_VERSION_V2 || r.currency !== currency ||
      r.minorUnitScale !== minorUnitScale(currency) || r.consentRequired !== false ||
      canonical(r.financialInput) !== canonical(input)) return fail();
  const revisionToken = uuid(r.revisionToken);
  const revisionNumber = r.revisionNumber;
  if (typeof revisionNumber !== 'number' || !Number.isSafeInteger(revisionNumber) || revisionNumber < 1) return fail();
  const historicalReviewRequired = bool(r.historicalReviewRequired);
  const calculated = calculateFinancialV2(input);
  if (calculated.status !== 'complete' || !calculated.settlements) return fail();
  const expected = new Map(calculated.settlements.map(t => [financialTransferKeyV2(currency,t.fromMemberId,t.toMemberId,t.amount),t]));
  const memberIds = new Set(input.memberIds), seenMembers = new Set<string>();
  const members = arr(r.members).map(rawMember => {
    const m = obj(rawMember), id = str(m.id);
    if (!memberIds.has(id) || seenMembers.has(id) || typeof m.name !== 'string') return fail();
    seenMembers.add(id); return { id, name: m.name };
  });
  if (seenMembers.size !== memberIds.size) return fail();
  const seen = new Set<string>();
  const transfers = arr(r.transfers).map(rawTransfer => {
    const t = obj(rawTransfer), key = str(t.key), e = expected.get(key);
    if (!e || seen.has(key)) return fail();
    seen.add(key);
    const amountMinor = decodeMinorUnits(t.amountMinor);
    if (e.amount !== amountMinor || t.fromMemberId !== e.fromMemberId || t.toMemberId !== e.toMemberId ||
        t.amountDecimal !== minorUnitsToDecimal(amountMinor,currency)) return fail();
    const payerUserId = account(t.payerUserId), receiverUserId = account(t.receiverUserId);
    const payerIdentityVerified = bool(t.payerIdentityVerified), receiverIdentityVerified = bool(t.receiverIdentityVerified);
    const status = t.status as Status, source = t.source;
    if (!['pending','reported','confirmed','legacy_locked'].includes(status) || (source !== 'none' && source !== 'v2')) return fail();
    const locked = bool(t.locked), historical = bool(t.historicalReviewRequired), ready = bool(t.authorizationReady);
    const lockReason = t.lockReason;
    if ((locked && (typeof lockReason !== 'string' || !lockReason)) || (!locked && lockReason !== null) ||
        locked !== historical || (historicalReviewRequired && !locked) || (status === 'legacy_locked' && !locked) ||
        (locked && status === 'pending') ||
        ((status === 'reported' || status === 'confirmed') && source !== 'v2') ||
        (payerIdentityVerified && !payerUserId) || (receiverIdentityVerified && !receiverUserId) ||
        (payerUserId !== null && payerUserId === receiverUserId) ||
        ready !== Boolean(payerUserId && receiverUserId && !locked) ||
        (!context.isOwner && payerUserId !== actor && receiverUserId !== actor)) return fail();
    const canReport = bool(t.canReport), canConfirm = bool(t.canConfirm), canCancelReport = bool(t.canCancelReport), canUndoConfirmation = bool(t.canUndoConfirmation);
    if (canReport !== (ready && payerUserId === actor && status === 'pending') ||
        canConfirm !== (ready && receiverUserId === actor && status === 'reported') ||
        canCancelReport !== (ready && payerUserId === actor && payerIdentityVerified && source === 'v2' && status === 'reported') ||
        canUndoConfirmation !== (ready && receiverUserId === actor && receiverIdentityVerified && source === 'v2' && status === 'confirmed')) return fail();
    return { key, fromMemberId: e.fromMemberId, toMemberId: e.toMemberId, amountMinor, amountDecimal: minorUnitsToDecimal(amountMinor,currency), payerUserId, receiverUserId, payerIdentityVerified, receiverIdentityVerified, status, source, locked, lockReason, historicalReviewRequired: historical, authorizationReady: ready, canReport, canConfirm, canCancelReport, canUndoConfirmation };
  });
  if (context.isOwner && seen.size !== expected.size) return fail();
  return { billId: context.billId, calculationVersion: CALCULATION_VERSION_V2, title: typeof r.title === 'string' ? r.title : fail(), revisionToken, revisionNumber, currency, minorUnitScale: minorUnitScale(currency), consentRequired: false as const, historicalReviewRequired, members, transfers };
}
export type FinancialPaymentLedgerV2 = ReturnType<typeof parseFinancialPaymentLedgerV2>;
export type FinancialPaymentAction = 'report' | 'confirm' | 'cancel_report' | 'undo_confirmation';
export function parseFinancialPaymentAckV2(raw: unknown, expected: { key: string; revisionToken: string; amountMinor: bigint; action: FinancialPaymentAction }) {
  const r = obj(raw), changed = bool(r.changed), status = r.status;
  if (r.calculationVersion !== CALCULATION_VERSION_V2 || r.key !== expected.key || uuid(r.revisionToken) !== expected.revisionToken || decodeMinorUnits(r.amountMinor) !== expected.amountMinor) return fail();
  const allowed = expected.action === 'report' ? (changed ? ['reported'] : ['reported','confirmed']) : expected.action === 'confirm' ? ['confirmed'] : expected.action === 'cancel_report' ? ['pending'] : expected.action === 'undo_confirmation' ? (changed ? ['reported'] : ['reported','pending']) : [];
  if (typeof status !== 'string' || !allowed.includes(status)) return fail();
  return { key: expected.key, revisionToken: expected.revisionToken, amountMinor: expected.amountMinor, status: status as Exclude<Status,'legacy_locked'>, changed };
}
