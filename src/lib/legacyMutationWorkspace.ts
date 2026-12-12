import type { BillSession } from '../types/bill.ts';
import { bindLegacyDraft, prepareNewLegacySave, matchesLegacySaveDraft, type createLegacyMutationClient } from './legacyMutationClient.ts';

type Client = ReturnType<typeof createLegacyMutationClient>;
type Binding = ReturnType<typeof bindLegacyDraft>;
type Document = { id: string; title: string };
type Row = { id: string; user_id: string; data: Document; summary: unknown; title: string; legacy_save_revision_token: string };
const failure = (message: string) => ({ error: { message } });
const ok = { error: null };
const unavailable = 'Open the full cloud bill before saving or deleting. Local changes retained.';
const conflict = 'Cloud bill has changed or a previous operation is unresolved. Local changes retained.';
const newerDraft = 'Previous save confirmed; newer local changes retained. Save again.';
const unknownWrite = 'Previous save result is unknown. Retry the retained request.';
const rejected = 'Cloud rejected the retained save. Local changes retained.';
const versionConflict = 'Cloud revision conflict. Local changes retained.';
const historical = 'Previous save acknowledged but cloud revision differs. Local changes retained.';
const operationFailure = (status: string) => failure(status === 'conflict' ? versionConflict : status === 'rejected' ? rejected : unknownWrite);

/** A tab-local capability, not a token refresh. Only a verified hydration or
 * a reconciled own acknowledgement can advance the baseline. */
export function createLegacyMutationWorkspace<R extends Row>(client: Client, read: (owner: string, id: string) => Promise<R | null>,
  requestId: () => string = () => crypto.randomUUID()) {
  const bindings = new Map<string, Binding | null>();
  const key = (owner: string, id: string) => JSON.stringify([owner, id]);
  const hasRecovery = (id: string) => {
    try { return client.inspect(id) !== null; } catch { return true; }
  };
  function bind(owner: string, row: Row) {
    const binding = bindLegacyDraft(owner, row.id, row, row.data);
    bindings.set(key(owner, row.id), binding);
  }
  function conflictBaseline(owner: string, id: string): R | null {
    try {
      const entry = client.inspect(id);
      if (entry?.status !== 'conflict' || entry.request.owner !== owner) return null;
      const request = JSON.parse(entry.request.body);
      const row = bindings.get(key(owner, id))?.snapshot() as R | undefined;
      return row && request.p_action === 'save' && request.p_expected === row.legacy_save_revision_token ? row : null;
    } catch { return null; }
  }
  function markNew(owner: string, id: string) {
    if (!bindings.has(key(owner, id))) bindings.set(key(owner, id), null);
  }
  async function save(owner: string, draft: Document, summary: unknown, valid: () => boolean, retry = false, onRecorded?: (row: R) => void) {
    const k = key(owner, draft.id);
    try {
      if (!valid()) return failure(conflict);
      let pending = client.inspect(draft.id);
      if (pending) {
        if (!retry && pending.status !== 'acknowledged') return failure(conflict);
        // Retry means resend the immutable outbox, not the current editor.
        // Autosave still cannot resolve an older operation on its own.
        if (!retry && !matchesLegacySaveDraft(pending.request, draft, summary)) return failure(conflict);
        if (pending.status === 'conflict' || pending.status === 'rejected') return operationFailure(pending.status);
        if (JSON.parse(pending.request.body).p_action !== 'save') return failure(conflict);
      } else {
        if (!bindings.has(k)) return failure(unavailable);
        const binding = bindings.get(k);
        const request = binding ? binding.prepare(requestId(), { action: 'save', draft, summary }) :
          prepareNewLegacySave(owner, draft.id, requestId(), draft, summary);
        const result = await client.submit(request);
        if (result !== 'acknowledged' || !valid()) return operationFailure(result);
        pending = client.inspect(draft.id);
      }
      if (!pending || !valid()) return failure(conflict);
      const original = JSON.parse(pending.request.body);
      if (original.p_action !== 'save') return failure(conflict);
      const sameDraft = matchesLegacySaveDraft(pending.request, draft, summary);
      if (pending.status === 'pending') {
        const result = await client.retry(draft.id);
        if (result !== 'acknowledged' || !valid()) return operationFailure(result);
      }
      const fresh = await read(owner, draft.id);
      if (!fresh || !valid()) return failure(historical);
      // Verify the exact acknowledged snapshot, never the newer editor draft.
      // Only our own verified acknowledgement can advance its baseline. If the
      // editor diverged, report an unsaved draft, not a successful latest save.
      const next = bindLegacyDraft(owner, draft.id, fresh, fresh.data);
      if (!await client.reconcileSave(draft.id, fresh, original.p_data) || !valid()) return failure(historical);
      bindings.set(k, next);
      onRecorded?.(fresh);
      return sameDraft ? ok : failure(newerDraft);
    } catch { return failure(conflict); }
  }
  async function remove(owner: string, id: string, valid: () => boolean) {
    try {
      if (!valid()) return null;
      const pending = client.inspect(id);
      const binding = bindings.get(key(owner, id));
      if (pending && JSON.parse(pending.request.body).p_action !== 'delete') return null;
      if (!pending && !binding) return null;
      const request = pending?.request ?? binding!.prepare(requestId(), { action: 'delete' });
      if (await client.submit(request) !== 'acknowledged' || !valid()) return null;
      if (await read(owner, id) !== null || !valid()) return null;
      return JSON.parse(request.body).p_request as string;
    } catch { return null; }
  }
  async function finishDelete(owner: string, id: string, operation: string, localPresent: boolean) {
    if (!await client.reconcileDelete(id, operation, null, localPresent)) return false;
    bindings.delete(key(owner, id));
    return true;
  }
  return { bind, markNew, hasRecovery, save, remove, finishDelete, conflictBaseline, clear: () => bindings.clear(),
    bound: (owner: string, id: string) => bindings.has(key(owner, id)) };
}

