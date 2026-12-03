-- Read-only verification; run after baseline on isolated database.
SELECT
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') = 10 AS tables_pass,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema='public') = 75 AS columns_pass,
  (SELECT count(*) FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid JOIN pg_namespace n ON n.oid=r.relnamespace WHERE n.nspname='public') = 32 AS constraints_pass,
  (SELECT count(*) FROM pg_indexes WHERE schemaname='public') = 17 AS indexes_pass,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','fairshare_private') AND p.prokind IN ('f','p')) = 23 AS functions_pass,
  (SELECT count(*) FROM pg_policies WHERE schemaname='public') = 27 AS public_policies_pass,
  (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects') = 7 AS storage_policies_pass,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) = 10 AS rls_tables_pass,
  NOT has_any_column_privilege('authenticated','public.bills','UPDATE') AS bill_update_denied,
  NOT has_any_column_privilege('authenticated','public.bills','INSERT') AS bill_insert_denied,
  NOT has_any_column_privilege('authenticated','public.bill_shares','UPDATE') AS share_update_denied,
  NOT has_function_privilege('anon','public.fairshare_is_bill_owner(text)','EXECUTE') AS anonymous_helper_denied;
