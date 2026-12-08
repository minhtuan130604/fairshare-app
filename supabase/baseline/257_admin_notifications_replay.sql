-- P11B.1 regression: isolated replay only; all fixtures and sends rolled back.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';
DO $guard$
DECLARE r text; f text;
BEGIN
    IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres'
       OR EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM public.notifications)
       OR EXISTS (SELECT 1 FROM fairshare_private.admin_notification_requests)
       OR EXISTS (SELECT 1 FROM fairshare_private.admin_audit_events) THEN
        RAISE EXCEPTION 'SQL257 requires clean isolated replay as postgres';
    END IF;
    FOREACH f IN ARRAY ARRAY['public.fairshare_admin_broadcast_v2(uuid,jsonb,text,text,text,uuid[],text)',
        'public.fairshare_acknowledge_notification(uuid)'] LOOP
        IF NOT has_function_privilege('authenticated',f,'EXECUTE') OR has_function_privilege('anon',f,'EXECUTE')
            OR has_function_privilege('service_role',f,'EXECUTE') THEN RAISE EXCEPTION 'FAIL RPC grants: %',f; END IF;
    END LOOP;
    FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF has_table_privilege(r,'fairshare_private.admin_notification_requests','SELECT,INSERT,UPDATE,DELETE') THEN
            RAISE EXCEPTION 'FAIL private requests grants'; END IF;
    END LOOP;
    IF has_column_privilege('authenticated','public.notifications','acknowledged_at','UPDATE') THEN
        RAISE EXCEPTION 'FAIL direct acknowledgment grant'; END IF;
END $guard$;
INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES
 ('25700000-0000-4000-8000-000000000001','authenticated','authenticated','sql257-admin@example.invalid',now(),now()),
 ('25700000-0000-4000-8000-000000000002','authenticated','authenticated','sql257-user-a@example.invalid',now(),now()),
 ('25700000-0000-4000-8000-000000000003','authenticated','authenticated','sql257-user-b@example.invalid',now(),now());
