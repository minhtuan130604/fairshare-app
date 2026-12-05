import { CALCULATION_VERSION_V2, type TaxBaseV2 } from './financialEngineV2';
import { previewLegacyFinancialMigration } from './financialMigrationV2';
import { decimalToMinorUnits } from './financialMoney';

type Document = Record<string, unknown>;
const CONTRACT = 'fairshare-migration-review-v2.1' as const;
const RELATIONS = ['billShares', 'publicLinks', 'legacyPaymentReports', 'legacyPaymentPermissions',
  'legacyReportRevisions', 'v2PaymentReports', 'v2PaymentPermissions', 'memberVerifications',
  'paymentConsents', 'saveRequests', 'cleanupBackups'] as const;
export type MigrationRelationCounts = Readonly<Record<typeof RELATIONS[number], number>>;
const ROW_FIELDS = ['id', 'user_id', 'title', 'data', 'summary', 'created_at', 'updated_at',
  'transfer_confirmations', 'settled_transfers', 'save_revision_token'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const COUNTER = /^[1-9][0-9]{0,18}$/;
const MAX_REVISION = 9223372036854775807n;

class ReviewError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
function requireReview(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ReviewError(code);
}
function record(value: unknown): Document {
  requireReview(value !== null && typeof value === 'object' && !Array.isArray(value), 'SNAPSHOT_SHAPE');
  return value as Document;
}
function exactKeys(value: Document, keys: readonly string[], code = 'SNAPSHOT_SHAPE'): void {
  requireReview(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), code);
}
function timestamp(value: unknown): value is string {
  // Preserve the original timestamp text (including PostgreSQL microseconds); never use Date as a revision.
  return typeof value === 'string' && value.length <= 64 &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
function uuid(value: unknown): value is string { return typeof value === 'string' && UUID.test(value); }
function hash(value: unknown): value is string { return typeof value === 'string' && HASH.test(value); }
function revisionNumber(value: unknown): value is string {
  return typeof value === 'string' && COUNTER.test(value) && BigInt(value) <= MAX_REVISION;
}

/** Deterministic local JSON encoding. Not PostgreSQL jsonb canonicalization or an authorization signature.
 * Do not use a JSON stringify replacer that silently drops undefined, nonfinite values, or array holes.
 * Bounded, plain parsed JSON only. No raw customer payloads in logs or exported review reports. */
function canonicalJson(input: unknown): string {
  let nodes = 0, characters = 0;
  const active = new Set<object>();
  const encode = (value: unknown, depth: number): string => {
    requireReview(++nodes <= 150_000 && depth <= 64, 'SNAPSHOT_LIMIT');
    if (value === null || typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number') {
      requireReview(typeof value !== 'number' || (Number.isFinite(value) && !Object.is(value, -0) &&
        (!Number.isInteger(value) || Number.isSafeInteger(value))), 'NON_JSON_VALUE');
      if (typeof value === 'string') requireReview(value.length <= 2_097_152 && !value.includes('\0') &&
        ![...value].some(char => char.length === 1 && /[\uD800-\uDFFF]/.test(char)), 'NON_JSON_VALUE');
      const encoded = JSON.stringify(value);
      characters += encoded.length;
      requireReview(characters <= 4_194_304, 'SNAPSHOT_LIMIT');
      return encoded;
    }
    requireReview(typeof value === 'object' && value !== null && !active.has(value), 'NON_JSON_VALUE');
    active.add(value);
    let encoded: string;
    if (Array.isArray(value)) {
      requireReview(value.length <= 150_000 && Reflect.ownKeys(value).length === value.length + 1, 'NON_JSON_VALUE');
      const parts: string[] = [];
      for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
        requireReview(descriptor && 'value' in descriptor && descriptor.enumerable, 'NON_JSON_VALUE');
        parts.push(encode(descriptor.value, depth + 1));
      }
      encoded = '[' + parts.join(',') + ']';
    } else {
      requireReview(Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null, 'NON_JSON_VALUE');
      const keys = Reflect.ownKeys(value);
      requireReview(keys.every(key => typeof key === 'string'), 'NON_JSON_VALUE');
      const parts = (keys as string[]).sort().map(key => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        requireReview(descriptor && 'value' in descriptor && descriptor.enumerable, 'NON_JSON_VALUE');
        return encode(key, depth + 1) + ':' + encode(descriptor.value, depth + 1);
      });
      encoded = '{' + parts.join(',') + '}';
    }
    active.delete(value);
    return encoded;
  };
  const json = encode(input, 0);
  requireReview(new TextEncoder().encode(json).length <= 4_194_304, 'SNAPSHOT_LIMIT');
  return json;
}
async function fingerprint(json: string): Promise<string> {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(CONTRACT + '\n' + json));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

