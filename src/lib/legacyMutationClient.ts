/** R2.2E transport/recovery foundation. Deliberately not connected to the live V1
 * store until owned full-document hydration and staging cutover are verified. */
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && uuid.test(v);
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Invalid legacy mutation object');
  return v as Record<string, unknown>;
}
function json(v: unknown): string {
  return JSON.stringify(v, (_key, value: unknown) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite legacy value');
    if (typeof value === 'bigint' || typeof value === 'function' || typeof value === 'symbol') throw new Error('Non-JSON legacy value');
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const row = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(row).sort().map(key => [key, row[key]]));
    }
    return value;
  });
}
function ownedData(value: unknown, owner: string, billId: string) {
  const data = object(value);
  if (data.id !== billId || ('calculationVersion' in data) ||
      (data.isSharedBill !== undefined && data.isSharedBill !== false) ||
      (data.__historyProjection !== undefined && data.__historyProjection !== false) ||
      (data.user_id != null && data.user_id !== owner) || !Array.isArray(data.members) || !Array.isArray(data.items)) {
    throw new Error('Full owned legacy document required');
  }
  return data;
}
function writable(value: unknown, owner: string, billId: string) {
  const data = ownedData(value, owner, billId);
  return json(Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'transfer_confirmations' && key !== 'settled_transfers')));
}
function ownedRow(value: unknown, owner: string, billId: string) {
  const row = object(value);
  if (row.id !== billId || row.user_id !== owner || !isUuid(row.legacy_save_revision_token) || typeof row.title !== 'string') {
    throw new Error('Invalid owned revision row');
  }
  const data = ownedData(row.data, owner, billId);
  if (data.title !== row.title) throw new Error('Owned row title mismatch');
  return { token: row.legacy_save_revision_token, data, summary: object(row.summary) };
}

type Args = {
  p_action: 'save' | 'delete'; p_bill_id: string; p_expected: string | null; p_request: string;
  p_title: string | null; p_data: Record<string, unknown> | null; p_summary: Record<string, unknown> | null;
};
type Request = Readonly<{ owner: string; body: string }>;
type Ack = { status: 'saved' | 'deleted'; token: string | null };
type Entry = { request: Request; status: 'pending' | 'conflict' | 'rejected' | 'acknowledged'; ack?: Ack };
type Result = 'unknown' | 'conflict' | 'rejected' | 'acknowledged' | 'busy' | 'cancelled';
type Session = { owner: string | null; epoch: number };
type Port = {
  enabled: boolean;
  session: () => Session;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  lock: <T>(key: string, task: () => Promise<T>) => Promise<T | undefined>;
  rpc: (name: 'fairshare_mutate_legacy_bill_r22', args: Args) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
};
function validate(request: Request): Args {
  if (!isUuid(request.owner) || typeof request.body !== 'string') throw new Error('Invalid request owner');
  const a = object(JSON.parse(request.body));
  if (Object.keys(a).sort().join(',') !== 'p_action,p_bill_id,p_data,p_expected,p_request,p_summary,p_title' ||
      typeof a.p_bill_id !== 'string' || !a.p_bill_id.trim() || Array.from(a.p_bill_id).length > 200 || !isUuid(a.p_request) ||
      (a.p_expected !== null && !isUuid(a.p_expected))) throw new Error('Invalid legacy request identity');
  if (a.p_action === 'save') {
    const data = ownedData(a.p_data, request.owner, a.p_bill_id);
    const summary = object(a.p_summary);
    if (typeof a.p_title !== 'string' || !a.p_title.trim() || Array.from(a.p_title).length > 500 || data.title !== a.p_title ||
        summary.title !== a.p_title || summary.currency !== data.currency || typeof summary.total !== 'number' ||
        !Number.isFinite(summary.total) || summary.total < 0 || !Number.isSafeInteger(summary.memberCount) || Number(summary.memberCount) < 0) {
      throw new Error('Invalid legacy save payload');
    }
  } else if (a.p_action !== 'delete' || a.p_expected === null || a.p_title !== null || a.p_data !== null || a.p_summary !== null) {
    throw new Error('Invalid legacy delete payload');
  }
  if (json(a) !== request.body) throw new Error('Noncanonical legacy request');
  return a as Args;
}

/** Compare the saved intent, not mutable server-managed payment metadata. */
export function matchesLegacySaveDraft(request: Request, draft: unknown, summary: unknown): boolean {
  const a = validate(request);
  return a.p_action === 'save' && writable(draft, request.owner, a.p_bill_id) === writable(a.p_data, request.owner, a.p_bill_id) &&
    json(summary) === json(a.p_summary);
}

/** baselineRow must be the full owned row originally loaded for this draft,
 * never a later token-only refresh. Null is reserved for explicit new bills. */
