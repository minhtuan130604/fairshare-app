\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database()<>'fairshare_r42_replay' OR current_user<>'supabase_admin' THEN RAISE EXCEPTION 'Wrong concurrency state assertion target'; END IF;
  IF (SELECT title FROM public.bills WHERE id='r44-concurrent-bill') <> 'Concurrent A' THEN RAISE EXCEPTION 'lost-update winner state mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE owner_id='a4400000-0000-0000-0000-000000000021' AND request_id='a4400000-0000-0000-0000-000000000203') THEN RAISE EXCEPTION 'stale concurrent writer created a receipt'; END IF;
  IF (SELECT count(*) FROM fairshare_private.r22_legacy_receipts WHERE owner_id='a4400000-0000-0000-0000-000000000021' AND request_id='a4400000-0000-0000-0000-000000000211') <> 1 THEN RAISE EXCEPTION 'duplicate concurrent request receipt count mismatch'; END IF;
  IF (SELECT title FROM public.bills WHERE id='r44-concurrent-replay-bill') <> 'Duplicate replay winner' THEN RAISE EXCEPTION 'duplicate replay persisted state mismatch'; END IF;
END $$;
SELECT 'r44_concurrency_state_pass' AS result;