interface ParsedSource {
  row: Document;
  data: Document;
  summary: Document;
  financialRevision: Document;
  related: Document;
}
/** Local replay input contract; the SQL transaction must independently obtain these facts.
 * Counts must include ALL rows (including revoked/expired links and inactive grants), not only visible rows. */
function parseSnapshot(json: string): ParsedSource {
  const snapshot = record(JSON.parse(json));
  exactKeys(snapshot, ['row', 'financialRevision', 'related']);
  const row = record(snapshot.row);
  exactKeys(row, ROW_FIELDS);
  const data = record(row.data), summary = record(row.summary);
  const financialRevision = record(snapshot.financialRevision), related = record(snapshot.related);
  exactKeys(financialRevision, ['bill_id', 'revision_number', 'revision_token', 'fingerprint', 'changed_at']);
  exactKeys(related, RELATIONS, 'RELATION_FACTS_REQUIRED');
  requireReview(RELATIONS.every(key => Number.isSafeInteger(related[key]) && Number(related[key]) >= 0), 'RELATION_FACTS_REQUIRED');
  requireReview(typeof row.id === 'string' && row.id.trim().length > 0 && uuid(row.user_id) &&
    typeof row.title === 'string' && row.title.trim().length > 0 && row.title.length <= 500 &&
    timestamp(row.created_at) && timestamp(row.updated_at), 'ROW_IDENTITY');
  requireReview(data.id === row.id && data.title === row.title &&
    (!Object.hasOwn(data, 'user_id') || data.user_id === row.user_id), 'ROW_IDENTITY');
  requireReview(!Object.hasOwn(data, 'save_revision_token') &&
    (!Object.hasOwn(data, '__historyProjection') || data.__historyProjection === false), 'READ_ONLY_OR_TRANSPORT');
  requireReview(financialRevision.bill_id === row.id && revisionNumber(financialRevision.revision_number) &&
    uuid(financialRevision.revision_token) && hash(financialRevision.fingerprint) && timestamp(financialRevision.changed_at), 'FINANCIAL_REVISION_REQUIRED');
  requireReview(row.save_revision_token === null || uuid(row.save_revision_token), 'SAVE_REVISION_INVALID');
  return { row, data, summary, financialRevision, related };
}
function requireNoHistory(source: ParsedSource): void {
  requireReview(RELATIONS.every(key => source.related[key] === 0), 'RELATED_HISTORY_OR_ACCESS');
  requireReview(Object.keys(record(source.row.transfer_confirmations)).length === 0 &&
    Array.isArray(source.row.settled_transfers) && source.row.settled_transfers.length === 0, 'ROW_PAYMENT_HISTORY');
  // Empty vs missing vs NULL must not be silently conflated in the raw stored row.
}
function checkAccountClaims(source: ParsedSource): void {
  const catalogs = [source.data.members, source.data.timelineMembers ?? []];
  const claims = new Map<string, string | null>(), accounts = new Map<string, string>();
  for (const catalog of catalogs) {
    requireReview(Array.isArray(catalog), 'MEMBER_CLAIM');
    for (const value of catalog) {
      const member = record(value), id = member.id;
      requireReview(typeof id === 'string', 'MEMBER_CLAIM');
      const a = member.userId, b = member.user_id;
      // Conservative subset: only explicit canonical UUID aliases or absent aliases.
      requireReview((a === undefined || uuid(a)) && (b === undefined || uuid(b)) &&
        (a === undefined || b === undefined || a === b), 'MEMBER_CLAIM');
      let claim = (a ?? b ?? null) as string | null;
      if (id.toLowerCase() === source.row.user_id) {
        requireReview(id === source.row.user_id && (claim === null || claim === source.row.user_id), 'MEMBER_CLAIM');
        claim = source.row.user_id as string;
      }
      requireReview(!claims.has(id) || claims.get(id) === claim, 'MEMBER_CLAIM');
      if (claim !== null) {
        requireReview(!accounts.has(claim) || accounts.get(claim) === id, 'MEMBER_CLAIM');
        accounts.set(claim, id);
      }
      claims.set(id, claim);
    }
  }
}