function prepareLegacyMutation(owner: string, billId: string, requestId: string,
  baselineRow: unknown | null, change: { action: 'save'; draft: unknown; summary: unknown } | { action: 'delete' }): Request {
  const expected = baselineRow === null ? null : ownedRow(baselineRow, owner, billId).token;
  const data = change.action === 'save' ? ownedData(change.draft, owner, billId) : null;
  const body = json({ p_action: change.action, p_bill_id: billId, p_expected: expected, p_request: requestId,
    p_title: data?.title ?? null, p_data: data, p_summary: change.action === 'save' ? change.summary : null });
  const request = Object.freeze({ owner, body });
  validate(request);
  return request;
}
/** Bind the original full cloud row to the draft at hydration time. This
 * capability is intentionally immutable; fetching a newer token is not rebase. */
export function bindLegacyDraft(owner: string, billId: string, baselineRow: unknown, initialDraft: unknown) {
  const row = ownedRow(baselineRow, owner, billId);
  if (!isUuid(owner) || writable(row.data, owner, billId) !== writable(initialDraft, owner, billId)) {
    throw new Error('Legacy draft does not match loaded revision');
  }
  const baseline = json(baselineRow);
  return Object.freeze({ snapshot: () => JSON.parse(baseline) as unknown, prepare(requestId: string, change: { action: 'save'; draft: unknown; summary: unknown } | { action: 'delete' }) {
    return prepareLegacyMutation(owner, billId, requestId, JSON.parse(baseline), change);
  } });
}
/** Caller must know this ID is a genuinely new local bill, not a missing read. */
export function prepareNewLegacySave(owner: string, billId: string, requestId: string, draft: unknown, summary: unknown) {
  return prepareLegacyMutation(owner, billId, requestId, null, { action: 'save', draft, summary });
}
function parseAck(value: unknown, owner: string, args: Args): Ack {
  const a = object(value);
  if (a.ownerId !== owner || a.billId !== args.p_bill_id || a.requestId !== args.p_request) throw new Error('Wrong acknowledgement identity');
  if (args.p_action === 'save' && a.status === 'saved' && isUuid(a.saveRevisionToken)) return { status: 'saved', token: a.saveRevisionToken };
  if (args.p_action === 'delete' && a.status === 'deleted' && !('saveRevisionToken' in a)) return { status: 'deleted', token: null };
  throw new Error('Invalid acknowledgement');
}
const keyFor = (owner: string, billId: string) => `fairshare_legacy_outbox_r22:${encodeURIComponent(owner)}:${encodeURIComponent(billId)}`;

/** Write-ahead outbox with explicit retry only. Acknowledged means historical
 * receipt, not proof the current server row still matches. No automatic rebase. */
