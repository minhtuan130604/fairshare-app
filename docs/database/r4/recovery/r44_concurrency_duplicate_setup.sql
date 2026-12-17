\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'fairshare_r42_replay' OR current_user<>'supabase_admin' THEN RAISE EXCEPTION 'Wrong duplicate concurrency target'; END IF;
 IF EXISTS (SELECT 1 FROM public.bills WHERE id='r44-concurrent-replay-bill') OR EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE owner_id='a4400000-0000-0000-0000-000000000021' AND request_id='a4400000-0000-0000-0000-000000000211') THEN RAISE EXCEPTION 'Duplicate concurrency fixture collision'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000021',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-concurrent-replay-bill',NULL,'a4400000-0000-0000-0000-000000000210','Duplicate base',jsonb_build_object('id','r44-concurrent-replay-bill','user_id',auth.uid()),'{}');
RESET ROLE;
COMMIT;
SELECT 'r44_duplicate_setup_pass' AS result;
