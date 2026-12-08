-- P11B.6: cross-module authorization regression. Isolated replay only.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='5s';
DO $guard$
DECLARE r text; f text; t text;
BEGIN
 IF current_database()<>'fairshare_baseline_replay' OR current_user<>'postgres' OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.app_admins) OR EXISTS(SELECT 1 FROM public.notifications) OR EXISTS(SELECT 1 FROM public.support_messages) OR EXISTS(SELECT 1 FROM fairshare_private.admin_audit_events) OR EXISTS(SELECT 1 FROM fairshare_private.admin_notification_requests) OR EXISTS(SELECT 1 FROM fairshare_private.admin_translation_usage) OR EXISTS(SELECT 1 FROM fairshare_private.user_activity_days) THEN RAISE EXCEPTION 'Clean isolated replay required'; END IF;
 FOREACH f IN ARRAY ARRAY['fairshare_admin_broadcast_v2(uuid,jsonb,text,text,text,uuid[],text)','fairshare_admin_set_role(uuid,text,text)','fairshare_admin_activity_metrics(integer)','fairshare_admin_support_queue(text,text,text,integer,integer)','fairshare_admin_triage_support(uuid,text,text,text,text)','fairshare_admin_reply_support(uuid,text,text)','fairshare_record_activity_day()','fairshare_acknowledge_notification(uuid)','fairshare_admin_audit_recent(integer)'] LOOP
  IF NOT has_function_privilege('authenticated','public.'||f,'EXECUTE') OR has_function_privilege('anon','public.'||f,'EXECUTE') OR has_function_privilege('service_role','public.'||f,'EXECUTE') THEN RAISE EXCEPTION 'FAIL grants %',f; END IF;
 END LOOP;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_function_privilege(r,'public.fairshare_reserve_admin_translation(uuid)','EXECUTE') IS DISTINCT FROM (r='service_role') THEN RAISE EXCEPTION 'FAIL translation grants %',r; END IF;
  FOREACH t IN ARRAY ARRAY['admin_notification_requests','admin_translation_usage','user_activity_days','activity_collection_state','admin_audit_events'] LOOP
   IF has_table_privilege(r,'fairshare_private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') THEN RAISE EXCEPTION 'FAIL private ACL %.%',r,t; END IF;
  END LOOP;
 END LOOP;
 RAISE NOTICE 'SQL266 cross-module grants PASS';
END $guard$;
INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES
 ('26600000-0000-4000-8000-000000000001','authenticated','authenticated','266-super@example.invalid',now(),now(),now()),
 ('26600000-0000-4000-8000-000000000002','authenticated','authenticated','266-operator@example.invalid',now(),now(),now()),
 ('26600000-0000-4000-8000-000000000003','authenticated','authenticated','266-customer@example.invalid',now(),now(),now());
INSERT INTO public.app_admins(user_id,role) VALUES('26600000-0000-4000-8000-000000000001','super_admin');
SET LOCAL ROLE authenticated;
DO $promote$
DECLARE s uuid:='26600000-0000-4000-8000-000000000001'; a uuid:='26600000-0000-4000-8000-000000000002'; c uuid:='26600000-0000-4000-8000-000000000003'; b uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 INSERT INTO public.support_messages(user_id,type,message) VALUES(c,'bug','Integration fixture');
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 IF public.fairshare_admin_set_role(a,'user','admin') IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'FAIL grant'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'FAIL membership'; END IF;
 IF public.fairshare_admin_broadcast_v2('26600000-0000-4000-8000-000000000010','{"en":{"title":"Integration","description":"Fixture"}}','en','en','selected',ARRAY[a],'critical') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'FAIL delivery'; END IF;
 IF jsonb_array_length(public.fairshare_admin_activity_metrics(7)->'daily')<>7 THEN RAISE EXCEPTION 'FAIL metrics'; END IF;
 SELECT id INTO STRICT b FROM public.support_messages WHERE user_id=c;
 IF (public.fairshare_admin_support_queue('bug')->>'total')::int<>1 THEN RAISE EXCEPTION 'FAIL queue'; END IF;
 IF public.fairshare_admin_triage_support(b,'pending','normal','in_progress','high')->>'status' IS DISTINCT FROM 'in_progress' THEN RAISE EXCEPTION 'FAIL triage'; END IF;
 PERFORM public.fairshare_admin_audit_recent(10);
END $promote$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $reserve$
BEGIN
 IF public.fairshare_reserve_admin_translation('26600000-0000-4000-8000-000000000002') IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'FAIL promoted translation'; END IF;
