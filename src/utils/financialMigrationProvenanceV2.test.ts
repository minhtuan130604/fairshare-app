// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { captureMigrationSource, prepareMigrationProvenance, revalidateMigrationSource,
  captureMigrationPostimage, previewMigrationRollback, type MigrationProvenance,
  type MigrationRelationCounts } from './financialMigrationProvenanceV2';

const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const revision1 = '20000000-0000-4000-8000-000000000001';
const revision2 = '20000000-0000-4000-8000-000000000002';
const saveRevision = '30000000-0000-4000-8000-000000000001';
const timestamp = '2026-01-01T10:00:00.123456+00:00';
const noRelations: MigrationRelationCounts = { billShares: 0, publicLinks: 0, legacyPaymentReports: 0,
  legacyPaymentPermissions: 0, legacyReportRevisions: 0, v2PaymentReports: 0, v2PaymentPermissions: 0,
  memberVerifications: 0, paymentConsents: 0, saveRequests: 0, cleanupBackups: 0 };
const item = (id: string, price: number) => ({ id, name: id, price, quantity: 1, assignedMemberIds: ['a', 'b'] });
const member = (id: string) => ({ id, name: id, avatarColor: '' });
const expense = (id: string, payerId: string, price: number) => ({ id, title: id, time: '12:00', payerId,
  participantIds: ['a', 'b'], items: [item('item-' + id, price)], tipPercent: 0, taxPercent: 0 });
function fixture(mode: 'SINGLE' | 'TIMELINE' = 'SINGLE', currency: 'VND' | 'RUB' = 'VND') {
  const id = `sql243-${mode.toLowerCase()}-${currency.toLowerCase()}`;
  const data = { id, title: 'Migration fixture', date: '2026-01-01', user_id: owner, mode, currency,
    splitMode: 'ITEMIZED', members: [{ ...member('a'), userId: owner }, member('b')], paidByMemberId: 'a',
    items: [item('i', 120)], tipPercent: 5, taxPercent: 10,
    ...(mode === 'TIMELINE' ? { expenses: [expense('e1', 'a', 120), expense('e2', 'b', 80)] } : {}) };
  return { row: { id, user_id: owner, title: data.title, data,
    summary: { title: data.title, currency, total: mode === 'SINGLE' ? 138 : 200, memberCount: 2 },
    created_at: timestamp, updated_at: timestamp, transfer_confirmations: {}, settled_transfers: [], save_revision_token: null },
    financialRevision: { bill_id: id, revision_number: '7', revision_token: revision1, fingerprint: 'a'.repeat(64), changed_at: timestamp },
    related: { ...noRelations } };
}
async function prepare(source: unknown) {
  const capture = await captureMigrationSource(source);
  return prepareMigrationProvenance(capture, { sourceFingerprint: capture.sourceFingerprint, taxBase: 'SUBTOTAL', evidenceRef: 'synthetic-policy-fixture' });
}
async function ready(source: unknown = fixture()): Promise<MigrationProvenance> {
  const result = await prepare(source);
  if (result.kind !== 'ready-for-review') throw new Error(result.code);
  return result.plan;
}
function postimage(plan: MigrationProvenance) {
  const current = JSON.parse(plan.sourceJson);
  current.row.data = JSON.parse(plan.candidateJson);
  current.row.save_revision_token = saveRevision;
  current.row.updated_at = '2026-01-01T10:00:01.123456+00:00';
  current.financialRevision.revision_number = '8';
  current.financialRevision.revision_token = revision2;
  current.financialRevision.fingerprint = 'b'.repeat(64);
  current.financialRevision.changed_at = current.row.updated_at;
  return current;
}

