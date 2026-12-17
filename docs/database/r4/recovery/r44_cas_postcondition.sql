DO $guard$
BEGIN
 IF current_database() <> 'fairshare_r42_replay' THEN RAISE EXCEPTION 'Unexpected R4.4 target database'; END IF;
 IF to_regclass('fairshare_private.r22_legacy_receipts') IS NULL OR to_regclass('fairshare_private.r22_legacy_tombstones') IS NULL OR to_regprocedure('public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)') IS NULL OR to_regprocedure('fairshare_private.r22_mutate_legacy_bill(text,text,uuid,uuid,text,jsonb,jsonb)') IS NULL THEN RAISE EXCEPTION 'CAS objects were not restored'; END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bills' AND column_name='legacy_save_revision_token' AND is_nullable='YES') THEN RAISE EXCEPTION 'CAS revision column is missing or not nullable'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.bills'::regclass AND tgname='r22_legacy_delete_marker' AND NOT tgisinternal) OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.bills'::regclass AND tgname='zzz_r22_legacy_save_revision' AND NOT tgisinternal) THEN RAISE EXCEPTION 'CAS triggers are incomplete'; END IF;
 IF has_function_privilege('anon','public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)','EXECUTE') OR has_function_privilege('service_role','public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)','EXECUTE') OR NOT has_function_privilege('authenticated','public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'CAS RPC privilege boundary mismatch'; END IF;
END
$guard$;
SELECT 'cas_postcondition_pass' AS result;