/** Conservative three-way merge for independent item additions. No inferred
 * base, edits/deletions, multi-member settlement, or other field changes. */
export function mergeIndependentLegacyAdditions(base: BillSession, local: BillSession, cloud: BillSession): BillSession | null {
  const canonical = (value: unknown) => JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) : v);
  const withoutItems = ({ items: _items, transfer_confirmations: _confirmations, settled_transfers: _settled, ...rest }: BillSession) => canonical(rest);
  const safe = (bill: BillSession) => bill.mode === 'SINGLE' && !('calculationVersion' in bill) && !bill.isSharedBill &&
    bill.members.length === 1 && !!bill.members[0].id && bill.paidByMemberId === bill.members[0].id &&
    !bill.expenses?.length && !bill.timelineMembers?.length && !Object.keys(bill.transfer_confirmations ?? {}).length && !bill.settled_transfers?.length &&
    new Set(bill.items.map(item => item.id)).size === bill.items.length && bill.items.every(item =>
      typeof item.id === 'string' && !!item.id && typeof item.name === 'string' && !!item.name.trim() &&
      Number.isFinite(item.price) && item.price >= 0 && Number.isFinite(item.quantity) && item.quantity > 0 &&
      Number.isFinite(item.price * item.quantity) && Array.isArray(item.assignedMemberIds) &&
      item.assignedMemberIds.length === 1 && item.assignedMemberIds[0] === bill.members[0].id);
  if (![base, local, cloud].every(safe) || withoutItems(base) !== withoutItems(local) || withoutItems(base) !== withoutItems(cloud)) return null;
  if (local.items.length <= base.items.length || cloud.items.length <= base.items.length) return null;
  const unchanged = (bill: BillSession) => canonical(bill.items.slice(0, base.items.length)) === canonical(base.items);
  if (!unchanged(local) || !unchanged(cloud)) return null;
  const additions = local.items.slice(base.items.length);
  const ids = new Set(cloud.items.map(item => item.id));
  if (additions.some(item => ids.has(item.id))) return null;
  return { ...cloud, items: [...cloud.items, ...additions] };
}
