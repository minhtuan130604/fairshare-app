-- Isolated replay only. Quota fixtures are rolled back.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE r text;
BEGIN
 IF current_database()<>'fairshare_baseline_replay' OR current_user<>'postgres' OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.admin_translation_usage) THEN RAISE EXCEPTION 'Clean replay required'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_table_privilege(r,'fairshare_private.admin_translation_usage','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'Private table grant'; END IF;
  IF has_function_privilege(r,'public.fairshare_reserve_admin_translation(uuid)','EXECUTE') IS DISTINCT FROM (r='service_role') THEN RAISE EXCEPTION 'RPC grant'; END IF;
 END LOOP;
END $guard$;
INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES
 ('25900000-0000-4000-8000-000000000001','authenticated','authenticated','259-admin@example.invalid',now(),now(),now()),
 ('25900000-0000-4000-8000-000000000002','authenticated','authenticated','259-user@example.invalid',now(),now(),now()),
 ('25900000-0000-4000-8000-000000000003','authenticated','authenticated','259-admin2@example.invalid',now(),now(),now());
INSERT INTO public.app_admins(user_id) VALUES ('25900000-0000-4000-8000-000000000001'),('25900000-0000-4000-8000-000000000003');
SET LOCAL ROLE service_role;
DO $test$
DECLARE a uuid:='25900000-0000-4000-8000-000000000001'; i int;
BEGIN
 IF public.fairshare_reserve_admin_translation(NULL) IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'Null actor'; END IF;
 IF public.fairshare_reserve_admin_translation('25900000-0000-4000-8000-000000000002') IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'Ordinary actor'; END IF;
 FOR i IN 1..5 LOOP
  IF public.fairshare_reserve_admin_translation(a) IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'Reservation %',i; END IF;
 END LOOP;
 IF public.fairshare_reserve_admin_translation(a) IS DISTINCT FROM 'rate_limited' THEN RAISE EXCEPTION 'Minute quota'; END IF;
END $test$;
RESET ROLE;
UPDATE fairshare_private.admin_translation_usage SET reserved_at=clock_timestamp()-interval '2 minutes';
INSERT INTO fairshare_private.admin_translation_usage(actor_id,reserved_at) SELECT '25900000-0000-4000-8000-000000000001',clock_timestamp()-interval '2 minutes' FROM generate_series(1,25);
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.fairshare_reserve_admin_translation('25900000-0000-4000-8000-000000000001') IS DISTINCT FROM 'rate_limited' THEN RAISE EXCEPTION 'Daily actor quota'; END IF;
 IF public.fairshare_reserve_admin_translation('25900000-0000-4000-8000-000000000003') IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'Independent actor'; END IF;
END $test$;
RESET ROLE;
INSERT INTO fairshare_private.admin_translation_usage(actor_id,reserved_at) SELECT '25900000-0000-4000-8000-000000000001',clock_timestamp()-interval '2 minutes' FROM generate_series(1,69);
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.fairshare_reserve_admin_translation('25900000-0000-4000-8000-000000000003') IS DISTINCT FROM 'rate_limited' THEN RAISE EXCEPTION 'Global quota'; END IF;
END $test$;
RESET ROLE;
UPDATE fairshare_private.admin_translation_usage SET reserved_at=clock_timestamp()-interval '25 hours';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.fairshare_reserve_admin_translation('25900000-0000-4000-8000-000000000003') IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'Expired quota'; END IF;
END $test$;
RESET ROLE;
DO $verify$ BEGIN
 IF (SELECT count(*) FROM fairshare_private.admin_translation_usage)<>1 THEN RAISE EXCEPTION 'Expired reservation cleanup'; END IF;
 IF EXISTS(SELECT 1 FROM public.notifications) THEN RAISE EXCEPTION 'Translation sent notification'; END IF;
 RAISE NOTICE 'SQL259 quota, privileges and no-delivery PASS';
END $verify$;
ROLLBACK;
DO $cleanup$ BEGIN
 IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.admin_translation_usage) THEN RAISE EXCEPTION 'Rollback failed'; END IF;
 RAISE NOTICE 'SQL259 FINAL PASS: rollback clean';
END $cleanup$;
