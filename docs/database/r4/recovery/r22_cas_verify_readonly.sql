-- Metadata only; does not execute mutation RPC or read application rows.
BEGIN READ ONLY;
SELECT jsonb_build_object(
 'functions', (SELECT jsonb_agg(jsonb_build_object('name',p.proname,'definition',pg_get_functiondef(p.oid),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'anon',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),'service_role',has_function_privilege('service_role',p.oid,'EXECUTE')) ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='fairshare_private' AND p.proname IN ('r22_track_legacy_revision','r22_record_legacy_delete','r22_mutate_legacy_bill')) OR (n.nspname='public' AND p.proname='fairshare_mutate_legacy_bill_r22')),
 'tables', (SELECT jsonb_agg(jsonb_build_object('name',c.relname,'owner',pg_get_userbyid(c.relowner),'acl',c.relacl::text,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='fairshare_private' AND c.relname IN ('r22_legacy_receipts','r22_legacy_tombstones') AND c.relkind='r'),
 'constraints', (SELECT jsonb_agg(pg_get_constraintdef(c.oid) ORDER BY c.conname) FROM pg_constraint c WHERE c.conrelid IN (to_regclass('fairshare_private.r22_legacy_receipts'),to_regclass('fairshare_private.r22_legacy_tombstones'))),
 'policies', (SELECT count(*) FROM pg_policies WHERE schemaname='fairshare_private' AND tablename IN ('r22_legacy_receipts','r22_legacy_tombstones')),
 'triggers', (SELECT jsonb_agg(jsonb_build_object('definition',pg_get_triggerdef(t.oid),'enabled',t.tgenabled) ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid='public.bills'::regclass AND t.tgname IN ('r22_legacy_delete_marker','zzz_r22_legacy_save_revision')),
 'revision_column', (SELECT jsonb_agg(jsonb_build_object('type',data_type,'nullable',is_nullable,'default',column_default)) FROM information_schema.columns WHERE table_schema='public' AND table_name='bills' AND column_name='legacy_save_revision_token')
) AS r42_replay_metadata;
ROLLBACK;
