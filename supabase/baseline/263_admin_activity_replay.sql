BEGIN;
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_database()<>'fairshare_baseline_replay' OR current_user<>'postgres' OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.user_activity_days) THEN RAISE EXCEPTION 'Clean replay required'; END IF;
 IF has_function_privilege('anon','public.fairshare_record_activity_day()','EXECUTE') OR has_function_privilege('anon','public.fairshare_admin_activity_metrics(integer)','EXECUTE') OR has_function_privilege('service_role','public.fairshare_record_activity_day()','EXECUTE') OR has_function_privilege('service_role','public.fairshare_admin_activity_metrics(integer)','EXECUTE') OR has_table_privilege('authenticated','fairshare_private.user_activity_days','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','fairshare_private.activity_collection_state','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'FAIL privileges'; END IF;
END $guard$;
INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES
 ('26300000-0000-4000-8000-000000000001','authenticated','authenticated','263-admin@example.invalid',now(),now(),now()),
 ('26300000-0000-4000-8000-000000000002','authenticated','authenticated','263-user@example.invalid',now(),now()-interval '10 days',now()),
 ('26300000-0000-4000-8000-000000000003','authenticated','authenticated','263-unverified@example.invalid',NULL,now(),now());
INSERT INTO public.app_admins(user_id,role) VALUES('26300000-0000-4000-8000-000000000001','super_admin');
SET LOCAL ROLE authenticated;
DO $test$
DECLARE a uuid:='26300000-0000-4000-8000-000000000001'; u uuid:='26300000-0000-4000-8000-000000000002'; v uuid:='26300000-0000-4000-8000-000000000003'; m jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.fairshare_record_activity_day() IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL first activity'; END IF;
 IF public.fairshare_record_activity_day() IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL duplicate activity'; END IF;
 BEGIN PERFORM public.fairshare_admin_activity_metrics(7); RAISE EXCEPTION 'FAIL ordinary metrics'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 BEGIN PERFORM public.fairshare_record_activity_day(); RAISE EXCEPTION 'FAIL unverified'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 m:=public.fairshare_admin_activity_metrics(7);
 IF m->'active_windows'->'1_current' IS DISTINCT FROM 'null'::jsonb OR jsonb_array_length(m->'daily')<>7 THEN RAISE EXCEPTION 'FAIL initial coverage'; END IF;
 BEGIN PERFORM public.fairshare_admin_activity_metrics(1000); RAISE EXCEPTION 'FAIL invalid range'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
RESET ROLE;
UPDATE fairshare_private.activity_collection_state SET started_at=now()-interval '100 days';
INSERT INTO fairshare_private.user_activity_days(user_id,activity_day) VALUES
 ('26300000-0000-4000-8000-000000000002',(now() AT TIME ZONE 'UTC')::date-1),
 ('26300000-0000-4000-8000-000000000001',(now() AT TIME ZONE 'UTC')::date-8),
 ('26300000-0000-4000-8000-000000000001',(now() AT TIME ZONE 'UTC')::date-31);
SET LOCAL ROLE authenticated;
DO $metrics$
DECLARE m jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','26300000-0000-4000-8000-000000000001',true);
 m:=public.fairshare_admin_activity_metrics(30);
 IF m->'active_windows' IS DISTINCT FROM '{"1_current":1,"1_previous":1,"7_current":1,"7_previous":1,"30_current":2,"30_previous":1}'::jsonb THEN RAISE EXCEPTION 'FAIL distinct window counts: %',m->'active_windows'; END IF;
 IF m->'signup_windows' IS DISTINCT FROM '{"1_current":2,"1_previous":0,"7_current":2,"7_previous":1,"30_current":3,"30_previous":0}'::jsonb THEN RAISE EXCEPTION 'FAIL signup windows: %',m->'signup_windows'; END IF;
 IF jsonb_array_length(m->'daily')<>30 OR m->'daily'->29->'active' IS DISTINCT FROM '1'::jsonb OR m->'daily'->29->'signups' IS DISTINCT FROM '2'::jsonb THEN RAISE EXCEPTION 'FAIL daily'; END IF;
 RAISE NOTICE 'SQL263 access, deduplication, coverage and aggregates PASS';
END $metrics$;
RESET ROLE;
DELETE FROM auth.users WHERE id='26300000-0000-4000-8000-000000000002';
DO $cascade$
BEGIN
 IF EXISTS(SELECT 1 FROM fairshare_private.user_activity_days WHERE user_id='26300000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'FAIL deletion cascade'; END IF;
END $cascade$;
ROLLBACK;
DO $cleanup$
BEGIN
 IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.user_activity_days) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF;
 RAISE NOTICE 'SQL263 FINAL PASS: rollback clean';
END $cleanup$;
