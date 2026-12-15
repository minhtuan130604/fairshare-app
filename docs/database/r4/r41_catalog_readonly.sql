-- R4.1 catalog-only observation. Select the intended project explicitly.
-- No application data, function bodies, policy expressions, or credentials returned.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;

SELECT n.nspname AS schema_name, p.proname AS rpc_name,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_function_result(p.oid) AS result_type,
       p.proargnames AS argument_names, p.pronargdefaults AS default_count,
       p.prosecdef AS security_definer, p.provolatile AS volatility,
       ARRAY(SELECT x FROM unnest(p.proconfig) AS u(x) WHERE x LIKE 'search_path=%') AS search_path_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','fairshare_private') AND p.prokind='f'
ORDER BY 1,2,3;

SELECT n.nspname AS schema_name, c.relname AS relation_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_select,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS authenticated_select,
       has_table_privilege('authenticated', c.oid, 'INSERT') AS authenticated_insert,
       has_table_privilege('authenticated', c.oid, 'UPDATE') AS authenticated_update,
       has_table_privilege('authenticated', c.oid, 'DELETE') AS authenticated_delete
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','fairshare_private') AND c.relkind IN ('r','p','v','m')
ORDER BY 1,2;

SELECT schemaname, tablename, policyname, permissive, roles, cmd
FROM pg_policies WHERE schemaname IN ('public','fairshare_private','storage')
ORDER BY 1,2,3;

SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets WHERE id IN ('avatars','bill-avatar-archive','payment-qr') ORDER BY id;

SELECT pubname, schemaname, tablename FROM pg_publication_tables
WHERE pubname='supabase_realtime' ORDER BY 1,2,3;
ROLLBACK;
