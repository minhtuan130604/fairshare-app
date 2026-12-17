\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000021',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-concurrent-replay-bill',:'expected','a4400000-0000-0000-0000-000000000211','Duplicate replay winner',jsonb_build_object('id','r44-concurrent-replay-bill','user_id',auth.uid()),'{}') AS ack \gset
SELECT pg_sleep(3);
COMMIT;
SELECT CASE WHEN :'ack'::jsonb->>'status'='saved' AND :'ack'::jsonb->>'requestId'='a4400000-0000-0000-0000-000000000211' THEN true ELSE 1/0=1 END AS duplicate_writer_a_pass;
