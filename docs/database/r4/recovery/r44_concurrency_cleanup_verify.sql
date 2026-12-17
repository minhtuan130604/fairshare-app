\set ON_ERROR_STOP on
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000021','a4400000-0000-0000-0000-000000000022')) OR EXISTS (SELECT 1 FROM public.bills WHERE id IN ('r44-concurrent-bill','r44-concurrent-replay-bill')) OR EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE request_id IN ('a4400000-0000-0000-0000-000000000201','a4400000-0000-0000-0000-000000000210','a4400000-0000-0000-0000-000000000211')) THEN RAISE EXCEPTION 'Concurrency cleanup left fixture state'; END IF;
END $$;
SELECT 'r44_concurrency_cleanup_verify_pass' AS result;
