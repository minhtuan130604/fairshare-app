-- ARCHIVE ONLY: already applied to production. Do not execute again there.
-- Reconstructed from SQL-156 live snapshot; not a full database baseline.
-- Requires existing FairShare schema, Supabase roles and buckets. Validate in staging.

BEGIN;

DROP POLICY IF EXISTS "Allow authenticated users to upload avatars 1oj01fe_0" ON storage.objects;

DROP POLICY IF EXISTS "Allow authenticated users to upload avatars 1oj01fe_1" ON storage.objects;

DROP POLICY IF EXISTS "Allow authenticated users to upload avatars 1oj01fe_2" ON storage.objects;

DROP POLICY IF EXISTS "fairshare_avatar_owner_insert" ON storage.objects;
CREATE POLICY "fairshare_avatar_owner_insert" ON storage.objects
AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

DROP POLICY IF EXISTS "fairshare_avatar_owner_select" ON storage.objects;
CREATE POLICY "fairshare_avatar_owner_select" ON storage.objects
AS PERMISSIVE FOR SELECT TO authenticated
USING (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

DROP POLICY IF EXISTS "fairshare_avatar_owner_update" ON storage.objects;
CREATE POLICY "fairshare_avatar_owner_update" ON storage.objects
AS PERMISSIVE FOR UPDATE TO authenticated
USING (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
WITH CHECK (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

DROP POLICY IF EXISTS "fairshare_avatar_read_scope" ON storage.objects;
CREATE POLICY "fairshare_avatar_read_scope" ON storage.objects
AS RESTRICTIVE FOR SELECT TO anon, authenticated
USING (((bucket_id <> 'avatars'::text) OR ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

DROP POLICY IF EXISTS "fairshare_avatar_write_scope_insert" ON storage.objects;
CREATE POLICY "fairshare_avatar_write_scope_insert" ON storage.objects
AS RESTRICTIVE FOR INSERT TO anon, authenticated
WITH CHECK (((bucket_id <> 'avatars'::text) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))));

DROP POLICY IF EXISTS "fairshare_avatar_write_scope_update" ON storage.objects;
CREATE POLICY "fairshare_avatar_write_scope_update" ON storage.objects
AS RESTRICTIVE FOR UPDATE TO anon, authenticated
USING (((bucket_id <> 'avatars'::text) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))))
WITH CHECK (((bucket_id <> 'avatars'::text) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))));

UPDATE storage.buckets SET file_size_limit = 2097152, allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']::text[] WHERE id = 'avatars';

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
END;
$function$;

ALTER FUNCTION public.admin_delete_user (uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_delete_user (uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_user (uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_admin_users_list_v2()
 RETURNS TABLE(id uuid, email text, display_name text, role text, is_admin boolean, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, bills_count bigint, shared_count bigint, has_qr boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    -- 1. Admin-only authorization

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

    -- 2. Return minimal management information

    RETURN QUERY
    SELECT
        u.id,

        u.email::text,

        COALESCE(
            p.display_name,
            split_part(u.email::text, '@', 1),
            ''
        )::text,

        COALESCE(
            a.admin_role,
            'user'
        )::text,

        COALESCE(
            a.has_admin_membership,
            false
        ),

        u.created_at,

        u.last_sign_in_at,

        (
            SELECT COUNT(*)
            FROM public.bills AS b
            WHERE b.user_id = u.id
        )::bigint,

        (
            SELECT COUNT(*)
            FROM public.bill_shares AS bs
            JOIN public.bills AS b
                ON b.id = bs.bill_id
            WHERE b.user_id = u.id
        )::bigint,

        (
            NULLIF(
                btrim(
                    COALESCE(p.custom_qr_url, '')
                ),
                ''
            ) IS NOT NULL

            OR

            NULLIF(
                btrim(
                    COALESCE(p.russia_qr_url, '')
                ),
                ''
            ) IS NOT NULL
        )

    FROM auth.users AS u

    LEFT JOIN public.profiles AS p
        ON p.id = u.id

    LEFT JOIN LATERAL (
        SELECT
            MAX(adm.role)::text AS admin_role,
            COUNT(*) > 0 AS has_admin_membership
        FROM public.app_admins AS adm
        WHERE adm.user_id = u.id
    ) AS a ON true

    ORDER BY u.created_at DESC;

END;
$function$;

ALTER FUNCTION public.get_admin_users_list_v2() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_admin_users_list_v2() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_users_list_v2() TO authenticated, service_role;

COMMIT;
