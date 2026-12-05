import { describe, expect, it } from 'vitest';
import { previewLegacyFinancialMigration, type MigrationReviewV2 } from './financialMigrationV2';
import { CALCULATION_VERSION_V2 } from './financialEngineV2';

const review: MigrationReviewV2 = { taxBase: 'SUBTOTAL', hasConfirmations: false,
  hasSettledTransfers: false, hasPaymentReports: false, hasSharedAccess: false, hasPublicLinks: false };
const member = (id: string) => ({ id, name: id, avatarColor: '' });
const item = (id: string, price: number, assignedMemberIds = ['a', 'b']) => ({ id, name: id, price, quantity: 1, assignedMemberIds });
const single = () => ({ id: 'legacy-bill', title: 'Dinner', date: '2026-01-01', mode: 'SINGLE',
  currency: 'VND', splitMode: 'ITEMIZED', members: [member('a'), member('b')], paidByMemberId: 'a',
  items: [item('dish', 120000)], tipPercent: 5, taxPercent: 10, extra: { preserved: ['metadata'] } });
const expense = (id: string, payerId: string, items: ReturnType<typeof item>[]) => ({ id, payerId,
  participantIds: ['a', 'b'], title: id, time: '12:00', items, tipPercent: 0, taxPercent: 0 });
const timeline = () => ({ ...single(), mode: 'TIMELINE', items: [item('inactive', 99)],
  expenses: [expense('e1', 'a', [item('i1', 120)]), expense('e2', 'b', [item('i2', 80)])] });
function rejected(value: unknown, code: string, facts = review) {
  const result = previewLegacyFinancialMigration(value, facts);
  expect(result.kind).toBe('keep-legacy');
  if (result.kind === 'keep-legacy') expect(result.code).toBe(code);
}

