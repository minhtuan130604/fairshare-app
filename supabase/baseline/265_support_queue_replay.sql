-- Run only against the clean isolated replay database. All fixtures roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_database()<>'fairshare_baseline_replay' OR current_user<>'postgres' OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.support_messages) OR EXISTS(SELECT 1 FROM fairshare_private.admin_audit_events) THEN RAISE EXCEPTION 'Clean replay required'; END IF;
 IF has_function_privilege('anon','public.fairshare_admin_support_queue(text,text,text,integer,integer)','EXECUTE') OR has_function_privilege('anon','public.fairshare_admin_triage_support(uuid,text,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.fairshare_admin_reply_support(uuid,text,text)','EXECUTE') OR has_column_privilege('authenticated','public.support_messages','admin_reply','INSERT') OR has_column_privilege('authenticated','public.support_messages','priority','UPDATE') THEN RAISE EXCEPTION 'FAIL privileges'; END IF;
END $guard$;
INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES
 ('26500000-0000-4000-8000-000000000001','authenticated','authenticated','265-admin@example.invalid',now(),now(),now()),
 ('26500000-0000-4000-8000-000000000002','authenticated','authenticated','265-user@example.invalid',now(),now(),now()),
 ('26500000-0000-4000-8000-000000000003','authenticated','authenticated','265-other@example.invalid',now(),now(),now());
INSERT INTO public.app_admins(user_id,role) VALUES('26500000-0000-4000-8000-000000000001','super_admin');
SET LOCAL ROLE anon;
DO $guest$
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 INSERT INTO public.support_messages(user_id,user_email,user_name,type,message,rating,status) VALUES(NULL,'forged@example.invalid','Guest User','support','Guest fixture',NULL,'pending');
 BEGIN INSERT INTO public.support_messages(user_id,type,message) VALUES('26500000-0000-4000-8000-000000000002','support','Spoof'); RAISE EXCEPTION 'FAIL guest spoof'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  IF EXISTS(SELECT 1 FROM public.support_messages) THEN RAISE EXCEPTION 'FAIL guest read'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $guest$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $user$
DECLARE u uuid:='26500000-0000-4000-8000-000000000002'; other uuid:='26500000-0000-4000-8000-000000000003'; a uuid:='26500000-0000-4000-8000-000000000001'; b uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 INSERT INTO public.support_messages(user_id,user_email,user_name,type,message,rating,status) VALUES(u,'forged@example.invalid','Fixture','bug','Bug fixture',NULL,'pending'),(u,'forged@example.invalid','Fixture','feedback','Review fixture',5,'pending'),(u,'forged@example.invalid','Fixture','support','Legacy fixture',NULL,'pending');
 SELECT id INTO STRICT b FROM public.support_messages WHERE type='bug';
 IF (SELECT count(*) FROM public.support_messages)<>3 OR EXISTS(SELECT 1 FROM public.support_messages WHERE user_email IS DISTINCT FROM '265-user@example.invalid') THEN RAISE EXCEPTION 'FAIL identity or own read'; END IF;
 BEGIN INSERT INTO public.support_messages(user_id,type,message) VALUES(other,'support','Spoof'); RAISE EXCEPTION 'FAIL spoof'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.support_messages(user_id,type,message,status) VALUES(u,'support','Fake resolved','resolved'); RAISE EXCEPTION 'FAIL status spoof'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.support_messages(user_id,type,message,rating) VALUES(u,'feedback','Invalid review',6); RAISE EXCEPTION 'FAIL rating'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN INSERT INTO public.support_messages(user_id,type,message,rating) VALUES(u,'bug','Invalid bug',4); RAISE EXCEPTION 'FAIL bug rating'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN INSERT INTO public.support_messages(user_id,type,message) VALUES(u,'unknown','Invalid category'); RAISE EXCEPTION 'FAIL type'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN INSERT INTO public.support_messages(user_id,type,message) VALUES(u,'support','   '); RAISE EXCEPTION 'FAIL blank message'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.support_messages SET status='resolved' WHERE id=b;
 IF FOUND THEN RAISE EXCEPTION 'FAIL user update'; END IF;
 BEGIN PERFORM public.fairshare_admin_support_queue('bug'); RAISE EXCEPTION 'FAIL user queue'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fairshare_admin_triage_support(b,'pending','normal','in_progress','high'); RAISE EXCEPTION 'FAIL user triage'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.fairshare_admin_reply_support(b,'pending','No'); RAISE EXCEPTION 'FAIL user reply'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',other::text,true);
 IF EXISTS(SELECT 1 FROM public.support_messages) THEN RAISE EXCEPTION 'FAIL cross-user read'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF (public.fairshare_admin_support_queue('support',NULL,NULL,1,0)->>'total')::integer<>2 OR jsonb_array_length(public.fairshare_admin_support_queue('support',NULL,NULL,1,1)->'items')<>1 OR (public.fairshare_admin_support_queue('feedback')->>'total')::integer<>1 THEN RAISE EXCEPTION 'FAIL queues/pagination'; END IF;
 BEGIN PERFORM public.fairshare_admin_support_queue('bug',NULL,NULL,101,0); RAISE EXCEPTION 'FAIL limit'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.fairshare_admin_triage_support(b,'pending','normal','in_progress','high')->>'status'<>'in_progress' THEN RAISE EXCEPTION 'FAIL triage'; END IF;
 PERFORM public.fairshare_admin_triage_support(b,'in_progress','high','in_progress','high');
 BEGIN PERFORM public.fairshare_admin_triage_support(b,'pending','normal','closed','low'); RAISE EXCEPTION 'FAIL stale triage'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF (public.fairshare_admin_support_queue('bug','in_progress','high')->>'total')::integer<>1 THEN RAISE EXCEPTION 'FAIL filtered queue'; END IF;
 IF public.fairshare_admin_reply_support(b,'in_progress','Resolved fixture')->>'status'<>'resolved' THEN RAISE EXCEPTION 'FAIL reply'; END IF;
 BEGIN PERFORM public.fairshare_admin_reply_support(b,'in_progress','Duplicate'); RAISE EXCEPTION 'FAIL duplicate reply'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 UPDATE public.support_messages SET admin_reply='Legacy reply',status='resolved',replied_at=now() WHERE user_id=u AND type='support' AND status='pending' AND admin_reply IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'FAIL legacy reply'; END IF;
 RAISE NOTICE 'SQL265 identity, queues, triage, reply and legacy compatibility PASS';
END $user$;
RESET ROLE;
DO $audit$
BEGIN
 IF (SELECT count(*) FROM fairshare_private.admin_audit_events WHERE action='support_triaged')<>1 OR (SELECT count(*) FROM fairshare_private.admin_audit_events WHERE action='support_replied')<>2 OR (SELECT count(*) FROM public.support_messages)<>4 OR NOT EXISTS(SELECT 1 FROM public.support_messages WHERE user_id IS NULL AND user_email='guest') THEN RAISE EXCEPTION 'FAIL audit or fixture counts'; END IF;
 RAISE NOTICE 'SQL265 audit and counts PASS';
END $audit$;
ROLLBACK;
DO $cleanup$
BEGIN
 IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.support_messages) OR EXISTS(SELECT 1 FROM fairshare_private.admin_audit_events) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF;
 RAISE NOTICE 'SQL265 FINAL PASS: rollback clean';
END $cleanup$;
