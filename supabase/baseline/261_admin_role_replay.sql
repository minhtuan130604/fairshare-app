-- Run only against the clean isolated replay; no fixture survives.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_database()<>'fairshare_baseline_replay' OR current_user<>'postgres' OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.app_admins) OR EXISTS(SELECT 1 FROM fairshare_private.admin_audit_events) THEN RAISE EXCEPTION 'Clean replay required'; END IF;
 IF NOT has_function_privilege('authenticated','public.fairshare_admin_set_role(uuid,text,text)','EXECUTE') OR has_function_privilege('anon','public.fairshare_admin_set_role(uuid,text,text)','EXECUTE') OR has_function_privilege('service_role','public.fairshare_admin_set_role(uuid,text,text)','EXECUTE') THEN RAISE EXCEPTION 'FAIL RPC grants'; END IF;
END $guard$;
INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES
 ('26100000-0000-4000-8000-000000000001','authenticated','authenticated','261-super@example.invalid',now(),now(),now()),
 ('26100000-0000-4000-8000-000000000002','authenticated','authenticated','261-admin@example.invalid',now(),now(),now()),
 ('26100000-0000-4000-8000-000000000003','authenticated','authenticated','261-user@example.invalid',now(),now(),now()),
 ('26100000-0000-4000-8000-000000000004','authenticated','authenticated','261-unverified@example.invalid',NULL,now(),now()),
 ('26100000-0000-4000-8000-000000000005','authenticated','authenticated','261-super2@example.invalid',now(),now(),now());
INSERT INTO public.app_admins(user_id,role) VALUES
 ('26100000-0000-4000-8000-000000000001','super_admin'),
 ('26100000-0000-4000-8000-000000000002','admin'),
 ('26100000-0000-4000-8000-000000000005','super_admin');
SET LOCAL ROLE authenticated;
DO $test$
DECLARE s uuid:='26100000-0000-4000-8000-000000000001'; a uuid:='26100000-0000-4000-8000-000000000002'; u uuid:='26100000-0000-4000-8000-000000000003'; v uuid:='26100000-0000-4000-8000-000000000004'; s2 uuid:='26100000-0000-4000-8000-000000000005'; n int:=0;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 BEGIN PERFORM public.fairshare_admin_set_role(u,'user','admin'); RAISE EXCEPTION 'FAIL self escalation'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 BEGIN PERFORM public.fairshare_admin_set_role(u,'user','admin'); RAISE EXCEPTION 'FAIL ordinary admin grant'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 BEGIN PERFORM public.fairshare_admin_set_role(s,'admin','user'); RAISE EXCEPTION 'FAIL self demote'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_admin_set_role(s2,'admin','user'); RAISE EXCEPTION 'FAIL protected super'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_admin_set_role(u,'user','super_admin'); RAISE EXCEPTION 'FAIL super grant'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_admin_set_role(v,'user','admin'); RAISE EXCEPTION 'FAIL unverified'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_admin_set_role(gen_random_uuid(),'user','admin'); RAISE EXCEPTION 'FAIL missing'; EXCEPTION WHEN no_data_found THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_admin_set_role(u,NULL,'admin'); RAISE EXCEPTION 'FAIL null expected'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 BEGIN INSERT INTO public.app_admins(user_id,role) VALUES(u,'admin'); RAISE EXCEPTION 'FAIL direct write'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 IF public.fairshare_admin_set_role(u,'user','admin') IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'FAIL grant'; END IF; n:=n+1;
 IF public.fairshare_admin_set_role(u,'admin','admin') IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'FAIL noop'; END IF; n:=n+1;
 BEGIN PERFORM public.fairshare_admin_set_role(u,'user','admin'); RAISE EXCEPTION 'FAIL stale expected'; EXCEPTION WHEN serialization_failure THEN n:=n+1; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'FAIL promoted'; END IF; n:=n+1;
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 IF public.fairshare_admin_set_role(u,'admin','user') IS DISTINCT FROM 'user' THEN RAISE EXCEPTION 'FAIL revoke'; END IF; n:=n+1;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.is_app_admin() THEN RAISE EXCEPTION 'FAIL revoked'; END IF; n:=n+1;
 BEGIN PERFORM public.fairshare_admin_audit_recent(1); RAISE EXCEPTION 'FAIL revoked audit'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 IF public.fairshare_admin_set_role(u,'user','user') IS DISTINCT FROM 'user' THEN RAISE EXCEPTION 'FAIL noop revoke'; END IF; n:=n+1;
 BEGIN PERFORM public.admin_delete_user(s2); RAISE EXCEPTION 'FAIL protected delete'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 RAISE NOTICE 'SQL261 authenticated scenarios PASS: %/18',n;
END $test$;
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT count(*) FROM public.app_admins)<>3 OR (SELECT count(*) FROM public.app_admins WHERE role='super_admin')<>2 OR (SELECT count(*) FROM fairshare_private.admin_audit_events)<>2 OR (SELECT count(*) FROM fairshare_private.admin_audit_events WHERE action IN ('admin_granted','admin_revoked') AND actor_id='26100000-0000-4000-8000-000000000001' AND target_id='26100000-0000-4000-8000-000000000003')<>2 THEN RAISE EXCEPTION 'FAIL membership or audit counts'; END IF;
 RAISE NOTICE 'SQL261 membership and audit PASS';
END $verify$;
ROLLBACK;
DO $cleanup$
BEGIN
 IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.app_admins) OR EXISTS(SELECT 1 FROM fairshare_private.admin_audit_events) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF;
 RAISE NOTICE 'SQL261 FINAL PASS: rollback clean';
END $cleanup$;
