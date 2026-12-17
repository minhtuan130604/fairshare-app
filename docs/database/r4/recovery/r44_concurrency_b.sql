\set ON_ERROR_STOP on
BEGIN;
SELECT pg_sleep(1);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000021',false);
SELECT set_config('r44.expected_revision', :'expected', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-concurrent-bill',current_setting('r44.expected_revision')::uuid,'a4400000-0000-0000-0000-000000000203','Concurrent B',jsonb_build_object('id','r44-concurrent-bill','user_id',auth.uid()),'{}');
    RAISE EXCEPTION 'concurrent stale writer was accepted';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
END $$;
SELECT 'concurrency_b_pass' AS result;
COMMIT;
