-- ARCHIVAL STRUCTURE REFERENCE ONLY. NOT A PRODUCTION MIGRATION.

-- Requires the preceding baseline, Supabase auth and existing private schema.

-- Data cleanup SQL 72 is not reproduced by this schema snapshot.

-- Deliberately rolls back if run in a single transaction.

BEGIN;

SET LOCAL search_path = public, pg_catalog;



CREATE TABLE "fairshare_private"."snapshot_cleanup_backup" (
    "entity_type" text NOT NULL,
    "entity_id" text NOT NULL,
    "original_data" jsonb NOT NULL,
    "expected_data" jsonb NOT NULL,
    "backed_up_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "snapshot_cleanup_backup_pkey" PRIMARY KEY (entity_type, entity_id)
);

ALTER TABLE "fairshare_private"."snapshot_cleanup_backup" OWNER TO postgres;

ALTER TABLE "fairshare_private"."snapshot_cleanup_backup" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "fairshare_private"."snapshot_cleanup_backup" NO FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."snapshot_cleanup_backup" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."fairshare_payment_permissions" (
    "bill_id" text NOT NULL,
    "recipient_user_id" uuid NOT NULL,
    "payer_user_id" uuid NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "fairshare_payment_permissions_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
    CONSTRAINT "fairshare_payment_permissions_payer_user_id_fkey" FOREIGN KEY (payer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT "fairshare_payment_permissions_pkey" PRIMARY KEY (bill_id, recipient_user_id, payer_user_id),
    CONSTRAINT "fairshare_payment_permissions_recipient_user_id_fkey" FOREIGN KEY (recipient_user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT "payment_permission_distinct_users" CHECK (recipient_user_id <> payer_user_id)
);

ALTER TABLE "public"."fairshare_payment_permissions" OWNER TO postgres;

ALTER TABLE "public"."fairshare_payment_permissions" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."fairshare_payment_permissions" NO FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."fairshare_payment_permissions" FROM PUBLIC, anon, authenticated, service_role;

GRANT ALL ON TABLE "public"."fairshare_payment_permissions" TO service_role;

ALTER TABLE "public"."profiles" OWNER TO postgres;

ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."profiles" NO FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."profiles" FROM PUBLIC, anon, authenticated, service_role;

GRANT ALL ON TABLE "public"."profiles" TO service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE "public"."profiles" TO authenticated;

DROP POLICY IF EXISTS "Profiles access policy" ON "public"."profiles";

DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON "public"."profiles";

DROP POLICY IF EXISTS "Users can insert their own profile" ON "public"."profiles";

DROP POLICY IF EXISTS "Users can update their own profile" ON "public"."profiles";

DROP POLICY IF EXISTS "Users can upsert own profile" ON "public"."profiles";

DROP POLICY IF EXISTS "Users can view their own profile" ON "public"."profiles";

DROP POLICY IF EXISTS "profiles_select_own" ON "public"."profiles";

DROP POLICY IF EXISTS "profiles_insert_own" ON "public"."profiles";

DROP POLICY IF EXISTS "profiles_update_own" ON "public"."profiles";

CREATE POLICY "profiles_insert_own" ON "public"."profiles" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profiles_select_own" ON "public"."profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profiles_update_own" ON "public"."profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((id = ( SELECT auth.uid() AS uid))) WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

CREATE INDEX fairshare_payment_permissions_payer_idx ON public.fairshare_payment_permissions USING btree (payer_user_id, bill_id);

CREATE OR REPLACE FUNCTION fairshare_private.strip_linked_payment_snapshots(p_members jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$

    SELECT CASE

        WHEN jsonb_typeof(p_members) = 'array'

        THEN COALESCE(
            (
                SELECT jsonb_agg(
                    CASE

                        WHEN jsonb_typeof(m.member) = 'object'

                        AND EXISTS (
                            SELECT 1
                            FROM public.profiles AS p

                            WHERE p.id::text = COALESCE(
                                NULLIF(
                                    m.member->>'userId',
                                    ''
                                ),
                                NULLIF(
                                    m.member->>'user_id',
                                    ''
                                ),
                                NULLIF(
                                    m.member->>'id',
                                    ''
                                )
                            )
                        )

                        THEN m.member - ARRAY[
                            'bank_name',
                            'account_number',
                            'account_holder',
                            'phone_number',
                            'russia_bank',
                            'russia_account_holder',
                            'russia_qr_url',
                            'custom_qr_url',
                            'bankInfo'
                        ]::text[]

                        ELSE m.member

                    END
                    ORDER BY m.position
                )

                FROM jsonb_array_elements(p_members)
                WITH ORDINALITY AS m(member, position)
            ),
            '[]'::jsonb
        )

        ELSE p_members

    END;

$function$;

ALTER FUNCTION "fairshare_private"."strip_linked_payment_snapshots"(p_members jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION "fairshare_private"."strip_linked_payment_snapshots"(p_members jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.guard_bill_payment_snapshots()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_array_key text;
BEGIN

    IF jsonb_typeof(NEW.data)
       IS DISTINCT FROM 'object' THEN
        RETURN NEW;
    END IF;

    FOREACH v_array_key IN ARRAY
        ARRAY['members', 'timelineMembers']
    LOOP

        IF jsonb_typeof(
            NEW.data->v_array_key
        ) = 'array' THEN

            NEW.data := jsonb_set(
                NEW.data,
                ARRAY[v_array_key],

                fairshare_private
                    .strip_linked_payment_snapshots(
                        NEW.data->v_array_key
                    ),

                false
            );

        END IF;

    END LOOP;

    RETURN NEW;

END;
$function$;

ALTER FUNCTION "fairshare_private"."guard_bill_payment_snapshots"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "fairshare_private"."guard_bill_payment_snapshots"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.guard_group_payment_snapshots()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_group record;
    v_clean_group jsonb;
    v_groups jsonb := '[]'::jsonb;
BEGIN

    IF jsonb_typeof(NEW.member_groups)
       IS DISTINCT FROM 'array' THEN
        RETURN NEW;
    END IF;


    FOR v_group IN

        SELECT g.value AS group_data

        FROM jsonb_array_elements(
            NEW.member_groups
        ) WITH ORDINALITY AS g(value, position)

        ORDER BY g.position

    LOOP

        v_clean_group := v_group.group_data;

        IF jsonb_typeof(
            v_clean_group->'members'
        ) = 'array' THEN

            v_clean_group := jsonb_set(
                v_clean_group,

                '{members}',

                fairshare_private
                    .strip_linked_payment_snapshots(
                        v_clean_group->'members'
                    ),

                false
            );

        END IF;

        v_groups :=
            v_groups ||
            jsonb_build_array(v_clean_group);

    END LOOP;


    NEW.member_groups := v_groups;

    RETURN NEW;

END;
$function$;

ALTER FUNCTION "fairshare_private"."guard_group_payment_snapshots"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "fairshare_private"."guard_group_payment_snapshots"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_get_account_identities(p_account_ids uuid[])
 RETURNS TABLE(id uuid, display_name text, username text, avatar_url text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_email text := lower(
        COALESCE(auth.jwt()->>'email', '')
    );
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF COALESCE(cardinality(p_account_ids), 0) > 100 THEN
        RAISE EXCEPTION 'Too many account IDs'
            USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    SELECT
        p.id,
        p.display_name,
        p.username,
        CASE
            WHEN p.avatar_url ~* '^https://'
            THEN p.avatar_url
            ELSE NULL
        END
    FROM public.profiles AS p
    WHERE p.id = ANY(p_account_ids)
      AND (
          p.id = v_actor

          -- Accepted friendship.
          OR EXISTS (
              SELECT 1
              FROM public.friendships AS f
              WHERE f.status = 'accepted'
                AND (
                    (
                        f.user_id = v_actor
                        AND f.friend_id = p.id
                    )
                    OR
                    (
                        f.friend_id = v_actor
                        AND f.user_id = p.id
                    )
                )
          )

          -- Sender of an incoming pending invitation.
          OR EXISTS (
              SELECT 1
              FROM public.friendships AS f
              WHERE f.status = 'pending'
                AND f.user_id = p.id
                AND (
                    f.friend_id = v_actor
                    OR (
                        f.friend_id IS NULL
                        AND v_email <> ''
                        AND lower(f.friend_email) = v_email
                    )
                )
          )

          -- Existing direct bill-sharing relationship.
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares AS s
              JOIN public.bills AS b
                ON b.id = s.bill_id
               AND b.user_id = s.sender_id
              WHERE (
                  s.sender_id = v_actor
                  AND s.receiver_id = p.id
              )
              OR (
                  s.receiver_id = v_actor
                  AND s.sender_id = p.id
              )
          )
      )
    ORDER BY p.id;
END;
$function$;

ALTER FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) TO authenticated;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.fairshare_get_friend_profiles()
 RETURNS TABLE(id uuid, display_name text, username text, avatar_url text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        p.id,
        p.display_name,
        p.username,
        CASE
            WHEN p.avatar_url ~* '^https://'
            THEN p.avatar_url
            ELSE NULL
        END
    FROM public.profiles AS p
    WHERE p.id <> v_actor
      AND EXISTS (
          SELECT 1
          FROM public.friendships AS f
          WHERE f.status = 'accepted'
            AND (
                (
                    f.user_id = v_actor
                    AND f.friend_id = p.id
                )
                OR
                (
                    f.friend_id = v_actor
                    AND f.user_id = p.id
                )
            )
      )
    ORDER BY
        lower(COALESCE(p.display_name, '')),
        p.id;
END;
$function$;

ALTER FUNCTION "public"."fairshare_get_friend_profiles"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_get_friend_profiles"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_friend_profiles"() TO authenticated;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_friend_profiles"() TO service_role;

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_details(p_bill_id text, p_transfer_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_transfer record;
    v_result jsonb;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR p_transfer_key IS NULL
       OR length(p_bill_id) > 200
       OR length(p_transfer_key) > 500 THEN
        RAISE EXCEPTION 'Invalid transfer reference'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.*
    INTO v_bill
    FROM public.bills AS b
    WHERE b.id = p_bill_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '42501';
    END IF;

    IF v_bill.user_id <> v_actor
       AND NOT EXISTS (
           SELECT 1
           FROM public.bill_shares AS s
           WHERE s.bill_id = p_bill_id
             AND s.sender_id = v_bill.user_id
             AND s.receiver_id = v_actor
       ) THEN
        RAISE EXCEPTION 'No access to this bill'
            USING ERRCODE = '42501';
    END IF;

    SELECT t.*
    INTO v_transfer
    FROM fairshare_private.payment_ledger(
        v_bill.data,
        v_bill.user_id
    ) AS t
    WHERE t.transfer_key = p_transfer_key;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_transfer.receiver_user_id IS NULL
       OR v_transfer.payer_user_id IS NULL
       OR v_transfer.receiver_user_id =
          v_transfer.payer_user_id THEN
        RETURN NULL;
    END IF;

    IF v_actor <> v_transfer.payer_user_id
       AND v_actor <> v_transfer.receiver_user_id THEN
        RAISE EXCEPTION 'Transfer access denied'
            USING ERRCODE = '42501';
    END IF;

    -- Verify that both parties retain bill access.
    IF EXISTS (
        SELECT 1
        FROM unnest(
            ARRAY[
                v_transfer.payer_user_id,
                v_transfer.receiver_user_id
            ]::uuid[]
        ) AS parties(account_id)
        WHERE parties.account_id <> v_bill.user_id
          AND NOT EXISTS (
              SELECT 1
              FROM public.bill_shares AS s
              WHERE s.bill_id = p_bill_id
                AND s.sender_id = v_bill.user_id
                AND s.receiver_id = parties.account_id
          )
    ) THEN
        RETURN NULL;
    END IF;

    -- A recipient can always read their own details.
    -- A payer needs the recipient's explicit permission.
    IF v_actor <> v_transfer.receiver_user_id
       AND NOT EXISTS (
           SELECT 1
           FROM public.fairshare_payment_permissions AS pp
           WHERE pp.bill_id = p_bill_id
             AND pp.recipient_user_id =
                 v_transfer.receiver_user_id
             AND pp.payer_user_id = v_actor
       ) THEN
        RETURN NULL;
    END IF;

    SELECT
        CASE v_bill.data->>'currency'
            WHEN 'VND' THEN jsonb_build_object(
                'bank_name', p.bank_name,
                'account_number', p.account_number,
                'account_holder', p.account_holder
            )

            WHEN 'RUB' THEN jsonb_build_object(
                'phone_number', p.phone_number,
                'russia_bank', p.russia_bank,
                'russia_account_holder',
                    p.russia_account_holder,
                'russia_qr_url',
                    CASE
                        WHEN p.russia_qr_url ~* '^https://'
                        THEN p.russia_qr_url
                        ELSE NULL
                    END
            )

            ELSE NULL
        END
    INTO v_result
    FROM public.profiles AS p
    WHERE p.id = v_transfer.receiver_user_id;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) TO authenticated;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) TO service_role;

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_permissions(p_bill_id text)
 RETURNS TABLE(payer_user_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'Invalid bill reference'
            USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    SELECT pp.payer_user_id
    FROM public.fairshare_payment_permissions AS pp
    JOIN public.bills AS b
        ON b.id = pp.bill_id
    WHERE pp.bill_id = p_bill_id
      AND pp.recipient_user_id = v_actor
      AND (
          b.user_id = v_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares AS s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = v_actor
          )
      )
      AND (
          b.user_id = pp.payer_user_id
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares AS s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = pp.payer_user_id
          )
      )
    ORDER BY pp.payer_user_id;
END;
$function$;

ALTER FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) TO authenticated;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) TO service_role;

CREATE OR REPLACE FUNCTION public.fairshare_set_payment_permission(p_bill_id text, p_payer_user_id uuid, p_allowed boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR p_payer_user_id IS NULL
       OR p_payer_user_id = v_actor
       OR p_allowed IS NULL THEN
        RAISE EXCEPTION 'Invalid payment permission'
            USING ERRCODE = '22023';
    END IF;

    -- Revocation must remain possible even if
    -- the bill relationship has changed.
    IF NOT p_allowed THEN
        DELETE FROM public.fairshare_payment_permissions
        WHERE bill_id = p_bill_id
          AND recipient_user_id = v_actor
          AND payer_user_id = p_payer_user_id;

        RETURN false;
    END IF;

    SELECT b.*
    INTO v_bill
    FROM public.bills AS b
    WHERE b.id = p_bill_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '42501';
    END IF;

    -- Both parties must independently have bill access.
    IF v_bill.user_id <> v_actor
       AND NOT EXISTS (
           SELECT 1
           FROM public.bill_shares AS s
           WHERE s.bill_id = p_bill_id
             AND s.sender_id = v_bill.user_id
             AND s.receiver_id = v_actor
       ) THEN
        RAISE EXCEPTION 'No access to this bill'
            USING ERRCODE = '42501';
    END IF;

    IF v_bill.user_id <> p_payer_user_id
       AND NOT EXISTS (
           SELECT 1
           FROM public.bill_shares AS s
           WHERE s.bill_id = p_bill_id
             AND s.sender_id = v_bill.user_id
             AND s.receiver_id = p_payer_user_id
       ) THEN
        RAISE EXCEPTION 'Payer has no bill access'
            USING ERRCODE = '42501';
    END IF;

    -- Require an existing transfer from payer
    -- to the authenticated recipient.
    IF NOT EXISTS (
        SELECT 1
        FROM fairshare_private.payment_ledger(
            v_bill.data,
            v_bill.user_id
        ) AS t
        WHERE t.receiver_user_id = v_actor
          AND t.payer_user_id = p_payer_user_id
          AND t.amount > 0
    ) THEN
        RAISE EXCEPTION 'No matching transfer'
            USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.fairshare_payment_permissions (
        bill_id,
        recipient_user_id,
        payer_user_id
    )
    VALUES (
        p_bill_id,
        v_actor,
        p_payer_user_id
    )
    ON CONFLICT DO NOTHING;

    RETURN true;
END;
$function$;

ALTER FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) TO authenticated;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) TO service_role;

CREATE TRIGGER fairshare_guard_bill_payment_snapshots BEFORE INSERT OR UPDATE OF data ON "public"."bills" FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_bill_payment_snapshots();

CREATE TRIGGER fairshare_guard_group_payment_snapshots BEFORE INSERT OR UPDATE OF member_groups ON "public"."profiles" FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_group_payment_snapshots();

ROLLBACK;