END $reserve$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $revoke$
DECLARE s uuid:='26600000-0000-4000-8000-000000000001'; a uuid:='26600000-0000-4000-8000-000000000002'; c uuid:='26600000-0000-4000-8000-000000000003'; b uuid; n uuid; cmd text; blocked int:=0;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',s::text,true);
 SELECT id INTO STRICT b FROM public.support_messages WHERE user_id=c;
 IF public.fairshare_admin_set_role(a,'admin','user') IS DISTINCT FROM 'user' THEN RAISE EXCEPTION 'FAIL revoke'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'FAIL revoked membership'; END IF;
 FOREACH cmd IN ARRAY ARRAY[
  format('SELECT public.fairshare_admin_broadcast_v2(%L,%L::jsonb,%L,%L,%L,ARRAY[%L::uuid],%L)','26600000-0000-4000-8000-000000000010','{"en":{"title":"Integration","description":"Fixture"}}','en','en','selected',a,'critical'),
  format('SELECT public.fairshare_admin_broadcast(%L::jsonb)','{"vi":{"title":"Legacy","description":"Fixture"}}'),
  'SELECT public.fairshare_admin_activity_metrics(7)',
  'SELECT public.fairshare_admin_support_queue(''bug'')',
  format('SELECT public.fairshare_admin_triage_support(%L,%L,%L,%L,%L)',b,'in_progress','high','closed','low'),
  format('SELECT public.fairshare_admin_reply_support(%L,%L,%L)',b,'in_progress','Unauthorized'),
  'SELECT public.fairshare_admin_audit_recent(10)',
  format('SELECT public.fairshare_admin_set_role(%L,%L,%L)',a,'user','admin'),
  format('SELECT public.admin_delete_user(%L)',c)
 ] LOOP
  BEGIN EXECUTE cmd; RAISE EXCEPTION 'FAIL revoked RPC: %',cmd; EXCEPTION WHEN insufficient_privilege THEN blocked:=blocked+1; END;
 END LOOP;
 IF blocked<>9 THEN RAISE EXCEPTION 'FAIL revoke assertion count'; END IF;
 IF EXISTS(SELECT 1 FROM public.support_messages WHERE id=b) THEN RAISE EXCEPTION 'FAIL revoked ticket visibility'; END IF;
 UPDATE public.support_messages SET status='resolved',admin_reply='Unauthorized' WHERE id=b;
 IF FOUND THEN RAISE EXCEPTION 'FAIL revoked legacy update'; END IF;
 IF public.fairshare_record_activity_day() IS DISTINCT FROM true OR public.fairshare_record_activity_day() IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL ordinary activity'; END IF;
 SELECT id INTO STRICT n FROM public.notifications WHERE data->>'display_type'='critical';
 UPDATE public.notifications SET is_read=true WHERE id=n;
 IF NOT FOUND OR public.fairshare_acknowledge_notification(n) IS NULL THEN RAISE EXCEPTION 'FAIL own notification'; END IF;
 INSERT INTO public.support_messages(user_id,type,message) VALUES(a,'support','Ordinary support fixture');
 IF (SELECT count(*) FROM public.support_messages)<>1 THEN RAISE EXCEPTION 'FAIL ordinary own ticket'; END IF;
 RAISE NOTICE 'SQL266 revoked admin RPCs PASS: %/9; ordinary user flows PASS',blocked;
END $revoke$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $denied$
BEGIN
 IF public.fairshare_reserve_admin_translation('26600000-0000-4000-8000-000000000002') IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'FAIL revoked translation'; END IF;
 RAISE NOTICE 'SQL266 translation revocation PASS';
END $denied$;
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM public.app_admins)<>1 OR (SELECT count(*) FROM public.notifications WHERE acknowledged_at IS NOT NULL AND is_read)<>1 OR (SELECT count(*) FROM public.notifications)<>1 OR (SELECT count(*) FROM fairshare_private.admin_notification_requests)<>1 OR (SELECT count(*) FROM fairshare_private.admin_translation_usage)<>1 OR (SELECT count(*) FROM fairshare_private.user_activity_days)<>1 OR (SELECT count(*) FROM public.support_messages)<>2 OR NOT EXISTS(SELECT 1 FROM public.support_messages WHERE type='bug' AND status='in_progress' AND priority='high' AND admin_reply IS NULL) THEN RAISE EXCEPTION 'FAIL side effects'; END IF;
 IF (SELECT count(*) FROM fairshare_private.admin_audit_events)<>4 OR (SELECT count(DISTINCT action) FROM fairshare_private.admin_audit_events WHERE action IN ('admin_granted','admin_revoked','broadcast_sent','support_triaged'))<>4 THEN RAISE EXCEPTION 'FAIL audit counts'; END IF;
 RAISE NOTICE 'SQL266 side effects and audit PASS';
END $verify$;
ROLLBACK;
DO $cleanup$
BEGIN
 IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.app_admins) OR EXISTS(SELECT 1 FROM public.notifications) OR EXISTS(SELECT 1 FROM public.support_messages) OR EXISTS(SELECT 1 FROM fairshare_private.admin_audit_events) OR EXISTS(SELECT 1 FROM fairshare_private.admin_notification_requests) OR EXISTS(SELECT 1 FROM fairshare_private.admin_translation_usage) OR EXISTS(SELECT 1 FROM fairshare_private.user_activity_days) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF;
 RAISE NOTICE 'SQL266 FINAL PASS: rollback clean';
END $cleanup$;
