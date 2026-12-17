DO $guard$
BEGIN
 IF current_database() <> 'fairshare_r42_replay' THEN RAISE EXCEPTION 'Unexpected R4.4 target database'; END IF;
 IF to_regnamespace('auth') IS NULL OR to_regnamespace('storage') IS NULL OR to_regnamespace('realtime') IS NULL THEN RAISE EXCEPTION 'Restored Supabase platform schemas are required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN RAISE EXCEPTION 'Supabase API roles are required'; END IF;
 IF to_regclass('public.bills') IS NULL OR to_regnamespace('fairshare_private') IS NULL THEN RAISE EXCEPTION 'Baseline is not present'; END IF;
 IF EXISTS (SELECT 1 FROM public.bills) THEN RAISE EXCEPTION 'Resume requires an empty bills table'; END IF;
 IF to_regclass('fairshare_private.r22_legacy_receipts') IS NOT NULL OR to_regclass('fairshare_private.r22_legacy_tombstones') IS NOT NULL OR to_regprocedure('public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)') IS NOT NULL OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.bills'::regclass AND attname='legacy_save_revision_token' AND NOT attisdropped) THEN RAISE EXCEPTION 'CAS objects already exist'; END IF;
END
$guard$;
SELECT 'resume_guard_pass' AS result;