// These are local contract tests, not actual database authorizations.
describe('P6.7 R2 source provenance and historical summary', () => {
  for (const mode of ['SINGLE', 'TIMELINE'] as const) for (const currency of ['VND', 'RUB'] as const) {
    it(`captures ${mode}/${currency} with immutable reproducible fingerprints and exact summary`, async () => {
      const source = fixture(mode, currency), copy = structuredClone(source);
      const plan = await ready(source);
      expect(Object.isFrozen(plan)).toBe(true);
      expect(plan.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(plan.candidateFingerprint).not.toBe(plan.sourceFingerprint);
      expect(plan).toEqual(await ready(copy));
      expect(source).toEqual(copy);
      expect(JSON.parse(plan.financialJson).totals.total).toBe(String(source.row.summary.total * (currency === 'RUB' ? 100 : 1)));
      await expect(revalidateMigrationSource(plan, copy)).resolves.toBeUndefined();
    });
  }
  it('canonicalizes object key order, not array order', async () => {
    const source = fixture(), plan = await ready(source);
    const reordered = { related: source.related, financialRevision: source.financialRevision, row: source.row };
    await expect(revalidateMigrationSource(plan, reordered)).resolves.toBeUndefined();
    source.row.data.members.reverse();
    await expect(revalidateMigrationSource(plan, source)).rejects.toThrow('STALE_SOURCE');
  });
  it('captures before async hashing and detaches input', async () => {
    const source = fixture(), expected = structuredClone(source);
    const pending = captureMigrationSource(source);
    source.row.data.title = 'changed';
    const captured = await pending;
    expect(JSON.parse(captured.sourceJson)).toEqual(expected);
  });
  it('binds evidence to the exact source, not a different bill revision', async () => {
    const source = fixture(), old = await captureMigrationSource(source);
    source.row.data.date = '2026-02-02';
    const next = await captureMigrationSource(source);
    expect(await prepareMigrationProvenance(next, { sourceFingerprint: old.sourceFingerprint, taxBase: 'SUBTOTAL', evidenceRef: 'old' }))
      .toEqual({ kind: 'keep-legacy', code: 'TAX_EVIDENCE_REQUIRED' });
  });
  it('requires explicit nonempty tax evidence', async () => {
    const capture = await captureMigrationSource(fixture());
    expect(await prepareMigrationProvenance(capture, { sourceFingerprint: capture.sourceFingerprint, taxBase: 'SUBTOTAL', evidenceRef: ' ' }))
      .toEqual({ kind: 'keep-legacy', code: 'TAX_EVIDENCE_REQUIRED' });
  });
  it('does not trust a modified source digest', async () => {
    const capture = await captureMigrationSource(fixture());
    expect(await prepareMigrationProvenance({ ...capture, sourceFingerprint: '0'.repeat(64) }, { sourceFingerprint: capture.sourceFingerprint, taxBase: 'SUBTOTAL', evidenceRef: 'fixture' }))
      .toEqual({ kind: 'keep-legacy', code: 'SOURCE_FINGERPRINT_MISMATCH' });
  });
  for (const relation of Object.keys(noRelations) as (keyof MigrationRelationCounts)[]) {
    it(`blocks any ${relation} history or access`, async () => {
      const source = fixture(); source.related[relation] = 1;
      expect(await prepare(source)).toEqual({ kind: 'keep-legacy', code: 'RELATED_HISTORY_OR_ACCESS' });
    });
  }
  it('requires all explicit relation facts and rejects unknown counts', async () => {
    const source = fixture();
    await expect(captureMigrationSource({ ...source, related: { ...source.related, publicLinks: undefined } })).rejects.toThrow('NON_JSON_VALUE');
    const { publicLinks: _, ...missing } = source.related; void _;
    await expect(captureMigrationSource({ ...source, related: missing })).rejects.toThrow('RELATION_FACTS_REQUIRED');
    await expect(captureMigrationSource({ ...source, related: { ...source.related, publicLinks: -1 } })).rejects.toThrow('RELATION_FACTS_REQUIRED');
  });
  it('blocks independent row history even when embedded document has none', async () => {
    const source = fixture();
    expect(await prepare({ ...source, row: { ...source.row, transfer_confirmations: { previous: false } } }))
      .toEqual({ kind: 'keep-legacy', code: 'ROW_PAYMENT_HISTORY' });
    expect(await prepare({ ...source, row: { ...source.row, settled_transfers: ['old-key'] } }))
      .toEqual({ kind: 'keep-legacy', code: 'ROW_PAYMENT_HISTORY' });
    expect(await prepare({ ...source, row: { ...source.row, settled_transfers: null } }))
      .toEqual({ kind: 'keep-legacy', code: 'ROW_PAYMENT_HISTORY' });
  });
  it('rejects stale stored total, currency, title and unknown summary fields', async () => {
    const source = fixture();
    for (const [summary, code] of [
      [{ ...source.row.summary, total: 139 }, 'HISTORICAL_TOTAL_MISMATCH'],
      [{ ...source.row.summary, currency: 'RUB' }, 'HISTORICAL_SUMMARY_MISMATCH'],
      [{ ...source.row.summary, title: 'Old' }, 'HISTORICAL_SUMMARY_MISMATCH'],
      [{ ...source.row.summary, total: 138.00000000001 }, 'HISTORICAL_TOTAL_NOT_EXACT'],
      [{ ...source.row.summary, extra: true }, 'HISTORICAL_SUMMARY_SHAPE'],
    ] as const) expect(await prepare({ ...source, row: { ...source.row, summary } })).toEqual({ kind: 'keep-legacy', code });
  });
  it('requires both historical and new server member count to agree', async () => {
    const source = fixture('TIMELINE');
    expect(await prepare({ ...source, row: { ...source.row, summary: { ...source.row.summary, memberCount: 1 } } }))
      .toEqual({ kind: 'keep-legacy', code: 'HISTORICAL_MEMBER_COUNT_MISMATCH' });
    expect(await prepare({ ...source, row: { ...source.row, data: { ...source.row.data, timelineMembers: [member('b')] } } }))
      .toEqual({ kind: 'keep-legacy', code: 'HISTORICAL_MEMBER_COUNT_MISMATCH' });
  });
  it('requires consistent stored owner, bill ID, title and financial revision', async () => {
    const source = fixture();
    for (const data of [{ ...source.row.data, user_id: other }, { ...source.row.data, id: 'other' }, { ...source.row.data, title: 'different' }]) {
      await expect(captureMigrationSource({ ...source, row: { ...source.row, data } })).rejects.toThrow('ROW_IDENTITY');
    }
    await expect(captureMigrationSource({ ...source, financialRevision: null })).rejects.toThrow('SNAPSHOT_SHAPE');
    await expect(captureMigrationSource({ ...source, financialRevision: { ...source.financialRevision, revision_number: 7 } })).rejects.toThrow('FINANCIAL_REVISION_REQUIRED');
  });
  it('rejects legacy SQL mode ambiguity and invalid account aliases', async () => {
    const source = fixture();
    expect(await prepare({ ...source, row: { ...source.row, data: { ...source.row.data, expenses: [expense('e', 'b', 10)] } } }))
      .toEqual({ kind: 'keep-legacy', code: 'LEGACY_SQL_MODE_AMBIGUITY' });
    expect(await prepare({ ...source, row: { ...source.row, data: { ...source.row.data, members: [{ ...member('a'), userId: owner, user_id: other }, member('b')] } } }))
      .toEqual({ kind: 'keep-legacy', code: 'MEMBER_CLAIM' });
  });
  it('rejects otherwise exact amounts below the legacy SQL transfer minimum', async () => {
    const source = fixture('SINGLE', 'RUB');
    const data = { ...source.row.data, items: [item('i', 0.4)], tipPercent: 0, taxPercent: 0 };
    expect(await prepare({ ...source, row: { ...source.row, data, summary: { ...source.row.summary, total: 0.4 } } }))
      .toEqual({ kind: 'keep-legacy', code: 'LEGACY_SQL_TRANSFER_MINIMUM' });
  });
  it('rejects SQL-incompatible decimal grammar and zero quantity even if R1 has exact parity', async () => {
    const source = fixture();
    for (const value of [{ ...item('i', 0.00001), quantity: 200000 }, { ...item('i', 120), quantity: 0 }]) {
      const data = { ...source.row.data, items: [value], tipPercent: 0, taxPercent: 0 };
      expect(await prepare({ ...source, row: { ...source.row, data } })).toEqual({ kind: 'keep-legacy', code: 'LEGACY_SQL_INPUT' });
    }
  });
  it('rejects versioned data, non-null legacy save token and transport-only snapshots', async () => {
    const source = fixture();
    expect(await prepare({ ...source, row: { ...source.row, save_revision_token: saveRevision } })).toEqual({ kind: 'keep-legacy', code: 'NOT_LEGACY_SAVE_REVISION' });
    expect(await prepare({ ...source, row: { ...source.row, data: { ...source.row.data, calculationVersion: null } } })).toEqual({ kind: 'keep-legacy', code: 'NOT_UNVERSIONED' });
    await expect(captureMigrationSource({ ...source, row: { ...source.row, data: { ...source.row.data, __historyProjection: true } } })).rejects.toThrow('READ_ONLY_OR_TRANSPORT');
  });
  it('rejects non-JSON values instead of dropping or normalizing them', async () => {
    const source = fixture(), circular: Record<string, unknown> = {}; circular.self = circular;
    for (const value of [undefined, NaN, Infinity, -0, new Date(), new Map(), 1n, circular, [,,], '\0', '\uD800', Number.MAX_SAFE_INTEGER + 1]) {
      await expect(captureMigrationSource({ ...source, row: { ...source.row, data: { ...source.row.data, extra: value } } })).rejects.toThrow('NON_JSON_VALUE');
    }
  });
  it('rejects accessor properties without invoking them', async () => {
    const source = fixture(); let reads = 0;
    Object.defineProperty(source.row.data, 'unsafe', { enumerable: true, get() { reads++; return 1; } });
    await expect(captureMigrationSource(source)).rejects.toThrow('NON_JSON_VALUE');
    expect(reads).toBe(0);
  });
  it('detects changes even when financial revision token stays unchanged', async () => {
    const source = fixture(), plan = await ready(source);
    source.row.data.date = '2026-01-02';
    await expect(revalidateMigrationSource(plan, source)).rejects.toThrow('STALE_SOURCE');
    const current = fixture(); current.row.updated_at = '2026-01-01T10:00:00.123457+00:00';
    await expect(revalidateMigrationSource(plan, current)).rejects.toThrow('STALE_SOURCE');
  });
  it('detects relation, revision and historical summary changes after review', async () => {
    const plan = await ready();
    for (const change of [(s: ReturnType<typeof fixture>) => { s.related.publicLinks = 1; },
      (s: ReturnType<typeof fixture>) => { s.financialRevision.revision_token = revision2; },
      (s: ReturnType<typeof fixture>) => { s.row.summary.total++; }]) {
      const current = fixture(); change(current);
      await expect(revalidateMigrationSource(plan, current)).rejects.toThrow('STALE_SOURCE');
    }
  });
  it('recomputes the candidate and financial result rather than trusting a modified plan', async () => {
    const plan = await ready();
    for (const forged of [{ ...plan, candidateJson: '{}' }, { ...plan, financialJson: '{}' }, { ...plan, planFingerprint: '0'.repeat(64) }]) {
      await expect(revalidateMigrationSource(forged, fixture())).rejects.toThrow('PLAN_MISMATCH');
    }
  });
});

describe('P6.7 R2 isolated rollback rehearsal contract', () => {
  it('captures the exact postimage and restores original business columns, never old revisions or grants', async () => {
    const plan = await ready(), current = postimage(plan);
    const observed = await captureMigrationPostimage(plan, current);
    const rollback = await previewMigrationRollback(plan, observed, current);
    const { id, user_id, title, data, summary } = fixture().row;
    expect(JSON.parse(rollback.restoreJson)).toEqual({ id, user_id, title, data, summary });
    expect(rollback.expectedPostimageFingerprint).toBe(observed.postimageFingerprint);
    expect(Object.isFrozen(observed)).toBe(true);
  });
  it('rejects postimage not matching the candidate, summary or identity', async () => {
    const plan = await ready();
    for (const change of [(s: ReturnType<typeof postimage>) => { s.row.data.items[0].price = '121'; },
      (s: ReturnType<typeof postimage>) => { s.row.summary.total++; },
      (s: ReturnType<typeof postimage>) => { s.row.created_at = '2026-02-01T00:00:00Z'; }]) {
      const current = postimage(plan); change(current);
      await expect(captureMigrationPostimage(plan, current)).rejects.toThrow('POSTIMAGE_MISMATCH');
    }
  });
  it('requires new save and financial revisions', async () => {
    const plan = await ready();
    for (const change of [(s: ReturnType<typeof postimage>) => { s.row.save_revision_token = null; },
      (s: ReturnType<typeof postimage>) => { s.financialRevision.revision_token = revision1; },
      (s: ReturnType<typeof postimage>) => { s.financialRevision.revision_number = '9'; },
      (s: ReturnType<typeof postimage>) => { s.financialRevision.fingerprint = 'a'.repeat(64); }]) {
      const current = postimage(plan); change(current);
      await expect(captureMigrationPostimage(plan, current)).rejects.toThrow('POSTIMAGE_REVISION_MISMATCH');
    }
  });
  it('blocks rollback if a report/share/grant or any postimage change appeared', async () => {
    const plan = await ready(), current = postimage(plan), observed = await captureMigrationPostimage(plan, current);
    for (const change of [(s: ReturnType<typeof postimage>) => { s.related.v2PaymentReports = 1; },
      (s: ReturnType<typeof postimage>) => { s.related.billShares = 1; },
      (s: ReturnType<typeof postimage>) => { s.related.paymentConsents = 1; },
      (s: ReturnType<typeof postimage>) => { s.row.data.date = '2026-02-01'; },
      (s: ReturnType<typeof postimage>) => { s.row.save_revision_token = revision1; }]) {
      const edited = postimage(plan); change(edited);
      await expect(previewMigrationRollback(plan, observed, edited)).rejects.toThrow('STALE_POSTIMAGE');
    }
  });
  it('rejects tampered postimage provenance and postimage with history', async () => {
    const plan = await ready(), current = postimage(plan), observed = await captureMigrationPostimage(plan, current);
    await expect(previewMigrationRollback(plan, { ...observed, postimageFingerprint: '0'.repeat(64) }, current)).rejects.toThrow('POSTIMAGE_MISMATCH');
    current.related.publicLinks = 1;
    await expect(captureMigrationPostimage(plan, current)).rejects.toThrow('RELATED_HISTORY_OR_ACCESS');
  });
});
