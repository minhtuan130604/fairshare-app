import { beforeEach, describe, expect, it, vi } from 'vitest';
import { grantSharedPaymentAccess } from './sharePaymentAccess';
const { read, grant, invalidate } = vi.hoisted(() => ({ read: vi.fn(), grant: vi.fn(), invalidate: vi.fn() }));
vi.mock('./securePayments', () => ({ readSecureLedger: read, invalidateSecureLedger: invalidate }));
vi.mock('./paymentPrivacy', () => ({ setPaymentPermission: grant }));
vi.mock('./paymentReviewV2', () => ({ paymentV2Preview: false }));
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const payer = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const third = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
beforeEach(() => {
  vi.clearAllMocks();
  read.mockResolvedValue([
    { receiverUserId: owner, payerUserId: payer },
    { receiverUserId: owner, payerUserId: payer },
    { receiverUserId: owner, payerUserId: other },
    { receiverUserId: third, payerUserId: payer },
    { receiverUserId: owner, payerUserId: null },
  ]);
});
describe('direct share payment details', () => {
  it('grants only selected debtors of the sending account', async () => {
    await grantSharedPaymentAccess('bill', owner, [payer, third], () => true);
    expect(grant).toHaveBeenCalledExactlyOnceWith('bill', payer, true);
  });
  it('does not grant on stale account or bill', async () => {
    await grantSharedPaymentAccess('bill', owner, [payer], () => false);
    expect(read).not.toHaveBeenCalled();
    expect(grant).not.toHaveBeenCalled();
  });
  it('does not use a stale ledger after the account changes', async () => {
    let current = true;
    read.mockImplementationOnce(async () => { current = false; return [{ receiverUserId: owner, payerUserId: payer }]; });
    await grantSharedPaymentAccess('bill', owner, [payer], () => current);
    expect(grant).not.toHaveBeenCalled();
  });
});
