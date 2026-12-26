import { invalidateSecureLedger, readSecureLedger } from './securePayments';
import { setPaymentPermission } from './paymentPrivacy';
import { isValidUUID } from '../utils/isValidUUID';
import { paymentV2Preview } from './paymentReviewV2';

/** Grant only the sender's own receiving details, after a successful direct share. */
export async function grantSharedPaymentAccess(
  billId: string, owner: string, recipients: readonly string[], current: () => boolean,
): Promise<void> {
  if (!current() || paymentV2Preview) return;
  const selected = new Set(recipients.filter(isValidUUID));
  if (!selected.size) return;
  invalidateSecureLedger(billId);
  const transfers = await readSecureLedger(billId, owner);
  const payers = new Set(transfers.filter(row => row.receiverUserId === owner &&
    row.payerUserId && row.payerUserId !== owner && selected.has(row.payerUserId))
    .map(row => row.payerUserId!));
  // The backend verifies the identities and bill permissions for each grant.
  for (const payer of payers) {
    if (!current()) return;
    await setPaymentPermission(billId, payer, true);
  }
}
