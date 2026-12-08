-- P11B.1: additive notification delivery contract. Apply to isolated replay AFTER 252.
-- No changes to legacy fairshare_admin_broadcast(jsonb), existing notification types or policies.
BEGIN;
DO $preflight$
BEGIN
    IF to_regclass('fairshare_private.admin_audit_events') IS NULL OR
       NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid = to_regprocedure('public.fairshare_admin_broadcast(jsonb)')
          AND prosecdef AND md5(regexp_replace(prosrc, '[[:space:]]+', '', 'g')) = 'aa6f4d4398afb15e88e15e22a756de7b') THEN
        RAISE EXCEPTION 'Apply and verify 252 on isolated replay first; unexpected legacy broadcast definition';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid = 'public.notifications'::regclass AND relrowsecurity)
       OR has_table_privilege('authenticated', 'public.notifications', 'INSERT,UPDATE,DELETE')
       OR has_table_privilege('anon', 'public.notifications', 'SELECT,INSERT,UPDATE,DELETE')
       OR NOT has_column_privilege('authenticated', 'public.notifications', 'is_read', 'UPDATE')
       OR has_column_privilege('authenticated', 'public.notifications', 'data', 'UPDATE')
       OR has_column_privilege('authenticated', 'public.notifications', 'user_id', 'UPDATE') THEN
        RAISE EXCEPTION 'Unexpected notification ACL/RLS baseline';
    END IF;
END;
$preflight$;

ALTER TABLE public.notifications ADD COLUMN acknowledged_at timestamptz;
-- Separate, server-owned acknowledgment; legacy clients retain is_read-only write access.
REVOKE UPDATE (acknowledged_at) ON public.notifications FROM PUBLIC, anon, authenticated;

