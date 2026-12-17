DO $guard$
DECLARE publication_tables text[];
BEGIN
 IF current_database() <> 'fairshare_r42_replay' THEN RAISE EXCEPTION 'Unexpected R4.4 target database'; END IF;
 IF to_regclass('public.bills') IS NULL OR to_regnamespace('fairshare_private') IS NULL THEN RAISE EXCEPTION 'Baseline application objects were not restored'; END IF;
 IF to_regclass('fairshare_private.bill_financial_revisions') IS NULL OR to_regclass('fairshare_private.payment_reports_v2') IS NULL OR to_regclass('fairshare_private.payment_permissions_v2') IS NULL THEN RAISE EXCEPTION 'Baseline financial objects are incomplete'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pgcrypto' AND extnamespace='extensions'::regnamespace) OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='uuid-ossp' AND extnamespace='extensions'::regnamespace) THEN RAISE EXCEPTION 'Baseline extension prerequisites are incomplete'; END IF;
 SELECT array_agg(n.nspname || '.' || c.relname ORDER BY n.nspname, c.relname) INTO publication_tables FROM pg_publication p JOIN pg_publication_rel pr ON pr.prpubid=p.oid JOIN pg_class c ON c.oid=pr.prrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE p.pubname='supabase_realtime';
 IF publication_tables IS DISTINCT FROM ARRAY['public.bill_shares','public.bills','public.notifications']::text[] THEN RAISE EXCEPTION 'supabase_realtime publication mismatch: %',publication_tables; END IF;
END
$guard$;
SELECT 'baseline_postcondition_pass' AS result;
