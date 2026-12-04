import type { PaymentAction, PaymentStatus, SecureTransfer } from './securePayments';

// V2 remains opt-in until the database runtime tests and coordinated cutover.
export const paymentV2Preview = import.meta.env.VITE_PAYMENT_V2_PREVIEW === 'true';
export const paymentV2Actions = paymentV2Preview && import.meta.env.VITE_PAYMENT_V2_ACTIONS === 'true';
type Obj = Record<string, unknown>;
const object = (v: unknown): Obj => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Invalid payment snapshot');
  return v as Obj;
};
const string = (v: unknown): string => {
  if (typeof v !== 'string' || !v) throw new Error('Invalid payment snapshot string');
  return v;
};
const number = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error('Invalid payment snapshot number');
  return v;
};
const boolean = (v: unknown): boolean => {
  if (typeof v !== 'boolean') throw new Error('Invalid payment snapshot flag');
  return v;
};
const list = (v: unknown): unknown[] => {
  if (!Array.isArray(v)) throw new Error('Invalid payment snapshot list');
  return v;
};
const uuid = (v: unknown): string => {
  const id = string(v);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid payment UUID');
  return id.toLowerCase();
};
const nullableUuid = (v: unknown) => v === null ? null : uuid(v);

// Compare only the financial fields exposed by the safe server projection.
// This is a UI freshness check, not a substitute for the server revision token.
export function paymentViewKey(value: unknown): string | null {
  try {
    const b = object(value);
    const members = (v: unknown) => list(v ?? []).map(entry => {
      const m = object(entry);
      return [string(m.id), m.userId ?? null, m.user_id ?? null];
    });
    const items = (v: unknown) => list(v ?? []).map(entry => {
      const i = object(entry);
      return [string(i.id), i.name ?? null, number(i.price), number(i.quantity), list(i.assignedMemberIds).map(string)];
    });
    const expenses = list(b.expenses ?? []).map(entry => {
      const e = object(entry);
      return [string(e.id), e.title ?? null, e.time ?? null, e.date ?? null, e.category ?? null, string(e.payerId), list(e.participantIds).map(string), number(e.taxPercent ?? 0), number(e.tipPercent ?? 0), items(e.items)];
    });
    const mode = expenses.length ? 'TIMELINE' : (b.mode ?? 'SINGLE');
    if (mode !== 'SINGLE' && mode !== 'TIMELINE') return null;
    if (b.currency !== 'VND' && b.currency !== 'RUB') return null;
    if (b.splitMode !== 'ITEMIZED') return null;
    return JSON.stringify([string(b.id), mode, b.currency, b.splitMode,
      members(b.members), members(b.timelineMembers), b.paidByMemberId ?? null,
      number(b.taxPercent ?? 0), number(b.tipPercent ?? 0), items(b.items), expenses]);
  } catch { return null; }
}

export interface ServerPaymentSnapshot {
  revisionToken: string;
  revisionNumber: number;
  currency: 'VND' | 'RUB';
  title: string;
  fromName: string;
  toName: string;
  viewKey: string;
  source: 'none' | 'legacy' | 'embedded_legacy' | 'v2';
  locked: boolean;
  historical: boolean;
  ready: boolean;
}

// Accept the simplified SQL 125 contract only. Never fall back to V1 on error.
export function parsePaymentLedgerV2(value: unknown, billId: string, actor: string): SecureTransfer[] {
  const r = object(value), b = object(r.bill);
  const token = uuid(r.revisionToken), revision = number(r.revisionNumber);
  if (r.billId !== billId || b.id !== billId || r.consentRequired !== false ||
      !Number.isSafeInteger(revision) || revision < 1) throw new Error('Unexpected payment revision');
  const currency = r.currency;
  if ((currency !== 'VND' && currency !== 'RUB') || currency !== b.currency) throw new Error('Invalid payment currency');
  const viewKey = paymentViewKey(b);
  if (viewKey === null) throw new Error('Invalid financial snapshot');
  const names = new Map<string, string>();
  // Match the existing member lookup ordering (members before timelineMembers).
  for (const entry of [...list(b.members ?? []), ...list(b.timelineMembers ?? [])]) {
    const m = object(entry), id = string(m.id);
    if (!names.has(id)) names.set(id, string(m.name));
  }
  const seen = new Set<string>();
  return list(r.transfers).map(entry => {
    const t = object(entry), key = string(t.key), from = string(t.fromMemberId), to = string(t.toMemberId);
    const amount = number(t.amount), status = t.status as PaymentStatus;
    const payerUserId = nullableUuid(t.payerUserId), receiverUserId = nullableUuid(t.receiverUserId);
    const locked = boolean(t.locked), historical = boolean(t.historicalReviewRequired), ready = boolean(t.authorizationReady);
    const canReport = boolean(t.canReport), canConfirm = boolean(t.canConfirm);
    const source = t.source as ServerPaymentSnapshot['source'];
    if (seen.has(key) || !names.has(from) || !names.has(to) || from === to || amount <= 0 ||
        !['pending','reported','confirmed','legacy_locked'].includes(status) ||
        !['none','legacy','embedded_legacy','v2'].includes(source) ||
        (historical && !locked) || (status === 'legacy_locked' && !locked) ||
        (ready && (!payerUserId || !receiverUserId || payerUserId === receiverUserId)) ||
        (canReport && (locked || !ready || status !== 'pending' || payerUserId !== actor.toLowerCase())) ||
        (canConfirm && (locked || !ready || status !== 'reported' || receiverUserId !== actor.toLowerCase()))) {
      throw new Error('Invalid payment authorization');
    }
    seen.add(key);
    return {
      key, fromMemberId: from, toMemberId: to, amount, payerUserId, receiverUserId, status, canReport, canConfirm,
      server: { revisionToken: token, revisionNumber: revision, currency, title: typeof b.title === 'string' ? b.title : 'FairShare',
        fromName: names.get(from)!, toName: names.get(to)!, viewKey, source, locked, historical, ready },
    };
  });
}

export function paymentActionV2(row: SecureTransfer, actor: string | null): PaymentAction | null {
  const s = row.server;
  if (!s || s.locked || s.historical || !s.ready || !actor) return null;
  if (row.status === 'pending' && row.canReport && row.payerUserId === actor) return 'report';
  if (row.status === 'reported') {
    if (row.canConfirm && row.receiverUserId === actor) return 'confirm';
    if (s.source === 'v2' && row.payerUserId === actor) return 'cancel_report';
  }
  if (row.status === 'confirmed' && s.source === 'v2' && row.receiverUserId === actor) return 'undo_confirmation';
  return null;
}

export function paymentSnapshotMatches(row: SecureTransfer, currentKey: string | null): boolean {
  return !!row.server && currentKey !== null && row.server.viewKey === currentKey;
}