export function createLegacyMutationClient(port: Port) {
  const active = new Set<string>();
  const read = (owner: string, billId: string): Entry | null => {
    const raw = port.storage.getItem(keyFor(owner, billId));
    if (raw === null) return null;
    const e = object(JSON.parse(raw));
    const r = object(e.request);
    if (r.owner !== owner || typeof r.body !== 'string') throw new Error('Outbox scope mismatch');
    const request = Object.freeze({ owner, body: r.body });
    const args = validate(request);
    if (args.p_bill_id !== billId || (e.status !== 'pending' && e.status !== 'conflict' && e.status !== 'rejected' && e.status !== 'acknowledged')) throw new Error('Invalid outbox');
    if (e.status === 'acknowledged') {
      const ack = object(e.ack);
      if (args.p_action === 'save' && ack.status === 'saved' && isUuid(ack.token)) return { request, status: e.status, ack: { status: 'saved', token: ack.token } };
      if (args.p_action === 'delete' && ack.status === 'deleted' && ack.token === null) return { request, status: e.status, ack: { status: 'deleted', token: null } };
      throw new Error('Invalid stored acknowledgement');
    }
    if ('ack' in e) throw new Error('Unexpected acknowledgement');
    return { request, status: e.status };
  };
  const persist = (key: string, e: Entry) => {
    const raw = JSON.stringify(e);
    port.storage.setItem(key, raw);
    if (port.storage.getItem(key) !== raw) throw new Error('Outbox write not verified');
  };
  const current = (session: Session) => {
    const now = port.session();
    return port.enabled && now.owner === session.owner && now.epoch === session.epoch;
  };
  async function submit(request: Request): Promise<Result> {
    if (!port.enabled) return 'rejected';
    let args: Args;
    try { args = validate(request); } catch { return 'rejected'; }
    // Capture a detached immutable request before any await.
    const captured = Object.freeze({ owner: request.owner, body: request.body });
    const session = { ...port.session() };
    if (session.owner !== captured.owner) return 'cancelled';
    const key = keyFor(captured.owner, args.p_bill_id);
    if (active.has(key)) return 'busy';
    active.add(key);
    try {
      const result = await port.lock(key, async (): Promise<Result> => {
        if (!current(session)) return 'cancelled';
        const existing = read(captured.owner, args.p_bill_id);
        if (existing && existing.request.body !== captured.body) return 'busy';
        if (existing && existing.status !== 'pending') return existing.status;
        if (!existing) persist(key, { request: captured, status: 'pending' });
        if (!current(session)) return 'cancelled';
        const response = await port.rpc('fairshare_mutate_legacy_bill_r22', args);
        if (!current(session)) return 'cancelled';
        if (response.error) {
          const status = response.error.code === '40001' ? 'conflict' :
            ['22023', '42501'].includes(response.error.code ?? '') ? 'rejected' : 'pending';
          if (status === 'pending') return 'unknown';
          persist(key, { request: captured, status });
          return status;
        }
        const ack = parseAck(response.data, captured.owner, args);
        persist(key, { request: captured, status: 'acknowledged', ack });
        return 'acknowledged';
      });
      return result ?? 'busy';
    } catch { return 'unknown'; }
    finally { active.delete(key); }
  }
  /** Only the exact retained request is retried, even after reload. */
  async function retry(billId: string): Promise<Result> {
    const owner = port.session().owner;
    if (!owner || !port.enabled) return 'cancelled';
    try { const entry = read(owner, billId); return entry ? await submit(entry.request) : 'rejected'; }
    catch { return 'unknown'; }
  }
  // All cleanup is account-scoped, serialized against other tabs and writes.
  async function clearVerified(billId: string, check: (entry: Entry) => boolean): Promise<boolean> {
    const session = { ...port.session() };
    if (!session.owner || !current(session)) return false;
    const owner = session.owner;
    const key = keyFor(owner, billId);
    if (active.has(key)) return false;
    try {
      return await port.lock(key, async () => {
        if (!current(session)) return false;
        const entry = read(owner, billId);
        if (!entry || !check(entry)) return false;
        port.storage.removeItem(key);
        return port.storage.getItem(key) === null;
      }) === true;
    } catch { return false; }
  }
  /** Save receipts may be cleared only after fresh full cloud/local comparison. */
  function reconcileSave(billId: string, freshRow: unknown, currentDraft: unknown): Promise<boolean> {
    return clearVerified(billId, entry => {
      if (entry.status !== 'acknowledged' || entry.ack?.status !== 'saved') return false;
      const owner = entry.request.owner;
      const row = ownedRow(freshRow, owner, billId);
      const a = validate(entry.request);
      const expected = writable(a.p_data, owner, billId);
      return row.token === entry.ack.token && writable(row.data, owner, billId) === expected &&
        writable(currentDraft, owner, billId) === expected && json(row.summary) === json(a.p_summary);
    });
  }
  /** A verified absent owned row plus an acknowledged delete and completed
   * local removal are required; a failed/ambiguous read is never null. */
  function reconcileDelete(billId: string, requestId: string, freshRow: unknown, localBillPresent: boolean): Promise<boolean> {
    if (freshRow !== null || localBillPresent !== false) return Promise.resolve(false);
    return clearVerified(billId, entry => entry.status === 'acknowledged' && entry.ack?.status === 'deleted' &&
      validate(entry.request).p_request === requestId);
  }
  /** Only a definitive rejection can be dismissed. A UI must obtain explicit
   * discard confirmation (or export the retained body first). Pending and
   * acknowledged requests are never discarded through this route. */
  function dismissRejected(billId: string, requestId: string, discardConfirmed: boolean): Promise<boolean> {
    if (discardConfirmed !== true) return Promise.resolve(false);
    return clearVerified(billId, entry => (entry.status === 'conflict' || entry.status === 'rejected') &&
      validate(entry.request).p_request === requestId);
  }
  return { submit, retry, reconcileSave, reconcileDelete, dismissRejected, inspect(billId: string) {
    const owner = port.session().owner;
    return owner && port.enabled ? read(owner, billId) : null;
  } };
}

/** Browser port, not instantiated by the current production bundle. No Web
 * Locks support means no write; never fall back to an unsafe in-tab lock. */
export function createLegacyBrowserMutationClient(transport: Pick<Port, 'enabled' | 'session' | 'rpc'>) {
  return createLegacyMutationClient({
    ...transport,
    storage: {
      getItem: key => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: key => localStorage.removeItem(key),
    },
    lock: async <T>(key: string, task: () => Promise<T>): Promise<T | undefined> => {
      if (typeof navigator === 'undefined' || !navigator.locks) return undefined;
      return navigator.locks.request(key, { ifAvailable: true }, lock => lock ? task() : undefined);
    },
  });
}
