\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'fairshare_r42_replay' OR current_user<>'supabase_admin' THEN RAISE EXCEPTION 'Wrong concurrency target'; END IF;
 IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000021','a4400000-0000-0000-0000-000000000022')) OR EXISTS (SELECT 1 FROM public.bills WHERE id='r44-concurrent-bill') OR EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000201') THEN RAISE EXCEPTION 'Concurrency fixture collision'; END IF;
END $$;
INSERT INTO auth.users (id,aud,role,email,created_at,updated_at) VALUES ('a4400000-0000-0000-0000-000000000021','authenticated','authenticated','r44-concurrent-owner@example.invalid',now(),now()),('a4400000-0000-0000-0000-000000000022','authenticated','authenticated','r44-concurrent-other@example.invalid',now(),now());
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000021',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-concurrent-bill',NULL,'a4400000-0000-0000-0000-000000000201','Concurrent bill',jsonb_build_object('id','r44-concurrent-bill','user_id',auth.uid()),'{}');
RESET ROLE;
COMMIT;
SELECT 'r44_concurrency_setup_pass' AS result;