export interface CapturedMigrationSource {
  readonly sourceJson: string;
  readonly sourceFingerprint: string;
}
/** Snapshot stays in memory. A hash binds this parsed snapshot, not the original SQL numeric text. */
export async function captureMigrationSource(value: unknown): Promise<CapturedMigrationSource> {
  const sourceJson = canonicalJson(value);
  parseSnapshot(sourceJson);
  return Object.freeze({ sourceJson, sourceFingerprint: await fingerprint(sourceJson) });
}
export interface MigrationTaxEvidence {
  readonly sourceFingerprint: string;
  readonly taxBase: TaxBaseV2;
  /** Reference to independently reviewed historical policy, NOT proof by itself. */
  readonly evidenceRef: string;
}
export interface MigrationProvenance {
  readonly contract: typeof CONTRACT;
  readonly sourceJson: string;
  readonly sourceFingerprint: string;
  readonly evidenceJson: string;
  readonly candidateJson: string;
  readonly candidateFingerprint: string;
  readonly financialJson: string;
  readonly planFingerprint: string;
}
export type ProvenanceResult = { kind: 'ready-for-review'; plan: MigrationProvenance } |
  { kind: 'keep-legacy'; code: string; path?: string };

/** Cheap compatibility guards for known legacy SQL ledger constraints. Still require
 * independent backend calculation and identity checks; this is not a SQL engine port. */
function checkLegacySqlInputs(source: ParsedSource): void {
  const expenses = source.data.mode === 'SINGLE' ? [source.data] : source.data.expenses;
  requireReview(Array.isArray(expenses), 'LEGACY_SQL_INPUT');
  const matches = (value: unknown, pattern: RegExp): value is number =>
    typeof value === 'number' && pattern.test(String(value));
  let itemCount = 0;
  requireReview(expenses.length <= 800, 'LEGACY_SQL_INPUT');
  for (const entry of expenses) {
    const expense = record(entry);
    requireReview(matches(expense.tipPercent, /^\d{1,3}(?:\.\d{1,4})?$/) && expense.tipPercent <= 100 &&
      matches(expense.taxPercent, /^\d{1,3}(?:\.\d{1,4})?$/) && expense.taxPercent <= 100 &&
      Array.isArray(expense.items), 'LEGACY_SQL_INPUT');
    itemCount += expense.items.length;
    requireReview(itemCount <= 800, 'LEGACY_SQL_INPUT');
    for (const value of expense.items) {
      const item = record(value);
      requireReview(matches(item.price, /^\d{1,12}(?:\.\d{1,4})?$/) &&
        matches(item.quantity, /^\d{1,7}(?:\.\d{1,4})?$/) && item.quantity > 0, 'LEGACY_SQL_INPUT');
    }
  }
  requireReview(Array.isArray(source.data.members) && source.data.members.length <= 80 &&
    (!Object.hasOwn(source.data, 'timelineMembers') ||
      (Array.isArray(source.data.timelineMembers) && source.data.timelineMembers.length <= 80)), 'LEGACY_SQL_INPUT');
}