describe('P6.7 legacy migration dry-run', () => {
  it('preserves metadata, member IDs, assignments and payer; emits strict decimals and exact ledger without mutating source', () => {
    const source = single();
    const snapshot = structuredClone(source);
    Object.freeze(source.items[0]); Object.freeze(source.items); Object.freeze(source);
    const result = previewLegacyFinancialMigration(source, review);
    expect(result.kind).toBe('parity');
    if (result.kind !== 'parity') throw new Error(result.code);
    expect(result.candidate).toEqual({ ...snapshot, calculationVersion: CALCULATION_VERSION_V2, taxBase: 'SUBTOTAL',
      tipPercent: '5', taxPercent: '10', items: [{ ...snapshot.items[0], price: '120000', quantity: '1' }] });
    expect(result.financial.totals).toEqual({ subtotal: '120000', service: '6000', tax: '12000', total: '138000', itemCount: 1 });
    expect(result.financial.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: '69000' }]);
    (result.candidate.extra as { preserved: string[] }).preserved.push('changed');
    expect(source).toEqual(snapshot);
    expect(previewLegacyFinancialMigration(source, review)).toEqual(previewLegacyFinancialMigration(snapshot, review));
  });
  it('supports exact RUB decimal amounts', () => {
    const result = previewLegacyFinancialMigration({ ...single(), currency: 'RUB', items: [item('dish', 12.34)], tipPercent: 0, taxPercent: 0 }, review);
    if (result.kind !== 'parity') throw new Error(result.code);
    expect(result.financial.totals?.total).toBe('1234');
    expect(result.financial.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: '617' }]);
  });
  it('keeps TIMELINE inactive root intact and compares aggregate and expenses', () => {
    const source = timeline(); const result = previewLegacyFinancialMigration(source, review);
    if (result.kind !== 'parity') throw new Error(result.code);
    expect(result.candidate.items).toEqual(source.items);
    expect(result.candidate.expenses).toEqual(source.expenses.map(e => ({ ...e, tipPercent: '0', taxPercent: '0', items: e.items.map(i => ({ ...i, price: String(i.price), quantity: '1' })) })));
    expect(result.financial.totals?.total).toBe('200');
    expect(result.financial.settlements).toEqual([{ fromMemberId: 'b', toMemberId: 'a', amount: '20' }]);
  });
  it('preserves a timeline-only member and explicit item assignment outside participants', () => {
    const source = { ...timeline(), timelineMembers: [member('c')], expenses: [expense('e', 'a', [item('i', 120, ['c'])])] };
    const result = previewLegacyFinancialMigration(source, review);
    if (result.kind !== 'parity') throw new Error(result.code);
    expect(result.financial.settlements).toEqual([{ fromMemberId: 'c', toMemberId: 'a', amount: '120' }]);
  });
  it('rejects unknown history instead of defaulting to safe', () => {
    rejected(single(), 'HISTORY_OR_UNKNOWN', { ...review, hasPaymentReports: undefined } as unknown as MigrationReviewV2);
  });
  for (const flag of ['hasConfirmations', 'hasSettledTransfers', 'hasPaymentReports', 'hasSharedAccess', 'hasPublicLinks'] as const) {
    it(`blocks ${flag}`, () => rejected(single(), 'HISTORY_OR_UNKNOWN', { ...review, [flag]: true }));
  }
  it('rejects embedded confirmation and settlement history even when facts say none', () => {
    rejected({ ...single(), transfer_confirmations: { x: { payerConfirmed: false, receiverConfirmed: false } } }, 'HISTORY_OR_UNKNOWN');
    rejected({ ...single(), settled_transfers: ['x'] }, 'HISTORY_OR_UNKNOWN');
    rejected({ ...single(), isSharedBill: true }, 'HISTORY_OR_UNKNOWN');
    rejected({ ...single(), shareId: 'x' }, 'HISTORY_OR_UNKNOWN');
  });
  it('rejects unknown version, including null and own undefined', () => {
    for (const calculationVersion of [null, undefined, CALCULATION_VERSION_V2, 'future']) rejected({ ...single(), calculationVersion }, 'NOT_UNVERSIONED');
  });
  it('never guesses mode, currency or split policy', () => {
    rejected({ ...single(), mode: undefined }, 'MODE_REQUIRED');
    rejected({ ...single(), currency: 'USD' }, 'INVALID_CURRENCY');
    rejected({ ...single(), splitMode: 'EQUAL' }, 'UNSUPPORTED_SPLIT_MODE');
  });
  it('requires explicit historical tax evidence and does not override existing policy', () => {
    rejected(single(), 'TAX_POLICY_REQUIRED', { ...review, taxBase: undefined } as unknown as MigrationReviewV2);
    rejected({ ...single(), taxBase: 'SUBTOTAL_PLUS_SERVICE' }, 'TAX_POLICY_CONFLICT');
    rejected(single(), 'MONETARY_MISMATCH', { ...review, taxBase: 'SUBTOTAL_PLUS_SERVICE' });
  });
  it('rejects fractional lines and allocations, even when aggregate rounding cancels', () => {
    rejected({ ...single(), items: [item('dish', 1.5)] }, 'FRACTIONAL_MINOR_UNIT');
    rejected({ ...single(), items: [item('a', 1), item('b', 1)] }, 'FRACTIONAL_MINOR_UNIT');
    rejected({ ...single(), items: [item('dish', 20)], tipPercent: 5, taxPercent: 0 }, 'FRACTIONAL_MINOR_UNIT');
  });
  it('rejects legacy string numbers and invalid monetary inputs', () => {
    for (const price of ['120000', -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      rejected({ ...single(), items: [{ ...item('dish', 1), price }] }, 'INVALID_LEGACY_NUMBER');
    }
  });
  it('rejects one-kopeck debt that V1 omits', () => {
    rejected({ ...single(), currency: 'RUB', items: [item('dish', 0.02)], tipPercent: 0, taxPercent: 0 }, 'TRANSFER_MISMATCH');
  });
  it('rejects same net balances with different transfer pairs', () => {
    const source = { ...timeline(), members: ['a','b','c','d'].map(member), expenses: [
      expense('e1', 'a', [item('i1', 100, ['d'])]), expense('e2', 'b', [item('i2', 200, ['c'])]),
    ] };
    rejected(source, 'TRANSFER_MISMATCH');
  });
  it('rejects missing assignments rather than applying V1 timeline fallback', () => {
    const source = timeline();
    rejected({ ...source, expenses: [{ ...source.expenses[0], items: [{ ...item('i', 120), assignedMemberIds: undefined }] }] }, 'INVALID_SHAPE');
    rejected({ ...single(), items: [item('i', 120, [])] }, 'UNASSIGNED_ITEM');
  });
  it('rejects unknown payer and member IDs, duplicate IDs and conflicting cross-catalog identity', () => {
    rejected({ ...single(), paidByMemberId: 'ghost' }, 'V2_INCOMPLETE');
    rejected({ ...single(), items: [item('i', 120, ['ghost'])] }, 'V2_INCOMPLETE');
    rejected({ ...single(), members: [member('a'), member('a')] }, 'DUPLICATE_ID');
    rejected({ ...single(), timelineMembers: [{ ...member('a'), userId: 'other' }] }, 'IDENTITY_CONFLICT');
    rejected({ ...single(), members: [member('a'), member('x'.repeat(113))] }, 'INVALID_ID');
  });
  it('rejects empty timeline and conflicting expense tax policy', () => {
    rejected({ ...timeline(), expenses: [] }, 'EMPTY_TIMELINE');
    const source = timeline();
    rejected({ ...source, expenses: [{ ...source.expenses[0], taxBase: 'SUBTOTAL_PLUS_SERVICE' }] }, 'TAX_POLICY_CONFLICT');
  });
  it('rejects per-expense fractional allocation even when aggregate is integral', () => {
    const source = timeline();
    rejected({ ...source, expenses: [expense('e1', 'a', [item('i1', 1)]), expense('e2', 'b', [item('i2', 1)])] }, 'FRACTIONAL_MINOR_UNIT');
  });
  it('rejects an otherwise hidden compounded VAT difference and duplicate account mapping', () => {
    rejected({ ...single(), items: [item('i', 10000, ['a'])], tipPercent: 0.01, taxPercent: 1 },
      'MONETARY_MISMATCH', { ...review, taxBase: 'SUBTOTAL_PLUS_SERVICE' });
    rejected({ ...single(), members: [{ ...member('a'), userId: 'account' }, { ...member('b'), userId: 'account' }] }, 'IDENTITY_CONFLICT');
  });
  it('checks 40 deterministic exact monetary fixtures across both modes and currencies', () => {
    for (const currency of ['VND', 'RUB']) for (const mode of ['SINGLE', 'TIMELINE']) for (let n = 1; n <= 10; n++) {
      const price = n * 200;
      const source = mode === 'SINGLE' ? { ...single(), currency, items: [item('i', price)] } :
        { ...timeline(), currency, expenses: [expense('e1', 'a', [item('i', price)]), expense('e2', 'b', [item('j', price / 2)])] };
      const result = previewLegacyFinancialMigration(source, review);
      expect(result.kind).toBe('parity');
      if (result.kind !== 'parity') throw new Error(result.code);
      expect(result.financial.totals?.total).toBe(String((mode === 'SINGLE' ? price * 115 / 100 : price * 1.5) * (currency === 'RUB' ? 100 : 1)));
    }
  });
  it('rejects totals above current payment range', () => {
    rejected({ ...single(), items: [item('dish', 2_000_000_000_000)], tipPercent: 0, taxPercent: 0 }, 'PAYMENT_RANGE');
  });
});
