-- P11B.2: reserve before every provider request. No message content is persisted.
BEGIN;
DO $guard$
BEGIN
    IF to_regprocedure('public.fairshare_admin_broadcast_v2(uuid,jsonb,text,text,text,uuid[],text)') IS NULL THEN
        RAISE EXCEPTION 'Apply SQL256 first';
    END IF;
END $guard$;
CREATE TABLE fairshare_private.admin_translation_usage (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid NOT NULL,
    reserved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX admin_translation_usage_time_idx ON fairshare_private.admin_translation_usage(reserved_at);
CREATE INDEX admin_translation_usage_actor_time_idx ON fairshare_private.admin_translation_usage(actor_id,reserved_at);
ALTER TABLE fairshare_private.admin_translation_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fairshare_private.admin_translation_usage FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.fairshare_reserve_admin_translation(p_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $reserve$
DECLARE v_now timestamptz;
BEGIN
    -- Only trusted Edge Function, after verifying the caller's access token.
    LOCK TABLE public.app_admins IN SHARE MODE;
    IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.app_admins a JOIN auth.users u ON u.id=a.user_id
        WHERE a.user_id=p_user_id AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)) THEN
        RETURN 'forbidden';
    END IF;
    -- Serialize global/actor check and insert, including concurrent Edge instances.
    LOCK TABLE fairshare_private.admin_translation_usage IN SHARE ROW EXCLUSIVE MODE;
    v_now := clock_timestamp();
    DELETE FROM fairshare_private.admin_translation_usage WHERE reserved_at <= v_now - interval '24 hours';
    IF (SELECT count(*) FROM fairshare_private.admin_translation_usage WHERE reserved_at > v_now - interval '24 hours') >= 100
       OR (SELECT count(*) FROM fairshare_private.admin_translation_usage WHERE actor_id=p_user_id AND reserved_at > v_now - interval '24 hours') >= 30
       OR (SELECT count(*) FROM fairshare_private.admin_translation_usage WHERE actor_id=p_user_id AND reserved_at > v_now - interval '1 minute') >= 5 THEN
        RETURN 'rate_limited';
    END IF;
    INSERT INTO fairshare_private.admin_translation_usage(actor_id,reserved_at) VALUES(p_user_id,v_now);
    RETURN 'allowed';
END $reserve$;
REVOKE ALL ON FUNCTION public.fairshare_reserve_admin_translation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_reserve_admin_translation(uuid) TO service_role;
COMMIT;
