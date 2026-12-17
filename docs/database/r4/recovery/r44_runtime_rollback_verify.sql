\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database()<>'fairshare_r42_replay' OR current_user<>'supabase_admin' THEN RAISE EXCEPTION 'Wrong rollback verification target'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000001','a4400000-0000-0000-0000-000000000002')) OR EXISTS (SELECT 1 FROM public.bills WHERE id IN ('r44-runtime-bill','r44-other-owner-bill','r44-rollback-bill')) OR EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE request_id::text LIKE 'a4400000-0000-0000-0000-0000000001%') OR EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_tombstones WHERE bill_id='r44-runtime-bill') THEN RAISE EXCEPTION 'Sequential test rollback left fixture state'; END IF;
END $$;
SELECT 'r44_sequential_rollback_pass' AS result;
