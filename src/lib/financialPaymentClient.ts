import {
  parseFinancialPaymentAckV2,
  parseFinancialPaymentLedgerV2,
  type FinancialPaymentAction,
  type FinancialPaymentContext,
  type FinancialPaymentLedgerV2,
} from './financialPaymentV2';

export interface FinancialPaymentTransport {
  previewEnabled: boolean;
  actionsEnabled: boolean;
  getAccountId(): Promise<string | null>;
  getSessionEpoch(): number;
  read(billId: string): Promise<unknown>;
  write(args: {
    p_bill_id: string;
    p_transfer_key: string;
    p_action: FinancialPaymentAction;
    p_revision_token: string;
  }): Promise<unknown>;
}

// The caller must expose the current, acknowledged save snapshot only.
// Return null while dirty, saving, navigating or disconnected.
export type FinancialPaymentContextProvider = () => FinancialPaymentContext | null;
export interface DisplayedPaymentAction {
  key: string;
  revisionToken: string;
  amountMinor: bigint;
  action: FinancialPaymentAction;
}

const unavailable = () => new Error('Financial V2 payments unavailable');
const stale = () => new Error('Financial V2 payment context changed; refresh required');
const permission = {
  report: 'canReport',
  confirm: 'canConfirm',
  cancel_report: 'canCancelReport',
  undo_confirmation: 'canUndoConfirmation',
} as const;

/** No legacy fallback, persistent cache, optimistic status or automatic write retries. */
export function createFinancialPaymentClient(transport: FinancialPaymentTransport) {
  const active = new Map<string, Set<symbol>>();
  // Bill-wide lock survives session transitions and stays held until the RPC settles.
  const writes = new Set<string>();

  function invalidate(billId: string) { active.delete(billId); }

  function begin(getContext: FinancialPaymentContextProvider, replaceRead = false) {
    const current = getContext();
    if (!current) throw stale();
    const context = structuredClone(current);
    const snapshot = JSON.stringify(context);
    const epoch = transport.getSessionEpoch();
    const billId = context.billId;
    if (replaceRead) {
      if (writes.has(billId)) throw new Error('Payment operation already in progress');
      // A newer read supersedes older responses for this bill.
      invalidate(billId);
    }
    const token = Symbol();
    const tokens = active.get(billId) ?? new Set<symbol>();
    tokens.add(token);
    active.set(billId, tokens);
    function check() {
      if (transport.getSessionEpoch() !== epoch || !active.get(billId)?.has(token) ||
          JSON.stringify(getContext()) !== snapshot) throw stale();
    }
    async function verifySession() {
      check();
      const account = await transport.getAccountId();
      check();
      if (account !== context.actorId) throw new Error('Authenticated account does not match payment context');
    }
    function finish() {
      const currentTokens = active.get(billId);
      currentTokens?.delete(token);
      if (currentTokens?.size === 0) active.delete(billId);
    }
    return { context, billId, check, verifySession, finish };
  }

  type Operation = ReturnType<typeof begin>;
  async function fetchLedger(operation: Operation): Promise<FinancialPaymentLedgerV2> {
    await operation.verifySession();
    operation.check();
    const raw = await transport.read(operation.billId);
    await operation.verifySession();
    const ledger = parseFinancialPaymentLedgerV2(raw, operation.context);
    operation.check();
    return ledger;
  }

  async function read(getContext: FinancialPaymentContextProvider) {
    if (!transport.previewEnabled) throw unavailable();
    const operation = begin(getContext, true);
    try {
      return await fetchLedger(operation);
    } finally { operation.finish(); }
  }

  async function write(getContext: FinancialPaymentContextProvider, displayed: DisplayedPaymentAction) {
    if (!transport.previewEnabled || !transport.actionsEnabled) throw unavailable();
    const context = getContext();
    if (!context) throw stale();
    const billId = context.billId;
    // Copy primitive action fields before the first await.
    const expected = { ...displayed };
    if (!Object.prototype.hasOwnProperty.call(permission, expected.action) || typeof expected.amountMinor !== 'bigint' || expected.amountMinor <= 0n) {
      throw new Error('Invalid Financial V2 payment action');
    }
    if (writes.has(billId)) throw new Error('Payment operation already in progress');
    writes.add(billId);
    invalidate(billId);
    let operation: Operation | undefined;
    try {
      operation = begin(getContext);
      if (JSON.stringify(operation.context) !== JSON.stringify(context)) throw stale();
      const ledger = await fetchLedger(operation);
      const row = ledger.transfers.find(t => t.key === expected.key);
      if (ledger.revisionToken !== expected.revisionToken || !row || row.amountMinor !== expected.amountMinor) throw stale();
      if (ledger.historicalReviewRequired || row.locked || !row.authorizationReady || !row[permission[expected.action]]) {
        throw new Error('Financial V2 payment action not allowed');
      }
      await operation.verifySession();
      operation.check();
      // Do not race a write with a timeout that would release the physical lock.
      // A transport failure may be an unknown commit outcome: never retry here.
      const raw = await transport.write({
        p_bill_id: billId,
        p_transfer_key: expected.key,
        p_action: expected.action,
        p_revision_token: expected.revisionToken,
      });
      const ack = parseFinancialPaymentAckV2(raw, expected);
      await operation.verifySession();
      return ack;
    } finally {
      operation?.finish();
      invalidate(billId);
      writes.delete(billId);
    }
  }

  return { read, write, invalidate };
}
