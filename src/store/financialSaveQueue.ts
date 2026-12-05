import type { FinancialSaveOutcome, FinancialSaveRequest } from '../lib/financialSaveClient';
import type { SaveQueue } from './saveQueue';

type Client = { save(request: FinancialSaveRequest): Promise<FinancialSaveOutcome> };

/** Share the existing physical owner/bill lane with legacy writes. A timeout
 * or cancellation never acknowledges a write; retry uses the original request.
 * Do not coalesce different CAS requests or rebase a newer draft implicitly. */
export async function enqueueFinancialSave(
  queue: SaveQueue, client: Client, request: FinancialSaveRequest, valid: () => boolean,
): Promise<FinancialSaveOutcome> {
  const key = `${request.ownerId}:${request.billId}`;
  if (!valid()) return { status: 'cancelled', request };
  if (queue.busy(key)) return { status: 'busy', request };
  let outcome: FinancialSaveOutcome | undefined;
  const result = await queue.enqueue(key, {
    revision: request.requestId,
    valid,
    notify: () => {},
    write: async () => {
      outcome = await client.save(request);
      return { error: outcome.status === 'saved' ? null : { message: outcome.status } };
    },
  });
  if (!valid() || result.status === 'cancelled') return { status: 'cancelled', request };
  // The queue may have timed out before the client settled. Never expose a late
  // acknowledgement as success for this invocation.
  if (result.status === 'saved' && outcome?.status === 'saved') return outcome;
  if (result.status === 'error' && outcome && outcome.status !== 'saved' && result.error === outcome.status) return outcome;
  return { status: 'unknown', request };
}
