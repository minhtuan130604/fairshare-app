\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'fairshare_r42_replay' OR current_user <> 'supabase_admin' THEN RAISE EXCEPTION 'R4.4 runtime target mismatch'; END IF;
  IF to_regclass('public.bills') IS NULL OR to_regnamespace('fairshare_private') IS NULL OR to_regprocedure('public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)') IS NULL THEN RAISE EXCEPTION 'R4.4 baseline/CAS prerequisite missing'; END IF;
END $$;
SELECT current_database() AS target_database, current_user AS target_role;
SELECT 'r44_target_guard_pass' AS result;
