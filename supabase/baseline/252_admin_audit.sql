-- P10B / 252: transactional admin audit, apply once after staging verification.
BEGIN;
DO $check$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid = 'public.admin_delete_user(uuid)'::regprocedure AND prosecdef AND md5(regexp_replace(prosrc, '[[:space:]]+', '', 'g')) = 'b390bc738e4d9889e2199640b7199218') THEN RAISE EXCEPTION 'Baseline drift: admin_delete_user'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid = 'public.fairshare_admin_broadcast(jsonb)'::regprocedure AND prosecdef AND md5(regexp_replace(prosrc, '[[:space:]]+', '', 'g')) = '6929ff275e33849fc645e2626be08f4a') THEN RAISE EXCEPTION 'Baseline drift: fairshare_admin_broadcast'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid = 'fairshare_private.guard_support_reply()'::regprocedure AND prosecdef AND md5(regexp_replace(prosrc, '[[:space:]]+', '', 'g')) = 'fbb34fe66f7907690f51ebaa67798c4e') THEN RAISE EXCEPTION 'Baseline drift: guard_support_reply'; END IF;
END;
$check$;
CREATE TABLE fairshare_private.admin_audit_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor_id uuid NOT NULL,
    action text NOT NULL,
    target_id uuid,
    recipient_count integer,
    CHECK ((action IN ('user_deleted', 'support_replied') AND target_id IS NOT NULL AND recipient_count IS NULL)
        OR (action = 'broadcast_sent' AND target_id IS NULL AND recipient_count IS NOT NULL AND recipient_count > 0))
);
ALTER TABLE fairshare_private.admin_audit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fairshare_private.admin_audit_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE fairshare_private.admin_audit_events_id_seq FROM PUBLIC, anon, authenticated, service_role;
-- No foreign keys: deleted user IDs remain in the audit history.
CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
BEGIN
    v_actor_id := auth.uid();

    -- 1. Authentication and authorization

    IF v_actor_id IS NULL
       OR NOT COALESCE(
           public.is_app_admin(),
           false
       )
    THEN
        RAISE EXCEPTION
            'Admin authorization required'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Validate target

    IF target_user_id IS NULL THEN
        RAISE EXCEPTION
            'Target user is required'
            USING ERRCODE = '22023';
    END IF;

    -- 3. Prevent self-deletion

    IF target_user_id = v_actor_id THEN
        RAISE EXCEPTION
            'Admin cannot delete own account'
            USING ERRCODE = '42501';
    END IF;

    -- 4. Prevent concurrent admin membership changes

    LOCK TABLE public.app_admins
        IN SHARE ROW EXCLUSIVE MODE;

    -- Recheck authorization after acquiring lock

    IF NOT COALESCE(
        public.is_app_admin(),
        false
    ) THEN
        RAISE EXCEPTION
            'Admin authorization required'
            USING ERRCODE = '42501';
    END IF;

    -- 5. Protect every admin account

    IF EXISTS (
        SELECT 1
        FROM public.app_admins AS a
        WHERE a.user_id = target_user_id
    ) THEN
        RAISE EXCEPTION
            'Protected admin account'
            USING ERRCODE = '42501';
    END IF;

    -- 6. Delete ordinary user only

    DELETE FROM auth.users
    WHERE id = target_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Target user not found'
            USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO fairshare_private.admin_audit_events(actor_id, action, target_id)
    VALUES (v_actor_id, 'user_deleted', target_user_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fairshare_admin_broadcast(p_i18n jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_locale text;

    v_title text;
    v_description text;

    v_default_title text;
    v_default_description text;

    v_normalized jsonb := '{}'::jsonb;

    v_recipient_count integer;

BEGIN

    IF auth.uid() IS NULL

       OR NOT COALESCE(
           public.is_app_admin(),
           false
       )

    THEN

        RAISE EXCEPTION
            'Admin authorization required'
            USING ERRCODE = '42501';

    END IF;


    IF p_i18n IS NULL

       OR jsonb_typeof(p_i18n) <> 'object'

       OR octet_length(p_i18n::text) > 80000

    THEN

        RAISE EXCEPTION
            'Invalid announcement payload'
            USING ERRCODE = '22023';

    END IF;


    IF EXISTS (

        SELECT 1

        FROM jsonb_object_keys(p_i18n)
            AS k(key)

        WHERE k.key NOT IN (
            'vi', 'en', 'ru', 'zh'
        )

    ) THEN

        RAISE EXCEPTION
            'Unsupported announcement locale'
            USING ERRCODE = '22023';

    END IF;


    IF jsonb_typeof(
        p_i18n->'vi'->'title'
    ) IS DISTINCT FROM 'string'

       OR jsonb_typeof(
           p_i18n->'vi'->'description'
       ) IS DISTINCT FROM 'string'

    THEN

        RAISE EXCEPTION
            'Default announcement required'
            USING ERRCODE = '22023';

    END IF;


    v_default_title :=
        btrim(p_i18n->'vi'->>'title');

    v_default_description :=
        btrim(p_i18n->'vi'->>'description');


    IF length(v_default_title)
       NOT BETWEEN 1 AND 200

       OR length(v_default_description)
          NOT BETWEEN 1 AND 4000

    THEN

        RAISE EXCEPTION
            'Invalid announcement length'
            USING ERRCODE = '22023';

    END IF;


    FOREACH v_locale IN ARRAY
        ARRAY['vi', 'en', 'ru', 'zh']

    LOOP

        IF p_i18n ? v_locale THEN

            IF jsonb_typeof(
                p_i18n->v_locale
            ) IS DISTINCT FROM 'object'

            THEN

                RAISE EXCEPTION
                    'Invalid translation object'
                    USING ERRCODE = '22023';

            END IF;


            IF EXISTS (

                SELECT 1

                FROM jsonb_object_keys(
                    p_i18n->v_locale
                ) AS k(key)

                WHERE k.key NOT IN (
                    'title', 'description'
                )

            ) THEN

                RAISE EXCEPTION
                    'Unsupported translation field'
                    USING ERRCODE = '22023';

            END IF;


            IF (

                (p_i18n->v_locale) ? 'title'

                AND jsonb_typeof(
                    p_i18n->v_locale->'title'
                ) IS DISTINCT FROM 'string'

            )

            OR (

                (p_i18n->v_locale) ? 'description'

                AND jsonb_typeof(
                    p_i18n->v_locale->'description'
                ) IS DISTINCT FROM 'string'

            )

            THEN

                RAISE EXCEPTION
                    'Invalid translation value'
                    USING ERRCODE = '22023';

            END IF;

        END IF;


        v_title := COALESCE(

            NULLIF(
                btrim(
                    p_i18n->v_locale->>'title'
                ),
                ''
            ),

            v_default_title

        );


        v_description := COALESCE(

            NULLIF(
                btrim(
                    p_i18n->v_locale->>'description'
                ),
                ''
            ),

            v_default_description

        );


        IF length(v_title) > 200

           OR length(v_description) > 4000

        THEN

            RAISE EXCEPTION
                'Announcement translation too long'
                USING ERRCODE = '22023';

        END IF;


        v_normalized :=

            v_normalized ||

            jsonb_build_object(

                v_locale,

                jsonb_build_object(
                    'title', v_title,
                    'description', v_description
                )

            );

    END LOOP;


    INSERT INTO public.notifications (
        user_id,
        type,
        title,
        description,
        data,
        is_read,
        created_at
    )

    SELECT

        u.id,

        'system_announcement',

        v_default_title,

        v_default_description,

        jsonb_build_object(
            'i18n', v_normalized,
            'source', 'admin_broadcast_rpc'
        ),

        false,

        now()

    FROM auth.users AS u;


    GET DIAGNOSTICS
        v_recipient_count = ROW_COUNT;


    IF v_recipient_count > 0 THEN
        INSERT INTO fairshare_private.admin_audit_events(actor_id, action, recipient_count)
        VALUES (auth.uid(), 'broadcast_sent', v_recipient_count);
    END IF;
    RETURN v_recipient_count;

END;
$function$;

CREATE FUNCTION fairshare_private.audit_support_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $audit$
BEGIN
    IF NEW.admin_reply IS DISTINCT FROM OLD.admin_reply AND NEW.status = 'resolved' THEN
        IF auth.uid() IS NULL OR NOT COALESCE(public.is_app_admin(), false) THEN
            RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
        END IF;
        INSERT INTO fairshare_private.admin_audit_events(actor_id, action, target_id)
        VALUES (auth.uid(), 'support_replied', NEW.id);
    END IF;
    RETURN NEW;
END;
$audit$;
REVOKE ALL ON FUNCTION fairshare_private.audit_support_reply() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER fairshare_audit_support_reply AFTER UPDATE OF admin_reply ON public.support_messages
FOR EACH ROW EXECUTE FUNCTION fairshare_private.audit_support_reply();

CREATE FUNCTION public.fairshare_admin_audit_recent(p_limit integer DEFAULT 100)
RETURNS TABLE(id bigint, occurred_at timestamptz, actor_id uuid, action text, target_id uuid, recipient_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $audit$
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.is_app_admin(), false) THEN
        RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY SELECT e.id, e.occurred_at, e.actor_id, e.action, e.target_id, e.recipient_count
    FROM fairshare_private.admin_audit_events e ORDER BY e.id DESC LIMIT LEAST(200, GREATEST(1, COALESCE(p_limit, 100)));
END;
$audit$;
REVOKE ALL ON FUNCTION public.fairshare_admin_audit_recent(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_audit_recent(integer) TO authenticated;
COMMIT;