INSERT INTO public.app_admins(user_id) VALUES ('25700000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
    a uuid := '25700000-0000-4000-8000-000000000001';
    b uuid := '25700000-0000-4000-8000-000000000002';
    c uuid := '25700000-0000-4000-8000-000000000003';
    missing uuid := '25700000-0000-4000-8000-000000000004';
    q uuid := gen_random_uuid();
    d jsonb := '{"en":{"title":"Update","description":"Review this notice"},"ru":{"title":"Обновление","description":"Прочитайте сообщение"}}';
    v_id uuid; v_standard uuid; stamp timestamptz; n int := 0;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', b::text,true);
    BEGIN PERFORM public.fairshare_admin_broadcast_v2(q,d,'en','en','selected',ARRAY[b],'critical');
        RAISE EXCEPTION 'FAIL ordinary user send'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
    PERFORM set_config('request.jwt.claim.sub', a::text,true);
    BEGIN PERFORM public.fairshare_admin_broadcast_v2(q,d,'en','en','selected',ARRAY[]::uuid[],'critical');
        RAISE EXCEPTION 'FAIL empty selection'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
    BEGIN PERFORM public.fairshare_admin_broadcast_v2(q,d,'en','en','all',ARRAY[b],'standard');
        RAISE EXCEPTION 'FAIL ambiguous audience'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
    BEGIN PERFORM public.fairshare_admin_broadcast_v2(q,d,'en','vi','selected',ARRAY[b],'critical');
        RAISE EXCEPTION 'FAIL absent fallback'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
    BEGIN PERFORM public.fairshare_admin_broadcast_v2(q,d,'en','en','selected',ARRAY[b,missing],'critical');
        RAISE EXCEPTION 'FAIL missing recipient'; EXCEPTION WHEN no_data_found THEN n:=n+1; END;
    IF public.fairshare_admin_broadcast_v2(q,d,'en','en','selected',ARRAY[b,b],'critical') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'FAIL selected send'; END IF; n:=n+1;
    IF public.fairshare_admin_broadcast_v2(q,d,'en','en','selected',ARRAY[b],'critical') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'FAIL replay'; END IF; n:=n+1;
    BEGIN PERFORM public.fairshare_admin_broadcast_v2(q,d,'en','en','selected',ARRAY[c],'critical');
        RAISE EXCEPTION 'FAIL changed retry'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
    IF public.fairshare_admin_broadcast_v2(gen_random_uuid(),d,'en','en','all',NULL,'standard') IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'FAIL all send'; END IF; n:=n+1;
    IF public.fairshare_admin_broadcast('{"vi":{"title":"Legacy","description":"Legacy notice"}}'::jsonb) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'FAIL legacy send'; END IF; n:=n+1;
    PERFORM set_config('request.jwt.claim.sub', b::text,true);
    SELECT id INTO STRICT v_id FROM public.notifications WHERE data->>'display_type'='critical';
    IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE id=v_id AND user_id=b AND is_read=false AND acknowledged_at IS NULL
        AND title='Update' AND data->'i18n'->'vi'->>'title'='Update' AND data->'i18n'->'ru'->>'title'='Обновление'
        AND data->'i18n'->'zh'->>'title'='Update') THEN RAISE EXCEPTION 'FAIL fallback or metadata'; END IF; n:=n+1;
    UPDATE public.notifications SET is_read=true WHERE id=v_id;
    IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE id=v_id AND is_read AND acknowledged_at IS NULL) THEN RAISE EXCEPTION 'FAIL read independent'; END IF; n:=n+1;
    BEGIN UPDATE public.notifications SET acknowledged_at=now() WHERE id=v_id;
        RAISE EXCEPTION 'FAIL direct ack'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
    BEGIN UPDATE public.notifications SET data='{}' WHERE id=v_id;
        RAISE EXCEPTION 'FAIL direct metadata update'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
    stamp:=public.fairshare_acknowledge_notification(v_id);
    IF stamp IS NULL OR public.fairshare_acknowledge_notification(v_id) IS DISTINCT FROM stamp
       OR NOT EXISTS (SELECT 1 FROM public.notifications WHERE id=v_id AND acknowledged_at=stamp) THEN RAISE EXCEPTION 'FAIL ack/retry'; END IF; n:=n+1;
    SELECT id INTO STRICT v_standard FROM public.notifications WHERE data->>'display_type'='standard';
    BEGIN PERFORM public.fairshare_acknowledge_notification(v_standard);
        RAISE EXCEPTION 'FAIL standard ack'; EXCEPTION WHEN no_data_found THEN n:=n+1; END;
    PERFORM set_config('request.jwt.claim.sub', c::text,true);
    IF EXISTS (SELECT 1 FROM public.notifications WHERE id=v_id) THEN RAISE EXCEPTION 'FAIL cross-user read'; END IF; n:=n+1;
    BEGIN PERFORM public.fairshare_acknowledge_notification(v_id);
        RAISE EXCEPTION 'FAIL cross-user ack'; EXCEPTION WHEN no_data_found THEN n:=n+1; END;
    IF n<>18 THEN RAISE EXCEPTION 'Unexpected assertion count: %',n; END IF;
    RAISE NOTICE 'SQL257 authenticated scenarios PASS: %/18',n;
END $test$;
RESET ROLE;
DO $verify$
BEGIN
    IF (SELECT count(*) FROM public.notifications)<>7
       OR (SELECT count(*) FROM fairshare_private.admin_notification_requests)<>2
       OR (SELECT count(*) FROM fairshare_private.admin_audit_events WHERE action='broadcast_sent')<>3
       OR (SELECT sum(recipient_count) FROM fairshare_private.admin_audit_events WHERE action='broadcast_sent')<>7
       OR (SELECT count(*) FROM public.notifications WHERE acknowledged_at IS NOT NULL)<>1 THEN
        RAISE EXCEPTION 'FAIL delivery/audit counts'; END IF;
    RAISE NOTICE 'SQL257 delivery and audit counts PASS';
END $verify$;
ROLLBACK;
DO $cleanup$
BEGIN
    IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM public.notifications)
       OR EXISTS (SELECT 1 FROM fairshare_private.admin_notification_requests)
       OR EXISTS (SELECT 1 FROM fairshare_private.admin_audit_events) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF;
    RAISE NOTICE 'SQL257 FINAL PASS: rollback clean';
END $cleanup$;