function checkSummary(source: ParsedSource, financial: Extract<ReturnType<typeof previewLegacyFinancialMigration>, { kind: 'parity' }>['financial']): void {
  const summary = source.summary;
  exactKeys(summary, ['title', 'currency', 'total', 'memberCount'], 'HISTORICAL_SUMMARY_SHAPE');
  requireReview(summary.title === source.row.title && summary.currency === financial.currency &&
    typeof summary.total === 'number' && summary.total >= 0 && Number.isSafeInteger(summary.memberCount), 'HISTORICAL_SUMMARY_MISMATCH');
  const legacyCatalog = source.data.mode === 'TIMELINE' ? source.data.timelineMembers ?? source.data.members : source.data.members;
  requireReview(Array.isArray(legacyCatalog) && summary.memberCount === legacyCatalog.length &&
    summary.memberCount === financial.memberBreakdowns?.length && financial.totals !== null, 'HISTORICAL_MEMBER_COUNT_MISMATCH');
  let total: bigint;
  try { total = decimalToMinorUnits(String(summary.total), financial.currency); }
  catch { throw new ReviewError('HISTORICAL_TOTAL_NOT_EXACT'); }
  requireReview(total.toString() === financial.totals.total, 'HISTORICAL_TOTAL_MISMATCH');
}

/** R1 + raw persisted summary + source provenance. Does not grant save/rollback authority.
 * Independent SQL ledger/summary/identity checks and a transaction-bound recheck remain mandatory. */
export async function prepareMigrationProvenance(capture: CapturedMigrationSource, evidence: MigrationTaxEvidence): Promise<ProvenanceResult> {
  try {
    const sourceJson = capture.sourceJson, sourceFingerprint = capture.sourceFingerprint;
    requireReview(canonicalJson(JSON.parse(sourceJson)) === sourceJson && await fingerprint(sourceJson) === sourceFingerprint, 'SOURCE_FINGERPRINT_MISMATCH');
    const evidenceJson = canonicalJson(evidence), facts = record(JSON.parse(evidenceJson));
    exactKeys(facts, ['sourceFingerprint', 'taxBase', 'evidenceRef'], 'TAX_EVIDENCE_REQUIRED');
    requireReview(facts.sourceFingerprint === sourceFingerprint &&
      (facts.taxBase === 'SUBTOTAL' || facts.taxBase === 'SUBTOTAL_PLUS_SERVICE') &&
      typeof facts.evidenceRef === 'string' && facts.evidenceRef.trim().length > 0 && facts.evidenceRef.length <= 256, 'TAX_EVIDENCE_REQUIRED');
    const source = parseSnapshot(sourceJson);
    requireReview(source.row.save_revision_token === null, 'NOT_LEGACY_SAVE_REVISION');
    requireReview(!Object.hasOwn(source.data, 'calculationVersion'), 'NOT_UNVERSIONED');
    requireNoHistory(source);
    // The historical SQL ledger infers TIMELINE from nonempty expenses even for SINGLE.
    requireReview(source.data.mode !== 'SINGLE' || !Object.hasOwn(source.data, 'expenses') ||
      (Array.isArray(source.data.expenses) && source.data.expenses.length === 0), 'LEGACY_SQL_MODE_AMBIGUITY');
    checkAccountClaims(source);
    const preview = previewLegacyFinancialMigration(source.data, { taxBase: facts.taxBase,
      hasConfirmations: false, hasSettledTransfers: false, hasPaymentReports: false, hasSharedAccess: false, hasPublicLinks: false });
    if (preview.kind !== 'parity') return preview;
    checkLegacySqlInputs(source);
    requireReview(preview.financial.memberBreakdowns !== null && preview.financial.memberBreakdowns.length <= 80, 'LEGACY_SQL_INPUT');
    // Legacy SQL uses a whole-major-unit rounded key and rejects amounts below 0.5 major units.
    requireReview(preview.financial.settlements !== null && preview.financial.settlements.every(transfer =>
      BigInt(transfer.amount) * 2n >= BigInt(preview.financial.minorUnitScale)), 'LEGACY_SQL_TRANSFER_MINIMUM');
    checkSummary(source, preview.financial);
    const candidateJson = canonicalJson(preview.candidate), financialJson = canonicalJson(preview.financial);
    const candidateFingerprint = await fingerprint(candidateJson);
    const body = { contract: CONTRACT, sourceJson, sourceFingerprint, evidenceJson, candidateJson, candidateFingerprint, financialJson };
    return { kind: 'ready-for-review', plan: Object.freeze({ ...body, planFingerprint: await fingerprint(canonicalJson(body)) }) };
  } catch (error) {
    if (error instanceof ReviewError) return { kind: 'keep-legacy', code: error.code };
    throw error; // Crypto/engine defects are not a successful dry-run or a business mismatch.
  }
}

