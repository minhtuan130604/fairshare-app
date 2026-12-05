-- P6.8: read-only local replay release gate. No grants, no fixtures, no migration.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
DO $gate$
DECLARE
  signature text;
  role_name text;
  n integer := 0;
BEGIN
  IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'SQL251: isolated replay postgres required';
  END IF;
  n := n + 1;
  IF EXISTS (SELECT 1 FROM public.bills) OR EXISTS (SELECT 1 FROM auth.users)
     OR EXISTS (SELECT 1 FROM fairshare_private.bill_financial_revisions)
     OR EXISTS (SELECT 1 FROM fairshare_private.bill_save_requests) THEN
    RAISE EXCEPTION 'SQL251: clean replay required';
  END IF;
  n := n + 1;
  FOREACH signature IN ARRAY ARRAY[
    'public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)',
    'public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)',
    'public.fairshare_get_financial_payment_ledger_v2(text)',
    'public.fairshare_set_financial_payment_status_v2(text,text,text,uuid)'
  ] LOOP
    IF to_regprocedure(signature) IS NULL THEN RAISE EXCEPTION 'SQL251: missing financial RPC %', signature; END IF;
    n := n + 1;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF has_function_privilege(role_name,signature,'EXECUTE') THEN
        RAISE EXCEPTION 'SQL251: unexpected financial RPC privilege % %',role_name,signature;
      END IF;
      n := n + 1;
    END LOOP;
  END LOOP;
  FOREACH signature IN ARRAY ARRAY[
    'public.fairshare_save_bill(text,text,jsonb,jsonb)',
    'public.fairshare_get_payment_ledger(text)',
    'public.fairshare_set_payment_status(text,text,text)'
  ] LOOP
    IF to_regprocedure(signature) IS NULL THEN RAISE EXCEPTION 'SQL251: missing legacy RPC %',signature; END IF;
    IF NOT has_function_privilege('authenticated',signature,'EXECUTE')
       OR has_function_privilege('anon',signature,'EXECUTE') THEN
      RAISE EXCEPTION 'SQL251: legacy privilege mismatch %',signature;
    END IF;
    n := n + 1;
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_table_privilege(role_name,'fairshare_private.bill_save_requests','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      RAISE EXCEPTION 'SQL251: unexpected save request table privilege %',role_name;
    END IF;
    n := n + 1;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
                 WHERE s.nspname='fairshare_private' AND c.relname='bill_save_requests' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'SQL251: save request RLS missing';
  END IF;
  n := n + 1;
  IF n <> 25 THEN RAISE EXCEPTION 'SQL251: assertion count mismatch %', n; END IF;
  RAISE NOTICE 'SQL251 PASS: %/25 assertions; financial RPCs closed, legacy grants preserved, replay clean', n;
END $gate$;
ROLLBACK;
