\set ON_ERROR_STOP on
BEGIN;
DELETE FROM fairshare_private.r22_legacy_receipts
WHERE owner_id='a4400000-0000-0000-0000-000000000021'
  AND request_id IN (
    'a4400000-0000-0000-0000-000000000201',
    'a4400000-0000-0000-0000-000000000202',
    'a4400000-0000-0000-0000-000000000203',
    'a4400000-0000-0000-0000-000000000210',
    'a4400000-0000-0000-0000-000000000211'
  );
DELETE FROM public.bills WHERE id='r44-concurrent-bill';
DELETE FROM public.bills WHERE id='r44-concurrent-replay-bill';
DELETE FROM fairshare_private.r22_legacy_tombstones WHERE bill_id IN ('r44-concurrent-bill','r44-concurrent-replay-bill');
DELETE FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000021','a4400000-0000-0000-0000-000000000022');
COMMIT;
SELECT 'concurrency_cleanup_pass' AS result;