async function verifyPlan(plan: MigrationProvenance): Promise<void> {
  const rebuilt = await prepareMigrationProvenance({ sourceJson: plan.sourceJson, sourceFingerprint: plan.sourceFingerprint }, JSON.parse(plan.evidenceJson) as MigrationTaxEvidence);
  requireReview(rebuilt.kind === 'ready-for-review' && canonicalJson(rebuilt.plan) === canonicalJson(plan), 'PLAN_MISMATCH');
}
/** Local stale check only. Never split the actual DB lock/check/write into separate requests. */
export async function revalidateMigrationSource(plan: MigrationProvenance, current: unknown): Promise<void> {
  await verifyPlan(plan);
  const captured = await captureMigrationSource(current);
  requireReview(captured.sourceJson === plan.sourceJson && captured.sourceFingerprint === plan.sourceFingerprint, 'STALE_SOURCE');
}
export interface MigrationPostimage {
  readonly planFingerprint: string;
  readonly postimageJson: string;
  readonly postimageFingerprint: string;
}
/** For isolated rollback rehearsal: observe the actual postimage rather than inventing a save acknowledgement.
 * No write here. A real migration API must create its durable provenance atomically with the mutation. */
export async function captureMigrationPostimage(plan: MigrationProvenance, value: unknown): Promise<MigrationPostimage> {
  await verifyPlan(plan);
  const captured = await captureMigrationSource(value);
  const before = parseSnapshot(plan.sourceJson), after = parseSnapshot(captured.sourceJson);
  requireNoHistory(after);
  requireReview(after.row.id === before.row.id && after.row.user_id === before.row.user_id &&
    after.row.title === before.row.title && after.row.created_at === before.row.created_at &&
    canonicalJson(after.data) === plan.candidateJson && canonicalJson(after.summary) === canonicalJson(before.summary), 'POSTIMAGE_MISMATCH');
  requireReview(after.data.calculationVersion === CALCULATION_VERSION_V2 && uuid(after.row.save_revision_token) &&
    after.financialRevision.revision_token !== before.financialRevision.revision_token &&
    BigInt(after.financialRevision.revision_number as string) === BigInt(before.financialRevision.revision_number as string) + 1n &&
    after.financialRevision.fingerprint !== before.financialRevision.fingerprint, 'POSTIMAGE_REVISION_MISMATCH');
  return Object.freeze({ planFingerprint: plan.planFingerprint, postimageJson: captured.sourceJson, postimageFingerprint: captured.sourceFingerprint });
}
/** Return only the original business columns for a rollback REHEARSAL. Never restore stale tokens,
 * timestamps, grants, confirmations, or related rows; the DB must issue new revisions on restoration.
 * Refuse if ANY postimage field or relation count changed after the recorded migration. */
export async function previewMigrationRollback(plan: MigrationProvenance, recorded: MigrationPostimage, current: unknown) {
  const verified = await captureMigrationPostimage(plan, JSON.parse(recorded.postimageJson));
  requireReview(canonicalJson(verified) === canonicalJson(recorded), 'POSTIMAGE_MISMATCH');
  const now = await captureMigrationSource(current);
  requireReview(now.sourceJson === recorded.postimageJson && now.sourceFingerprint === recorded.postimageFingerprint, 'STALE_POSTIMAGE');
  const before = parseSnapshot(plan.sourceJson);
  return Object.freeze({ expectedPostimageFingerprint: verified.postimageFingerprint,
    restoreJson: canonicalJson({ id: before.row.id, user_id: before.row.user_id, title: before.row.title, data: before.data, summary: before.summary }) });
}