CREATE TABLE fairshare_private.admin_notification_requests (
    actor_id uuid NOT NULL,
    request_id uuid NOT NULL,
    payload_hash bytea NOT NULL CHECK (octet_length(payload_hash) = 32),
    recipient_scope text NOT NULL CHECK (recipient_scope IN ('all', 'selected')),
    target_ids uuid[],
    recipient_count integer NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (actor_id, request_id),
    CHECK ((recipient_scope = 'all' AND target_ids IS NULL) OR
           (recipient_scope = 'selected' AND target_ids IS NOT NULL AND cardinality(target_ids) BETWEEN 1 AND 1000))
);
ALTER TABLE fairshare_private.admin_notification_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fairshare_private.admin_notification_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fairshare_admin_broadcast_v2(
    p_request_id uuid, p_i18n jsonb, p_source_locale text, p_fallback_locale text,
    p_scope text, p_recipient_ids uuid[], p_display_type text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $send$
DECLARE
    v_actor uuid := auth.uid();
    v_locale text;
    v_translation jsonb;
    v_clean jsonb := '{}'::jsonb;
    v_normalized jsonb := '{}'::jsonb;
    v_title text;
    v_description text;
    v_fallback jsonb;
    v_targets uuid[];
    v_hash bytea;
    v_existing_hash bytea;
    v_count integer;
BEGIN
    IF v_actor IS NULL OR NOT COALESCE(public.is_app_admin(), false) THEN
        RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
    END IF;
    IF p_request_id IS NULL OR p_source_locale IS NULL OR p_source_locale NOT IN ('vi','en','ru','zh')
       OR p_fallback_locale IS NULL OR p_fallback_locale NOT IN ('vi','en','ru','zh')
       OR p_scope IS NULL OR p_scope NOT IN ('all','selected')
       OR p_display_type IS NULL OR p_display_type NOT IN ('standard','announcement','important','critical')
       OR p_i18n IS NULL OR jsonb_typeof(p_i18n) <> 'object' OR octet_length(p_i18n::text) > 80000 THEN
        RAISE EXCEPTION 'Invalid announcement payload' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_i18n) AS k(key) WHERE key NOT IN ('vi','en','ru','zh')) THEN
        RAISE EXCEPTION 'Unsupported announcement locale' USING ERRCODE = '22023';
    END IF;
    FOR v_locale, v_translation IN SELECT key, value FROM jsonb_each(p_i18n) LOOP
        IF jsonb_typeof(v_translation) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid translation object' USING ERRCODE = '22023';
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_translation) AS k(key) WHERE key NOT IN ('title','description'))
           OR jsonb_typeof(v_translation->'title') IS DISTINCT FROM 'string'
           OR jsonb_typeof(v_translation->'description') IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'Translation must contain title and description' USING ERRCODE = '22023';
        END IF;
        v_title := btrim(v_translation->>'title');
        v_description := btrim(v_translation->>'description');
        IF v_title !~ '[^[:space:]]' OR v_description !~ '[^[:space:]]'
           OR length(v_title) NOT BETWEEN 1 AND 200 OR length(v_description) NOT BETWEEN 1 AND 4000 THEN
            RAISE EXCEPTION 'Invalid announcement length' USING ERRCODE = '22023';
        END IF;
        v_clean := v_clean || jsonb_build_object(v_locale, jsonb_build_object('title',v_title,'description',v_description));
    END LOOP;
    IF NOT (v_clean ? p_source_locale) OR NOT (v_clean ? p_fallback_locale) THEN
        RAISE EXCEPTION 'Source and fallback translations required' USING ERRCODE = '22023';
    END IF;
    v_fallback := v_clean->p_fallback_locale;
    FOREACH v_locale IN ARRAY ARRAY['vi','en','ru','zh'] LOOP
        v_normalized := v_normalized || jsonb_build_object(v_locale, COALESCE(v_clean->v_locale, v_fallback));
    END LOOP;
    IF p_scope = 'all' THEN
        -- Do not silently interpret an empty recipient selection as all users.
        IF p_recipient_ids IS NOT NULL THEN
            RAISE EXCEPTION 'All users requires null recipient list' USING ERRCODE = '22023';
        END IF;
    ELSE
        IF p_recipient_ids IS NULL OR array_ndims(p_recipient_ids) IS DISTINCT FROM 1
           OR cardinality(p_recipient_ids) NOT BETWEEN 1 AND 1000
           OR EXISTS (SELECT 1 FROM unnest(p_recipient_ids) AS x(id) WHERE id IS NULL) THEN
            RAISE EXCEPTION 'Selected recipients must contain 1–1000 account IDs' USING ERRCODE = '22023';
        END IF;
        SELECT array_agg(DISTINCT id ORDER BY id) INTO v_targets FROM unnest(p_recipient_ids) AS x(id);
    END IF;
    -- Canonical payload; retry same actor/request returns original count, not a second broadcast.
    v_hash := sha256(convert_to(jsonb_build_object('i18n',v_clean,'source',p_source_locale,
        'fallback',p_fallback_locale,'scope',p_scope,'targets',v_targets,'display',p_display_type)::text,'UTF8'));
    LOCK TABLE public.app_admins IN SHARE MODE;
    IF NOT COALESCE(public.is_app_admin(), false) THEN
        RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
    END IF;
    INSERT INTO fairshare_private.admin_notification_requests(actor_id,request_id,payload_hash,recipient_scope,target_ids)
    VALUES(v_actor,p_request_id,v_hash,p_scope,v_targets) ON CONFLICT (actor_id,request_id) DO NOTHING;
    IF NOT FOUND THEN
        SELECT payload_hash, recipient_count INTO STRICT v_existing_hash,v_count
        FROM fairshare_private.admin_notification_requests WHERE actor_id=v_actor AND request_id=p_request_id;
        IF v_existing_hash IS DISTINCT FROM v_hash THEN
            RAISE EXCEPTION 'Request ID already used for a different announcement' USING ERRCODE = '22023';
        END IF;
        RETURN v_count;
    END IF;
    -- Keep selected accounts alive through insert; reject the whole send if any account is missing.
    IF p_scope = 'selected' THEN
        PERFORM u.id FROM auth.users u WHERE u.id = ANY(v_targets) ORDER BY u.id FOR KEY SHARE;
        GET DIAGNOSTICS v_count = ROW_COUNT;
        IF v_count <> cardinality(v_targets) THEN
            RAISE EXCEPTION 'One or more selected accounts are unavailable' USING ERRCODE = 'P0002';
        END IF;
    END IF;
    INSERT INTO public.notifications(user_id,type,title,description,data,is_read,created_at)
    SELECT u.id,'system_announcement',v_fallback->>'title',v_fallback->>'description',
        jsonb_build_object('i18n',v_normalized,'source','admin_broadcast_v2','source_locale',p_source_locale,
            'fallback_locale',p_fallback_locale,'display_type',p_display_type,'recipient_scope',p_scope,
            'requires_acknowledgment',p_display_type='critical'),false,now()
    FROM auth.users u WHERE p_scope='all' OR u.id=ANY(v_targets);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    UPDATE fairshare_private.admin_notification_requests SET recipient_count=v_count
        WHERE actor_id=v_actor AND request_id=p_request_id;
    IF v_count > 0 THEN
        INSERT INTO fairshare_private.admin_audit_events(actor_id,action,recipient_count)
        VALUES(v_actor,'broadcast_sent',v_count);
    END IF;
    RETURN v_count;
END;
$send$;
REVOKE ALL ON FUNCTION public.fairshare_admin_broadcast_v2(uuid,jsonb,text,text,text,uuid[],text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_broadcast_v2(uuid,jsonb,text,text,text,uuid[],text) TO authenticated;

CREATE FUNCTION public.fairshare_acknowledge_notification(p_notification_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $ack$
DECLARE v_ack timestamptz;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;
    UPDATE public.notifications n SET acknowledged_at = COALESCE(n.acknowledged_at,clock_timestamp())
    WHERE n.id=p_notification_id AND n.user_id=auth.uid() AND n.type='system_announcement'
        AND n.data->>'source'='admin_broadcast_v2' AND n.data->>'display_type'='critical'
        AND n.data->'requires_acknowledgment'='true'::jsonb
    RETURNING n.acknowledged_at INTO v_ack;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Notification unavailable for acknowledgment' USING ERRCODE = 'P0002';
    END IF;
    RETURN v_ack;
END;
$ack$;
REVOKE ALL ON FUNCTION public.fairshare_acknowledge_notification(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_acknowledge_notification(uuid) TO authenticated;
COMMIT;
