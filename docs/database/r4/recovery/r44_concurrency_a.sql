\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000021',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-concurrent-bill',:'expected','a4400000-0000-0000-0000-000000000202','Concurrent A',jsonb_build_object('id','r44-concurrent-bill','user_id',auth.uid()),'{}');
SELECT pg_sleep(3);
COMMIT;
SELECT 'concurrency_a_pass' AS result;
