-- FairShare reconstructed schema candidate, 2026-12-05.

-- ONLY on a fresh isolated Supabase local/staging database.

-- Not an approved migration; never replay on production.

BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

SET LOCAL check_function_bodies = off;

DO $guard$
BEGIN
  IF current_setting('fairshare.baseline_replay', true) IS DISTINCT FROM 'local-staging-only' THEN
    RAISE EXCEPTION 'Explicit isolated replay opt-in required';
  END IF;
  IF to_regclass('public.bills') IS NOT NULL OR to_regnamespace('fairshare_private') IS NOT NULL THEN
    RAISE EXCEPTION 'Expected a fresh database';
  END IF;
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Expected postgres owner';
  END IF;
END
$guard$;

CREATE SCHEMA fairshare_private AUTHORIZATION postgres;

REVOKE ALL ON SCHEMA fairshare_private FROM PUBLIC, anon, authenticated, service_role;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

-- Platform-managed schemas and roles are supplied by Supabase.

CREATE TABLE "fairshare_private"."bill_financial_revisions" (
  "bill_id" text NOT NULL,
  "revision_number" bigint NOT NULL,
  "revision_token" uuid NOT NULL,
  "fingerprint" text NOT NULL,
  "changed_at" timestamp with time zone NOT NULL
);

ALTER TABLE "fairshare_private"."bill_financial_revisions" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."bill_financial_revisions" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "fairshare_private"."bill_member_verifications" (
  "bill_id" text NOT NULL,
  "member_id" text NOT NULL,
  "account_id" uuid NOT NULL,
  "share_id" uuid NOT NULL,
  "verified_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "fairshare_private"."bill_member_verifications" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."bill_member_verifications" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "fairshare_private"."bill_payment_consents" (
  "bill_id" text NOT NULL,
  "account_id" uuid NOT NULL,
  "member_id" text NOT NULL,
  "revision_token" uuid NOT NULL,
  "consented_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "fairshare_private"."bill_payment_consents" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."bill_payment_consents" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "fairshare_private"."legacy_payment_report_revisions" (
  "bill_id" text NOT NULL,
  "transfer_key" text NOT NULL,
  "legacy_revision" text NOT NULL,
  "revision_token" uuid NOT NULL,
  "payer_user_id" uuid NOT NULL,
  "receiver_user_id" uuid NOT NULL,
  "from_member_id" text NOT NULL,
  "to_member_id" text NOT NULL,
  "amount" numeric NOT NULL,
  "mapped_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "fairshare_private"."legacy_payment_report_revisions" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."legacy_payment_report_revisions" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "fairshare_private"."payment_permissions_v2" (
  "bill_id" text NOT NULL,
  "revision_token" uuid NOT NULL,
  "recipient_user_id" uuid NOT NULL,
  "payer_user_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "from_member_id" text NOT NULL,
  "to_member_id" text NOT NULL
);

ALTER TABLE "fairshare_private"."payment_permissions_v2" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."payment_permissions_v2" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "fairshare_private"."payment_reports_v2" (
  "bill_id" text NOT NULL,
  "revision_token" uuid NOT NULL,
  "transfer_key" text NOT NULL,
  "from_member_id" text NOT NULL,
  "to_member_id" text NOT NULL,
  "payer_user_id" uuid NOT NULL,
  "receiver_user_id" uuid NOT NULL,
  "amount" numeric NOT NULL,
  "payer_reported_at" timestamp with time zone,
  "receiver_confirmed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "fairshare_private"."payment_reports_v2" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."payment_reports_v2" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "fairshare_private"."snapshot_cleanup_backup" (
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "original_data" jsonb NOT NULL,
  "expected_data" jsonb NOT NULL,
  "backed_up_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "fairshare_private"."snapshot_cleanup_backup" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "fairshare_private"."snapshot_cleanup_backup" FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."app_admins" (
  "user_id" uuid NOT NULL,
  "role" text DEFAULT 'super_admin'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."app_admins" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."app_admins" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."app_admins" TO "service_role";

GRANT SELECT ON TABLE "public"."app_admins" TO "service_role";

GRANT UPDATE ON TABLE "public"."app_admins" TO "service_role";

GRANT DELETE ON TABLE "public"."app_admins" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."app_admins" TO "service_role";

GRANT REFERENCES ON TABLE "public"."app_admins" TO "service_role";

GRANT TRIGGER ON TABLE "public"."app_admins" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."app_admins" TO "service_role";

GRANT SELECT ON TABLE "public"."app_admins" TO "authenticated";

CREATE TABLE "public"."bill_shares" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "bill_id" text NOT NULL,
  "sender_id" uuid NOT NULL,
  "receiver_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."bill_shares" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."bill_shares" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."bill_shares" TO "service_role";

GRANT SELECT ON TABLE "public"."bill_shares" TO "service_role";

GRANT UPDATE ON TABLE "public"."bill_shares" TO "service_role";

GRANT DELETE ON TABLE "public"."bill_shares" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."bill_shares" TO "service_role";

GRANT REFERENCES ON TABLE "public"."bill_shares" TO "service_role";

GRANT TRIGGER ON TABLE "public"."bill_shares" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."bill_shares" TO "service_role";

GRANT INSERT ON TABLE "public"."bill_shares" TO "authenticated";

GRANT SELECT ON TABLE "public"."bill_shares" TO "authenticated";

GRANT DELETE ON TABLE "public"."bill_shares" TO "authenticated";

CREATE TABLE "public"."bills" (
  "id" text NOT NULL,
  "user_id" uuid NOT NULL,
  "title" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  "transfer_confirmations" jsonb DEFAULT '{}'::jsonb,
  "settled_transfers" jsonb DEFAULT '[]'::jsonb,
  "summary" jsonb
);

COMMENT ON COLUMN "public"."bills"."summary" IS 'Lightweight summary for list view without heavy data payload';

ALTER TABLE "public"."bills" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."bills" REPLICA IDENTITY FULL;

REVOKE ALL ON TABLE "public"."bills" FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE "public"."bills" TO "authenticated";

GRANT DELETE ON TABLE "public"."bills" TO "authenticated";

GRANT INSERT ON TABLE "public"."bills" TO "service_role";

GRANT SELECT ON TABLE "public"."bills" TO "service_role";

GRANT UPDATE ON TABLE "public"."bills" TO "service_role";

GRANT DELETE ON TABLE "public"."bills" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."bills" TO "service_role";

GRANT REFERENCES ON TABLE "public"."bills" TO "service_role";

GRANT TRIGGER ON TABLE "public"."bills" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."bills" TO "service_role";

CREATE TABLE "public"."fairshare_payment_permissions" (
  "bill_id" text NOT NULL,
  "recipient_user_id" uuid NOT NULL,
  "payer_user_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "public"."fairshare_payment_permissions" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."fairshare_payment_permissions" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT SELECT ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT UPDATE ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT DELETE ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT REFERENCES ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT TRIGGER ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."fairshare_payment_permissions" TO "service_role";

CREATE TABLE "public"."fairshare_payment_reports" (
  "bill_id" text NOT NULL,
  "transfer_key" text NOT NULL,
  "financial_revision" text NOT NULL,
  "payer_user_id" uuid NOT NULL,
  "receiver_user_id" uuid NOT NULL,
  "payer_reported_at" timestamp with time zone,
  "receiver_confirmed_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "public"."fairshare_payment_reports" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."fairshare_payment_reports" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT SELECT ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT UPDATE ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT DELETE ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT REFERENCES ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT TRIGGER ON TABLE "public"."fairshare_payment_reports" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."fairshare_payment_reports" TO "service_role";

CREATE TABLE "public"."fairshare_public_bill_links" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "bill_id" text NOT NULL,
  "token_hash" bytea NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
  "revoked_at" timestamp with time zone,
  "payment_recipient_member_id" text,
  "payment_qr_allowed" boolean DEFAULT false NOT NULL
);

ALTER TABLE "public"."fairshare_public_bill_links" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."fairshare_public_bill_links" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT SELECT ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT UPDATE ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT DELETE ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT REFERENCES ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT TRIGGER ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

CREATE TABLE "public"."friendships" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "friend_email" text NOT NULL,
  "friend_id" uuid,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."friendships" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."friendships" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."friendships" TO "service_role";

GRANT SELECT ON TABLE "public"."friendships" TO "service_role";

GRANT UPDATE ON TABLE "public"."friendships" TO "service_role";

GRANT DELETE ON TABLE "public"."friendships" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."friendships" TO "service_role";

GRANT REFERENCES ON TABLE "public"."friendships" TO "service_role";

GRANT TRIGGER ON TABLE "public"."friendships" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."friendships" TO "service_role";

GRANT SELECT ON TABLE "public"."friendships" TO "authenticated";

CREATE TABLE "public"."notifications" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "type" text NOT NULL,
  "title" text,
  "description" text,
  "data" jsonb DEFAULT '{}'::jsonb,
  "is_read" boolean DEFAULT false,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."notifications" REPLICA IDENTITY FULL;

REVOKE ALL ON TABLE "public"."notifications" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."notifications" TO "service_role";

GRANT SELECT ON TABLE "public"."notifications" TO "service_role";

GRANT UPDATE ON TABLE "public"."notifications" TO "service_role";

GRANT DELETE ON TABLE "public"."notifications" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."notifications" TO "service_role";

GRANT REFERENCES ON TABLE "public"."notifications" TO "service_role";

GRANT TRIGGER ON TABLE "public"."notifications" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."notifications" TO "service_role";

GRANT SELECT ON TABLE "public"."notifications" TO "authenticated";

GRANT UPDATE ("is_read") ON TABLE "public"."notifications" TO "authenticated";

CREATE TABLE "public"."ocr_usage" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "request_id" uuid,
  "status" text NOT NULL,
  "lease_expires_at" timestamp with time zone,
  "completed_at" timestamp with time zone,
  "error_code" text
);

ALTER TABLE "public"."ocr_usage" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."ocr_usage" FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE "public"."ocr_usage" TO "authenticated";

GRANT SELECT ON TABLE "public"."ocr_usage" TO "service_role";

CREATE TABLE "public"."profiles" (
  "id" uuid NOT NULL,
  "display_name" text,
  "bank_name" text,
  "account_number" text,
  "account_holder" text,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "updated_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "phone_number" text,
  "russia_bank" text,
  "custom_qr_url" text,
  "avatar_url" text,
  "member_groups" jsonb DEFAULT '[]'::jsonb,
  "russia_account_holder" text,
  "russia_qr_url" text,
  "username" text
);

ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."profiles" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."profiles" TO "service_role";

GRANT SELECT ON TABLE "public"."profiles" TO "service_role";

GRANT UPDATE ON TABLE "public"."profiles" TO "service_role";

GRANT DELETE ON TABLE "public"."profiles" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."profiles" TO "service_role";

GRANT REFERENCES ON TABLE "public"."profiles" TO "service_role";

GRANT TRIGGER ON TABLE "public"."profiles" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."profiles" TO "service_role";

GRANT INSERT ON TABLE "public"."profiles" TO "authenticated";

GRANT SELECT ON TABLE "public"."profiles" TO "authenticated";

GRANT UPDATE ON TABLE "public"."profiles" TO "authenticated";

CREATE TABLE "public"."support_messages" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid,
  "user_email" text,
  "user_name" text,
  "type" text DEFAULT 'support'::text NOT NULL,
  "message" text NOT NULL,
  "rating" integer,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "admin_reply" text,
  "replied_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "public"."support_messages" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."support_messages" FROM PUBLIC, anon, authenticated, service_role;

GRANT INSERT ON TABLE "public"."support_messages" TO "service_role";

GRANT SELECT ON TABLE "public"."support_messages" TO "service_role";

GRANT UPDATE ON TABLE "public"."support_messages" TO "service_role";

GRANT DELETE ON TABLE "public"."support_messages" TO "service_role";

GRANT TRUNCATE ON TABLE "public"."support_messages" TO "service_role";

GRANT REFERENCES ON TABLE "public"."support_messages" TO "service_role";

GRANT TRIGGER ON TABLE "public"."support_messages" TO "service_role";

GRANT MAINTAIN ON TABLE "public"."support_messages" TO "service_role";

GRANT SELECT ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("user_id") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("user_id") ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("user_email") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("user_email") ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("user_name") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("user_name") ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("type") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("type") ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("message") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("message") ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("rating") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("rating") ON TABLE "public"."support_messages" TO "authenticated";

GRANT INSERT ("status") ON TABLE "public"."support_messages" TO "anon";

GRANT INSERT ("status") ON TABLE "public"."support_messages" TO "authenticated";

GRANT UPDATE ("status") ON TABLE "public"."support_messages" TO "authenticated";

GRANT UPDATE ("admin_reply") ON TABLE "public"."support_messages" TO "authenticated";

GRANT UPDATE ("replied_at") ON TABLE "public"."support_messages" TO "authenticated";

CREATE OR REPLACE FUNCTION fairshare_private.bill_identity_records(p_data jsonb)
 RETURNS TABLE(member_id text, account_claim text, aliases_conflict boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT

        NULLIF(
            m.value->>'id',
            ''
        ),

        COALESCE(

            NULLIF(
                lower(m.value->>'userId'),
                ''
            ),

            NULLIF(
                lower(m.value->>'user_id'),
                ''
            )

        ),

        (

            NULLIF(m.value->>'userId', '')
                IS NOT NULL

            AND

            NULLIF(m.value->>'user_id', '')
                IS NOT NULL

            AND

            lower(m.value->>'userId')
                <>
            lower(m.value->>'user_id')

        )

    FROM (

        VALUES

            (p_data->'members'),

            (p_data->'timelineMembers')

    ) AS a(member_array)

    CROSS JOIN LATERAL
        jsonb_array_elements(

            CASE

                WHEN jsonb_typeof(a.member_array)
                    = 'array'

                THEN a.member_array

                ELSE '[]'::jsonb

            END

        ) AS m(value)

    WHERE jsonb_typeof(m.value) = 'object';

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."bill_identity_records"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_allocate(p_total numeric, p_member_ids text[], p_weights numeric[])
 RETURNS TABLE(member_id text, amount_minor numeric)
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
DECLARE
    v_count integer;
    v_weight_sum numeric;
BEGIN
    IF p_total::text IN (
        'NaN', 'Infinity', '-Infinity'
    )
       OR p_total < 0
       OR trunc(p_total) <> p_total
    THEN
        RAISE EXCEPTION 'Invalid allocation total'
            USING ERRCODE = '22023';
    END IF;

    v_count := cardinality(p_member_ids);

    IF v_count = 0
       OR v_count <> cardinality(p_weights)
       OR array_ndims(p_member_ids) IS DISTINCT FROM 1
       OR array_ndims(p_weights) IS DISTINCT FROM 1
    THEN
        RAISE EXCEPTION 'Invalid allocation arrays'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(p_member_ids) AS m(id)
        WHERE id IS NULL OR id = ''
    ) THEN
        RAISE EXCEPTION 'Invalid member ID'
            USING ERRCODE = '22023';
    END IF;

    IF (
        SELECT count(DISTINCT id COLLATE "C")
        FROM unnest(p_member_ids) AS m(id)
    ) <> v_count
    THEN
        RAISE EXCEPTION 'Duplicate member IDs'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(p_weights) AS w(weight)
        WHERE weight IS NULL
           OR weight::text IN (
               'NaN', 'Infinity', '-Infinity'
           )
           OR weight < 0
           OR trunc(weight) <> weight
    ) THEN
        RAISE EXCEPTION 'Invalid allocation weight'
            USING ERRCODE = '22023';
    END IF;

    SELECT sum(weight)
    INTO v_weight_sum
    FROM unnest(p_weights) AS w(weight);

    IF v_weight_sum = 0 THEN
        IF p_total <> 0 THEN
            RAISE EXCEPTION
                'Cannot allocate positive total to zero weights'
                USING ERRCODE = '22023';
        END IF;

        RETURN QUERY
        SELECT
            m.id,
            0::numeric
        FROM unnest(p_member_ids) AS m(id)
        ORDER BY
            fairshare_private.fin_v2_member_sort_key(m.id);

        RETURN;
    END IF;

    RETURN QUERY
    WITH inputs AS (
        SELECT
            u.id,
            u.weight
        FROM unnest(
            p_member_ids,
            p_weights
        ) AS u(id, weight)
    ),
    portions AS (
        SELECT
            i.id,
            div(
                p_total * i.weight,
                v_weight_sum
            ) AS base_amount,

            mod(
                p_total * i.weight,
                v_weight_sum
            ) AS remainder_amount

        FROM inputs i
    ),
    ranked AS (
        SELECT
            p.id,
            p.base_amount,

            row_number() OVER (
                ORDER BY
                    p.remainder_amount DESC,
                    fairshare_private.fin_v2_member_sort_key(
                        p.id
                    )
            ) AS allocation_rank,

            p_total - sum(
                p.base_amount
            ) OVER () AS remaining_units

        FROM portions p
    )
    SELECT
        r.id,
        r.base_amount +
            CASE
                WHEN r.allocation_rank <= r.remaining_units
                THEN 1::numeric
                ELSE 0::numeric
            END
    FROM ranked r
    ORDER BY
        fairshare_private.fin_v2_member_sort_key(r.id);
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_allocate"(p_total numeric, p_member_ids text[], p_weights numeric[]) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_apply_payment_action(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();

    v_bill public.bills%ROWTYPE;
    v_transfer record;
    v_transition record;

    v_report
        fairshare_private.payment_reports_v2%ROWTYPE;

    v_report_exists boolean;
    v_auth jsonb;

    v_party uuid;
    v_member_id text;
    v_verified_field text;
    v_now timestamptz;

BEGIN

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;


    -- Validate request boundaries.

    IF p_bill_id IS NULL
       OR btrim(p_bill_id) = ''
       OR octet_length(p_bill_id) > 200

       OR p_transfer_key IS NULL
       OR octet_length(p_transfer_key)
          NOT BETWEEN 1 AND 472
       OR left(p_transfer_key, 3) <> 'v2:'

       OR p_revision_token IS NULL

       OR p_action IS NULL
       OR p_action NOT IN (
           'report',
           'cancel_report',
           'confirm',
           'undo_confirmation'
       )

    THEN

        RAISE EXCEPTION 'Invalid V2 payment request'
            USING ERRCODE = '22023';

    END IF;


    -- Serialize mutations against bill updates.

    SELECT b.*
    INTO v_bill

    FROM public.bills AS b

    WHERE b.id = p_bill_id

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

    FOR UPDATE OF b;


    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '42501';
    END IF;


    -- Never allow legacy calculation fallback.

    IF v_bill.data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;


    -- Resolve exact transfer and current revision.

    SELECT t.*
    INTO v_transfer

    FROM fairshare_private.fin_v2_authoritative_ledger(
        p_bill_id,
        p_revision_token
    ) AS t

    WHERE t.transfer_key COLLATE "C" =
          p_transfer_key COLLATE "C";


    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transfer unavailable'
            USING ERRCODE = '22023';
    END IF;


    IF v_transfer.payer_account_claim IS NULL

       OR v_transfer.receiver_account_claim IS NULL

       OR v_transfer.payer_account_claim =
          v_transfer.receiver_account_claim

    THEN

        RAISE EXCEPTION 'Payment identity unavailable'
            USING ERRCODE = '42501';

    END IF;


    -- Enforce actor role independently of ownership.

    IF p_action IN ('report', 'cancel_report') THEN

        IF v_transfer.payer_account_claim
            IS DISTINCT FROM v_actor
        THEN
            RAISE EXCEPTION 'Payer access required'
                USING ERRCODE = '42501';
        END IF;

        v_member_id := v_transfer.from_member_id;

        v_verified_field := 'payerIdentityVerified';

    ELSE

        IF v_transfer.receiver_account_claim
            IS DISTINCT FROM v_actor
        THEN
            RAISE EXCEPTION 'Receiver access required'
                USING ERRCODE = '42501';
        END IF;

        v_member_id := v_transfer.to_member_id;

        v_verified_field := 'receiverIdentityVerified';

    END IF;


    -- Lock existing share relationships.
    -- Deterministic account and share ordering.

    FOR v_party IN

        SELECT u.account_id

        FROM unnest(
            ARRAY[
                v_transfer.payer_account_claim,
                v_transfer.receiver_account_claim
            ]::uuid[]
        ) AS u(account_id)

        ORDER BY u.account_id

    LOOP

        IF v_party = v_bill.user_id THEN
            CONTINUE;
        END IF;

        PERFORM s.id

        FROM public.bill_shares AS s

        WHERE s.bill_id = p_bill_id

          AND s.sender_id = v_bill.user_id

          AND s.receiver_id = v_party

        ORDER BY s.id

        FOR SHARE OF s;


        IF NOT FOUND THEN

            RAISE EXCEPTION 'Payment share unavailable'
                USING ERRCODE = '42501';

        END IF;

    END LOOP;


    -- Recheck current authorization under locks.

    v_auth :=
        fairshare_private.fin_v2_payment_authorization(
            p_bill_id,
            p_transfer_key,
            p_revision_token
        );


    IF v_auth IS NULL THEN

        RAISE EXCEPTION 'Payment authorization unavailable'
            USING ERRCODE = '42501';

    END IF;


    IF COALESCE(
        (v_auth->>'locked')::boolean,
        true
    ) THEN

        RAISE EXCEPTION 'Payment requires reconciliation'
            USING ERRCODE = '22023';

    END IF;


    IF NOT COALESCE(
        (v_auth->>'authorizationReady')::boolean,
        false
    ) THEN

        RAISE EXCEPTION 'Payment authorization unavailable'
            USING ERRCODE = '42501';

    END IF;


    -- Reuse existing actor verification.
    -- The actor is always derived from auth.uid().

    PERFORM fairshare_private.verify_payment_actor(
        p_bill_id,
        v_member_id
    );


    -- Verify again after identity resolution.

    v_auth :=
        fairshare_private.fin_v2_payment_authorization(
            p_bill_id,
            p_transfer_key,
            p_revision_token
        );


    IF v_auth IS NULL

       OR NOT COALESCE(
           (v_auth->>'authorizationReady')::boolean,
           false
       )

       OR NOT COALESCE(
           (v_auth->>v_verified_field)::boolean,
           false
       )

       OR COALESCE(
           (v_auth->>'locked')::boolean,
           true
       )

    THEN

        RAISE EXCEPTION 'Verified payment authorization required'
            USING ERRCODE = '42501';

    END IF;


    -- Lock the exact current report.

    SELECT r.*
    INTO v_report

    FROM fairshare_private.payment_reports_v2 AS r

    WHERE r.bill_id = p_bill_id

      AND r.revision_token = p_revision_token

      AND r.transfer_key COLLATE "C" =
          p_transfer_key COLLATE "C"

    FOR UPDATE OF r;

    v_report_exists := FOUND;


    -- Never overwrite inconsistent payment records.

    IF v_report_exists AND (

        v_report.from_member_id
            IS DISTINCT FROM v_transfer.from_member_id

        OR v_report.to_member_id
            IS DISTINCT FROM v_transfer.to_member_id

        OR v_report.payer_user_id
            IS DISTINCT FROM v_transfer.payer_account_claim

        OR v_report.receiver_user_id
            IS DISTINCT FROM v_transfer.receiver_account_claim

        OR v_report.amount
            IS DISTINCT FROM v_transfer.amount

    ) THEN

        RAISE EXCEPTION 'Payment report identity mismatch'
            USING ERRCODE = '22023';

    END IF;


    -- Apply the tested pure state transition.

    v_now := clock_timestamp();

    SELECT *
    INTO STRICT v_transition

    FROM fairshare_private.fin_v2_payment_transition(
        p_action,
        v_report.payer_reported_at,
        v_report.receiver_confirmed_at,
        v_now,
        false
    );


    -- Idempotent payment transitions do not
    -- insert or update payment report rows.

    IF v_transition.changed THEN

        IF v_report_exists THEN

            UPDATE fairshare_private.payment_reports_v2 AS r

            SET payer_reported_at =
                    v_transition.payer_reported_at,

                receiver_confirmed_at =
                    v_transition.receiver_confirmed_at,

                updated_at = v_now

            WHERE r.bill_id = p_bill_id

              AND r.revision_token = p_revision_token

              AND r.transfer_key COLLATE "C" =
                  p_transfer_key COLLATE "C";

            IF NOT FOUND THEN

                RAISE EXCEPTION 'Payment report disappeared'
                    USING ERRCODE = '22023';

            END IF;

        ELSE

            INSERT INTO
                fairshare_private.payment_reports_v2 (

                    bill_id,
                    revision_token,
                    transfer_key,

                    from_member_id,
                    to_member_id,

                    payer_user_id,
                    receiver_user_id,

                    amount,

                    payer_reported_at,
                    receiver_confirmed_at,

                    updated_at

                )

            VALUES (

                p_bill_id,
                p_revision_token,
                p_transfer_key,

                v_transfer.from_member_id,
                v_transfer.to_member_id,

                v_transfer.payer_account_claim,
                v_transfer.receiver_account_claim,

                v_transfer.amount,

                v_transition.payer_reported_at,
                v_transition.receiver_confirmed_at,

                v_now

            );

        END IF;

    END IF;


    -- Exact revision-bound acknowledgement.

    RETURN jsonb_build_object(

        'calculationVersion',
            'fairshare-financial-v2.0.0',

        'key', p_transfer_key,

        'revisionToken', p_revision_token,

        'amountMinor', v_transfer.amount_minor,

        'status', v_transition.status,

        'changed', v_transition.changed

    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_apply_payment_action"(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_authoritative_ledger(p_bill_id text, p_revision_token uuid)
 RETURNS TABLE(transfer_key text, from_member_id text, to_member_id text, amount numeric, amount_minor text, payer_account_claim uuid, receiver_account_claim uuid, payer_user_id uuid, receiver_user_id uuid, payer_identity_verified boolean, receiver_identity_verified boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_bill public.bills%ROWTYPE;
    v_revision record;

BEGIN

    IF p_bill_id IS NULL
       OR btrim(p_bill_id) = ''
       OR octet_length(p_bill_id) > 200
       OR p_revision_token IS NULL
    THEN
        RAISE EXCEPTION 'Invalid ledger reference'
            USING ERRCODE = '22023';
    END IF;


    -- Read authoritative stored bill.

    SELECT b.*
    INTO v_bill

    FROM public.bills AS b
    WHERE b.id = p_bill_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '22023';
    END IF;


    -- No legacy fallback.

    IF v_bill.data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;


    -- Verify authoritative financial revision.

    SELECT r.*
    INTO v_revision

    FROM fairshare_private.bill_financial_revisions AS r
    WHERE r.bill_id = p_bill_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financial revision unavailable'
            USING ERRCODE = '22023';
    END IF;


    IF v_revision.revision_token
        IS DISTINCT FROM p_revision_token
    THEN
        RAISE EXCEPTION 'STALE_FINANCIAL_REVISION'
            USING ERRCODE = '22023';
    END IF;


    IF v_revision.fingerprint IS DISTINCT FROM
        fairshare_private.financial_fingerprint(
            v_bill.data,
            v_bill.user_id
        )
    THEN
        RAISE EXCEPTION 'Financial revision inconsistent'
            USING ERRCODE = '22023';
    END IF;


    -- Validate identity catalog even if
    -- the bill has no outstanding transfers.

    PERFORM *
    FROM fairshare_private.fin_v2_member_claims(
        v_bill.data,
        v_bill.user_id
    );


    -- Calculate once and resolve identities once.

    RETURN QUERY

    WITH identities AS MATERIALIZED (

        SELECT *
        FROM fairshare_private.fin_v2_verified_members(
            p_bill_id
        )

    ),

    ledger AS MATERIALIZED (

        SELECT *
        FROM fairshare_private
            .payment_ledger_versioned_preview(
                v_bill.data,
                v_bill.user_id
            )

    )

    SELECT

        t.transfer_key,
        t.from_member_id,
        t.to_member_id,

        t.amount,
        t.amount_minor,

        payer.account_claim,
        receiver.account_claim,

        payer.verified_account_id,
        receiver.verified_account_id,

        COALESCE(
            payer.identity_verified,
            false
        ),

        COALESCE(
            receiver.identity_verified,
            false
        )

    FROM ledger AS t

    LEFT JOIN identities AS payer
        ON payer.member_id = t.from_member_id

    LEFT JOIN identities AS receiver
        ON receiver.member_id = t.to_member_id

    ORDER BY t.transfer_key COLLATE "C";

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_authoritative_ledger"(p_bill_id text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_calculate(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
    v_settlements jsonb;
BEGIN

    v_result :=
        fairshare_private.fin_v2_calculate_bill(
            p_data
        );

    -- Incomplete results must never expose settlements.

    IF v_result->>'status' = 'incomplete' THEN

        RETURN v_result || jsonb_build_object(
            'settlements', NULL::jsonb
        );

    END IF;

    IF v_result->>'status'
        IS DISTINCT FROM 'complete'
    OR v_result->'monetaryValid'
        IS DISTINCT FROM 'true'::jsonb
    OR v_result->'issues'
        IS DISTINCT FROM '[]'::jsonb
    OR jsonb_typeof(v_result->'totals')
        IS DISTINCT FROM 'object'
    OR jsonb_typeof(v_result->'memberBreakdowns')
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION
            'Invalid complete financial result'
            USING ERRCODE = '22000';
    END IF;

    v_settlements :=
        fairshare_private.fin_v2_settle(
            v_result->'memberBreakdowns'
        );

    RETURN v_result || jsonb_build_object(
        'settlements', v_settlements
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_calculate"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_calculate_bill(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_input jsonb;
    v_validation jsonb;

    v_currency text;
    v_mode text;
    v_tax_base text;
    v_scale integer;
    v_status text;
    v_monetary_valid boolean;

    v_expenses jsonb;
    v_expense jsonb;
    v_expense_totals jsonb;
    v_expense_members jsonb;

    v_member_ids text[];
    v_member_count integer;
    v_member jsonb;
    v_member_id text;
    v_index integer;

    v_subtotal numeric := 0;
    v_service numeric := 0;
    v_tax numeric := 0;
    v_total numeric := 0;

    v_subtotals numeric[];
    v_services numeric[];
    v_taxes numeric[];
    v_paid_amounts numeric[];

    v_owed numeric;
    v_paid numeric;
    v_net numeric;

    v_totals jsonb := NULL;
    v_breakdowns jsonb := NULL;

BEGIN

    -- 1. Guard resource usage before projection.

    PERFORM fairshare_private.fin_v2_guard_resources(
        p_data
    );


    -- 2. Project the persisted document.

    v_input :=
        fairshare_private.fin_v2_project_bill(
            p_data
        );

    v_currency := v_input->>'currency';
    v_mode := v_input->>'mode';
    v_tax_base := v_input->>'taxBase';

    v_scale :=
        fairshare_private.fin_v2_currency_scale(
            v_currency
        );


    -- 3. Semantic validation.

    v_validation :=
        fairshare_private.fin_v2_validate(
            v_input
        );

    v_status := v_validation->>'status';

    v_monetary_valid :=
        (v_validation->>'monetaryValid')::boolean;


    -- 4. Select only the active financial mode.

    IF v_mode = 'SINGLE' THEN

        v_expenses := jsonb_build_array(
            v_input->'single'
        );

    ELSE

        v_expenses := v_input->'expenses';

    END IF;


    -- 5. Calculate totals only when monetary inputs
    -- are valid.

    IF v_monetary_valid IS TRUE THEN

        FOR v_expense IN
            SELECT value
            FROM jsonb_array_elements(v_expenses)
        LOOP
            v_expense_totals :=
                fairshare_private.fin_v2_expense_totals(
                    v_expense,
                    v_currency,
                    v_tax_base
                );

            v_subtotal := v_subtotal +
                (v_expense_totals->>'subtotal')::numeric;

            v_service := v_service +
                (v_expense_totals->>'service')::numeric;

            v_tax := v_tax +
                (v_expense_totals->>'tax')::numeric;

            v_total := v_total +
                (v_expense_totals->>'total')::numeric;

            -- All expense totals are nonnegative.
            -- Reject overflow before member allocation.

            PERFORM fairshare_private.fin_v2_guard_total(
                v_currency,
                v_total
            );
        END LOOP;


        -- Also validate the empty Timeline case.

        PERFORM fairshare_private.fin_v2_guard_total(
            v_currency,
            v_total
        );

        IF v_subtotal + v_service + v_tax <> v_total
        THEN
            RAISE EXCEPTION
                'Bill totals conservation failed'
                USING ERRCODE = '22000';
        END IF;

        v_totals := jsonb_build_object(
            'subtotal',
                fairshare_private.fin_v2_minor_text(
                    v_subtotal
                ),
            'service',
                fairshare_private.fin_v2_minor_text(
                    v_service
                ),
            'tax',
                fairshare_private.fin_v2_minor_text(
                    v_tax
                ),
            'total',
                fairshare_private.fin_v2_minor_text(
                    v_total
                )
        );

    END IF;


    -- 6. Member allocation is permitted only
    -- after successful semantic validation.

    IF v_status = 'complete'
       AND v_monetary_valid IS TRUE
    THEN

        SELECT COALESCE(
            array_agg(
                value ORDER BY
                fairshare_private.fin_v2_member_sort_key(
                    value
                )
            ),
            ARRAY[]::text[]
        )
        INTO v_member_ids
        FROM jsonb_array_elements_text(
            v_input->'memberIds'
        );

        v_member_count := cardinality(v_member_ids);

        v_subtotals := array_fill(
            0::numeric, ARRAY[v_member_count]
        );

        v_services := array_fill(
            0::numeric, ARRAY[v_member_count]
        );

        v_taxes := array_fill(
            0::numeric, ARRAY[v_member_count]
        );

        v_paid_amounts := array_fill(
            0::numeric, ARRAY[v_member_count]
        );

        v_breakdowns := '[]'::jsonb;


        -- Aggregate each expense independently.
        -- Different expenses may have different payers.

        FOR v_expense IN
            SELECT value
            FROM jsonb_array_elements(v_expenses)
        LOOP

            v_expense_members :=
                fairshare_private.fin_v2_expense_members(
                    v_expense,
                    v_currency,
                    v_tax_base,
                    v_member_ids
                );

            FOR v_member IN
                SELECT value
                FROM jsonb_array_elements(
                    v_expense_members
                )
            LOOP

                v_member_id :=
                    v_member->>'memberId';

                v_index := array_position(
                    v_member_ids COLLATE "C",
                    v_member_id
                );

                IF v_index IS NULL THEN
                    RAISE EXCEPTION
                        'Unknown aggregated member'
                        USING ERRCODE = '22000';
                END IF;

                v_subtotals[v_index] :=
                    v_subtotals[v_index] +
                    (v_member->>'subtotal')::numeric;

                v_services[v_index] :=
                    v_services[v_index] +
                    (v_member->>'service')::numeric;

                v_taxes[v_index] :=
                    v_taxes[v_index] +
                    (v_member->>'tax')::numeric;

                v_paid_amounts[v_index] :=
                    v_paid_amounts[v_index] +
                    (v_member->>'paid')::numeric;

            END LOOP;

        END LOOP;


        -- 7. Build deterministic bill member breakdowns.

        FOR v_index IN 1..v_member_count
        LOOP

            v_owed :=
                v_subtotals[v_index] +
                v_services[v_index] +
                v_taxes[v_index];

            v_paid := v_paid_amounts[v_index];
            v_net := v_paid - v_owed;

            v_breakdowns :=
                v_breakdowns || jsonb_build_array(
                    jsonb_build_object(
                        'memberId',
                            v_member_ids[v_index],

                        'subtotal',
                            fairshare_private.fin_v2_minor_text(
                                v_subtotals[v_index]
                            ),

                        'service',
                            fairshare_private.fin_v2_minor_text(
                                v_services[v_index]
                            ),

                        'tax',
                            fairshare_private.fin_v2_minor_text(
                                v_taxes[v_index]
                            ),

                        'owed',
                            fairshare_private.fin_v2_minor_text(
                                v_owed
                            ),

                        'paid',
                            fairshare_private.fin_v2_minor_text(
                                v_paid
                            ),

                        'net',
                            fairshare_private.fin_v2_minor_text(
                                v_net
                            )
                    )
                );

        END LOOP;


        -- 8. Bill-level financial conservation.

        IF (
            SELECT COALESCE(sum(value), 0)
            FROM unnest(v_subtotals) AS t(value)
        ) <> v_subtotal

        OR (
            SELECT COALESCE(sum(value), 0)
            FROM unnest(v_services) AS t(value)
        ) <> v_service

        OR (
            SELECT COALESCE(sum(value), 0)
            FROM unnest(v_taxes) AS t(value)
        ) <> v_tax

        OR (
            SELECT COALESCE(sum(value), 0)
            FROM unnest(v_paid_amounts) AS t(value)
        ) <> v_total

        OR (
            SELECT COALESCE(
                sum((value->>'owed')::numeric), 0
            )
            FROM jsonb_array_elements(v_breakdowns)
        ) <> v_total

        OR (
            SELECT COALESCE(
                sum((value->>'net')::numeric), 0
            )
            FROM jsonb_array_elements(v_breakdowns)
        ) <> 0

        THEN
            RAISE EXCEPTION
                'Bill member conservation failed'
                USING ERRCODE = '22000';
        END IF;

    END IF;


    -- 9. Return the internal calculation result.
    -- Settlements are deliberately not generated yet.

    RETURN jsonb_build_object(
        'calculationVersion',
            'fairshare-financial-v2.0.0',

        'currency', v_currency,
        'scale', v_scale,
        'mode', v_mode,
        'taxBase', v_tax_base,
        'status', v_status,
        'monetaryValid', v_monetary_valid,
        'totals', v_totals,
        'memberBreakdowns', v_breakdowns,
        'settlements', NULL::jsonb,
        'issues', v_validation->'issues'
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_calculate_bill"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_calculate_strict(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_input jsonb;
    v_expenses jsonb;
    v_expense jsonb;
    v_item jsonb;

    v_mode text;
    v_path text;
    v_field text;

    v_expense_index integer := 0;
    v_item_index integer;
BEGIN

    PERFORM fairshare_private.fin_v2_guard_resources(
        p_data
    );

    v_input :=
        fairshare_private.fin_v2_project_bill(
            p_data
        );

    v_mode := v_input->>'mode';

    IF v_mode = 'SINGLE' THEN
        v_expenses := jsonb_build_array(
            v_input->'single'
        );
    ELSE
        v_expenses := v_input->'expenses';
    END IF;


    -- Validate active financial fields only.

    FOR v_expense IN
        SELECT value
        FROM jsonb_array_elements(v_expenses)
    LOOP

        v_path := CASE
            WHEN v_mode = 'SINGLE'
            THEN 'single'
            ELSE format(
                'expenses[%s]',
                v_expense_index
            )
        END;


        -- Service and tax rates must be decimal strings.

        FOREACH v_field IN ARRAY
            ARRAY['servicePercent', 'taxPercent']
        LOOP

            IF jsonb_typeof(
                v_expense->v_field
            ) IS DISTINCT FROM 'string'
            THEN
                RAISE EXCEPTION
                    'DECIMAL_TRANSPORT_REQUIRED: %.%',
                    v_path,
                    v_field
                    USING ERRCODE = '22023';
            END IF;

        END LOOP;


        -- Item price and quantity must be decimal strings.

        v_item_index := 0;

        FOR v_item IN
            SELECT value
            FROM jsonb_array_elements(
                v_expense->'items'
            )
        LOOP

            FOREACH v_field IN ARRAY
                ARRAY['price', 'quantity']
            LOOP

                IF jsonb_typeof(
                    v_item->v_field
                ) IS DISTINCT FROM 'string'
                THEN
                    RAISE EXCEPTION
                        'DECIMAL_TRANSPORT_REQUIRED: %.items[%].%',
                        v_path,
                        v_item_index,
                        v_field
                        USING ERRCODE = '22023';
                END IF;

            END LOOP;

            v_item_index := v_item_index + 1;

        END LOOP;

        v_expense_index := v_expense_index + 1;

    END LOOP;


    -- Delegate all grammar validation, rounding,
    -- allocation and settlement to the existing engine.

    RETURN fairshare_private.fin_v2_calculate_wire(
        p_data
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_calculate_strict"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_calculate_wire(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
    v_input jsonb;
    v_expenses jsonb;

    v_scale integer;
    v_item_count integer;

    v_tax_policy jsonb;
    v_totals jsonb;
    v_members jsonb;

BEGIN

    -- Use the verified calculation engine.

    v_result :=
        fairshare_private.fin_v2_calculate(p_data);

    v_input :=
        fairshare_private.fin_v2_project_bill(p_data);


    -- Convert decimal places to minor-unit multiplier.

    v_scale := CASE v_result->>'scale'
        WHEN '0' THEN 1
        WHEN '2' THEN 100
    END;

    IF v_scale IS NULL
       OR v_scale IS DISTINCT FROM (
           CASE v_result->>'currency'
               WHEN 'VND' THEN 1
               WHEN 'RUB' THEN 100
           END
       )
    THEN
        RAISE EXCEPTION 'Currency scale mismatch'
            USING ERRCODE = '22000';
    END IF;


    -- Select only the active financial mode.

    IF v_input->>'mode' = 'SINGLE' THEN

        v_expenses := jsonb_build_array(
            v_input->'single'
        );

    ELSE

        v_expenses := v_input->'expenses';

    END IF;


    -- Preserve expense order and effective VAT policy.

    SELECT jsonb_build_object(
        'defaultBase', v_input->'taxBase',

        'expenses', COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'expenseId', e.value->'id',
                    'taxBase', COALESCE(
                        e.value->'taxBase',
                        v_input->'taxBase'
                    )
                )
                ORDER BY e.ordinality
            ),
            '[]'::jsonb
        )
    )
    INTO v_tax_policy
    FROM jsonb_array_elements(v_expenses)
        WITH ORDINALITY AS e(value, ordinality);


    -- Count items only in the active mode.

    SELECT COALESCE(
        sum(jsonb_array_length(value->'items')),
        0
    )::integer
    INTO v_item_count
    FROM jsonb_array_elements(v_expenses);


    -- Preserve unavailable totals as null.

    IF jsonb_typeof(v_result->'totals') = 'object'
    THEN

        v_totals :=
            (v_result->'totals')
            || jsonb_build_object(
                'itemCount', v_item_count
            );

    ELSIF v_result->'totals' = 'null'::jsonb
    THEN

        v_totals := 'null'::jsonb;

    ELSE

        RAISE EXCEPTION 'Invalid financial totals'
            USING ERRCODE = '22000';

    END IF;


    -- Serialize complete member ledgers only.

    IF v_result->>'status' = 'complete' THEN

        IF jsonb_typeof(
            v_result->'memberBreakdowns'
        ) IS DISTINCT FROM 'array'
        THEN
            RAISE EXCEPTION 'Invalid member ledger'
                USING ERRCODE = '22000';
        END IF;

        SELECT COALESCE(
            jsonb_agg(
                (m.value - 'net')
                || jsonb_build_object(
                    'netBalance', m.value->'net'
                )
                ORDER BY m.ordinality
            ),
            '[]'::jsonb
        )
        INTO v_members
        FROM jsonb_array_elements(
            v_result->'memberBreakdowns'
        ) WITH ORDINALITY AS m(value, ordinality);

    ELSIF v_result->>'status' = 'incomplete' THEN

        v_members := 'null'::jsonb;

    ELSE

        RAISE EXCEPTION 'Invalid financial status'
            USING ERRCODE = '22000';

    END IF;


    -- Exact TypeScript wire contract.
    -- All monetary fields remain minor-unit strings.

    RETURN jsonb_build_object(

        'calculationVersion',
            v_result->'calculationVersion',

        'currency',
            v_result->'currency',

        'minorUnitScale',
            v_scale,

        'status',
            v_result->'status',

        'taxPolicy',
            v_tax_policy,

        'roundingPolicy',
            'LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID',

        'totals',
            v_totals,

        'memberBreakdowns',
            v_members,

        'settlements',
            CASE
                WHEN v_result->>'status' = 'complete'
                THEN v_result->'settlements'
                ELSE 'null'::jsonb
            END,

        'issues',
            v_result->'issues'
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_calculate_wire"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_check_decimal(p_value jsonb, p_path text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
    BEGIN
        IF p_value IS NULL THEN
            RAISE EXCEPTION 'Missing decimal'
                USING ERRCODE = '22023';
        END IF;

        PERFORM *
        FROM fairshare_private.fin_v2_parse_decimal(
            p_value
        );

        RETURN '[]'::jsonb;

    EXCEPTION
        WHEN SQLSTATE '22023' THEN
            RETURN jsonb_build_array(
                jsonb_build_object(
                    'code', 'INVALID_DECIMAL',
                    'path', p_path,
                    'message',
                    'Expected a finite nonnegative decimal '
                    '(128 characters, exponent/scale up to 100); '
                    'numbers above MAX_SAFE_INTEGER require strings.'
                )
            );
    END;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_check_decimal"(p_value jsonb, p_path text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_check_ids(p_ids jsonb, p_path text, p_known text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_row record;
    v_id text;
    v_path text;
    v_code text;
    v_message text;
    v_seen text[] := ARRAY[]::text[];
    v_issues jsonb := '[]'::jsonb;
BEGIN
    IF jsonb_typeof(p_ids) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid ID validation input'
            USING ERRCODE = '22023';
    END IF;

    FOR v_row IN
        SELECT value, ordinality
        FROM jsonb_array_elements(p_ids)
            WITH ORDINALITY
    LOOP
        v_id := v_row.value #>> '{}';

        v_path := p_path ||
            '[' || (v_row.ordinality - 1)::text || ']';

        v_code := NULL;
        v_message := NULL;

        IF jsonb_typeof(v_row.value)
                IS DISTINCT FROM 'string'
           OR v_id IS NULL
           OR btrim(
                v_id,
                chr(9) || chr(10) || chr(11) ||
                chr(12) || chr(13) || chr(32) ||
                chr(160) || chr(5760) ||
                chr(8192) || chr(8193) ||
                chr(8194) || chr(8195) ||
                chr(8196) || chr(8197) ||
                chr(8198) || chr(8199) ||
                chr(8200) || chr(8201) ||
                chr(8202) || chr(8232) ||
                chr(8233) || chr(8239) ||
                chr(8287) || chr(12288) ||
                chr(65279)
           ) = ''
        THEN
            v_code := 'INVALID_ID';
            v_message := 'ID must be a nonempty string.';

        ELSIF v_id COLLATE "C" = ANY(v_seen) THEN
            v_code := 'DUPLICATE_ID';
            v_message := 'Duplicate ID: ' || v_id;

        ELSIF p_known IS NOT NULL
          AND NOT (
              v_id COLLATE "C" = ANY(p_known)
          )
        THEN
            v_code := 'UNKNOWN_MEMBER';
            v_message := 'Member is not declared: ' || v_id;
        END IF;

        IF v_code IS NOT NULL THEN
            v_issues := v_issues || jsonb_build_array(
                jsonb_build_object(
                    'code', v_code,
                    'path', v_path,
                    'message', v_message
                )
            );
        END IF;

        v_seen := array_append(v_seen, v_id);
    END LOOP;

    RETURN v_issues;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_check_ids"(p_ids jsonb, p_path text, p_known text[]) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_classify_payment_state(p_report_exists boolean, p_report_matches boolean, p_payer_reported boolean, p_receiver_confirmed boolean, p_historical_payment boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_status text;
    v_source text;
    v_locked boolean := false;
    v_historical boolean := false;
    v_reason text := NULL;

BEGIN

    IF p_report_exists IS NULL
       OR p_report_matches IS NULL
       OR p_payer_reported IS NULL
       OR p_receiver_confirmed IS NULL
       OR p_historical_payment IS NULL
    THEN
        RAISE EXCEPTION 'Invalid payment state input'
            USING ERRCODE = '22023';
    END IF;


    IF NOT p_report_exists AND (
        p_report_matches
        OR p_payer_reported
        OR p_receiver_confirmed
    ) THEN
        RAISE EXCEPTION 'Inconsistent payment report'
            USING ERRCODE = '22023';
    END IF;


    v_source := CASE
        WHEN p_report_exists THEN 'v2'
        ELSE 'none'
    END;


    -- Never attribute mismatched reports
    -- to the current financial transfer.

    IF p_report_exists
       AND NOT p_report_matches
    THEN

        v_status := 'legacy_locked';
        v_locked := true;
        v_historical := true;
        v_reason := 'payment_report_mismatch';


    ELSIF p_receiver_confirmed
          AND NOT p_payer_reported
    THEN

        v_status := 'legacy_locked';
        v_locked := true;
        v_historical := true;
        v_reason := 'invalid_payment_state';


    ELSE

        v_status := CASE

            WHEN p_receiver_confirmed
                THEN 'confirmed'

            WHEN p_payer_reported
                THEN 'reported'

            ELSE 'pending'

        END;

    END IF;


    -- Historical payments must not be
    -- silently interpreted as unpaid.

    IF p_historical_payment THEN

        v_locked := true;
        v_historical := true;

        IF v_status = 'pending' THEN
            v_status := 'legacy_locked';
        END IF;

        v_reason := COALESCE(
            v_reason,
            'historical_payment_reconciliation'
        );

    END IF;


    RETURN jsonb_build_object(
        'status', v_status,
        'source', v_source,
        'locked', v_locked,
        'historicalReviewRequired', v_historical,
        'lockReason', v_reason
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_classify_payment_state"(p_report_exists boolean, p_report_matches boolean, p_payer_reported boolean, p_receiver_confirmed boolean, p_historical_payment boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_currency_scale(p_currency text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
BEGIN
    CASE p_currency
        WHEN 'VND' THEN RETURN 0;
        WHEN 'RUB' THEN RETURN 2;
        ELSE
            RAISE EXCEPTION 'Unsupported financial currency'
                USING ERRCODE = '22023';
    END CASE;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_currency_scale"(p_currency text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_expense_members(p_expense jsonb, p_currency text, p_default_tax_base text, p_member_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_scale integer;
    v_totals jsonb;
    v_item jsonb;

    v_line_minor numeric;
    v_assigned_ids text[];
    v_equal_weights numeric[];

    v_allocation record;
    v_member_id text;
    v_index integer;

    v_member_count integer;
    v_payer_id text;

    v_subtotals numeric[];
    v_services numeric[];
    v_taxes numeric[];

    v_owed numeric;
    v_paid numeric;
    v_net numeric;

    v_total_minor numeric;
    v_service_minor numeric;
    v_tax_minor numeric;

    v_result jsonb := '[]'::jsonb;
BEGIN
    -- Internal contract:
    -- Only call after successful semantic validation.

    IF p_member_ids IS NULL
       OR jsonb_typeof(p_expense)
           IS DISTINCT FROM 'object'
    THEN
        RAISE EXCEPTION 'Invalid member allocation input'
            USING ERRCODE = '22023';
    END IF;

    v_member_count := cardinality(p_member_ids);

    IF v_member_count = 0
       OR array_ndims(p_member_ids)
           IS DISTINCT FROM 1
       OR array_lower(p_member_ids, 1)
           IS DISTINCT FROM 1
    THEN
        RAISE EXCEPTION 'Invalid member catalog'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(p_member_ids) AS m(id)
        WHERE id IS NULL OR id = ''
    ) OR (
        SELECT count(DISTINCT id COLLATE "C")
        FROM unnest(p_member_ids) AS m(id)
    ) <> v_member_count
    THEN
        RAISE EXCEPTION 'Invalid member identities'
            USING ERRCODE = '22023';
    END IF;

    v_payer_id := p_expense->>'payerId';

    IF v_payer_id IS NULL
       OR NOT (
           v_payer_id COLLATE "C" = ANY(p_member_ids)
       )
    THEN
        RAISE EXCEPTION 'Invalid expense payer'
            USING ERRCODE = '22023';
    END IF;

    IF p_currency IS NULL THEN
        RAISE EXCEPTION 'Missing currency'
            USING ERRCODE = '22023';
    END IF;

    v_scale := CASE
        fairshare_private.fin_v2_currency_scale(
            p_currency
        )
        WHEN 0 THEN 1
        WHEN 2 THEN 100
    END;

    v_totals :=
        fairshare_private.fin_v2_expense_totals(
            p_expense,
            p_currency,
            p_default_tax_base
        );

    v_total_minor :=
        (v_totals->>'total')::numeric;

    v_service_minor :=
        (v_totals->>'service')::numeric;

    v_tax_minor :=
        (v_totals->>'tax')::numeric;

    v_subtotals :=
        array_fill(0::numeric, ARRAY[v_member_count]);

    v_services :=
        array_fill(0::numeric, ARRAY[v_member_count]);

    v_taxes :=
        array_fill(0::numeric, ARRAY[v_member_count]);


    -- Allocate each rounded item independently.

    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_expense->'items')
    LOOP
        IF jsonb_typeof(
            v_item->'assignedMemberIds'
        ) IS DISTINCT FROM 'array'
        THEN
            RAISE EXCEPTION 'Invalid item assignments'
                USING ERRCODE = '22023';
        END IF;

        IF jsonb_array_length(
            v_item->'assignedMemberIds'
        ) = 0
        THEN
            RAISE EXCEPTION 'Unassigned item'
                USING ERRCODE = '22023';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(
                v_item->'assignedMemberIds'
            ) AS a(value)
            WHERE jsonb_typeof(a.value)
                IS DISTINCT FROM 'string'
        ) THEN
            RAISE EXCEPTION 'Invalid assignment ID'
                USING ERRCODE = '22023';
        END IF;

        SELECT array_agg(value ORDER BY ordinality)
        INTO v_assigned_ids
        FROM jsonb_array_elements_text(
            v_item->'assignedMemberIds'
        ) WITH ORDINALITY;

        IF EXISTS (
            SELECT 1
            FROM unnest(v_assigned_ids) AS a(id)
            WHERE NOT (
                a.id COLLATE "C" = ANY(p_member_ids)
            )
        ) THEN
            RAISE EXCEPTION 'Unknown assigned member'
                USING ERRCODE = '22023';
        END IF;

        v_line_minor :=
            fairshare_private.fin_v2_line_minor(
                v_item->'price',
                v_item->'quantity',
                v_scale
            );

        v_equal_weights := array_fill(
            1::numeric,
            ARRAY[cardinality(v_assigned_ids)]
        );

        FOR v_allocation IN
            SELECT *
            FROM fairshare_private.fin_v2_allocate(
                v_line_minor,
                v_assigned_ids,
                v_equal_weights
            )
        LOOP
            v_index := array_position(
                p_member_ids COLLATE "C",
                v_allocation.member_id
            );

            v_subtotals[v_index] :=
                v_subtotals[v_index] +
                v_allocation.amount_minor;
        END LOOP;
    END LOOP;


    -- Allocate service fee proportionally
    -- to the allocated member subtotals.

    FOR v_allocation IN
        SELECT *
        FROM fairshare_private.fin_v2_allocate(
            v_service_minor,
            p_member_ids,
            v_subtotals
        )
    LOOP
        v_index := array_position(
            p_member_ids COLLATE "C",
            v_allocation.member_id
        );

        v_services[v_index] :=
            v_allocation.amount_minor;
    END LOOP;


    -- Allocate VAT proportionally
    -- to the allocated member subtotals.

    FOR v_allocation IN
        SELECT *
        FROM fairshare_private.fin_v2_allocate(
            v_tax_minor,
            p_member_ids,
            v_subtotals
        )
    LOOP
        v_index := array_position(
            p_member_ids COLLATE "C",
            v_allocation.member_id
        );

        v_taxes[v_index] :=
            v_allocation.amount_minor;
    END LOOP;


    -- Build deterministic member breakdowns.

    FOR v_member_id IN
        SELECT id
        FROM unnest(p_member_ids) AS m(id)
        ORDER BY
            fairshare_private.fin_v2_member_sort_key(id)
    LOOP
        v_index := array_position(
            p_member_ids COLLATE "C",
            v_member_id
        );

        v_owed :=
            v_subtotals[v_index] +
            v_services[v_index] +
            v_taxes[v_index];

        v_paid := CASE
            WHEN v_member_id COLLATE "C" = v_payer_id
            THEN v_total_minor
            ELSE 0::numeric
        END;

        v_net := v_paid - v_owed;

        v_result := v_result || jsonb_build_array(
            jsonb_build_object(
                'memberId', v_member_id,

                'subtotal',
                    fairshare_private.fin_v2_minor_text(
                        v_subtotals[v_index]
                    ),

                'service',
                    fairshare_private.fin_v2_minor_text(
                        v_services[v_index]
                    ),

                'tax',
                    fairshare_private.fin_v2_minor_text(
                        v_taxes[v_index]
                    ),

                'owed',
                    fairshare_private.fin_v2_minor_text(
                        v_owed
                    ),

                'paid',
                    fairshare_private.fin_v2_minor_text(
                        v_paid
                    ),

                'net',
                    fairshare_private.fin_v2_minor_text(
                        v_net
                    )
            )
        );
    END LOOP;


    -- Internal conservation assertions.

    IF (
        SELECT COALESCE(sum(value), 0)
        FROM unnest(v_subtotals) AS t(value)
    ) <> (v_totals->>'subtotal')::numeric

    OR (
        SELECT COALESCE(sum(value), 0)
        FROM unnest(v_services) AS t(value)
    ) <> v_service_minor

    OR (
        SELECT COALESCE(sum(value), 0)
        FROM unnest(v_taxes) AS t(value)
    ) <> v_tax_minor

    OR (
        SELECT COALESCE(
            sum((value->>'owed')::numeric), 0
        )
        FROM jsonb_array_elements(v_result)
    ) <> v_total_minor

    OR (
        SELECT COALESCE(
            sum((value->>'paid')::numeric), 0
        )
        FROM jsonb_array_elements(v_result)
    ) <> v_total_minor

    OR (
        SELECT COALESCE(
            sum((value->>'net')::numeric), 0
        )
        FROM jsonb_array_elements(v_result)
    ) <> 0

    THEN
        RAISE EXCEPTION
            'Financial allocation conservation failed'
            USING ERRCODE = '22000';
    END IF;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_expense_members"(p_expense jsonb, p_currency text, p_default_tax_base text, p_member_ids text[]) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_expense_totals(p_expense jsonb, p_currency text, p_default_tax_base text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_scale integer;
    v_tax_base text;

    v_item jsonb;
    v_item_count integer := 0;

    v_subtotal numeric := 0;
    v_service numeric := 0;
    v_taxable numeric := 0;
    v_tax numeric := 0;
    v_total numeric := 0;

    v_service_n numeric;
    v_service_d numeric;

    v_tax_n numeric;
    v_tax_d numeric;
BEGIN
    -- Internal contract:
    -- Expense originates from financial projection.
    -- Monetary validation must succeed before use.

    IF jsonb_typeof(p_expense)
        IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_expense->'items')
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Invalid projected expense'
            USING ERRCODE = '22023';
    END IF;

    IF p_currency IS NULL THEN
        RAISE EXCEPTION 'Missing financial currency'
            USING ERRCODE = '22023';
    END IF;

    v_scale := CASE
        fairshare_private.fin_v2_currency_scale(
            p_currency
        )
        WHEN 0 THEN 1
        WHEN 2 THEN 100
    END;

    IF COALESCE(p_default_tax_base, '') NOT IN (
        'SUBTOTAL',
        'SUBTOTAL_PLUS_SERVICE'
    ) THEN
        RAISE EXCEPTION 'Invalid default VAT policy'
            USING ERRCODE = '22023';
    END IF;

    v_tax_base := CASE
        WHEN p_expense ? 'taxBase'
        THEN p_expense->>'taxBase'
        ELSE p_default_tax_base
    END;

    IF COALESCE(v_tax_base, '') NOT IN (
        'SUBTOTAL',
        'SUBTOTAL_PLUS_SERVICE'
    ) THEN
        RAISE EXCEPTION 'Invalid expense VAT policy'
            USING ERRCODE = '22023';
    END IF;

    IF p_expense->'servicePercent' IS NULL
       OR p_expense->'taxPercent' IS NULL
    THEN
        RAISE EXCEPTION 'Missing expense rates'
            USING ERRCODE = '22023';
    END IF;

    SELECT numerator, denominator
    INTO STRICT v_service_n, v_service_d
    FROM fairshare_private.fin_v2_parse_decimal(
        p_expense->'servicePercent'
    );

    SELECT numerator, denominator
    INTO STRICT v_tax_n, v_tax_d
    FROM fairshare_private.fin_v2_parse_decimal(
        p_expense->'taxPercent'
    );


    -- Round every item independently to minor units.

    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(
            p_expense->'items'
        )
    LOOP
        v_subtotal := v_subtotal +
            fairshare_private.fin_v2_line_minor(
                v_item->'price',
                v_item->'quantity',
                v_scale
            );

        v_item_count := v_item_count + 1;
    END LOOP;


    -- Service fee is calculated from rounded subtotal.

    v_service :=
        fairshare_private.fin_v2_round_half_up(
            v_subtotal * v_service_n,
            100 * v_service_d
        );


    -- VAT policy is explicit.

    v_taxable := v_subtotal;

    IF v_tax_base = 'SUBTOTAL_PLUS_SERVICE' THEN
        v_taxable := v_taxable + v_service;
    END IF;

    v_tax :=
        fairshare_private.fin_v2_round_half_up(
            v_taxable * v_tax_n,
            100 * v_tax_d
        );


    -- Exact total.

    v_total :=
        v_subtotal + v_service + v_tax;


    -- JSON amounts are serialized as minor-unit strings.

    RETURN jsonb_build_object(
        'subtotal',
            fairshare_private.fin_v2_minor_text(
                v_subtotal
            ),
        'service',
            fairshare_private.fin_v2_minor_text(
                v_service
            ),
        'tax',
            fairshare_private.fin_v2_minor_text(
                v_tax
            ),
        'total',
            fairshare_private.fin_v2_minor_text(
                v_total
            ),
        'itemCount',
            v_item_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_expense_totals"(p_expense jsonb, p_currency text, p_default_tax_base text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_guard_resources(p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_member_count integer;
    v_expense_count integer;
    v_item_count integer := 0;
    v_members jsonb;
    v_timeline_members jsonb;
    v_expenses jsonb;
    v_expense jsonb;
    v_items jsonb;
    v_item jsonb;

    c_max_document_bytes CONSTANT integer := 2097152;
    c_max_members CONSTANT integer := 80;
    c_max_expenses CONSTANT integer := 800;
    c_max_items CONSTANT integer := 800;
BEGIN
    IF jsonb_typeof(p_data)
        IS DISTINCT FROM 'object'
    THEN
        RAISE EXCEPTION 'Invalid financial document'
            USING ERRCODE = '22023';
    END IF;

    -- Limit the serialized input size before projection.

    IF octet_length(p_data::text)
        > c_max_document_bytes
    THEN
        RAISE EXCEPTION 'RESOURCE_LIMIT: document size'
            USING ERRCODE = '22023';
    END IF;

    v_members := p_data->'members';
    v_timeline_members := p_data->'timelineMembers';

    -- Limit each catalog before merging.

    IF jsonb_typeof(v_members) = 'array'
       AND jsonb_array_length(v_members) > c_max_members
    THEN
        RAISE EXCEPTION 'RESOURCE_LIMIT: members'
            USING ERRCODE = '22023';
    END IF;

    IF jsonb_typeof(v_timeline_members) = 'array'
       AND jsonb_array_length(v_timeline_members)
           > c_max_members
    THEN
        RAISE EXCEPTION 'RESOURCE_LIMIT: timelineMembers'
            USING ERRCODE = '22023';
    END IF;

    -- Count unique IDs across both catalogs.
    -- Duplicate ID validation remains separate.

    SELECT count(DISTINCT member_id COLLATE "C")
    INTO v_member_count
    FROM (
        SELECT value->>'id' AS member_id
        FROM jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(v_members) = 'array'
                THEN v_members
                ELSE '[]'::jsonb
            END
        )

        UNION ALL

        SELECT value->>'id' AS member_id
        FROM jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(v_timeline_members) = 'array'
                THEN v_timeline_members
                ELSE '[]'::jsonb
            END
        )
    ) AS catalog;

    IF v_member_count > c_max_members THEN
        RAISE EXCEPTION 'RESOURCE_LIMIT: merged members'
            USING ERRCODE = '22023';
    END IF;

    -- Only inspect the active financial mode.

    IF p_data->>'mode' = 'SINGLE' THEN

        v_expenses := jsonb_build_array(
            jsonb_build_object(
                'items', p_data->'items'
            )
        );

    ELSIF p_data->>'mode' = 'TIMELINE' THEN

        v_expenses := p_data->'expenses';

    ELSE
        -- Mode validation belongs to projection.
        RETURN;
    END IF;

    IF jsonb_typeof(v_expenses)
        IS DISTINCT FROM 'array'
    THEN
        RETURN;
    END IF;

    v_expense_count :=
        jsonb_array_length(v_expenses);

    IF v_expense_count > c_max_expenses THEN
        RAISE EXCEPTION 'RESOURCE_LIMIT: expenses'
            USING ERRCODE = '22023';
    END IF;

    FOR v_expense IN
        SELECT value
        FROM jsonb_array_elements(v_expenses)
    LOOP

        IF jsonb_typeof(
            v_expense->'participantIds'
        ) = 'array'
        THEN
            IF jsonb_array_length(
                v_expense->'participantIds'
            ) > c_max_members
            THEN
                RAISE EXCEPTION
                    'RESOURCE_LIMIT: participants'
                    USING ERRCODE = '22023';
            END IF;
        END IF;

        v_items := v_expense->'items';

        IF jsonb_typeof(v_items)
            IS DISTINCT FROM 'array'
        THEN
            CONTINUE;
        END IF;

        v_item_count := v_item_count +
            jsonb_array_length(v_items);

        IF v_item_count > c_max_items THEN
            RAISE EXCEPTION 'RESOURCE_LIMIT: items'
                USING ERRCODE = '22023';
        END IF;

        FOR v_item IN
            SELECT value
            FROM jsonb_array_elements(v_items)
        LOOP
            IF jsonb_typeof(
                v_item->'assignedMemberIds'
            ) = 'array'
            THEN
                IF jsonb_array_length(
                    v_item->'assignedMemberIds'
                ) > c_max_members
                THEN
                    RAISE EXCEPTION
                        'RESOURCE_LIMIT: assignments'
                        USING ERRCODE = '22023';
                END IF;
            END IF;
        END LOOP;
    END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_guard_resources"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_guard_total(p_currency text, p_total_minor numeric)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_scale integer;
    v_max_minor numeric;
BEGIN
    IF p_currency IS NULL
       OR p_total_minor IS NULL
    THEN
        RAISE EXCEPTION 'Missing financial total'
            USING ERRCODE = '22023';
    END IF;

    v_scale :=
        fairshare_private.fin_v2_currency_scale(
            p_currency
        );

    IF p_total_minor::text IN (
        'NaN', 'Infinity', '-Infinity'
    )
       OR p_total_minor < 0
       OR trunc(p_total_minor) <> p_total_minor
    THEN
        RAISE EXCEPTION 'Invalid financial total'
            USING ERRCODE = '22023';
    END IF;

    v_max_minor := 1000000000000::numeric *
        CASE v_scale
            WHEN 0 THEN 1::numeric
            WHEN 2 THEN 100::numeric
        END;

    IF p_total_minor > v_max_minor THEN
        RAISE EXCEPTION 'FINANCIAL_LIMIT: total'
            USING ERRCODE = '22023';
    END IF;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_guard_total"(p_currency text, p_total_minor numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_line_minor(p_price jsonb, p_quantity jsonb, p_scale integer)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_price_n numeric;
    v_price_d numeric;

    v_quantity_n numeric;
    v_quantity_d numeric;
BEGIN
    IF p_scale IS NULL
       OR p_scale NOT IN (1, 100)
    THEN
        RAISE EXCEPTION 'Invalid minor-unit scale'
            USING ERRCODE = '22023';
    END IF;

    IF p_price IS NULL OR p_quantity IS NULL THEN
        RAISE EXCEPTION 'Missing line decimal'
            USING ERRCODE = '22023';
    END IF;

    SELECT numerator, denominator
    INTO STRICT v_price_n, v_price_d
    FROM fairshare_private.fin_v2_parse_decimal(
        p_price
    );

    SELECT numerator, denominator
    INTO STRICT v_quantity_n, v_quantity_d
    FROM fairshare_private.fin_v2_parse_decimal(
        p_quantity
    );

    RETURN fairshare_private.fin_v2_round_half_up(
        v_price_n * v_quantity_n * p_scale,
        v_price_d * v_quantity_d
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_line_minor"(p_price jsonb, p_quantity jsonb, p_scale integer) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_member_claims(p_data jsonb, p_owner uuid)
 RETURNS TABLE(member_id text, account_claim uuid)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_input jsonb;
    v_member jsonb;

    v_id text;
    v_alias1 text;
    v_alias2 text;
    v_account uuid;

    v_ids text[] := ARRAY[]::text[];
    v_accounts uuid[] := ARRAY[]::uuid[];

    v_idx integer;
    v_field text;

BEGIN

    IF p_owner IS NULL THEN
        RAISE EXCEPTION 'Missing bill owner'
            USING ERRCODE = '22023';
    END IF;

    PERFORM fairshare_private.fin_v2_guard_resources(
        p_data
    );

    v_input :=
        fairshare_private.fin_v2_project_bill(
            p_data
        );

    IF jsonb_array_length(
        fairshare_private.fin_v2_check_ids(
            v_input->'memberIds',
            'memberIds'
        )
    ) <> 0 THEN
        RAISE EXCEPTION 'Invalid member catalog'
            USING ERRCODE = '22023';
    END IF;


    FOR v_member IN

        SELECT value
        FROM jsonb_array_elements(
            p_data->'members'
        )

        UNION ALL

        SELECT value
        FROM jsonb_array_elements(
            COALESCE(
                p_data->'timelineMembers',
                '[]'::jsonb
            )
        )

    LOOP

        v_id := v_member->>'id';

        IF octet_length(v_id) > 112 THEN
            RAISE EXCEPTION 'MEMBER_ID_LENGTH_LIMIT'
                USING ERRCODE = '22023';
        END IF;


        -- Reject malformed account aliases.

        FOREACH v_field IN ARRAY
            ARRAY['userId', 'user_id']
        LOOP

            IF v_member ? v_field
               AND jsonb_typeof(
                   v_member->v_field
               ) NOT IN ('string', 'null')
            THEN
                RAISE EXCEPTION
                    'Invalid account claim type'
                    USING ERRCODE = '22023';
            END IF;

        END LOOP;


        v_alias1 := NULLIF(
            v_member->>'userId', ''
        );

        v_alias2 := NULLIF(
            v_member->>'user_id', ''
        );


        IF (
            v_alias1 IS NOT NULL
            AND v_alias1 !~*
                '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )
        OR (
            v_alias2 IS NOT NULL
            AND v_alias2 !~*
                '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )
        THEN
            RAISE EXCEPTION 'Invalid account UUID'
                USING ERRCODE = '22023';
        END IF;


        IF v_alias1 IS NOT NULL
           AND v_alias2 IS NOT NULL
           AND v_alias1::uuid <> v_alias2::uuid
        THEN
            RAISE EXCEPTION 'Conflicting account aliases'
                USING ERRCODE = '22023';
        END IF;


        v_account :=
            COALESCE(v_alias1, v_alias2)::uuid;


        -- Historical owner member ID compatibility.

        IF lower(v_id) = p_owner::text THEN

            IF v_account IS NOT NULL
               AND v_account <> p_owner
            THEN
                RAISE EXCEPTION 'Owner identity mismatch'
                    USING ERRCODE = '22023';
            END IF;

            v_account := p_owner;

        END IF;


        -- Cross-catalog identity consistency.

        v_idx := array_position(
            v_ids,
            v_id COLLATE "C"
        );

        IF v_idx IS NOT NULL THEN

            IF v_accounts[v_idx]
                IS DISTINCT FROM v_account
            THEN
                RAISE EXCEPTION
                    'Conflicting member identity'
                    USING ERRCODE = '22023';
            END IF;

            CONTINUE;

        END IF;


        -- One account cannot represent two members.

        IF v_account IS NOT NULL
           AND v_account = ANY(v_accounts)
        THEN
            RAISE EXCEPTION
                'Account linked to multiple members'
                USING ERRCODE = '22023';
        END IF;


        v_ids := array_append(
            v_ids, v_id
        );

        v_accounts := array_append(
            v_accounts, v_account
        );

    END LOOP;


    -- Return claims only after validating
    -- the complete catalog.

    FOR v_idx IN
        1..cardinality(v_ids)
    LOOP

        member_id := v_ids[v_idx];
        account_claim := v_accounts[v_idx];

        RETURN NEXT;

    END LOOP;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_member_claims"(p_data jsonb, p_owner uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_member_sort_key(p_member_id text)
 RETURNS bytea
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
DECLARE
    v_result bytea := decode('', 'hex');
    v_code integer;
    v_high integer;
    v_low integer;
    v_index integer;
BEGIN
    FOR v_index IN 1..char_length(p_member_id)
    LOOP
        v_code := ascii(
            substr(p_member_id, v_index, 1)
        );

        IF v_code <= 65535 THEN
            v_result := v_result || decode(
                lpad(to_hex(v_code), 4, '0'),
                'hex'
            );
        ELSE
            v_code := v_code - 65536;

            v_high := 55296 + (v_code / 1024);
            v_low := 56320 + mod(v_code, 1024);

            v_result := v_result || decode(
                lpad(to_hex(v_high), 4, '0') ||
                lpad(to_hex(v_low), 4, '0'),
                'hex'
            );
        END IF;
    END LOOP;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_member_sort_key"(p_member_id text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_minor_text(p_amount numeric)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
BEGIN
    IF p_amount::text IN ('NaN', 'Infinity', '-Infinity')
       OR trunc(p_amount) <> p_amount
    THEN
        RAISE EXCEPTION 'Invalid minor-unit amount'
            USING ERRCODE = '22023';
    END IF;

    RETURN trunc(p_amount)::text;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_minor_text"(p_amount numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_parse_decimal(p_value jsonb)
 RETURNS TABLE(numerator numeric, denominator numeric)
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
DECLARE
    v_type text;
    v_source text;
    v_match text[];
    v_fraction text;
    v_exponent numeric;
    v_digits numeric;
BEGIN
    v_type := jsonb_typeof(p_value);

    IF v_type NOT IN ('number', 'string') THEN
        RAISE EXCEPTION 'Invalid decimal input type'
            USING ERRCODE = '22023';
    END IF;

    v_source := p_value #>> '{}';

    IF v_source IS NULL
       OR char_length(v_source) > 128
    THEN
        RAISE EXCEPTION 'Invalid decimal input length'
            USING ERRCODE = '22023';
    END IF;

    IF v_type = 'number'
       AND v_source::numeric > 9007199254740991
    THEN
        RAISE EXCEPTION 'Unsafe JSON numeric input'
            USING ERRCODE = '22023';
    END IF;

    v_match := regexp_match(
        v_source COLLATE "C",
        '^([0-9]+)(?:[.]([0-9]+))?(?:[eE]([+-]?[0-9]+))?$'
    );

    IF v_match IS NULL THEN
        RAISE EXCEPTION 'Invalid decimal format'
            USING ERRCODE = '22023';
    END IF;

    v_fraction := COALESCE(v_match[2], '');

    v_exponent :=
        COALESCE(v_match[3], '0')::numeric
        - char_length(v_fraction);

    IF abs(v_exponent) > 100 THEN
        RAISE EXCEPTION 'Decimal exponent out of range'
            USING ERRCODE = '22023';
    END IF;

    v_digits := (
        v_match[1] || v_fraction
    )::numeric;

    IF v_exponent >= 0 THEN
        numerator := v_digits * (
            '1' || repeat('0', v_exponent::integer)
        )::numeric;

        denominator := 1;
    ELSE
        numerator := v_digits;

        denominator := (
            '1' || repeat(
                '0',
                (-v_exponent)::integer
            )
        )::numeric;
    END IF;

    RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_parse_decimal"(p_value jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_payment_authorization(p_bill_id text, p_transfer_key text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_batch jsonb;
    v_transfer jsonb;
BEGIN

    IF v_actor IS NULL
       OR p_bill_id IS NULL
       OR btrim(p_bill_id) = ''
       OR octet_length(p_bill_id) > 200
       OR p_transfer_key IS NULL
       OR octet_length(p_transfer_key)
          NOT BETWEEN 1 AND 472
       OR left(p_transfer_key, 3) <> 'v2:'
       OR p_revision_token IS NULL
    THEN
        RETURN NULL;
    END IF;


    -- Reject stale revisions without calculation.

    IF NOT EXISTS (
        SELECT 1

        FROM public.bills AS b

        JOIN fairshare_private.bill_financial_revisions AS r
          ON r.bill_id = b.id

        WHERE b.id = p_bill_id

          AND r.revision_token = p_revision_token

          AND b.data->'calculationVersion' =
              '"fairshare-financial-v2.0.0"'::jsonb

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
    ) THEN
        RETURN NULL;
    END IF;


    -- Shared authorization implementation.

    v_batch :=
        fairshare_private.fin_v2_payment_batch(
            p_bill_id,
            p_revision_token
        );

    IF v_batch IS NULL THEN
        RETURN NULL;
    END IF;


    SELECT t.value
    INTO v_transfer

    FROM jsonb_array_elements(
        v_batch->'transfers'
    ) AS t

    WHERE (t.value->>'key') COLLATE "C" =
          p_transfer_key COLLATE "C";


    IF NOT FOUND THEN
        RETURN NULL;
    END IF;


    RETURN jsonb_build_object(

        'billId', p_bill_id,

        'transferKey', p_transfer_key,

        'revisionToken', p_revision_token,

        'calculationVersion',
            'fairshare-financial-v2.0.0',

        'revisionCurrent', true,

        'canAccess', true,

        'payerClaimValid',
            v_transfer->>'payerUserId' IS NOT NULL,

        'receiverClaimValid',
            v_transfer->>'receiverUserId' IS NOT NULL,

        'payerIdentityVerified',
            v_transfer->'payerIdentityVerified',

        'receiverIdentityVerified',
            v_transfer->'receiverIdentityVerified',

        'consentRequired', false,

        'authorizationReady',
            v_transfer->'authorizationReady',

        'status', v_transfer->'status',

        'source', v_transfer->'source',

        'locked', v_transfer->'locked',

        'lockReason', v_transfer->'lockReason',

        'historicalReviewRequired',
            v_transfer->'historicalReviewRequired',

        'canInitiateReport',
            v_transfer->'canReport',

        'canInitiateConfirm',
            v_transfer->'canConfirm',

        'canReport',
            COALESCE(
                (v_transfer->>'canReport')::boolean,
                false
            )
            AND COALESCE(
                (v_transfer->>'payerIdentityVerified')::boolean,
                false
            ),

        'canConfirm',
            COALESCE(
                (v_transfer->>'canConfirm')::boolean,
                false
            )
            AND COALESCE(
                (v_transfer->>'receiverIdentityVerified')::boolean,
                false
            ),

        'canCancelReport',
            v_transfer->'canCancelReport',

        'canUndoConfirmation',
            v_transfer->'canUndoConfirmation'

    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_payment_authorization"(p_bill_id text, p_transfer_key text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_payment_batch(p_bill_id text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;

    v_ledger jsonb;
    v_transfer record;

    v_report
        fairshare_private.payment_reports_v2%ROWTYPE;

    v_report_exists boolean;
    v_report_matches boolean;

    v_historical boolean;
    v_embedded jsonb;

    v_state jsonb;

    v_payer_valid boolean;
    v_receiver_valid boolean;

    v_is_payer boolean;
    v_is_receiver boolean;

    v_ready boolean;
    v_locked boolean;

    v_currency text;

    v_rows jsonb := '[]'::jsonb;

BEGIN

    IF v_actor IS NULL
       OR p_bill_id IS NULL
       OR btrim(p_bill_id) = ''
       OR octet_length(p_bill_id) > 200
       OR p_revision_token IS NULL
    THEN
        RETURN NULL;
    END IF;


    -- Validate access before calculation.

    SELECT b.*
    INTO v_bill
    FROM public.bills AS b
    WHERE b.id = p_bill_id
      AND (
          b.user_id = v_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares AS s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = v_actor
          )
      );

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;


    IF v_bill.data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;


    v_currency := v_bill.data->>'currency';


    -- Calculate the authoritative ledger ONCE.
    -- Revision and fingerprint checks are retained.

    SELECT COALESCE(
        jsonb_agg(
            to_jsonb(t)
            ORDER BY t.transfer_key COLLATE "C"
        ),
        '[]'::jsonb
    )
    INTO v_ledger

    FROM fairshare_private.fin_v2_authoritative_ledger(
        p_bill_id,
        p_revision_token
    ) AS t;


    -- Bill-wide historical reconciliation.
    -- Detect old revisions and orphaned active reports.

    v_historical := EXISTS (

        SELECT 1
        FROM fairshare_private.payment_reports_v2 AS r
        WHERE r.bill_id = p_bill_id
          AND (
              r.payer_reported_at IS NOT NULL
              OR r.receiver_confirmed_at IS NOT NULL
          )
          AND (
              r.revision_token <> p_revision_token
              OR NOT EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(v_ledger) AS t
                  WHERE t.value->>'transfer_key'
                      COLLATE "C" =
                      r.transfer_key COLLATE "C"
              )
          )

    )

    OR EXISTS (

        SELECT 1
        FROM public.fairshare_payment_reports AS r
        WHERE r.bill_id = p_bill_id
          AND (
              r.payer_reported_at IS NOT NULL
              OR r.receiver_confirmed_at IS NOT NULL
          )

    );


    -- Embedded legacy confirmations.

    FOREACH v_embedded IN ARRAY ARRAY[
        v_bill.transfer_confirmations,
        v_bill.data->'transfer_confirmations'
    ]

    LOOP

        IF v_embedded IS NULL
           OR v_embedded = 'null'::jsonb
        THEN
            CONTINUE;

        ELSIF jsonb_typeof(v_embedded) = 'object'
        THEN

            IF EXISTS (
                SELECT 1
                FROM jsonb_each(v_embedded) AS c
                WHERE c.value->>'payerConfirmed' = 'true'
                   OR c.value->>'receiverConfirmed' = 'true'
            ) THEN
                v_historical := true;
            END IF;

        ELSE
            v_historical := true;
        END IF;

    END LOOP;


    -- Embedded settled transfers.

    FOREACH v_embedded IN ARRAY ARRAY[
        v_bill.settled_transfers,
        v_bill.data->'settled_transfers'
    ]

    LOOP

        IF v_embedded IS NULL
           OR v_embedded IN (
               'null'::jsonb,
               '[]'::jsonb,
               '{}'::jsonb
           )
        THEN
            CONTINUE;
        END IF;

        v_historical := true;

    END LOOP;


    -- Process the already-calculated ledger.

    FOR v_transfer IN

        SELECT *
        FROM jsonb_to_recordset(v_ledger) AS t(
            transfer_key text,
            from_member_id text,
            to_member_id text,
            amount numeric,
            amount_minor text,
            payer_account_claim uuid,
            receiver_account_claim uuid,
            payer_user_id uuid,
            receiver_user_id uuid,
            payer_identity_verified boolean,
            receiver_identity_verified boolean
        )
        ORDER BY t.transfer_key COLLATE "C"

    LOOP

        -- Validate current account relationships.

        v_payer_valid := COALESCE(
            EXISTS (
                SELECT 1
                FROM auth.users AS u
                WHERE u.id = v_transfer.payer_account_claim
            )
            AND fairshare_private.payment_claim_valid(
                p_bill_id,
                v_transfer.from_member_id,
                v_transfer.payer_account_claim
            ),
            false
        );

        v_receiver_valid := COALESCE(
            EXISTS (
                SELECT 1
                FROM auth.users AS u
                WHERE u.id = v_transfer.receiver_account_claim
            )
            AND fairshare_private.payment_claim_valid(
                p_bill_id,
                v_transfer.to_member_id,
                v_transfer.receiver_account_claim
            ),
            false
        );


        v_is_payer := v_payer_valid
            AND v_transfer.payer_account_claim
                IS NOT DISTINCT FROM v_actor;

        v_is_receiver := v_receiver_valid
            AND v_transfer.receiver_account_claim
                IS NOT DISTINCT FROM v_actor;


        -- Non-owner viewers receive only
        -- their authorized transfers.

        IF v_bill.user_id <> v_actor
           AND NOT v_is_payer
           AND NOT v_is_receiver
        THEN
            CONTINUE;
        END IF;


        -- Load the exact revision-bound report.

        SELECT r.*
        INTO v_report

        FROM fairshare_private.payment_reports_v2 AS r

        WHERE r.bill_id = p_bill_id
          AND r.revision_token = p_revision_token
          AND r.transfer_key COLLATE "C" =
              v_transfer.transfer_key COLLATE "C";

        v_report_exists := FOUND;

        v_report_matches := false;


        IF v_report_exists THEN

            v_report_matches :=

                v_report.from_member_id COLLATE "C"
                    IS NOT DISTINCT FROM
                    v_transfer.from_member_id COLLATE "C"

                AND v_report.to_member_id COLLATE "C"
                    IS NOT DISTINCT FROM
                    v_transfer.to_member_id COLLATE "C"

                AND v_report.payer_user_id
                    IS NOT DISTINCT FROM
                    v_transfer.payer_account_claim

                AND v_report.receiver_user_id
                    IS NOT DISTINCT FROM
                    v_transfer.receiver_account_claim

                AND v_report.amount
                    IS NOT DISTINCT FROM
                    v_transfer.amount

                AND (
                    v_report.payer_reported_at IS NULL
                    OR isfinite(v_report.payer_reported_at)
                )

                AND (
                    v_report.receiver_confirmed_at IS NULL
                    OR (
                        isfinite(v_report.receiver_confirmed_at)
                        AND v_report.payer_reported_at
                            IS NOT NULL
                        AND v_report.receiver_confirmed_at >=
                            v_report.payer_reported_at
                    )
                );

        END IF;


        -- Reuse the tested state classifier.

        v_state :=
            fairshare_private.fin_v2_classify_payment_state(

                v_report_exists,

                v_report_matches,

                v_report_exists
                    AND v_report.payer_reported_at
                        IS NOT NULL,

                v_report_exists
                    AND v_report.receiver_confirmed_at
                        IS NOT NULL,

                v_historical

            );


        v_locked := COALESCE(
            (v_state->>'locked')::boolean,
            true
        );


        v_ready := COALESCE(
            v_payer_valid
            AND v_receiver_valid
            AND v_transfer.payer_account_claim <>
                v_transfer.receiver_account_claim
            AND v_transfer.amount > 0
            AND NOT v_locked,
            false
        );


        v_rows := v_rows || jsonb_build_array(

            jsonb_build_object(

                'key', v_transfer.transfer_key,

                'fromMemberId',
                    v_transfer.from_member_id,

                'toMemberId',
                    v_transfer.to_member_id,

                'amountMinor',
                    v_transfer.amount_minor,

                'amountDecimal',
                    CASE
                        WHEN v_currency = 'RUB'
                        THEN (
                            v_transfer.amount::numeric(15, 2)
                        )::text
                        ELSE v_transfer.amount_minor
                    END,

                'payerUserId',
                    CASE
                        WHEN v_payer_valid
                        THEN v_transfer.payer_account_claim
                        ELSE NULL
                    END,

                'receiverUserId',
                    CASE
                        WHEN v_receiver_valid
                        THEN v_transfer.receiver_account_claim
                        ELSE NULL
                    END,

                'status', v_state->>'status',
                'source', v_state->>'source',
                'locked', v_locked,
                'lockReason', v_state->'lockReason',

                'historicalReviewRequired',
                    v_state->'historicalReviewRequired',

                'payerIdentityVerified',
                    v_transfer.payer_identity_verified,

                'receiverIdentityVerified',
                    v_transfer.receiver_identity_verified,

                'authorizationReady', v_ready,

                'canReport',
                    v_ready
                    AND v_is_payer
                    AND v_state->>'status' = 'pending',

                'canConfirm',
                    v_ready
                    AND v_is_receiver
                    AND v_state->>'status' = 'reported',

                'canCancelReport',
                    v_ready
                    AND v_is_payer
                    AND v_transfer.payer_identity_verified
                    AND v_state->>'source' = 'v2'
                    AND v_state->>'status' = 'reported',

                'canUndoConfirmation',
                    v_ready
                    AND v_is_receiver
                    AND v_transfer.receiver_identity_verified
                    AND v_state->>'source' = 'v2'
                    AND v_state->>'status' = 'confirmed'

            )

        );

    END LOOP;


    RETURN jsonb_build_object(
        'billId', p_bill_id,
        'revisionToken', p_revision_token,
        'historicalReviewRequired', v_historical,
        'transfers', v_rows
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_payment_batch"(p_bill_id text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_payment_state(p_bill_id text, p_transfer_key text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_bill public.bills%ROWTYPE;

    v_transfer record;

    v_report
        fairshare_private.payment_reports_v2%ROWTYPE;

    v_report_exists boolean := false;
    v_report_matches boolean := false;
    v_historical boolean := false;

    v_embedded jsonb;

BEGIN

    IF p_transfer_key IS NULL
       OR octet_length(p_transfer_key)
          NOT BETWEEN 1 AND 472
       OR left(p_transfer_key, 3) <> 'v2:'
    THEN
        RAISE EXCEPTION 'Invalid V2 transfer key'
            USING ERRCODE = '22023';
    END IF;


    -- Validate financial version, revision,
    -- fingerprint and authoritative transfer.

    SELECT t.*
    INTO v_transfer

    FROM fairshare_private
        .fin_v2_authoritative_ledger(
            p_bill_id,
            p_revision_token
        ) AS t

    WHERE t.transfer_key COLLATE "C" =
          p_transfer_key COLLATE "C";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transfer unavailable'
            USING ERRCODE = '22023';
    END IF;


    SELECT b.*
    INTO STRICT v_bill

    FROM public.bills AS b
    WHERE b.id = p_bill_id;


    -- Read only the report belonging to
    -- the exact current revision.

    SELECT r.*
    INTO v_report

    FROM fairshare_private.payment_reports_v2 AS r

    WHERE r.bill_id = p_bill_id

      AND r.revision_token = p_revision_token

      AND r.transfer_key COLLATE "C" =
          p_transfer_key COLLATE "C";

    v_report_exists := FOUND;


    IF v_report_exists THEN

        v_report_matches :=

            v_report.from_member_id COLLATE "C"
                IS NOT DISTINCT FROM
                v_transfer.from_member_id COLLATE "C"

            AND v_report.to_member_id COLLATE "C"
                IS NOT DISTINCT FROM
                v_transfer.to_member_id COLLATE "C"

            AND v_report.payer_user_id
                IS NOT DISTINCT FROM
                v_transfer.payer_account_claim

            AND v_report.receiver_user_id
                IS NOT DISTINCT FROM
                v_transfer.receiver_account_claim

            AND v_report.amount
                IS NOT DISTINCT FROM
                v_transfer.amount;

    END IF;


    -- Any active payment from another revision
    -- requires reconciliation.

    v_historical := EXISTS (

        SELECT 1

        FROM fairshare_private.payment_reports_v2 AS r

        WHERE r.bill_id = p_bill_id

          AND r.revision_token <> p_revision_token

          AND (
              r.payer_reported_at IS NOT NULL
              OR r.receiver_confirmed_at IS NOT NULL
          )

    )

    OR EXISTS (

        -- Never inherit a legacy report into V2.

        SELECT 1

        FROM public.fairshare_payment_reports AS r

        WHERE r.bill_id = p_bill_id

          AND (
              r.payer_reported_at IS NOT NULL
              OR r.receiver_confirmed_at IS NOT NULL
          )

    );


    -- Protect embedded legacy confirmations.

    FOREACH v_embedded IN ARRAY ARRAY[

        v_bill.transfer_confirmations,
        v_bill.data->'transfer_confirmations'

    ]
    LOOP

        IF v_embedded IS NULL
           OR v_embedded = 'null'::jsonb
        THEN
            CONTINUE;

        ELSIF jsonb_typeof(v_embedded) = 'object'
        THEN

            IF EXISTS (
                SELECT 1
                FROM jsonb_each(v_embedded) AS c

                WHERE c.value->>'payerConfirmed' = 'true'
                   OR c.value->>'receiverConfirmed' = 'true'
            ) THEN
                v_historical := true;
            END IF;

        ELSE

            -- Unexpected embedded format:
            -- require manual reconciliation.

            v_historical := true;

        END IF;

    END LOOP;


    -- Protect embedded settled transfers.

    FOREACH v_embedded IN ARRAY ARRAY[

        v_bill.settled_transfers,
        v_bill.data->'settled_transfers'

    ]
    LOOP

        IF v_embedded IS NULL
           OR v_embedded = 'null'::jsonb
        THEN
            CONTINUE;

        ELSIF v_embedded = '[]'::jsonb
           OR v_embedded = '{}'::jsonb
        THEN
            CONTINUE;

        ELSE

            v_historical := true;

        END IF;

    END LOOP;


    RETURN fairshare_private
        .fin_v2_classify_payment_state(

            v_report_exists,

            v_report_matches,

            v_report_exists
                AND v_report.payer_reported_at
                    IS NOT NULL,

            v_report_exists
                AND v_report.receiver_confirmed_at
                    IS NOT NULL,

            v_historical

        );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_payment_state"(p_bill_id text, p_transfer_key text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_payment_transition(p_action text, p_payer_reported_at timestamp with time zone, p_receiver_confirmed_at timestamp with time zone, p_now timestamp with time zone, p_locked boolean)
 RETURNS TABLE(payer_reported_at timestamp with time zone, receiver_confirmed_at timestamp with time zone, status text, changed boolean)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN

    IF p_action IS NULL
       OR p_action NOT IN (
           'report',
           'cancel_report',
           'confirm',
           'undo_confirmation'
       )
       OR p_now IS NULL
       OR NOT isfinite(p_now)
       OR p_locked IS NULL
       OR (
           p_payer_reported_at IS NOT NULL
           AND NOT isfinite(p_payer_reported_at)
       )
       OR (
           p_receiver_confirmed_at IS NOT NULL
           AND NOT isfinite(p_receiver_confirmed_at)
       )
    THEN
        RAISE EXCEPTION 'Invalid payment transition'
            USING ERRCODE = '22023';
    END IF;


    IF p_locked THEN

        RAISE EXCEPTION
            'Payment requires reconciliation'
            USING ERRCODE = '22023';

    END IF;


    IF p_receiver_confirmed_at IS NOT NULL
       AND (
           p_payer_reported_at IS NULL
           OR p_receiver_confirmed_at
              < p_payer_reported_at
       )
    THEN

        RAISE EXCEPTION
            'Invalid existing payment state'
            USING ERRCODE = '22023';

    END IF;


    payer_reported_at := p_payer_reported_at;

    receiver_confirmed_at :=
        p_receiver_confirmed_at;


    CASE p_action

        WHEN 'report' THEN

            IF payer_reported_at IS NULL THEN
                payer_reported_at := p_now;
            END IF;


        WHEN 'cancel_report' THEN

            IF receiver_confirmed_at IS NOT NULL
            THEN

                RAISE EXCEPTION
                    'Receiver already confirmed'
                    USING ERRCODE = '22023';

            END IF;

            payer_reported_at := NULL;


        WHEN 'confirm' THEN

            IF payer_reported_at IS NULL THEN

                RAISE EXCEPTION
                    'Payer has not reported payment'
                    USING ERRCODE = '22023';

            END IF;

            IF receiver_confirmed_at IS NULL THEN

                receiver_confirmed_at :=
                    greatest(
                        p_now,
                        payer_reported_at
                    );

            END IF;


        WHEN 'undo_confirmation' THEN

            receiver_confirmed_at := NULL;

    END CASE;


    changed :=

        payer_reported_at
            IS DISTINCT FROM p_payer_reported_at

        OR receiver_confirmed_at
            IS DISTINCT FROM p_receiver_confirmed_at;


    status := CASE

        WHEN receiver_confirmed_at IS NOT NULL
            THEN 'confirmed'

        WHEN payer_reported_at IS NOT NULL
            THEN 'reported'

        ELSE 'pending'

    END;


    RETURN NEXT;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_payment_transition"(p_action text, p_payer_reported_at timestamp with time zone, p_receiver_confirmed_at timestamp with time zone, p_now timestamp with time zone, p_locked boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_project_bill(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_mode text;
    v_currency text;
    v_split_mode text;
    v_tax_base text;
    v_members jsonb;
    v_single jsonb;
    v_expense jsonb;
    v_projected_expense jsonb;
    v_participant jsonb;
    v_expenses jsonb := '[]'::jsonb;
BEGIN
    IF jsonb_typeof(p_data)
        IS DISTINCT FROM 'object'
    THEN
        RAISE EXCEPTION 'INVALID_SHAPE: bill'
            USING ERRCODE = '22023';
    END IF;

    IF p_data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;

    v_mode := p_data->>'mode';
    v_currency := p_data->>'currency';
    v_split_mode := p_data->>'splitMode';
    v_tax_base := p_data->>'taxBase';

    IF COALESCE(v_mode, '') NOT IN (
        'SINGLE', 'TIMELINE'
    ) THEN
        RAISE EXCEPTION 'MODE_REQUIRED'
            USING ERRCODE = '22023';
    END IF;

    IF COALESCE(v_currency, '') NOT IN (
        'VND', 'RUB'
    ) THEN
        RAISE EXCEPTION 'INVALID_CURRENCY'
            USING ERRCODE = '22023';
    END IF;

    IF COALESCE(v_split_mode, '') NOT IN (
        'ITEMIZED', 'EQUAL'
    ) THEN
        RAISE EXCEPTION 'UNSUPPORTED_SPLIT_MODE'
            USING ERRCODE = '22023';
    END IF;

    IF COALESCE(v_tax_base, '') NOT IN (
        'SUBTOTAL',
        'SUBTOTAL_PLUS_SERVICE'
    ) THEN
        RAISE EXCEPTION 'INVALID_TAX_BASE'
            USING ERRCODE = '22023';
    END IF;

    v_members :=
        fairshare_private.fin_v2_project_members(
            p_data->'members',
            p_data->'timelineMembers'
        );

    IF v_mode = 'SINGLE' THEN

        IF jsonb_typeof(
            p_data->'paidByMemberId'
        ) IS DISTINCT FROM 'string'
        THEN
            RAISE EXCEPTION
                'INVALID_SHAPE: paidByMemberId'
                USING ERRCODE = '22023';
        END IF;

        IF COALESCE(
            jsonb_typeof(p_data->'tipPercent'), ''
        ) NOT IN ('number', 'string')
        OR COALESCE(
            jsonb_typeof(p_data->'taxPercent'), ''
        ) NOT IN ('number', 'string')
        THEN
            RAISE EXCEPTION 'INVALID_DECIMAL: bill rates'
                USING ERRCODE = '22023';
        END IF;

        v_single := jsonb_build_object(
            'id', 'single',
            'payerId', p_data->'paidByMemberId',
            'items',
                fairshare_private.fin_v2_project_items(
                    p_data->'items'
                ),
            'servicePercent', p_data->'tipPercent',
            'taxPercent', p_data->'taxPercent'
        );

    ELSE

        -- Inactive root items are intentionally ignored.

        v_single := jsonb_build_object(
            'id', 'single',
            'payerId', '',
            'items', '[]'::jsonb,
            'servicePercent', 0,
            'taxPercent', 0
        );

        IF jsonb_typeof(p_data->'expenses')
            IS DISTINCT FROM 'array'
        THEN
            RAISE EXCEPTION 'INVALID_SHAPE: expenses'
                USING ERRCODE = '22023';
        END IF;

        FOR v_expense IN
            SELECT value
            FROM jsonb_array_elements(
                p_data->'expenses'
            )
        LOOP
            IF jsonb_typeof(v_expense)
                IS DISTINCT FROM 'object'
            OR jsonb_typeof(v_expense->'id')
                IS DISTINCT FROM 'string'
            OR jsonb_typeof(v_expense->'payerId')
                IS DISTINCT FROM 'string'
            OR jsonb_typeof(v_expense->'participantIds')
                IS DISTINCT FROM 'array'
            THEN
                RAISE EXCEPTION 'INVALID_SHAPE: expense'
                    USING ERRCODE = '22023';
            END IF;

            IF COALESCE(
                jsonb_typeof(
                    v_expense->'tipPercent'
                ), ''
            ) NOT IN ('number', 'string')
            OR COALESCE(
                jsonb_typeof(
                    v_expense->'taxPercent'
                ), ''
            ) NOT IN ('number', 'string')
            THEN
                RAISE EXCEPTION
                    'INVALID_DECIMAL: expense rates'
                    USING ERRCODE = '22023';
            END IF;

            FOR v_participant IN
                SELECT value
                FROM jsonb_array_elements(
                    v_expense->'participantIds'
                )
            LOOP
                IF jsonb_typeof(v_participant)
                    IS DISTINCT FROM 'string'
                THEN
                    RAISE EXCEPTION
                        'INVALID_SHAPE: participantIds'
                        USING ERRCODE = '22023';
                END IF;
            END LOOP;

            v_projected_expense := jsonb_build_object(
                'id', v_expense->'id',
                'payerId', v_expense->'payerId',
                'participantIds',
                    v_expense->'participantIds',
                'items',
                    fairshare_private.fin_v2_project_items(
                        v_expense->'items'
                    ),
                'servicePercent',
                    v_expense->'tipPercent',
                'taxPercent',
                    v_expense->'taxPercent'
            );

            IF v_expense ? 'taxBase' THEN
                IF COALESCE(
                    v_expense->>'taxBase', ''
                ) NOT IN (
                    'SUBTOTAL',
                    'SUBTOTAL_PLUS_SERVICE'
                ) THEN
                    RAISE EXCEPTION
                        'INVALID_TAX_BASE: expense'
                        USING ERRCODE = '22023';
                END IF;

                v_projected_expense :=
                    v_projected_expense ||
                    jsonb_build_object(
                        'taxBase',
                        v_expense->'taxBase'
                    );
            END IF;

            v_expenses := v_expenses ||
                jsonb_build_array(v_projected_expense);
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'calculationVersion',
            'fairshare-financial-v2.0.0',
        'currency', v_currency,
        'mode', v_mode,
        'splitMode', v_split_mode,
        'memberIds', v_members,
        'taxBase', v_tax_base,
        'single', v_single,
        'expenses', v_expenses
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_project_bill"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_project_items(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_item jsonb;
    v_id jsonb;
    v_result jsonb := '[]'::jsonb;
BEGIN
    IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'INVALID_SHAPE: items'
            USING ERRCODE = '22023';
    END IF;

    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_items)
    LOOP
        IF jsonb_typeof(v_item)
            IS DISTINCT FROM 'object'
        OR jsonb_typeof(v_item->'id')
            IS DISTINCT FROM 'string'
        OR jsonb_typeof(v_item->'assignedMemberIds')
            IS DISTINCT FROM 'array'
        THEN
            RAISE EXCEPTION 'INVALID_SHAPE: item'
                USING ERRCODE = '22023';
        END IF;

        IF COALESCE(
            jsonb_typeof(v_item->'price'), ''
        ) NOT IN ('number', 'string')
        OR COALESCE(
            jsonb_typeof(v_item->'quantity'), ''
        ) NOT IN ('number', 'string')
        THEN
            RAISE EXCEPTION 'INVALID_DECIMAL: item'
                USING ERRCODE = '22023';
        END IF;

        FOR v_id IN
            SELECT value
            FROM jsonb_array_elements(
                v_item->'assignedMemberIds'
            )
        LOOP
            IF jsonb_typeof(v_id)
                IS DISTINCT FROM 'string'
            THEN
                RAISE EXCEPTION
                    'INVALID_SHAPE: assignedMemberIds'
                    USING ERRCODE = '22023';
            END IF;
        END LOOP;

        v_result := v_result || jsonb_build_array(
            jsonb_build_object(
                'id', v_item->'id',
                'price', v_item->'price',
                'quantity', v_item->'quantity',
                'assignedMemberIds',
                    v_item->'assignedMemberIds'
            )
        );
    END LOOP;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_project_items"(p_items jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_project_members(p_members jsonb, p_timeline_members jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_member jsonb;
    v_id text;
    v_root text[] := ARRAY[]::text[];
    v_seen_timeline text[] := ARRAY[]::text[];
    v_result jsonb := '[]'::jsonb;
BEGIN
    IF jsonb_typeof(p_members)
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'INVALID_SHAPE: members'
            USING ERRCODE = '22023';
    END IF;

    FOR v_member IN
        SELECT value
        FROM jsonb_array_elements(p_members)
    LOOP
        IF jsonb_typeof(v_member)
            IS DISTINCT FROM 'object'
        OR jsonb_typeof(v_member->'id')
            IS DISTINCT FROM 'string'
        THEN
            RAISE EXCEPTION 'INVALID_SHAPE: member'
                USING ERRCODE = '22023';
        END IF;

        v_id := v_member->>'id';

        v_root := array_append(v_root, v_id);
        v_result := v_result || jsonb_build_array(v_id);
    END LOOP;

    IF p_timeline_members IS NULL THEN
        RETURN v_result;
    END IF;

    IF jsonb_typeof(p_timeline_members)
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'INVALID_SHAPE: timelineMembers'
            USING ERRCODE = '22023';
    END IF;

    FOR v_member IN
        SELECT value
        FROM jsonb_array_elements(p_timeline_members)
    LOOP
        IF jsonb_typeof(v_member)
            IS DISTINCT FROM 'object'
        OR jsonb_typeof(v_member->'id')
            IS DISTINCT FROM 'string'
        THEN
            RAISE EXCEPTION
                'INVALID_SHAPE: timeline member'
                USING ERRCODE = '22023';
        END IF;

        v_id := v_member->>'id';

        -- Merge cross-catalog identities.
        -- Preserve duplicates within each catalog
        -- for semantic validation later.

        IF NOT (
            v_id COLLATE "C" = ANY(v_root)
        )
        OR v_id COLLATE "C" = ANY(v_seen_timeline)
        THEN
            v_result := v_result ||
                jsonb_build_array(v_id);
        END IF;

        v_seen_timeline :=
            array_append(v_seen_timeline, v_id);
    END LOOP;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_project_members"(p_members jsonb, p_timeline_members jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_round_half_up(p_numerator numeric, p_denominator numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
BEGIN
    IF p_numerator::text IN ('NaN', 'Infinity', '-Infinity')
       OR p_denominator::text IN ('NaN', 'Infinity', '-Infinity')
       OR p_numerator < 0
       OR p_denominator <= 0
       OR trunc(p_numerator) <> p_numerator
       OR trunc(p_denominator) <> p_denominator
    THEN
        RAISE EXCEPTION 'Invalid half-up operands'
            USING ERRCODE = '22023';
    END IF;

    RETURN div(
        2 * p_numerator + p_denominator,
        2 * p_denominator
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_round_half_up"(p_numerator numeric, p_denominator numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_settle(p_breakdowns jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_row jsonb;
    v_id text;
    v_net_text text;
    v_balance numeric;

    v_seen text[] := ARRAY[]::text[];

    v_credit_ids text[] := ARRAY[]::text[];
    v_credit_balances numeric[] := ARRAY[]::numeric[];

    v_debt_ids text[] := ARRAY[]::text[];
    v_debt_balances numeric[] := ARRAY[]::numeric[];

    v_balance_sum numeric := 0;
    v_expected_transfer_total numeric := 0;
    v_transfer_total numeric := 0;

    v_credit_count integer;
    v_debt_count integer;

    v_c integer := 1;
    v_d integer := 1;

    v_amount numeric;

    v_result jsonb := '[]'::jsonb;
BEGIN

    IF jsonb_typeof(p_breakdowns)
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Invalid settlement breakdowns'
            USING ERRCODE = '22023';
    END IF;


    -- Validate and sort all balances by UTF-16 member ID.
    -- This matches the TypeScript Financial V2 ordering.

    FOR v_row IN
        SELECT value
        FROM jsonb_array_elements(p_breakdowns)
        ORDER BY
            fairshare_private.fin_v2_member_sort_key(
                value->>'memberId'
            )
    LOOP

        IF jsonb_typeof(v_row)
            IS DISTINCT FROM 'object'
        OR jsonb_typeof(v_row->'memberId')
            IS DISTINCT FROM 'string'
        OR jsonb_typeof(v_row->'net')
            IS DISTINCT FROM 'string'
        THEN
            RAISE EXCEPTION 'Invalid settlement row'
                USING ERRCODE = '22023';
        END IF;

        v_id := v_row->>'memberId';

        IF jsonb_array_length(
            fairshare_private.fin_v2_check_ids(
                jsonb_build_array(v_id),
                'settlement'
            )
        ) > 0
        OR v_id COLLATE "C" = ANY(v_seen)
        THEN
            RAISE EXCEPTION 'Invalid settlement member ID'
                USING ERRCODE = '22023';
        END IF;

        v_seen := array_append(v_seen, v_id);

        v_net_text := v_row->>'net';

        -- Only canonical integer minor-unit strings.

        IF char_length(v_net_text) > 256
           OR v_net_text COLLATE "C"
              !~ '^(0|-?[1-9][0-9]*)$'
        THEN
            RAISE EXCEPTION 'Invalid settlement balance'
                USING ERRCODE = '22023';
        END IF;

        v_balance := v_net_text::numeric;

        v_balance_sum :=
            v_balance_sum + v_balance;

        IF v_balance > 0 THEN

            v_credit_ids :=
                array_append(v_credit_ids, v_id);

            v_credit_balances :=
                array_append(
                    v_credit_balances,
                    v_balance
                );

            v_expected_transfer_total :=
                v_expected_transfer_total + v_balance;

        ELSIF v_balance < 0 THEN

            v_debt_ids :=
                array_append(v_debt_ids, v_id);

            -- Store outstanding debt as positive amount.

            v_debt_balances :=
                array_append(
                    v_debt_balances,
                    -v_balance
                );

        END IF;

    END LOOP;


    -- Never produce a partial settlement for
    -- an unbalanced financial result.

    IF v_balance_sum <> 0 THEN
        RAISE EXCEPTION
            'Settlement balance conservation failed'
            USING ERRCODE = '22023';
    END IF;

    v_credit_count := cardinality(v_credit_ids);
    v_debt_count := cardinality(v_debt_ids);


    -- Deterministic two-pointer netting.
    -- Every iteration exhausts at least one balance.

    WHILE v_c <= v_credit_count
      AND v_d <= v_debt_count
    LOOP

        v_amount := LEAST(
            v_credit_balances[v_c],
            v_debt_balances[v_d]
        );

        IF v_amount <= 0 THEN
            RAISE EXCEPTION
                'Nonpositive settlement amount'
                USING ERRCODE = '22000';
        END IF;

        v_result := v_result || jsonb_build_array(
            jsonb_build_object(
                'fromMemberId',
                    v_debt_ids[v_d],

                'toMemberId',
                    v_credit_ids[v_c],

                'amount',
                    fairshare_private.fin_v2_minor_text(
                        v_amount
                    )
            )
        );

        v_transfer_total :=
            v_transfer_total + v_amount;

        v_credit_balances[v_c] :=
            v_credit_balances[v_c] - v_amount;

        v_debt_balances[v_d] :=
            v_debt_balances[v_d] - v_amount;

        IF v_credit_balances[v_c] = 0 THEN
            v_c := v_c + 1;
        END IF;

        IF v_debt_balances[v_d] = 0 THEN
            v_d := v_d + 1;
        END IF;

    END LOOP;


    -- Ensure that every debt and credit was exhausted.

    IF EXISTS (
        SELECT 1
        FROM unnest(v_credit_balances) AS t(balance)
        WHERE balance <> 0
    )
    OR EXISTS (
        SELECT 1
        FROM unnest(v_debt_balances) AS t(balance)
        WHERE balance <> 0
    )
    OR v_transfer_total <> v_expected_transfer_total
    THEN
        RAISE EXCEPTION
            'Settlement conservation failed'
            USING ERRCODE = '22000';
    END IF;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_settle"(p_breakdowns jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_settlement_wire(p_data jsonb, p_owner uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_currency text;
    v_scale integer;
    v_transfers jsonb;
BEGIN

    IF jsonb_typeof(p_data)
        IS DISTINCT FROM 'object'
    OR p_data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    OR p_owner IS NULL
    THEN
        RAISE EXCEPTION 'Invalid V2 settlement document'
            USING ERRCODE = '22023';
    END IF;

    v_currency := p_data->>'currency';

    IF v_currency IS NULL
       OR v_currency NOT IN ('VND', 'RUB')
    THEN
        RAISE EXCEPTION 'Invalid settlement currency'
            USING ERRCODE = '22023';
    END IF;

    v_scale := CASE
        WHEN v_currency = 'RUB' THEN 100
        ELSE 1
    END;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'key', t.transfer_key,
                'fromMemberId', t.from_member_id,
                'toMemberId', t.to_member_id,
                'amountMinor', t.amount_minor,

                'amountDecimal',
                    CASE
                        WHEN v_currency = 'RUB'
                        THEN (
                            t.amount::numeric(15, 2)
                        )::text
                        ELSE t.amount_minor
                    END
            )
            ORDER BY t.ordinality
        ),
        '[]'::jsonb
    )
    INTO v_transfers

    FROM fairshare_private
        .payment_ledger_versioned_preview(
            p_data,
            p_owner
        ) WITH ORDINALITY AS t;

    RETURN jsonb_build_object(
        'calculationVersion',
            'fairshare-financial-v2.0.0',
        'currency', v_currency,
        'minorUnitScale', v_scale,
        'transfers', v_transfers
    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_settlement_wire"(p_data jsonb, p_owner uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_transfer_key(p_currency text, p_from_member_id text, p_to_member_id text, p_amount_minor numeric)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN

    IF p_currency IS NULL
       OR p_currency NOT IN ('VND', 'RUB')
    THEN
        RAISE EXCEPTION 'Invalid transfer currency'
            USING ERRCODE = '22023';
    END IF;

    IF p_from_member_id IS NULL
       OR p_to_member_id IS NULL
    THEN
        RAISE EXCEPTION 'Missing transfer member ID'
            USING ERRCODE = '22023';
    END IF;

    IF octet_length(p_from_member_id) > 112
       OR octet_length(p_to_member_id) > 112
    THEN
        RAISE EXCEPTION
            'Transfer member ID exceeds 112 UTF-8 bytes'
            USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(
        fairshare_private.fin_v2_check_ids(
            jsonb_build_array(
                p_from_member_id,
                p_to_member_id
            ),
            'transfer'
        )
    ) <> 0
    THEN
        RAISE EXCEPTION 'Invalid transfer member IDs'
            USING ERRCODE = '22023';
    END IF;

    IF p_amount_minor IS NULL
       OR p_amount_minor::text IN (
           'NaN', 'Infinity', '-Infinity'
       )
       OR p_amount_minor <= 0
       OR trunc(p_amount_minor) <> p_amount_minor
    THEN
        RAISE EXCEPTION 'Invalid transfer amount'
            USING ERRCODE = '22023';
    END IF;

    PERFORM fairshare_private.fin_v2_guard_total(
        p_currency,
        p_amount_minor
    );

    RETURN
        'v2:'
        || p_currency
        || ':'
        || encode(
            convert_to(p_from_member_id, 'UTF8'),
            'hex'
        )
        || ':'
        || encode(
            convert_to(p_to_member_id, 'UTF8'),
            'hex'
        )
        || ':'
        || fairshare_private.fin_v2_minor_text(
            p_amount_minor
        );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_transfer_key"(p_currency text, p_from_member_id text, p_to_member_id text, p_amount_minor numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_validate(p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_issues jsonb := '[]'::jsonb;
    v_known text[];
    v_expenses jsonb;
    v_expense_ids jsonb;
    v_item_ids jsonb;
    v_expense record;
    v_item record;
    v_payer text;
    v_path text;
    v_item_path text;
    v_tax_base text;
    v_monetary_valid boolean;
BEGIN
    -- Internal contract:
    -- p_input must originate from fin_v2_project_bill.

    IF jsonb_typeof(p_input)
        IS DISTINCT FROM 'object'
    OR p_input->>'calculationVersion'
        IS DISTINCT FROM 'fairshare-financial-v2.0.0'
    OR COALESCE(p_input->>'mode', '')
        NOT IN ('SINGLE', 'TIMELINE')
    OR COALESCE(p_input->>'currency', '')
        NOT IN ('VND', 'RUB')
    OR COALESCE(p_input->>'taxBase', '')
        NOT IN ('SUBTOTAL', 'SUBTOTAL_PLUS_SERVICE')
    OR jsonb_typeof(p_input->'memberIds')
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Invalid projected financial input'
            USING ERRCODE = '22023';
    END IF;

    IF p_input->>'splitMode'
        IS DISTINCT FROM 'ITEMIZED'
    THEN
        v_issues := v_issues || jsonb_build_array(
            jsonb_build_object(
                'code', 'UNSUPPORTED_SPLIT_MODE',
                'path', 'splitMode',
                'message',
                'EQUAL requires a separate specification; '
                'assignments are not rewritten.'
            )
        );
    END IF;

    v_issues := v_issues ||
        fairshare_private.fin_v2_check_ids(
            p_input->'memberIds',
            'memberIds'
        );

    SELECT COALESCE(
        array_agg(value),
        ARRAY[]::text[]
    )
    INTO v_known
    FROM jsonb_array_elements_text(
        p_input->'memberIds'
    );

    IF p_input->>'mode' = 'SINGLE' THEN
        v_expenses := jsonb_build_array(
            p_input->'single'
        );
    ELSE
        v_expenses := p_input->'expenses';
    END IF;

    IF jsonb_typeof(v_expenses)
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Invalid projected expenses'
            USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            value->'id'
            ORDER BY ordinality
        ),
        '[]'::jsonb
    )
    INTO v_expense_ids
    FROM jsonb_array_elements(v_expenses)
        WITH ORDINALITY;

    v_issues := v_issues ||
        fairshare_private.fin_v2_check_ids(
            v_expense_ids,
            'expenses'
        );

    FOR v_expense IN
        SELECT value, ordinality
        FROM jsonb_array_elements(v_expenses)
            WITH ORDINALITY
    LOOP
        IF p_input->>'mode' = 'SINGLE' THEN
            v_path := 'single';
        ELSE
            v_path := 'expenses[' ||
                (v_expense.ordinality - 1)::text ||
                ']';
        END IF;

        v_tax_base := CASE
            WHEN v_expense.value ? 'taxBase'
            THEN v_expense.value->>'taxBase'
            ELSE p_input->>'taxBase'
        END;

        IF COALESCE(v_tax_base, '') NOT IN (
            'SUBTOTAL',
            'SUBTOTAL_PLUS_SERVICE'
        ) THEN
            v_issues := v_issues || jsonb_build_array(
                jsonb_build_object(
                    'code', 'INVALID_TAX_BASE',
                    'path', v_path || '.taxBase',
                    'message', 'Unknown VAT policy.'
                )
            );
        END IF;

        v_issues := v_issues ||
            fairshare_private.fin_v2_check_decimal(
                v_expense.value->'servicePercent',
                v_path || '.servicePercent'
            );

        v_issues := v_issues ||
            fairshare_private.fin_v2_check_decimal(
                v_expense.value->'taxPercent',
                v_path || '.taxPercent'
            );

        v_payer := v_expense.value->>'payerId';

        IF jsonb_array_length(
            fairshare_private.fin_v2_check_ids(
                jsonb_build_array(v_payer),
                v_path || '.payerId',
                v_known
            )
        ) > 0 THEN
            v_issues := v_issues || jsonb_build_array(
                jsonb_build_object(
                    'code', 'INVALID_PAYER',
                    'path', v_path || '.payerId',
                    'message',
                    'Exactly one declared payer is required.'
                )
            );
        END IF;

        IF v_expense.value ? 'participantIds' THEN
            v_issues := v_issues ||
                fairshare_private.fin_v2_check_ids(
                    v_expense.value->'participantIds',
                    v_path || '.participantIds',
                    v_known
                );
        END IF;

        SELECT COALESCE(
            jsonb_agg(
                value->'id'
                ORDER BY ordinality
            ),
            '[]'::jsonb
        )
        INTO v_item_ids
        FROM jsonb_array_elements(
            v_expense.value->'items'
        ) WITH ORDINALITY;

        v_issues := v_issues ||
            fairshare_private.fin_v2_check_ids(
                v_item_ids,
                v_path || '.items'
            );

        FOR v_item IN
            SELECT value, ordinality
            FROM jsonb_array_elements(
                v_expense.value->'items'
            ) WITH ORDINALITY
        LOOP
            v_item_path := v_path ||
                '.items[' ||
                (v_item.ordinality - 1)::text ||
                ']';

            v_issues := v_issues ||
                fairshare_private.fin_v2_check_decimal(
                    v_item.value->'price',
                    v_item_path || '.price'
                );

            v_issues := v_issues ||
                fairshare_private.fin_v2_check_decimal(
                    v_item.value->'quantity',
                    v_item_path || '.quantity'
                );

            v_issues := v_issues ||
                fairshare_private.fin_v2_check_ids(
                    v_item.value->'assignedMemberIds',
                    v_item_path || '.assignedMemberIds',
                    v_known
                );

            IF jsonb_array_length(
                v_item.value->'assignedMemberIds'
            ) = 0 THEN
                v_issues := v_issues ||
                    jsonb_build_array(
                        jsonb_build_object(
                            'code', 'UNASSIGNED_ITEM',
                            'path',
                                v_item_path ||
                                '.assignedMemberIds',
                            'message',
                                'Assign the item explicitly; '
                                'participant fallback is disabled '
                                'in both modes.'
                        )
                    );
            END IF;
        END LOOP;
    END LOOP;

    SELECT NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_issues) AS i(issue)
        WHERE issue->>'code' IN (
            'INVALID_DECIMAL',
            'INVALID_TAX_BASE'
        )
    )
    INTO v_monetary_valid;

    RETURN jsonb_build_object(
        'status',
            CASE
                WHEN jsonb_array_length(v_issues) = 0
                THEN 'complete'
                ELSE 'incomplete'
            END,
        'monetaryValid', v_monetary_valid,
        'issues', v_issues
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_validate"(p_input jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.fin_v2_verified_members(p_bill_id text)
 RETURNS TABLE(member_id text, account_claim uuid, verified_account_id uuid, identity_verified boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_bill public.bills%ROWTYPE;
    v_claim record;

BEGIN

    IF p_bill_id IS NULL
       OR btrim(p_bill_id) = ''
       OR octet_length(p_bill_id) > 200
    THEN
        RAISE EXCEPTION 'Invalid bill reference'
            USING ERRCODE = '22023';
    END IF;


    -- Read authoritative stored document.

    SELECT b.*
    INTO v_bill
    FROM public.bills AS b
    WHERE b.id = p_bill_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '22023';
    END IF;


    IF v_bill.data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;


    -- Validate the complete member catalog.

    FOR v_claim IN

        SELECT
            c.member_id,
            c.account_claim

        FROM fairshare_private.fin_v2_member_claims(
            v_bill.data,
            v_bill.user_id
        ) AS c

    LOOP

        member_id := v_claim.member_id;
        account_claim := v_claim.account_claim;

        verified_account_id := NULL;
        identity_verified := false;


        -- Claims do not establish authorization.

        IF account_claim IS NOT NULL THEN

            IF EXISTS (
                SELECT 1
                FROM auth.users AS u
                WHERE u.id = account_claim
            )
            AND fairshare_private.is_verified_bill_member(
                p_bill_id,
                member_id,
                account_claim
            ) IS TRUE
            THEN

                verified_account_id := account_claim;
                identity_verified := true;

            END IF;

        END IF;

        RETURN NEXT;

    END LOOP;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."fin_v2_verified_members"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.financial_document(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
    v_key text;
    v_array jsonb;
    v_clean jsonb;
BEGIN

    IF p_data IS NULL
       OR jsonb_typeof(p_data) <> 'object'
    THEN
        RETURN p_data;
    END IF;


    -- Remove known non-financial root fields.
    -- Unknown fields remain conservative inputs.

    v_result := p_data - ARRAY[
        'title',
        'date',
        'category',
        'updatedAt',
        'updated_at',
        'transfer_confirmations',
        'settled_transfers'
    ];


    -- Preserve member identity and ordering.
    -- Ignore presentation and payment snapshots.

    FOREACH v_key IN ARRAY
        ARRAY['members', 'timelineMembers']
    LOOP

        v_array := v_result->v_key;

        IF jsonb_typeof(v_array) = 'array'
        THEN

            SELECT COALESCE(
                jsonb_agg(
                    CASE
                        WHEN jsonb_typeof(m.value) = 'object'
                        THEN m.value - ARRAY[
                            'name',
                            'avatarColor',
                            'avatar_url',
                            'avatarUrl',
                            'email',
                            'bank_name',
                            'account_number',
                            'account_holder',
                            'phone_number',
                            'russia_bank',
                            'russia_account_holder',
                            'russia_qr_url',
                            'custom_qr_url',
                            'bankInfo'
                        ]
                        ELSE m.value
                    END
                    ORDER BY m.ordinality
                ),
                '[]'::jsonb
            )
            INTO v_clean

            FROM jsonb_array_elements(v_array)
                WITH ORDINALITY AS m(value, ordinality);


            v_result := jsonb_set(
                v_result,
                ARRAY[v_key],
                v_clean,
                false
            );

        END IF;

    END LOOP;


    -- Item and expense payloads remain intact.
    -- Financial order is deliberately preserved.

    RETURN v_result;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."financial_document"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.financial_fingerprint(p_data jsonb, p_owner uuid)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT encode(

        extensions.digest(

            convert_to(

                jsonb_build_object(
                    'version', 1,
                    'owner', p_owner,
                    'document',
                    fairshare_private.financial_document(
                        p_data
                    )
                )::text,

                'UTF8'

            ),

            'sha256'

        ),

        'hex'

    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."financial_fingerprint"(p_data jsonb, p_owner uuid) FROM PUBLIC, anon, authenticated, service_role;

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

REVOKE ALL ON FUNCTION "fairshare_private"."guard_bill_payment_snapshots"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.guard_friendship_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();
    v_email text;
    v_target uuid;

BEGIN

    IF v_actor IS NULL THEN
        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';
    END IF;


    -- Read identity from the authoritative account.

    SELECT lower(btrim(u.email))
    INTO v_email

    FROM auth.users AS u

    WHERE u.id = v_actor
      AND u.email_confirmed_at IS NOT NULL;


    IF v_email IS NULL THEN
        RAISE EXCEPTION
            'Verified email required'
            USING ERRCODE = '42501';
    END IF;


    -- ========================================
    -- INSERT: only create pending invitations
    -- ========================================

    IF TG_OP = 'INSERT' THEN

        IF NEW.user_id IS DISTINCT FROM v_actor

           OR NEW.status IS DISTINCT FROM 'pending'

           OR NEW.friend_id IS NOT NULL

        THEN
            RAISE EXCEPTION
                'Invalid friendship invitation'
                USING ERRCODE = '42501';
        END IF;


        NEW.friend_email :=
            lower(btrim(NEW.friend_email));


        IF NEW.friend_email IS NULL
           OR length(NEW.friend_email)
              NOT BETWEEN 3 AND 254

           OR NEW.friend_email !~
              '^[^[:space:]@]+@[^[:space:]@]+$'

        THEN
            RAISE EXCEPTION
                'Invalid invitation email'
                USING ERRCODE = '22023';
        END IF;


        IF NEW.friend_email = v_email THEN

            RAISE EXCEPTION
                'Cannot invite yourself'
                USING ERRCODE = '22023';

        END IF;


        -- Serialize invitations for the same
        -- unordered email pair.

        PERFORM pg_advisory_xact_lock(
            hashtextextended(
                jsonb_build_array(
                    'fairshare_friendship_email_pair',
                    least(v_email, NEW.friend_email),
                    greatest(v_email, NEW.friend_email)
                )::text,
                0
            )
        );


        -- Resolve internally only.
        -- Do not disclose target UUID before consent.

        SELECT u.id
        INTO v_target

        FROM auth.users AS u

        WHERE lower(btrim(u.email)) =
            NEW.friend_email

          AND u.email_confirmed_at IS NOT NULL

        ORDER BY u.id
        LIMIT 1;


        IF EXISTS (
            SELECT 1

            FROM public.friendships AS f

            WHERE f.status IN (
                'pending',
                'accepted'
            )

            AND (

                (
                    f.user_id = v_actor

                    AND (
                        lower(btrim(f.friend_email))
                            = NEW.friend_email

                        OR f.friend_id = v_target
                    )
                )

                OR

                (
                    f.user_id = v_target

                    AND (
                        f.friend_id = v_actor

                        OR (
                            f.friend_id IS NULL

                            AND lower(
                                btrim(f.friend_email)
                            ) = v_email
                        )
                    )
                )

            )
        ) THEN

            RAISE EXCEPTION
                'Friendship already exists'
                USING ERRCODE = '23505';

        END IF;


        NEW.created_at := now();

        RETURN NEW;

    END IF;


    -- ========================================
    -- UPDATE: recipient consent only
    -- ========================================

    IF TG_OP = 'UPDATE' THEN

        -- Immutable request identity.

        IF NEW.id IS DISTINCT FROM OLD.id

           OR NEW.user_id IS DISTINCT FROM
              OLD.user_id

           OR NEW.friend_email IS DISTINCT FROM
              OLD.friend_email

           OR NEW.created_at IS DISTINCT FROM
              OLD.created_at

        THEN

            RAISE EXCEPTION
                'Friendship identity is immutable'
                USING ERRCODE = '42501';

        END IF;


        IF OLD.status IS DISTINCT FROM 'pending'

           OR OLD.user_id = v_actor

           OR NEW.friend_id IS DISTINCT FROM v_actor

           OR NEW.status IS NULL

           OR NEW.status NOT IN (
               'accepted',
               'rejected'
           )

        THEN

            RAISE EXCEPTION
                'Invalid friendship transition'
                USING ERRCODE = '42501';

        END IF;


        -- A resolved invitation belongs only
        -- to the stored receiver UUID.

        IF OLD.friend_id IS NOT NULL THEN

            IF OLD.friend_id <> v_actor THEN

                RAISE EXCEPTION
                    'Not the invitation recipient'
                    USING ERRCODE = '42501';

            END IF;

        ELSE

            -- Resolve an email invitation only
            -- using the current verified email.

            IF lower(btrim(OLD.friend_email))
               IS DISTINCT FROM v_email THEN

                RAISE EXCEPTION
                    'Invitation email mismatch'
                    USING ERRCODE = '42501';

            END IF;

        END IF;


        RETURN NEW;

    END IF;


    RAISE EXCEPTION
        'Unsupported friendship operation';

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."guard_friendship_write"() FROM PUBLIC, anon, authenticated, service_role;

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

REVOKE ALL ON FUNCTION "fairshare_private"."guard_group_payment_snapshots"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.guard_support_reply()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    IF NOT COALESCE(
        public.is_app_admin(),
        false
    ) THEN

        RAISE EXCEPTION
            'Admin authorization required'
            USING ERRCODE = '42501';

    END IF;


    IF NEW.id IS DISTINCT FROM OLD.id

       OR NEW.user_id IS DISTINCT FROM OLD.user_id

       OR NEW.user_email IS DISTINCT FROM OLD.user_email

       OR NEW.user_name IS DISTINCT FROM OLD.user_name

       OR NEW.type IS DISTINCT FROM OLD.type

       OR NEW.message IS DISTINCT FROM OLD.message

       OR NEW.rating IS DISTINCT FROM OLD.rating

       OR NEW.created_at IS DISTINCT FROM OLD.created_at

    THEN

        RAISE EXCEPTION
            'Support request fields are immutable'
            USING ERRCODE = '42501';

    END IF;


    NEW.admin_reply := btrim(NEW.admin_reply);


    IF NEW.admin_reply IS NULL

       OR length(NEW.admin_reply)
          NOT BETWEEN 1 AND 4000

       OR NEW.status IS DISTINCT FROM 'resolved'

    THEN

        RAISE EXCEPTION
            'Invalid support reply'
            USING ERRCODE = '22023';

    END IF;


    IF OLD.admin_reply IS NOT DISTINCT FROM
       NEW.admin_reply

       AND OLD.status = 'resolved'

    THEN

        NEW.replied_at := OLD.replied_at;

    ELSE

        NEW.replied_at := now();

    END IF;


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."guard_support_reply"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.guard_support_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_email text;
    v_name text;

    v_hour_count integer;
    v_day_count integer;

    v_hour_limit integer;
    v_day_limit integer;

    v_rate_key text;

BEGIN

    IF NEW.user_id IS DISTINCT FROM v_actor THEN

        RAISE EXCEPTION
            'Invalid support identity'
            USING ERRCODE = '42501';

    END IF;


    IF NEW.status IS DISTINCT FROM 'pending'

       OR NEW.admin_reply IS NOT NULL

       OR NEW.replied_at IS NOT NULL

    THEN

        RAISE EXCEPTION
            'Invalid initial support state'
            USING ERRCODE = '42501';

    END IF;


    IF NEW.type IS NULL

       OR NEW.type NOT IN (
           'support', 'bug', 'feedback'
       )

    THEN

        RAISE EXCEPTION
            'Invalid support type'
            USING ERRCODE = '22023';

    END IF;


    NEW.message := btrim(NEW.message);


    IF NEW.message IS NULL

       OR length(NEW.message)
          NOT BETWEEN 1 AND 4000

    THEN

        RAISE EXCEPTION
            'Invalid support message length'
            USING ERRCODE = '22023';

    END IF;


    IF NEW.type = 'feedback'
       AND NEW.rating = 0

    THEN

        NEW.rating := NULL;

    END IF;


    IF NEW.rating IS NOT NULL

       AND (

           NEW.rating NOT BETWEEN 1 AND 5

           OR NEW.type <> 'feedback'

       )

    THEN

        RAISE EXCEPTION
            'Invalid support rating'
            USING ERRCODE = '22023';

    END IF;


    IF v_actor IS NULL THEN

        NEW.user_id := NULL;

        NEW.user_email := 'guest';

        NEW.user_name := 'Guest User';

        v_rate_key := 'support:guest';

        v_hour_limit := 20;

        v_day_limit := 100;

    ELSE

        SELECT

            u.email,

            COALESCE(

                NULLIF(
                    btrim(p.display_name),
                    ''
                ),

                NULLIF(
                    btrim(
                        u.raw_user_meta_data
                        ->>'display_name'
                    ),
                    ''
                ),

                'FairShare User'

            )

        INTO
            v_email,
            v_name

        FROM auth.users AS u

        LEFT JOIN public.profiles AS p
            ON p.id = u.id

        WHERE u.id = v_actor;


        IF NOT FOUND THEN

            RAISE EXCEPTION
                'Support account unavailable'
                USING ERRCODE = '42501';

        END IF;


        NEW.user_id := v_actor;

        NEW.user_email :=
            left(
                COALESCE(v_email, ''),
                254
            );

        NEW.user_name :=
            left(v_name, 120);

        v_rate_key :=
            'support:account:' || v_actor::text;

        v_hour_limit := 5;

        v_day_limit := 20;

    END IF;


    PERFORM pg_advisory_xact_lock(

        hashtextextended(
            v_rate_key,
            0
        )

    );


    SELECT

        count(*) FILTER (

            WHERE s.created_at >=
                now() - interval '1 hour'

        ),

        count(*)

    INTO
        v_hour_count,
        v_day_count

    FROM public.support_messages AS s

    WHERE s.user_id IS NOT DISTINCT FROM v_actor

      AND s.created_at >=
          now() - interval '24 hours';


    IF v_hour_count >= v_hour_limit

       OR v_day_count >= v_day_limit

    THEN

        RAISE EXCEPTION
            'Support submission limit reached'
            USING ERRCODE = 'P0001';

    END IF;


    NEW.id := gen_random_uuid();

    NEW.created_at := now();

    NEW.status := 'pending';

    NEW.admin_reply := NULL;

    NEW.replied_at := NULL;


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."guard_support_submission"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.has_current_payment_consent(p_bill_id text, p_member_id text, p_account_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM
            fairshare_private.bill_payment_consents AS c

        JOIN
            fairshare_private.bill_financial_revisions AS r

            ON r.bill_id = c.bill_id

            AND r.revision_token =
                c.revision_token

        WHERE c.bill_id = p_bill_id

          AND c.member_id = p_member_id

          AND c.account_id = p_account_id

          AND fairshare_private.is_verified_bill_member(

              c.bill_id,

              c.member_id,

              c.account_id

          )

    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."has_current_payment_consent"(p_bill_id text, p_member_id text, p_account_id uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.invalidate_identity_consents()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    DELETE FROM
        fairshare_private.bill_payment_consents

    WHERE bill_id = OLD.bill_id

      AND member_id = OLD.member_id

      AND account_id = OLD.account_id;


    RETURN OLD;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."invalidate_identity_consents"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.invalidate_member_verifications()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    DELETE FROM
        fairshare_private.bill_member_verifications
        AS v

    WHERE v.bill_id = NEW.id

      AND (

          NOT fairshare_private.valid_member_account_claim(

              NEW.data,

              v.member_id,

              v.account_id

          )

          OR OLD.user_id
             IS DISTINCT FROM NEW.user_id

      );


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."invalidate_member_verifications"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.invalidate_payment_grants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF TG_TABLE_NAME = 'bills' THEN
        IF OLD.data IS NOT DISTINCT FROM NEW.data
           AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
        THEN
            RETURN NEW;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM fairshare_private.payment_permissions_v2
            WHERE bill_id = NEW.id
        ) THEN
            RETURN NEW;
        END IF;

        BEGIN
            DELETE FROM fairshare_private.payment_permissions_v2 p
            WHERE p.bill_id = NEW.id
              AND (
                  NOT fairshare_private.payment_claim_valid(
                      p.bill_id, p.from_member_id, p.payer_user_id
                  )
                  OR NOT fairshare_private.payment_claim_valid(
                      p.bill_id, p.to_member_id, p.recipient_user_id
                  )
                  OR NOT EXISTS (
                      SELECT 1
                      FROM fairshare_private.payment_ledger(
                          NEW.data, NEW.user_id
                      ) t
                      WHERE t.payer_user_id = p.payer_user_id
                        AND t.receiver_user_id = p.recipient_user_id
                        AND t.from_member_id = p.from_member_id
                        AND t.to_member_id = p.to_member_id
                        AND t.amount > 0
                  )
              );
        EXCEPTION WHEN OTHERS THEN
            -- Invalid financial document: fail closed.
            DELETE FROM fairshare_private.payment_permissions_v2
            WHERE bill_id = NEW.id;
        END;

        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'bill_shares' THEN
        DELETE FROM fairshare_private.payment_permissions_v2
        WHERE bill_id = OLD.bill_id
          AND (
              payer_user_id = OLD.receiver_id
              OR recipient_user_id = OLD.receiver_id
          );
    ELSE
        DELETE FROM fairshare_private.payment_permissions_v2
        WHERE bill_id = OLD.bill_id
          AND (
              payer_user_id = OLD.account_id
              OR recipient_user_id = OLD.account_id
          );
    END IF;

    IF TG_OP = 'UPDATE' THEN
        RETURN NEW;
    END IF;

    RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."invalidate_payment_grants"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.invalidate_revision_consents()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    DELETE FROM
        fairshare_private.bill_payment_consents

    WHERE bill_id = NEW.bill_id

      AND revision_token
          IS DISTINCT FROM NEW.revision_token;


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."invalidate_revision_consents"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.is_compatible_legacy_payment_report(p_bill_id text, p_transfer_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM
            fairshare_private.legacy_payment_report_revisions AS m

        JOIN public.fairshare_payment_reports AS p

            ON p.bill_id = m.bill_id

            AND p.transfer_key = m.transfer_key

            AND p.financial_revision =
                m.legacy_revision

            AND p.payer_user_id =
                m.payer_user_id

            AND p.receiver_user_id =
                m.receiver_user_id

        JOIN
            fairshare_private.bill_financial_revisions AS r

            ON r.bill_id = m.bill_id

            AND r.revision_token =
                m.revision_token

        WHERE m.bill_id = p_bill_id

          AND m.transfer_key =
              p_transfer_key

    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."is_compatible_legacy_payment_report"(p_bill_id text, p_transfer_key text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.is_verified_bill_member(p_bill_id text, p_member_id text, p_account_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE

    v_bill public.bills%ROWTYPE;

BEGIN

    IF p_bill_id IS NULL

       OR p_member_id IS NULL

       OR p_account_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

       OR length(p_member_id)
          NOT BETWEEN 1 AND 200

    THEN

        RETURN false;

    END IF;


    SELECT *

    INTO v_bill

    FROM public.bills

    WHERE id = p_bill_id;


    IF NOT FOUND THEN

        RETURN false;

    END IF;


    -- Reject member IDs belonging to another account.

    IF EXISTS (

        SELECT 1

        FROM auth.users AS u

        WHERE u.id::text = lower(p_member_id)

          AND u.id <> p_account_id

    ) THEN

        RETURN false;

    END IF;


    -- Owner may identify their own member.
    -- No external account is verified by this branch.

    IF v_bill.user_id = p_account_id THEN

        IF fairshare_private.valid_member_account_claim(

            v_bill.data,

            p_member_id,

            p_account_id

        ) THEN

            RETURN true;

        END IF;


        -- Support historical owner member IDs
        -- without an explicit userId field.

        IF p_member_id <> p_account_id::text THEN

            RETURN false;

        END IF;


        RETURN

            EXISTS (

                SELECT 1

                FROM fairshare_private.bill_identity_records(
                    v_bill.data
                ) AS i

                WHERE i.member_id = p_member_id

            )

            AND NOT EXISTS (

                SELECT 1

                FROM fairshare_private.bill_identity_records(
                    v_bill.data
                ) AS i

                WHERE i.member_id = p_member_id

                  AND (

                      i.aliases_conflict

                      OR (

                          i.account_claim IS NOT NULL

                          AND i.account_claim <>
                              p_account_id::text

                      )

                  )

            )

            AND NOT EXISTS (

                SELECT 1

                FROM fairshare_private.bill_identity_records(
                    v_bill.data
                ) AS i

                WHERE i.member_id
                      IS DISTINCT FROM p_member_id

                  AND i.account_claim =
                      p_account_id::text

            );

    END IF;


    -- External identity must have a valid explicit claim.

    IF NOT fairshare_private.valid_member_account_claim(

        v_bill.data,

        p_member_id,

        p_account_id

    ) THEN

        RETURN false;

    END IF;


    -- Verification must belong to the same bill,
    -- member, account and active share relationship.

    RETURN EXISTS (

        SELECT 1

        FROM
            fairshare_private.bill_member_verifications AS v

        JOIN public.bill_shares AS s

            ON s.id = v.share_id

            AND s.bill_id = v.bill_id

            AND s.receiver_id = v.account_id

            AND s.sender_id = v_bill.user_id

        WHERE v.bill_id = p_bill_id

          AND v.member_id = p_member_id

          AND v.account_id = p_account_id

    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."is_verified_bill_member"(p_bill_id text, p_member_id text, p_account_id uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.legacy_payment_revision(p_data jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT md5(
        (
            p_data
            - 'transfer_confirmations'
            - 'settled_transfers'
            - 'updatedAt'
            - 'updated_at'
        )::text
    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."legacy_payment_revision"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.notify_bill_shared()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_title text;
BEGIN

    SELECT b.title
    INTO v_title

    FROM public.bills AS b

    WHERE b.id = NEW.bill_id
      AND b.user_id = NEW.sender_id;


    IF NOT FOUND

       OR NEW.sender_id = NEW.receiver_id

    THEN

        RAISE EXCEPTION
            'Invalid bill share'
            USING ERRCODE = '42501';

    END IF;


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

        NEW.receiver_id,

        'bill_shared',

        'billSharedTitle',

        'Bạn được chia sẻ hóa đơn "' ||
        COALESCE(v_title, 'Hóa đơn') || '".',

        jsonb_build_object(
            'billId', NEW.bill_id,
            'shareId', NEW.id,
            'source', 'bill_share_trigger'
        ),

        false,

        now()

    WHERE NOT EXISTS (

        SELECT 1

        FROM public.notifications AS n

        WHERE n.user_id = NEW.receiver_id

          AND n.type = 'bill_shared'

          AND n.data->>'shareId' =
              NEW.id::text

    );


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."notify_bill_shared"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.notify_support_reply()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN

    IF NEW.admin_reply IS NOT DISTINCT FROM
       OLD.admin_reply

    THEN
        RETURN NEW;
    END IF;


    IF NEW.admin_reply IS NULL

       OR btrim(NEW.admin_reply) = ''

       OR NEW.user_id IS NULL

    THEN
        RETURN NEW;
    END IF;


    IF NOT COALESCE(
        public.is_app_admin(),
        false
    ) THEN

        RAISE EXCEPTION
            'Admin authorization required'
            USING ERRCODE = '42501';

    END IF;


    INSERT INTO public.notifications (
        user_id,
        type,
        title,
        description,
        data,
        is_read,
        created_at
    )

    VALUES (

        NEW.user_id,

        'support_reply',

        'Phản hồi từ Quản trị viên',

        left(NEW.admin_reply, 4000),

        jsonb_build_object(
            'messageId', NEW.id,
            'source', 'support_reply_trigger'
        ),

        false,

        now()

    );


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."notify_support_reply"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.payment_authorization(p_bill_id text, p_transfer_key text, p_actor uuid, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_bill public.bills%ROWTYPE;
    v_revision record;
    v_transfer record;
    v_payer_valid boolean;
    v_receiver_valid boolean;
    v_payer_verified boolean;
    v_receiver_verified boolean;
    v_current boolean;
    v_ready boolean;
BEGIN
    IF p_actor IS NULL
       OR p_bill_id IS NULL
       OR p_transfer_key IS NULL
       OR p_revision_token IS NULL
    THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_bill
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND (
          b.user_id = p_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = p_actor
          )
      );

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT * INTO STRICT v_revision
    FROM fairshare_private.bill_financial_revisions
    WHERE bill_id = p_bill_id;

    IF v_revision.fingerprint IS DISTINCT FROM
        fairshare_private.financial_fingerprint(
            v_bill.data, v_bill.user_id
        )
    THEN
        RAISE EXCEPTION 'Financial revision inconsistent';
    END IF;

    BEGIN
        SELECT * INTO STRICT v_transfer
        FROM fairshare_private.payment_ledger(
            v_bill.data, v_bill.user_id
        )
        WHERE transfer_key = p_transfer_key;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RETURN NULL;
    END;

    IF v_bill.user_id <> p_actor
       AND v_transfer.payer_user_id IS DISTINCT FROM p_actor
       AND v_transfer.receiver_user_id IS DISTINCT FROM p_actor
    THEN
        RETURN NULL;
    END IF;

    v_payer_valid :=
        fairshare_private.payment_claim_valid(
            p_bill_id,
            v_transfer.from_member_id,
            v_transfer.payer_user_id
        );

    v_receiver_valid :=
        fairshare_private.payment_claim_valid(
            p_bill_id,
            v_transfer.to_member_id,
            v_transfer.receiver_user_id
        );

    v_payer_verified := COALESCE(
        fairshare_private.is_verified_bill_member(
            p_bill_id,
            v_transfer.from_member_id,
            v_transfer.payer_user_id
        ), false
    );

    v_receiver_verified := COALESCE(
        fairshare_private.is_verified_bill_member(
            p_bill_id,
            v_transfer.to_member_id,
            v_transfer.receiver_user_id
        ), false
    );

    v_current :=
        v_revision.revision_token = p_revision_token;

    v_ready := COALESCE(
        v_current
        AND v_payer_valid
        AND v_receiver_valid
        AND v_transfer.amount > 0
        AND v_transfer.payer_user_id <>
            v_transfer.receiver_user_id,
        false
    );

    RETURN jsonb_build_object(
        'billId', p_bill_id,
        'transferKey', p_transfer_key,
        'revisionToken', v_revision.revision_token,
        'revisionNumber', v_revision.revision_number,
        'revisionCurrent', v_current,
        'canAccess', true,

        'payerClaimValid', v_payer_valid,
        'receiverClaimValid', v_receiver_valid,
        'payerIdentityVerified', v_payer_verified,
        'receiverIdentityVerified', v_receiver_verified,
        'identityVerified',
            v_payer_verified AND v_receiver_verified,

        -- Retained for compatibility with the preview.
        -- No longer used as authorization requirements.
        'payerConsented',
            fairshare_private.has_current_payment_consent(
                p_bill_id,
                v_transfer.from_member_id,
                v_transfer.payer_user_id
            ),
        'receiverConsented',
            fairshare_private.has_current_payment_consent(
                p_bill_id,
                v_transfer.to_member_id,
                v_transfer.receiver_user_id
            ),
        'consentRequired', false,

        'authorizationReady', v_ready,

        'canInitiateReport',
            COALESCE(
                v_ready AND v_transfer.payer_user_id = p_actor,
                false
            ),
        'canInitiateConfirm',
            COALESCE(
                v_ready AND v_transfer.receiver_user_id = p_actor,
                false
            ),

        -- Internal mutation still requires actor verification.
        'canReport',
            COALESCE(
                v_ready AND v_payer_verified
                AND v_transfer.payer_user_id = p_actor,
                false
            ),
        'canConfirm',
            COALESCE(
                v_ready AND v_receiver_verified
                AND v_transfer.receiver_user_id = p_actor,
                false
            ),

        'legacyReportCompatible',
            fairshare_private.is_compatible_legacy_payment_report(
                p_bill_id, p_transfer_key
            )
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_authorization"(p_bill_id text, p_transfer_key text, p_actor uuid, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.payment_claim_valid(p_bill_id text, p_member_id text, p_account_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_bill public.bills%ROWTYPE;
BEGIN
    IF p_account_id IS NULL
       OR p_member_id IS NULL
       OR length(p_member_id) NOT BETWEEN 1 AND 200
    THEN
        RETURN false;
    END IF;

    SELECT * INTO v_bill
    FROM public.bills
    WHERE id = p_bill_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF p_account_id = v_bill.user_id THEN
        RETURN COALESCE(
            fairshare_private.is_verified_bill_member(
                p_bill_id, p_member_id, p_account_id
            ), false
        );
    END IF;

    RETURN COALESCE(
        fairshare_private.valid_member_account_claim(
            v_bill.data, p_member_id, p_account_id
        ), false
    )
    AND EXISTS (
        SELECT 1
        FROM public.bill_shares s
        WHERE s.bill_id = p_bill_id
          AND s.sender_id = v_bill.user_id
          AND s.receiver_id = p_account_id
    )
    AND NOT EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id::text = lower(p_member_id)
          AND u.id <> p_account_id
    );
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_claim_valid"(p_bill_id text, p_member_id text, p_account_id uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.payment_ledger(p_data jsonb, p_owner uuid)
 RETURNS TABLE(transfer_key text, from_member_id text, to_member_id text, amount numeric, payer_user_id uuid, receiver_user_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_member jsonb;
  v_stage jsonb;
  v_item jsonb;
  v_id text;
  v_account_text text;
  v_uid uuid;
  v_ids text[] := ARRAY[]::text[];
  v_users uuid[] := ARRAY[]::uuid[];
  v_owed numeric[] := ARRAY[]::numeric[];
  v_paid numeric[] := ARRAY[]::numeric[];
  v_balances numeric[] := ARRAY[]::numeric[];
  v_credits integer[];
  v_debts integer[];
  v_idx integer;
  v_payer_idx integer;
  v_assigned text[];
  v_assignee text;
  v_payer text;
  v_price_txt text;
  v_qty_txt text;
  v_rate_txt text;
  v_tax numeric;
  v_tip numeric;
  v_factor numeric;
  v_line numeric;
  v_stage_total numeric;
  v_items_count integer := 0;
  v_c integer := 1;
  v_d integer := 1;
  v_credit_idx integer;
  v_debt_idx integer;
  v_amount numeric;
  v_mode text;
BEGIN
  IF p_data IS NULL
     OR jsonb_typeof(p_data) <> 'object'
     OR p_data->>'currency' NOT IN ('VND', 'RUB')
     OR p_data->>'splitMode' IS DISTINCT FROM 'ITEMIZED'
  THEN
    RAISE EXCEPTION
      'Invalid bill/currency or unsupported split mode';
  END IF;

  IF jsonb_typeof(p_data->'members') <> 'array'
     OR jsonb_array_length(p_data->'members') > 80
  THEN
    RAISE EXCEPTION 'Invalid members';
  END IF;

  FOR v_member IN
    SELECT value
    FROM pg_catalog.jsonb_array_elements(p_data->'members')
    UNION ALL
    SELECT value
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(p_data->'timelineMembers') = 'array'
        THEN p_data->'timelineMembers'
        ELSE '[]'::jsonb
      END
    )
  LOOP
    v_id := NULLIF(v_member->>'id', '');

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Missing member ID';
    END IF;

    v_account_text := COALESCE(
      NULLIF(v_member->>'userId', ''),
      NULLIF(v_member->>'user_id', '')
    );

    v_uid := NULL;

    IF v_account_text IS NOT NULL THEN
      BEGIN
        v_uid := v_account_text::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Invalid verified account ID';
      END;
    END IF;

    IF v_id = p_owner::text THEN
      IF v_uid IS NOT NULL AND v_uid <> p_owner THEN
        RAISE EXCEPTION 'Owner identity mismatch';
      END IF;

      v_uid := p_owner;
    END IF;

    v_idx := pg_catalog.array_position(v_ids, v_id);

    IF v_idx IS NOT NULL THEN
      IF v_users[v_idx] IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Conflicting member identity';
      END IF;
      CONTINUE;
    END IF;

    IF v_uid IS NOT NULL AND v_uid = ANY(v_users) THEN
      RAISE EXCEPTION
        'One account linked to two different members';
    END IF;

    v_ids := pg_catalog.array_append(v_ids, v_id);
    v_users := pg_catalog.array_append(v_users, v_uid);
    v_owed := pg_catalog.array_append(v_owed, 0::numeric);
    v_paid := pg_catalog.array_append(v_paid, 0::numeric);
  END LOOP;

  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'Empty members';
  END IF;

  v_mode := CASE
    WHEN p_data->>'mode' = 'TIMELINE'
      OR (
        jsonb_typeof(p_data->'expenses') = 'array'
        AND jsonb_array_length(p_data->'expenses') > 0
      )
    THEN 'TIMELINE'
    ELSE 'SINGLE'
  END;

  FOR v_stage IN
    SELECT value
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN v_mode = 'TIMELINE' THEN
          CASE
            WHEN jsonb_typeof(p_data->'expenses') = 'array'
            THEN p_data->'expenses'
            ELSE '[]'::jsonb
          END
        ELSE pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'payerId', p_data->>'paidByMemberId',
            'items', COALESCE(p_data->'items','[]'::jsonb),
            'taxPercent', COALESCE(
              p_data->'taxPercent','0'::jsonb
            ),
            'tipPercent', COALESCE(
              p_data->'tipPercent','0'::jsonb
            )
          )
        )
      END
    )
  LOOP
    IF jsonb_typeof(v_stage->'items') <> 'array' THEN
      RAISE EXCEPTION 'Invalid expense items';
    END IF;

    IF jsonb_array_length(v_stage->'items') = 0 THEN
      CONTINUE;
    END IF;

    v_payer := v_stage->>'payerId';
    v_payer_idx := pg_catalog.array_position(v_ids, v_payer);

    IF v_payer_idx IS NULL THEN
      RAISE EXCEPTION 'Invalid expense payer';
    END IF;

    v_rate_txt := COALESCE(v_stage->>'taxPercent', '0');

    IF v_rate_txt !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$' THEN
      RAISE EXCEPTION 'Invalid tax rate';
    END IF;

    v_tax := v_rate_txt::numeric;

    v_rate_txt := COALESCE(v_stage->>'tipPercent', '0');

    IF v_rate_txt !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$' THEN
      RAISE EXCEPTION 'Invalid tip rate';
    END IF;

    v_tip := v_rate_txt::numeric;

    IF v_tax > 100 OR v_tip > 100 THEN
      RAISE EXCEPTION 'Excessive tax or tip';
    END IF;

    v_factor := 1 + (v_tax + v_tip) / 100;
    v_stage_total := 0;

    FOR v_item IN
      SELECT value
      FROM pg_catalog.jsonb_array_elements(v_stage->'items')
    LOOP
      v_items_count := v_items_count + 1;

      IF v_items_count > 800 THEN
        RAISE EXCEPTION 'Too many items';
      END IF;

      v_price_txt := v_item->>'price';
      v_qty_txt := v_item->>'quantity';

      IF v_price_txt IS NULL
         OR v_qty_txt IS NULL
         OR v_price_txt !~ '^[0-9]{1,12}(\.[0-9]{1,4})?$'
         OR v_qty_txt !~ '^[0-9]{1,7}(\.[0-9]{1,4})?$'
         OR v_qty_txt::numeric <= 0
      THEN
        RAISE EXCEPTION 'Invalid item price/quantity';
      END IF;

      IF jsonb_typeof(v_item->'assignedMemberIds') <> 'array'
         OR jsonb_array_length(
           v_item->'assignedMemberIds'
         ) = 0
      THEN
        RAISE EXCEPTION 'Unassigned legacy item';
      END IF;

      SELECT pg_catalog.array_agg(value)
      INTO v_assigned
      FROM pg_catalog.jsonb_array_elements_text(
        v_item->'assignedMemberIds'
      );

      IF cardinality(v_assigned) > 80
         OR cardinality(v_assigned) < 1
      THEN
        RAISE EXCEPTION 'Invalid assignment';
      END IF;

      IF (
        SELECT count(DISTINCT x)
        FROM pg_catalog.unnest(v_assigned) AS x
      ) <> cardinality(v_assigned)
      THEN
        RAISE EXCEPTION 'Duplicate item assignment';
      END IF;

      v_line := v_price_txt::numeric *
                v_qty_txt::numeric;

      v_stage_total := v_stage_total +
                       v_line * v_factor;

      FOREACH v_assignee IN ARRAY v_assigned LOOP
        v_idx := pg_catalog.array_position(
          v_ids, v_assignee
        );

        IF v_idx IS NULL THEN
          RAISE EXCEPTION 'Orphan assigned member';
        END IF;

        v_owed[v_idx] := v_owed[v_idx] +
          v_line * v_factor / cardinality(v_assigned);
      END LOOP;
    END LOOP;

    v_paid[v_payer_idx] := v_paid[v_payer_idx] +
                           v_stage_total;
  END LOOP;

  IF v_items_count = 0 THEN
    RETURN;
  END IF;

  IF (
    SELECT sum(x)
    FROM pg_catalog.unnest(v_paid) AS x
  ) > 1000000000000 THEN
    RAISE EXCEPTION 'Bill exceeds safe payment range';
  END IF;

  IF abs(
    (SELECT sum(x) FROM pg_catalog.unnest(v_paid) AS x) -
    (SELECT sum(x) FROM pg_catalog.unnest(v_owed) AS x)
  ) > 0.000001 THEN
    RAISE EXCEPTION
      'Settlement balance does not conserve money';
  END IF;

  FOR v_idx IN 1..cardinality(v_ids) LOOP
    v_balances := pg_catalog.array_append(
      v_balances,
      v_paid[v_idx] - v_owed[v_idx]
    );
  END LOOP;

  SELECT pg_catalog.array_agg(
    n ORDER BY v_balances[n] DESC, n ASC
  )
  INTO v_credits
  FROM pg_catalog.generate_series(
    1, cardinality(v_ids)
  ) AS n
  WHERE v_balances[n] > 0.01;

  SELECT pg_catalog.array_agg(
    n ORDER BY v_balances[n] ASC, n ASC
  )
  INTO v_debts
  FROM pg_catalog.generate_series(
    1, cardinality(v_ids)
  ) AS n
  WHERE v_balances[n] < -0.01;

  WHILE v_credits IS NOT NULL
    AND v_debts IS NOT NULL
    AND v_c <= cardinality(v_credits)
    AND v_d <= cardinality(v_debts)
  LOOP
    v_credit_idx := v_credits[v_c];
    v_debt_idx := v_debts[v_d];

    v_amount := LEAST(
      v_balances[v_credit_idx],
      -v_balances[v_debt_idx]
    );

    IF v_amount <= 0.01 OR round(v_amount) < 1 THEN
      RAISE EXCEPTION
        'Sub-minimum transaction amount';
    END IF;

    transfer_key :=
      v_ids[v_debt_idx] || '>' ||
      v_ids[v_credit_idx] || ':' ||
      round(v_amount)::bigint::text;

    from_member_id := v_ids[v_debt_idx];
    to_member_id := v_ids[v_credit_idx];
    amount := v_amount;
    payer_user_id := v_users[v_debt_idx];
    receiver_user_id := v_users[v_credit_idx];

    RETURN NEXT;

    v_balances[v_credit_idx] :=
      v_balances[v_credit_idx] - v_amount;

    v_balances[v_debt_idx] :=
      v_balances[v_debt_idx] + v_amount;

    IF abs(v_balances[v_credit_idx]) < 0.01 THEN
      v_c := v_c + 1;
    END IF;

    IF abs(v_balances[v_debt_idx]) < 0.01 THEN
      v_d := v_d + 1;
    END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_ledger"(p_data jsonb, p_owner uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.payment_ledger_versioned_preview(p_data jsonb, p_owner uuid)
 RETURNS TABLE(transfer_key text, from_member_id text, to_member_id text, amount numeric, payer_user_id uuid, receiver_user_id uuid, amount_minor text, calculation_version text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
    v_currency text;
    v_scale integer;
    v_transfer jsonb;
    v_member jsonb;
    v_minor numeric;

BEGIN

    IF jsonb_typeof(p_data)
        IS DISTINCT FROM 'object'
    OR p_owner IS NULL
    THEN
        RAISE EXCEPTION 'Invalid ledger document'
            USING ERRCODE = '22023';
    END IF;


    -- Legacy: preserve existing calculation,
    -- ordering, amounts and account mapping.

    IF NOT (p_data ? 'calculationVersion') THEN

        RETURN QUERY

        SELECT
            t.transfer_key,
            t.from_member_id,
            t.to_member_id,
            t.amount,
            t.payer_user_id,
            t.receiver_user_id,
            NULL::text,
            NULL::text

        FROM fairshare_private.payment_ledger(
            p_data,
            p_owner
        ) AS t;

        RETURN;

    END IF;


    -- Never downgrade an unknown version.

    IF p_data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;


    v_result :=
        fairshare_private.fin_v2_calculate_strict(
            p_data
        );


    -- Incomplete bills cannot produce a
    -- payable settlement ledger.

    IF v_result->>'status'
        IS DISTINCT FROM 'complete'
    OR jsonb_typeof(v_result->'settlements')
        IS DISTINCT FROM 'array'
    OR jsonb_typeof(v_result->'memberBreakdowns')
        IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'INCOMPLETE_FINANCIAL_LEDGER'
            USING ERRCODE = '22023';
    END IF;


    -- Validate every member, including members
    -- with no outstanding transfers.

    FOR v_member IN
        SELECT value
        FROM jsonb_array_elements(
            v_result->'memberBreakdowns'
        )
    LOOP

        IF octet_length(
            v_member->>'memberId'
        ) > 112
        THEN
            RAISE EXCEPTION 'MEMBER_ID_LENGTH_LIMIT'
                USING ERRCODE = '22023';
        END IF;

    END LOOP;


    v_currency := v_result->>'currency';

    v_scale :=
        (v_result->>'minorUnitScale')::integer;

    IF NOT (
        (v_currency = 'VND' AND v_scale = 1)
        OR
        (v_currency = 'RUB' AND v_scale = 100)
    ) THEN
        RAISE EXCEPTION 'Invalid ledger currency scale'
            USING ERRCODE = '22023';
    END IF;


    FOR v_transfer IN

        SELECT value
        FROM jsonb_array_elements(
            v_result->'settlements'
        )

    LOOP

        from_member_id :=
            v_transfer->>'fromMemberId';

        to_member_id :=
            v_transfer->>'toMemberId';

        amount_minor :=
            v_transfer->>'amount';

        v_minor := amount_minor::numeric;


        transfer_key :=
            fairshare_private.fin_v2_transfer_key(
                v_currency,
                from_member_id,
                to_member_id,
                v_minor
            );


        -- Exact conversion to major units.
        -- No floating-point arithmetic.

        amount := v_minor / v_scale::numeric;


        calculation_version :=
            'fairshare-financial-v2.0.0';


        -- Identity integration is intentionally
        -- deferred to E.3. Never authorize from
        -- unverified JSON claims.

        payer_user_id := NULL;
        receiver_user_id := NULL;

        RETURN NEXT;

    END LOOP;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_ledger_versioned_preview"(p_data jsonb, p_owner uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.payment_state_v2(p_bill_id text, p_transfer_key text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE

    v_state jsonb;

    v_bill public.bills%ROWTYPE;

    v_historical boolean;

    v_legacy_confirmations jsonb;

    v_legacy_settled jsonb;

BEGIN

    v_state :=
        fairshare_private.payment_state_v2_base(

            p_bill_id,

            p_transfer_key,

            p_revision_token

        );


    IF v_state IS NULL THEN
        RETURN NULL;
    END IF;


    SELECT *

    INTO STRICT v_bill

    FROM public.bills

    WHERE id = p_bill_id;


    -- A payment from an older revision may
    -- belong to a different transfer key.
    -- Protect the whole bill, not only one pair.

    v_historical := EXISTS (

        SELECT 1

        FROM fairshare_private.payment_reports_v2 AS r

        WHERE r.bill_id = p_bill_id

          AND r.revision_token <>
              p_revision_token

          AND (

              r.payer_reported_at IS NOT NULL

              OR r.receiver_confirmed_at IS NOT NULL

          )

    )

    OR EXISTS (

        SELECT 1

        FROM public.fairshare_payment_reports AS r

        WHERE r.bill_id = p_bill_id

          AND (

              r.payer_reported_at IS NOT NULL

              OR r.receiver_confirmed_at IS NOT NULL

          )

          AND NOT
              fairshare_private.is_compatible_legacy_payment_report(

                  r.bill_id,

                  r.transfer_key

              )

    );


    -- Embedded legacy payment records have
    -- no reliable financial revision binding.
    -- Require reconciliation conservatively.

    FOREACH v_legacy_confirmations IN ARRAY

        ARRAY[

            v_bill.transfer_confirmations,

            v_bill.data->'transfer_confirmations'

        ]

    LOOP

        IF jsonb_typeof(v_legacy_confirmations)
            = 'object'

        THEN

            IF EXISTS (

                SELECT 1

                FROM jsonb_each(
                    v_legacy_confirmations
                ) AS c

                WHERE c.value->>'payerConfirmed' =
                    'true'

                   OR c.value->>'receiverConfirmed' =
                    'true'

            ) THEN

                v_historical := true;

            END IF;

        END IF;

    END LOOP;


    FOREACH v_legacy_settled IN ARRAY

        ARRAY[

            v_bill.settled_transfers,

            v_bill.data->'settled_transfers'

        ]

    LOOP

        IF jsonb_typeof(v_legacy_settled)
            = 'array'

        THEN

            IF jsonb_array_length(
                v_legacy_settled
            ) > 0

            THEN

                v_historical := true;

            END IF;

        ELSIF jsonb_typeof(v_legacy_settled)
            = 'object'

        THEN

            IF v_legacy_settled <> '{}'::jsonb
            THEN

                v_historical := true;

            END IF;

        END IF;

    END LOOP;


    IF NOT v_historical THEN
        RETURN v_state;
    END IF;


    -- Preserve current recorded payment status.
    -- Never describe historical money as unpaid.

    RETURN v_state || jsonb_build_object(

        'status',

            CASE

                WHEN v_state->>'status' = 'pending'

                    THEN 'legacy_locked'

                ELSE v_state->>'status'

            END,

        'locked',
            true,

        'historicalReviewRequired',
            true,

        'lockReason',
            'historical_payment_reconciliation'

    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_state_v2"(p_bill_id text, p_transfer_key text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.payment_state_v2_base(p_bill_id text, p_transfer_key text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE

    v_bill public.bills%ROWTYPE;

    v_report
        fairshare_private.payment_reports_v2%ROWTYPE;

    v_legacy
        public.fairshare_payment_reports%ROWTYPE;

    v_state text := 'pending';

    v_source text := 'none';

    v_locked boolean := false;

    v_historical boolean := false;

BEGIN

    SELECT *

    INTO v_bill

    FROM public.bills

    WHERE id = p_bill_id;


    IF NOT FOUND THEN
        RETURN NULL;
    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM
            fairshare_private.bill_financial_revisions

        WHERE bill_id = p_bill_id

          AND revision_token =
              p_revision_token

    ) THEN

        RETURN NULL;

    END IF;


    -- Preserve old embedded bookkeeping.
    -- Check both sources independently.

    IF COALESCE(

        v_bill.transfer_confirmations
            ->p_transfer_key
            ->>'payerConfirmed' = 'true',

        false

    )

    OR COALESCE(

        v_bill.transfer_confirmations
            ->p_transfer_key
            ->>'receiverConfirmed' = 'true',

        false

    )

    OR COALESCE(

        v_bill.data
            ->'transfer_confirmations'
            ->p_transfer_key
            ->>'payerConfirmed' = 'true',

        false

    )

    OR COALESCE(

        v_bill.data
            ->'transfer_confirmations'
            ->p_transfer_key
            ->>'receiverConfirmed' = 'true',

        false

    )

    OR COALESCE(

        v_bill.settled_transfers
            ? p_transfer_key,

        false

    )

    OR COALESCE(

        v_bill.data
            ->'settled_transfers'
            ? p_transfer_key,

        false

    )

    THEN

        RETURN jsonb_build_object(

            'status', 'legacy_locked',

            'source', 'embedded_legacy',

            'locked', true,

            'historicalReviewRequired', true

        );

    END IF;


    -- Current V2 report.

    SELECT *

    INTO v_report

    FROM fairshare_private.payment_reports_v2

    WHERE bill_id = p_bill_id

      AND transfer_key = p_transfer_key

      AND revision_token =
          p_revision_token;


    IF FOUND THEN

        v_state := CASE

            WHEN v_report.receiver_confirmed_at
                 IS NOT NULL

                THEN 'confirmed'

            WHEN v_report.payer_reported_at
                 IS NOT NULL

                THEN 'reported'

            ELSE 'pending'

        END;


        v_source := 'v2';

    ELSE

        -- Preserve compatible V1 report status.
        -- Do not grant new authorization from it.

        SELECT *

        INTO v_legacy

        FROM public.fairshare_payment_reports

        WHERE bill_id = p_bill_id

          AND transfer_key = p_transfer_key;


        IF FOUND

           AND
            fairshare_private.is_compatible_legacy_payment_report(

                p_bill_id,

                p_transfer_key

            )

        THEN

            v_state := CASE

                WHEN v_legacy.receiver_confirmed_at
                     IS NOT NULL

                    THEN 'confirmed'

                WHEN v_legacy.payer_reported_at
                     IS NOT NULL

                    THEN 'reported'

                ELSE 'pending'

            END;


            v_source := 'legacy';


            -- Legacy reports remain read-only
            -- until explicitly reconciled.

            v_locked :=

                v_legacy.payer_reported_at
                    IS NOT NULL

                OR v_legacy.receiver_confirmed_at
                    IS NOT NULL;

        END IF;

    END IF;


    -- Historical reports must not become
    -- current merely because a transfer key matches.

    v_historical := EXISTS (

        SELECT 1

        FROM fairshare_private.payment_reports_v2 AS r

        WHERE r.bill_id = p_bill_id

          AND r.transfer_key = p_transfer_key

          AND r.revision_token <>
              p_revision_token

          AND (

              r.payer_reported_at IS NOT NULL

              OR r.receiver_confirmed_at IS NOT NULL

          )

    )

    OR EXISTS (

        SELECT 1

        FROM public.fairshare_payment_reports AS r

        WHERE r.bill_id = p_bill_id

          AND r.transfer_key = p_transfer_key

          AND (

              r.payer_reported_at IS NOT NULL

              OR r.receiver_confirmed_at IS NOT NULL

          )

          AND NOT
              fairshare_private.is_compatible_legacy_payment_report(

                  p_bill_id,

                  p_transfer_key

              )

    );


    IF v_historical THEN

        v_locked := true;


        IF v_state = 'pending' THEN

            v_state := 'legacy_locked';

        END IF;

    END IF;


    RETURN jsonb_build_object(

        'status',
            v_state,

        'source',
            v_source,

        'locked',
            v_locked,

        'historicalReviewRequired',
            v_historical

    );

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_state_v2_base"(p_bill_id text, p_transfer_key text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.project_public_bill(p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    SELECT jsonb_build_object(
        'id',
            fairshare_private.public_typed_scalar(
                p_data->'id','string'
            ),

        'title',
            fairshare_private.public_typed_scalar(
                p_data->'title','string'
            ),

        'date',
            fairshare_private.public_typed_scalar(
                p_data->'date','string'
            ),

        'currency',
            fairshare_private.public_typed_scalar(
                p_data->'currency','string'
            ),

        'mode',
            fairshare_private.public_typed_scalar(
                p_data->'mode','string'
            ),

        'splitMode',
            fairshare_private.public_typed_scalar(
                p_data->'splitMode','string'
            ),

        'paidByMemberId',
            fairshare_private.public_typed_scalar(
                p_data->'paidByMemberId','string'
            ),

        'taxPercent',
            fairshare_private.public_typed_scalar(
                p_data->'taxPercent','number'
            ),

        'tipPercent',
            fairshare_private.public_typed_scalar(
                p_data->'tipPercent','number'
            ),

        'category',
            fairshare_private.public_typed_scalar(
                p_data->'category','string'
            ),

        'members',
            fairshare_private.public_safe_members(
                p_data->'members'
            ),

        'timelineMembers',
            fairshare_private.public_safe_members(
                p_data->'timelineMembers'
            ),

        'items',
            fairshare_private.public_safe_items(
                p_data->'items'
            ),

        'expenses',
            fairshare_private.public_safe_expenses(
                p_data->'expenses'
            )
    );
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."project_public_bill"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.project_shared_bill(p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT

        fairshare_private.safe_bill_scalars(

            p_data,

            ARRAY[
                'id',
                'title',
                'date',
                'currency',
                'mode',
                'splitMode',
                'category',
                'paidByMemberId'
            ],

            ARRAY[
                'taxPercent',
                'tipPercent'
            ]

        )

        || jsonb_build_object(

            'members',

            fairshare_private.safe_shared_members(
                p_data->'members'
            ),

            'timelineMembers',

            fairshare_private.safe_shared_members(
                p_data->'timelineMembers'
            ),

            'items',

            fairshare_private.safe_shared_items(
                p_data->'items'
            ),

            'expenses',

            fairshare_private.safe_shared_expenses(
                p_data->'expenses'
            )

        );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."project_shared_bill"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.public_safe_expenses(p_expenses jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id',
                    fairshare_private.public_typed_scalar(
                        v.expense->'id','string'
                    ),

                'title',
                    fairshare_private.public_typed_scalar(
                        v.expense->'title','string'
                    ),

                'date',
                    fairshare_private.public_typed_scalar(
                        v.expense->'date','string'
                    ),

                'payerId',
                    fairshare_private.public_typed_scalar(
                        v.expense->'payerId','string'
                    ),

                'participantIds',
                    fairshare_private.public_safe_id_array(
                        v.expense->'participantIds'
                    ),

                'taxPercent',
                    fairshare_private.public_typed_scalar(
                        v.expense->'taxPercent','number'
                    ),

                'tipPercent',
                    fairshare_private.public_typed_scalar(
                        v.expense->'tipPercent','number'
                    ),

                'items',
                    fairshare_private.public_safe_items(
                        v.expense->'items'
                    )
            )
            ORDER BY v.ord
        ),
        '[]'::jsonb
    )
    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_expenses) = 'array'
            THEN p_expenses
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS v(expense,ord)
    WHERE jsonb_typeof(v.expense) = 'object';
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."public_safe_expenses"(p_expenses jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.public_safe_id_array(p_values jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT COALESCE(
        jsonb_agg(v.value ORDER BY v.ord),
        '[]'::jsonb
    )
    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_values) = 'array'
            THEN p_values
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS v(value,ord)
    WHERE jsonb_typeof(v.value) = 'string';
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."public_safe_id_array"(p_values jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.public_safe_items(p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id',
                    fairshare_private.public_typed_scalar(
                        v.item->'id','string'
                    ),

                'name',
                    fairshare_private.public_typed_scalar(
                        v.item->'name','string'
                    ),

                'price',
                    fairshare_private.public_typed_scalar(
                        v.item->'price','number'
                    ),

                'quantity',
                    fairshare_private.public_typed_scalar(
                        v.item->'quantity','number'
                    ),

                'assignedMemberIds',
                    fairshare_private.public_safe_id_array(
                        v.item->'assignedMemberIds'
                    )
            )
            ORDER BY v.ord
        ),
        '[]'::jsonb
    )
    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_items) = 'array'
            THEN p_items
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS v(item,ord)
    WHERE jsonb_typeof(v.item) = 'object';
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."public_safe_items"(p_items jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.public_safe_members(p_members jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id',
                    fairshare_private.public_typed_scalar(
                        v.member->'id','string'
                    ),

                'name',
                    fairshare_private.public_typed_scalar(
                        v.member->'name','string'
                    ),

                'avatarColor',
                    fairshare_private.public_typed_scalar(
                        v.member->'avatarColor','string'
                    )
            )
            ORDER BY v.ord
        ),
        '[]'::jsonb
    )
    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_members) = 'array'
            THEN p_members
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS v(member,ord)
    WHERE jsonb_typeof(v.member) = 'object';
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."public_safe_members"(p_members jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.public_typed_scalar(p_value jsonb, p_expected_type text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE
        WHEN jsonb_typeof(p_value) = p_expected_type
        THEN p_value

        -- Preserve compatible legacy numeric strings.
        WHEN p_expected_type = 'number'
         AND jsonb_typeof(p_value) = 'string'
         AND (p_value #>> '{}')
             ~ '^-?[0-9]+([.][0-9]+)?([eE][+-]?[0-9]+)?$'
        THEN p_value

        ELSE NULL
    END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."public_typed_scalar"(p_value jsonb, p_expected_type text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.safe_bill_id_array(p_array jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT COALESCE(
        jsonb_agg(a.value ORDER BY a.position),
        '[]'::jsonb
    )

    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_array) = 'array'
            THEN p_array
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS a(value, position)

    WHERE jsonb_typeof(a.value) = 'string';

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."safe_bill_id_array"(p_array jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.safe_bill_scalars(p_object jsonb, p_string_keys text[], p_number_keys text[])
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT COALESCE(
        jsonb_object_agg(e.key, e.value),
        '{}'::jsonb
    )

    FROM jsonb_each(
        CASE
            WHEN jsonb_typeof(p_object) = 'object'
            THEN p_object
            ELSE '{}'::jsonb
        END
    ) AS e(key, value)

    WHERE (
        e.key = ANY(p_string_keys)
        AND jsonb_typeof(e.value) = 'string'
    )
    OR (
        e.key = ANY(p_number_keys)
        AND jsonb_typeof(e.value) = 'number'
    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."safe_bill_scalars"(p_object jsonb, p_string_keys text[], p_number_keys text[]) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.safe_shared_expenses(p_expenses jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT COALESCE(
        jsonb_agg(

            fairshare_private.safe_bill_scalars(
                e.value,

                ARRAY[
                    'id',
                    'title',
                    'date',
                    'time',
                    'payerId',
                    'category'
                ],

                ARRAY[
                    'taxPercent',
                    'tipPercent'
                ]
            )

            || jsonb_build_object(

                'participantIds',

                fairshare_private.safe_bill_id_array(
                    e.value->'participantIds'
                ),

                'items',

                fairshare_private.safe_shared_items(
                    e.value->'items'
                )

            )

            ORDER BY e.position

        ),
        '[]'::jsonb
    )

    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_expenses) = 'array'
            THEN p_expenses
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS e(value, position)

    WHERE jsonb_typeof(e.value) = 'object';

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."safe_shared_expenses"(p_expenses jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.safe_shared_items(p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT COALESCE(
        jsonb_agg(

            fairshare_private.safe_bill_scalars(
                i.value,

                ARRAY['id', 'name'],

                ARRAY['price', 'quantity']
            )

            || jsonb_build_object(
                'assignedMemberIds',

                fairshare_private.safe_bill_id_array(
                    i.value->'assignedMemberIds'
                )
            )

            ORDER BY i.position

        ),
        '[]'::jsonb
    )

    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_items) = 'array'
            THEN p_items
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS i(value, position)

    WHERE jsonb_typeof(i.value) = 'object';

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."safe_shared_items"(p_items jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.safe_shared_members(p_members jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    SELECT COALESCE(
        jsonb_agg(

            fairshare_private.safe_bill_scalars(
                m.value,

                ARRAY[
                    'id',
                    'name',
                    'avatarColor',
                    'userId',
                    'user_id'
                ],

                ARRAY[]::text[]
            )

            ORDER BY m.position

        ),
        '[]'::jsonb
    )

    FROM jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p_members) = 'array'
            THEN p_members
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS m(value, position)

    WHERE jsonb_typeof(m.value) = 'object';

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."safe_shared_members"(p_members jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.shared_bill_row(p_bill bills)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$

    SELECT jsonb_build_object(

        'id', p_bill.id,

        'user_id', p_bill.user_id,

        'title', p_bill.title,

        'created_at', p_bill.created_at,

        'data',

        fairshare_private.project_shared_bill(
            p_bill.data
        )

    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."shared_bill_row"(p_bill bills) FROM PUBLIC, anon, authenticated, service_role;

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

REVOKE ALL ON FUNCTION "fairshare_private"."strip_linked_payment_snapshots"(p_members jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.track_financial_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_fingerprint text;
BEGIN

    v_fingerprint :=
        fairshare_private.financial_fingerprint(
            NEW.data,
            NEW.user_id
        );


    INSERT INTO
        fairshare_private.bill_financial_revisions
        AS existing (

            bill_id,

            revision_number,

            revision_token,

            fingerprint,

            changed_at

        )

    VALUES (

        NEW.id,

        1,

        gen_random_uuid(),

        v_fingerprint,

        clock_timestamp()

    )

    ON CONFLICT (bill_id)

    DO UPDATE SET

        revision_number =
            existing.revision_number + 1,

        revision_token =
            gen_random_uuid(),

        fingerprint =
            EXCLUDED.fingerprint,

        changed_at =
            clock_timestamp()

    WHERE existing.fingerprint
        IS DISTINCT FROM EXCLUDED.fingerprint;


    RETURN NEW;

END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."track_financial_revision"() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.valid_member_account_claim(p_data jsonb, p_member_id text, p_account_id uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$

    WITH identities AS (

        SELECT *

        FROM fairshare_private.bill_identity_records(
            p_data
        )

    )

    SELECT COALESCE(

        p_account_id IS NOT NULL

        AND p_member_id IS NOT NULL

        AND length(p_member_id)
            BETWEEN 1 AND 200

        -- The requested member must exist.

        AND EXISTS (

            SELECT 1

            FROM identities AS i

            WHERE i.member_id = p_member_id

              AND i.account_claim =
                  p_account_id::text

        )

        -- Every snapshot of that member must
        -- claim the same account.

        AND NOT EXISTS (

            SELECT 1

            FROM identities AS i

            WHERE i.member_id = p_member_id

              AND (

                  i.aliases_conflict

                  OR i.account_claim
                     IS DISTINCT FROM
                     p_account_id::text

              )

        )

        -- One account cannot represent
        -- multiple members in the same bill.

        AND NOT EXISTS (

            SELECT 1

            FROM identities AS i

            WHERE i.member_id
                  IS DISTINCT FROM p_member_id

              AND (

                  i.account_claim =
                      p_account_id::text

                  OR i.member_id =
                      p_account_id::text

              )

        ),

        false

    );

$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."valid_member_account_claim"(p_data jsonb, p_member_id text, p_account_id uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fairshare_private.verify_payment_actor(p_bill_id text, p_member_id text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
BEGIN
    IF NOT fairshare_private.payment_claim_valid(
        p_bill_id, p_member_id, v_actor
    ) THEN
        RAISE EXCEPTION 'Payment identity unavailable'
            USING ERRCODE = '42501';
    END IF;

    IF NOT fairshare_private.is_verified_bill_member(
        p_bill_id, p_member_id, v_actor
    ) THEN
        IF NOT public.fairshare_verify_bill_member(
            p_bill_id, p_member_id
        ) THEN
            RAISE EXCEPTION 'Member verification failed'
                USING ERRCODE = '42501';
        END IF;
    END IF;
END;
$function$;

REVOKE ALL ON FUNCTION "fairshare_private"."verify_payment_actor"(p_bill_id text, p_member_id text) FROM PUBLIC, anon, authenticated, service_role;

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

REVOKE ALL ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) TO "service_role";

CREATE OR REPLACE FUNCTION public.admin_get_stats()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ DECLARE v_users INT; v_bills INT; v_shares INT; v_pending INT; BEGIN IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;    SELECT COUNT(*) INTO v_users FROM auth.users; SELECT COUNT(*) INTO v_bills FROM public.bills; SELECT COUNT(*) INTO v_shares FROM public.bill_shares; SELECT COUNT(*) INTO v_pending FROM public.support_messages WHERE status = 'pending';    RETURN json_build_object( 'totalUsers', v_users, 'totalBills', v_bills, 'totalShares', v_shares, 'pendingMessages', v_pending ); END; $function$;

REVOKE ALL ON FUNCTION "public"."admin_get_stats"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."admin_get_stats"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_get_stats"() TO "service_role";

CREATE OR REPLACE FUNCTION public.admin_get_users()
 RETURNS TABLE(id uuid, email text, display_name text, role text, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, bill_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;    RETURN QUERY SELECT u.id, u.email::TEXT, COALESCE(p.display_name, u.raw_user_meta_data->>'display_name', split_part(u.email, '@', 1))::TEXT AS display_name, COALESCE(a.role, 'user')::TEXT AS role, u.created_at, u.last_sign_in_at, (SELECT COUNT(*) FROM public.bills b WHERE b.user_id = u.id) AS bill_count FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id LEFT JOIN public.app_admins a ON a.user_id = u.id ORDER BY u.created_at DESC; END; $function$;

REVOKE ALL ON FUNCTION "public"."admin_get_users"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."admin_get_users"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_get_users"() TO "service_role";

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


    RETURN v_recipient_count;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_admin_broadcast"(p_i18n jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_admin_broadcast"(p_i18n jsonb) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_complete_ocr(p_user_id uuid, p_usage_id uuid, p_success boolean, p_error_code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_count integer;
BEGIN

    IF p_user_id IS NULL
       OR p_usage_id IS NULL
       OR p_success IS NULL
    THEN
        RAISE EXCEPTION
            'Invalid OCR completion'
            USING ERRCODE = '22023';
    END IF;


    IF p_success THEN

        IF p_error_code IS NOT NULL THEN
            RAISE EXCEPTION
                'Unexpected OCR error code'
                USING ERRCODE = '22023';
        END IF;

    ELSE

        IF p_error_code IS NULL
           OR p_error_code NOT IN (
               'PROVIDER_UNAVAILABLE',
               'PROVIDER_RATE_LIMIT',
               'PROVIDER_TIMEOUT',
               'INVALID_AI_RESPONSE',
               'INTERNAL_ERROR'
           )
        THEN
            RAISE EXCEPTION
                'Invalid OCR error code'
                USING ERRCODE = '22023';
        END IF;

    END IF;


    UPDATE public.ocr_usage
    SET
        status = CASE
            WHEN p_success THEN 'succeeded'
            ELSE 'failed'
        END,
        completed_at = v_now,
        lease_expires_at = NULL,
        error_code = p_error_code
    WHERE id = p_usage_id
      AND user_id = p_user_id
      AND status = 'processing'
      AND lease_expires_at > v_now;


    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count = 1;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_complete_ocr"(p_user_id uuid, p_usage_id uuid, p_success boolean, p_error_code text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_complete_ocr"(p_user_id uuid, p_usage_id uuid, p_success boolean, p_error_code text) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_create_payment_public_bill_link(p_bill_id text, p_recipient_member_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_token text;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
       OR p_recipient_member_id IS NULL
       OR length(p_recipient_member_id)
          NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION 'Invalid reference'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.*
    INTO v_bill
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND b.user_id = v_actor
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill ownership required'
            USING ERRCODE = '42501';
    END IF;

    -- The owner must be the verified payment recipient.

    IF NOT COALESCE(
        fairshare_private.is_verified_bill_member(
            p_bill_id,
            p_recipient_member_id,
            v_actor
        ),
        false
    ) THEN
        RAISE EXCEPTION
            'Only your own payment details may be published'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM fairshare_private.payment_ledger(
            v_bill.data,
            v_bill.user_id
        ) t
        WHERE t.to_member_id = p_recipient_member_id
          AND t.receiver_user_id = v_actor
          AND t.amount > 0
    ) THEN
        RAISE EXCEPTION
            'Payment recipient unavailable'
            USING ERRCODE = '42501';
    END IF;

    -- Require configured payment information.

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = v_actor
          AND (
              (
                  v_bill.data->>'currency' = 'VND'
                  AND NULLIF(
                      btrim(p.bank_name),''
                  ) IS NOT NULL
                  AND NULLIF(
                      btrim(p.account_number),''
                  ) IS NOT NULL
              )
              OR
              (
                  v_bill.data->>'currency' = 'RUB'
                  AND NULLIF(
                      btrim(p.phone_number),''
                  ) IS NOT NULL
              )
          )
    ) THEN
        RAISE EXCEPTION
            'Payment details not configured'
            USING ERRCODE = '22023';
    END IF;

    -- Reuse the existing serialized token mint RPC.

    v_token :=
        public.fairshare_create_public_bill_link(
            p_bill_id
        );

    UPDATE public.fairshare_public_bill_links
    SET payment_recipient_member_id =
        p_recipient_member_id
    WHERE bill_id = p_bill_id
      AND created_by = v_actor
      AND token_hash = extensions.digest(
          pg_catalog.decode(v_token,'hex'),
          'sha256'
      );

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Could not configure link permission';
    END IF;

    RETURN v_token;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_create_payment_public_bill_link"(p_bill_id text, p_recipient_member_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_payment_public_bill_link"(p_bill_id text, p_recipient_member_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_create_payment_public_bill_link_with_qr(p_bill_id text, p_recipient_member_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_token text;
BEGIN
    v_token :=
        public.fairshare_create_payment_public_bill_link(
            p_bill_id,
            p_recipient_member_id
        );

    UPDATE public.fairshare_public_bill_links
    SET payment_qr_allowed = true
    WHERE bill_id = p_bill_id
      AND created_by = auth.uid()
      AND payment_recipient_member_id =
          p_recipient_member_id
      AND token_hash = extensions.digest(
          pg_catalog.decode(v_token, 'hex'),
          'sha256'
      );

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Could not configure QR permission';
    END IF;

    RETURN v_token;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_create_payment_public_bill_link_with_qr"(p_bill_id text, p_recipient_member_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_payment_public_bill_link_with_qr"(p_bill_id text, p_recipient_member_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_create_public_bill_link(p_bill_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_token text;
    v_hash bytea;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION 'Invalid bill reference'
            USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND b.user_id = v_actor
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Only the bill owner can create a share link'
            USING ERRCODE = '42501';
    END IF;

    IF (
        SELECT count(*)
        FROM public.fairshare_public_bill_links l
        WHERE l.bill_id = p_bill_id
          AND l.revoked_at IS NULL
          AND l.expires_at > clock_timestamp()
    ) >= 20 THEN
        RAISE EXCEPTION
            'Too many active links for this bill'
            USING ERRCODE = '22023';
    END IF;

    v_token := pg_catalog.encode(
        extensions.gen_random_bytes(32),
        'hex'
    );

    v_hash := extensions.digest(
        pg_catalog.decode(v_token, 'hex'),
        'sha256'
    );

    INSERT INTO public.fairshare_public_bill_links (
        bill_id,
        token_hash,
        created_by
    )
    VALUES (
        p_bill_id,
        v_hash,
        v_actor
    );

    RETURN v_token;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_account_identities(p_account_ids uuid[])
 RETURNS TABLE(id uuid, display_name text, username text, avatar_url text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_email text;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    v_email :=
        public.fairshare_verified_actor_email();


    IF COALESCE(
        cardinality(p_account_ids),
        0
    ) > 100 THEN

        RAISE EXCEPTION
            'Too many account IDs'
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


          -- Accepted friendship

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


          -- Incoming pending invitation

          OR EXISTS (

              SELECT 1

              FROM public.friendships AS f

              WHERE f.status = 'pending'

                AND f.user_id = p.id

                AND (

                    f.friend_id = v_actor

                    OR (

                        f.friend_id IS NULL

                        AND v_email IS NOT NULL

                        AND lower(
                            btrim(f.friend_email)
                        ) = v_email

                    )

                )

          )


          -- Existing valid bill share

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

REVOKE ALL ON FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_account_identities"(p_account_ids uuid[]) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_financial_payment_ledger_v2(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();

    v_bill public.bills%ROWTYPE;
    v_revision record;

    v_batch jsonb;
    v_members jsonb;

    v_currency text;
    v_scale integer;

BEGIN

    IF v_actor IS NULL
       OR p_bill_id IS NULL
       OR btrim(p_bill_id) = ''
       OR octet_length(p_bill_id) > 200
    THEN
        RETURN NULL;
    END IF;


    SELECT b.*
    INTO v_bill

    FROM public.bills AS b

    WHERE b.id = p_bill_id

      AND (
          b.user_id = v_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares AS s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = v_actor
          )
      );

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;


    IF v_bill.data->'calculationVersion'
        IS DISTINCT FROM
        '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RAISE EXCEPTION 'UNSUPPORTED_VERSION'
            USING ERRCODE = '22023';
    END IF;


    SELECT r.*
    INTO v_revision

    FROM fairshare_private.bill_financial_revisions AS r

    WHERE r.bill_id = p_bill_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financial revision unavailable'
            USING ERRCODE = '22023';
    END IF;


    -- One authoritative ledger calculation
    -- for the entire response.

    v_batch :=
        fairshare_private.fin_v2_payment_batch(
            p_bill_id,
            v_revision.revision_token
        );

    IF v_batch IS NULL THEN
        RETURN NULL;
    END IF;


    v_currency := v_bill.data->>'currency';

    IF v_currency IS NULL
       OR v_currency NOT IN ('VND', 'RUB')
    THEN
        RAISE EXCEPTION 'Invalid ledger currency'
            USING ERRCODE = '22023';
    END IF;

    v_scale := CASE
        WHEN v_currency = 'RUB' THEN 100
        ELSE 1
    END;


    -- Safe member presentation.
    -- Root catalog takes precedence.

    SELECT COALESCE(

        jsonb_agg(
            jsonb_build_object(
                'id', m.member_id,
                'name', m.member_name
            )
            ORDER BY m.member_id COLLATE "C"
        ),

        '[]'::jsonb

    )
    INTO v_members

    FROM (

        SELECT DISTINCT ON (
            c.member_id COLLATE "C"
        )

            c.member_id,
            c.member_name

        FROM (

            SELECT

                m.value->>'id' AS member_id,

                CASE
                    WHEN jsonb_typeof(
                        m.value->'name'
                    ) = 'string'
                    THEN m.value->>'name'
                    ELSE m.value->>'id'
                END AS member_name,

                1 AS catalog_priority,

                m.ordinality AS position

            FROM jsonb_array_elements(
                v_bill.data->'members'
            ) WITH ORDINALITY AS m

            UNION ALL

            SELECT

                m.value->>'id',

                CASE
                    WHEN jsonb_typeof(
                        m.value->'name'
                    ) = 'string'
                    THEN m.value->>'name'
                    ELSE m.value->>'id'
                END,

                2,

                m.ordinality

            FROM jsonb_array_elements(
                COALESCE(
                    v_bill.data->'timelineMembers',
                    '[]'::jsonb
                )
            ) WITH ORDINALITY AS m

        ) AS c

        ORDER BY
            c.member_id COLLATE "C",
            c.catalog_priority,
            c.position

    ) AS m;


    RETURN jsonb_build_object(

        'billId', p_bill_id,

        'title',
            COALESCE(v_bill.title, 'FairShare'),

        'calculationVersion',
            'fairshare-financial-v2.0.0',

        'revisionToken',
            v_revision.revision_token,

        'revisionNumber',
            v_revision.revision_number,

        'currency', v_currency,

        'minorUnitScale', v_scale,

        'consentRequired', false,

        'historicalReviewRequired',
            v_batch->'historicalReviewRequired',

        'financialInput',
            fairshare_private.fin_v2_project_bill(
                v_bill.data
            ),

        'members', v_members,

        'transfers', v_batch->'transfers'

    );

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_financial_payment_ledger_v2"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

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

REVOKE ALL ON FUNCTION "public"."fairshare_get_friend_profiles"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_friend_profiles"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_friend_profiles"() TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_consent(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_bill public.bills%ROWTYPE;

    v_revision record;

    v_member_ids text[];

    v_member_id text;

    v_consented boolean := false;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

    THEN

        RAISE EXCEPTION
            'Invalid bill reference'
            USING ERRCODE = '22023';

    END IF;


    SELECT *

    INTO v_bill

    FROM public.bills AS b

    WHERE b.id = p_bill_id

      AND (

          b.user_id = v_actor

          OR EXISTS (

              SELECT 1

              FROM public.bill_shares AS s

              WHERE s.bill_id = b.id

                AND s.sender_id = b.user_id

                AND s.receiver_id = v_actor

          )

      );


    IF NOT FOUND THEN

        RETURN NULL;

    END IF;


    SELECT

        revision_number,

        revision_token,

        changed_at

    INTO v_revision

    FROM
        fairshare_private.bill_financial_revisions

    WHERE bill_id = p_bill_id;


    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Financial revision unavailable';

    END IF;


    SELECT array_agg(DISTINCT i.member_id)

    INTO v_member_ids

    FROM fairshare_private.bill_identity_records(
        v_bill.data
    ) AS i

    WHERE fairshare_private.is_verified_bill_member(

        p_bill_id,

        i.member_id,

        v_actor

    );


    -- Ambiguous identities fail closed.

    IF cardinality(v_member_ids) = 1 THEN

        v_member_id := v_member_ids[1];

        v_consented :=

            fairshare_private.has_current_payment_consent(

                p_bill_id,

                v_member_id,

                v_actor

            );

    END IF;


    RETURN jsonb_build_object(

        'billId', p_bill_id,

        'revisionNumber',
            v_revision.revision_number,

        'revisionToken',
            v_revision.revision_token,

        'revisionChangedAt',
            v_revision.changed_at,

        'memberId',
            v_member_id,

        'identityVerified',
            v_member_id IS NOT NULL,

        'consented',
            v_consented,

        'canConsent',
            v_member_id IS NOT NULL

    );

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_consent"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_consent"(p_bill_id text) TO "authenticated";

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

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_details"(p_bill_id text, p_transfer_key text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_details_v2(p_bill_id text, p_transfer_key text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_transfer record;
    v_auth jsonb;
    v_state jsonb;
    v_result jsonb;
    v_party uuid;
BEGIN
    IF v_actor IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_bill
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND (
          b.user_id = v_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = v_actor
          )
      )
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    v_auth := fairshare_private.payment_authorization(
        p_bill_id,p_transfer_key,v_actor,p_revision_token
    );

    IF NOT COALESCE(
        (v_auth->>'authorizationReady')::boolean,false
    ) THEN
        RETURN NULL;
    END IF;

    SELECT * INTO STRICT v_transfer
    FROM fairshare_private.payment_ledger(
        v_bill.data,v_bill.user_id
    )
    WHERE transfer_key = p_transfer_key;

    IF v_actor IS DISTINCT FROM v_transfer.payer_user_id
       AND v_actor IS DISTINCT FROM v_transfer.receiver_user_id
    THEN
        RETURN NULL;
    END IF;

    FOR v_party IN
        SELECT x
        FROM unnest(
            ARRAY[
                v_transfer.payer_user_id,
                v_transfer.receiver_user_id
            ]
        ) x
        ORDER BY x
    LOOP
        IF v_party <> v_bill.user_id THEN
            PERFORM 1
            FROM public.bill_shares s
            WHERE s.bill_id = p_bill_id
              AND s.sender_id = v_bill.user_id
              AND s.receiver_id = v_party
            FOR SHARE;

            IF NOT FOUND THEN
                RETURN NULL;
            END IF;
        END IF;
    END LOOP;

    v_state := fairshare_private.payment_state_v2(
        p_bill_id,p_transfer_key,p_revision_token
    );

    IF v_state IS NULL
       OR COALESCE((v_state->>'locked')::boolean,true)
       OR v_state->>'status' = 'confirmed'
    THEN
        RETURN NULL;
    END IF;

    IF v_actor = v_transfer.payer_user_id THEN
        IF NOT EXISTS (
            SELECT 1
            FROM fairshare_private.payment_permissions_v2 p
            WHERE p.bill_id = p_bill_id
              AND p.payer_user_id = v_actor
              AND p.recipient_user_id = v_transfer.receiver_user_id
              AND p.from_member_id = v_transfer.from_member_id
              AND p.to_member_id = v_transfer.to_member_id
        ) THEN
            RETURN NULL;
        END IF;

        IF NOT fairshare_private.is_verified_bill_member(
            p_bill_id,
            v_transfer.to_member_id,
            v_transfer.receiver_user_id
        ) THEN
            RETURN NULL;
        END IF;

        PERFORM fairshare_private.verify_payment_actor(
            p_bill_id,v_transfer.from_member_id
        );
    ELSE
        PERFORM fairshare_private.verify_payment_actor(
            p_bill_id,v_transfer.to_member_id
        );
    END IF;

    SELECT CASE v_bill.data->>'currency'
        WHEN 'VND' THEN jsonb_build_object(
            'bank_name',p.bank_name,
            'account_number',p.account_number,
            'account_holder',p.account_holder
        )
        WHEN 'RUB' THEN jsonb_build_object(
            'phone_number',p.phone_number,
            'russia_bank',p.russia_bank,
            'russia_account_holder',p.russia_account_holder,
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
    FROM public.profiles p
    WHERE p.id = v_transfer.receiver_user_id;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_details_v2"(p_bill_id text, p_transfer_key text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_ledger(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_bill public.bills%ROWTYPE;
  v_revision text;
  v_result jsonb := '[]'::jsonb;
  v_transfer record;
  v_row public.fairshare_payment_reports%ROWTYPE;
  v_state text;
  v_legacy jsonb;
  v_legacy_settled boolean;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Login required'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_bill
  FROM public.bills
  WHERE id = p_bill_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bill unavailable'
      USING ERRCODE = '42501';
  END IF;

  IF v_bill.user_id <> v_actor
     AND NOT EXISTS (
       SELECT 1
       FROM public.bill_shares s
       WHERE s.bill_id = p_bill_id
         AND s.receiver_id = v_actor
     )
  THEN
    RAISE EXCEPTION 'No access to this bill'
      USING ERRCODE = '42501';
  END IF;

  v_revision := md5(
    (
      v_bill.data
      - 'transfer_confirmations'
      - 'settled_transfers'
      - 'updatedAt'
      - 'updated_at'
    )::text
  );

  FOR v_transfer IN
    SELECT *
    FROM fairshare_private.payment_ledger(
      v_bill.data, v_bill.user_id
    )
  LOOP
    IF v_actor <> v_bill.user_id
       AND v_actor IS DISTINCT FROM
         v_transfer.payer_user_id
       AND v_actor IS DISTINCT FROM
         v_transfer.receiver_user_id
    THEN
      CONTINUE;
    END IF;

    SELECT *
    INTO v_row
    FROM public.fairshare_payment_reports r
    WHERE r.bill_id = p_bill_id
      AND r.transfer_key = v_transfer.transfer_key
      AND r.financial_revision = v_revision;

    v_legacy := COALESCE(
      v_bill.transfer_confirmations
        ->v_transfer.transfer_key,
      v_bill.data->'transfer_confirmations'
        ->v_transfer.transfer_key
    );

    v_legacy_settled := COALESCE(
      v_bill.settled_transfers,
      v_bill.data->'settled_transfers',
      '[]'::jsonb
    ) ? v_transfer.transfer_key;

    v_state := CASE
      WHEN (v_legacy->>'payerConfirmed') = 'true'
        OR (v_legacy->>'receiverConfirmed') = 'true'
        OR v_legacy_settled
      THEN 'legacy_locked'
      WHEN v_row.receiver_confirmed_at IS NOT NULL
      THEN 'confirmed'
      WHEN v_row.payer_reported_at IS NOT NULL
      THEN 'reported'
      ELSE 'pending'
    END;

    v_result := v_result ||
      pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'key', v_transfer.transfer_key,
          'fromMemberId', v_transfer.from_member_id,
          'toMemberId', v_transfer.to_member_id,
          'amount', v_transfer.amount,
          'payerUserId', v_transfer.payer_user_id,
          'receiverUserId', v_transfer.receiver_user_id,
          'status', v_state,
          'canReport',
            v_state <> 'legacy_locked'
            AND v_actor = v_transfer.payer_user_id
            AND v_transfer.receiver_user_id IS NOT NULL,
          'canConfirm',
            v_state <> 'legacy_locked'
            AND v_actor = v_transfer.receiver_user_id
            AND v_transfer.payer_user_id IS NOT NULL
        )
      );
  END LOOP;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_ledger_v2(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_review jsonb;
    v_token uuid;
    v_transfer record;
    v_auth jsonb;
    v_state jsonb;
    v_rows jsonb := '[]'::jsonb;
    v_locked boolean;
BEGIN
    IF v_actor IS NULL THEN
        RETURN NULL;
    END IF;

    v_review := public.fairshare_get_payment_review(p_bill_id);

    IF v_review IS NULL THEN
        RETURN NULL;
    END IF;

    v_token := (v_review->>'revisionToken')::uuid;

    SELECT * INTO STRICT v_bill
    FROM public.bills
    WHERE id = p_bill_id;

    FOR v_transfer IN
        SELECT *
        FROM fairshare_private.payment_ledger(
            v_bill.data,v_bill.user_id
        )
        ORDER BY transfer_key
    LOOP
        v_auth := fairshare_private.payment_authorization(
            p_bill_id,v_transfer.transfer_key,v_actor,v_token
        );

        IF v_auth IS NULL THEN
            CONTINUE;
        END IF;

        v_state := fairshare_private.payment_state_v2(
            p_bill_id,v_transfer.transfer_key,v_token
        );

        v_locked := COALESCE(
            (v_state->>'locked')::boolean,true
        );

        v_rows := v_rows || jsonb_build_array(
            jsonb_build_object(
                'key',v_transfer.transfer_key,
                'fromMemberId',v_transfer.from_member_id,
                'toMemberId',v_transfer.to_member_id,
                'amount',v_transfer.amount,
                'payerUserId',
                    CASE
                        WHEN (v_auth->>'payerClaimValid')::boolean
                        THEN v_transfer.payer_user_id
                        ELSE NULL
                    END,
                'receiverUserId',
                    CASE
                        WHEN (v_auth->>'receiverClaimValid')::boolean
                        THEN v_transfer.receiver_user_id
                        ELSE NULL
                    END,
                'status',v_state->>'status',
                'source',v_state->>'source',
                'locked',v_locked,
                'historicalReviewRequired',
                    v_state->'historicalReviewRequired',
                'payerIdentityVerified',
                    v_auth->'payerIdentityVerified',
                'receiverIdentityVerified',
                    v_auth->'receiverIdentityVerified',
                'payerConsented',v_auth->'payerConsented',
                'receiverConsented',v_auth->'receiverConsented',
                'authorizationReady',
                    v_auth->'authorizationReady',
                'canReport',
                    NOT v_locked
                    AND v_state->>'status' = 'pending'
                    AND COALESCE(
                        (v_auth->>'canInitiateReport')::boolean,
                        false
                    ),
                'canConfirm',
                    NOT v_locked
                    AND v_state->>'status' = 'reported'
                    AND COALESCE(
                        (v_auth->>'canInitiateConfirm')::boolean,
                        false
                    )
            )
        );
    END LOOP;

    RETURN v_review || jsonb_build_object(
        'transfers',v_rows,
        'consentRequired',false
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_ledger_v2"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_ledger_v2"(p_bill_id text) TO "authenticated";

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

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_permissions"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_permissions_v2(p_bill_id text, p_revision_token uuid)
 RETURNS TABLE(payer_user_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RETURN QUERY
    SELECT p.payer_user_id
    FROM fairshare_private.payment_permissions_v2 p
    JOIN fairshare_private.bill_financial_revisions r
      ON r.bill_id = p.bill_id
    WHERE p.bill_id = p_bill_id
      AND p.recipient_user_id = auth.uid()
      AND r.revision_token = p_revision_token
      AND fairshare_private.payment_claim_valid(
          p.bill_id,p.from_member_id,p.payer_user_id
      )
      AND fairshare_private.is_verified_bill_member(
          p.bill_id,p.to_member_id,p.recipient_user_id
      );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_permissions_v2"(p_bill_id text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_get_payment_review(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_consent jsonb;
    v_transfers jsonb;
    v_revision record;
BEGIN

    IF v_actor IS NULL THEN
        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';
    END IF;


    IF p_bill_id IS NULL
       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION
            'Invalid bill reference'
            USING ERRCODE = '22023';
    END IF;


    -- Validate bill access before reading
    -- financial data or identity information.

    SELECT *
    INTO v_bill

    FROM public.bills AS b

    WHERE b.id = p_bill_id

      AND (

          b.user_id = v_actor

          OR EXISTS (

              SELECT 1

              FROM public.bill_shares AS s

              WHERE s.bill_id = b.id

                AND s.sender_id = b.user_id

                AND s.receiver_id = v_actor

          )

      );


    IF NOT FOUND THEN
        RETURN NULL;
    END IF;


    -- Read the current backend revision.

    SELECT *
    INTO v_revision

    FROM
        fairshare_private.bill_financial_revisions

    WHERE bill_id = p_bill_id;


    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Financial revision unavailable';
    END IF;


    -- Fail closed if revision tracking and
    -- the actual financial document disagree.

    IF v_revision.fingerprint IS DISTINCT FROM

        fairshare_private.financial_fingerprint(
            v_bill.data,
            v_bill.user_id
        )

    THEN

        RAISE EXCEPTION
            'Financial revision inconsistent';

    END IF;


    v_consent :=
        public.fairshare_get_payment_consent(
            p_bill_id
        );


    IF v_consent IS NULL

       OR v_consent->>'revisionToken'
          IS DISTINCT FROM
          v_revision.revision_token::text

    THEN

        RAISE EXCEPTION
            'Payment consent state inconsistent';

    END IF;


    -- Calculate the authoritative transfers.
    -- This deliberately uses the existing engine.
    -- Invalid legacy bills cannot produce a review.

    SELECT COALESCE(

        jsonb_agg(

            jsonb_build_object(

                'key',
                    t.transfer_key,

                'fromMemberId',
                    t.from_member_id,

                'toMemberId',
                    t.to_member_id,

                'amount',
                    t.amount,

                'payerIdentityVerified',

                    fairshare_private.is_verified_bill_member(

                        p_bill_id,

                        t.from_member_id,

                        t.payer_user_id

                    ),

                'receiverIdentityVerified',

                    fairshare_private.is_verified_bill_member(

                        p_bill_id,

                        t.to_member_id,

                        t.receiver_user_id

                    ),

                'payerConsented',

                    fairshare_private.has_current_payment_consent(

                        p_bill_id,

                        t.from_member_id,

                        t.payer_user_id

                    ),

                'receiverConsented',

                    fairshare_private.has_current_payment_consent(

                        p_bill_id,

                        t.to_member_id,

                        t.receiver_user_id

                    )

            )

            ORDER BY
                t.transfer_key,
                t.from_member_id,
                t.to_member_id

        ),

        '[]'::jsonb

    )

    INTO v_transfers

    FROM fairshare_private.payment_ledger(

        v_bill.data,

        v_bill.user_id

    ) AS t

    WHERE v_bill.user_id = v_actor

       OR t.payer_user_id = v_actor

       OR t.receiver_user_id = v_actor;


    RETURN jsonb_build_object(

        'billId',
            p_bill_id,

        'revisionNumber',
            v_revision.revision_number,

        'revisionToken',
            v_revision.revision_token,

        'revisionChangedAt',
            v_revision.changed_at,

        'currency',
            v_bill.data->>'currency',

        'bill',

            fairshare_private.project_shared_bill(
                v_bill.data
            ),

        'consent',
            v_consent,

        'transfers',
            v_transfers

    );

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_review"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_review"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_public_bill(p_bill_id text, p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
BEGIN
    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
       OR p_token IS NULL
       OR length(p_token) <> 64
       OR p_token !~ '^[a-f0-9]{64}$'
    THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'id', b.id,
        'title', b.title,
        'created_at', b.created_at,

        'paymentRecipientMemberId',
            l.payment_recipient_member_id,

        'paymentQrAllowed',
            l.payment_qr_allowed
            AND l.payment_recipient_member_id IS NOT NULL,

        'data',
            fairshare_private.project_public_bill(
                b.data
            )
    )
    INTO v_result
    FROM public.bills b

    JOIN public.fairshare_public_bill_links l
      ON l.bill_id = b.id
     AND l.created_by = b.user_id

    WHERE b.id = p_bill_id
      AND l.token_hash = extensions.digest(
          pg_catalog.decode(p_token, 'hex'),
          'sha256'
      )
      AND l.revoked_at IS NULL
      AND l.expires_at > statement_timestamp();

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "anon";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_public_payment_details(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_bill public.bills%ROWTYPE;
    v_result jsonb;
BEGIN
    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
       OR p_token IS NULL
       OR length(p_token) <> 64
       OR p_token !~ '^[a-f0-9]{64}$'
       OR p_from_member_id IS NULL
       OR length(p_from_member_id)
          NOT BETWEEN 1 AND 200
       OR p_to_member_id IS NULL
       OR length(p_to_member_id)
          NOT BETWEEN 1 AND 200
       OR p_from_member_id = p_to_member_id
    THEN
        RETURN NULL;
    END IF;

    SELECT b.*
    INTO v_bill
    FROM public.bills b
    JOIN public.fairshare_public_bill_links l
      ON l.bill_id = b.id
     AND l.created_by = b.user_id
    WHERE b.id = p_bill_id
      AND l.payment_recipient_member_id =
          p_to_member_id
      AND l.token_hash = extensions.digest(
          pg_catalog.decode(p_token,'hex'),
          'sha256'
      )
      AND l.revoked_at IS NULL
      AND l.expires_at > statement_timestamp();

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- Revalidate the actual creditor on every read.

    IF NOT COALESCE(
        fairshare_private.is_verified_bill_member(
            p_bill_id,
            p_to_member_id,
            v_bill.user_id
        ),
        false
    ) THEN
        RETURN NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM fairshare_private.payment_ledger(
            v_bill.data,
            v_bill.user_id
        ) t
        WHERE t.from_member_id = p_from_member_id
          AND t.to_member_id = p_to_member_id
          AND t.receiver_user_id = v_bill.user_id
          AND t.amount > 0
    ) THEN
        RETURN NULL;
    END IF;

    -- Currency-specific allowlist.
    -- Never return QR references, email,
    -- account IDs or complete profiles.

    SELECT CASE
        WHEN v_bill.data->>'currency' = 'VND'
         AND NULLIF(btrim(p.bank_name),'') IS NOT NULL
         AND NULLIF(btrim(p.account_number),'')
             IS NOT NULL
        THEN jsonb_build_object(
            'bank_name',p.bank_name,
            'account_number',p.account_number,
            'account_holder',p.account_holder
        )

        WHEN v_bill.data->>'currency' = 'RUB'
         AND NULLIF(btrim(p.phone_number),'') IS NOT NULL
        THEN jsonb_build_object(
            'phone_number',p.phone_number,
            'russia_bank',p.russia_bank,
            'russia_account_holder',
                p.russia_account_holder
        )

        ELSE NULL
    END
    INTO v_result
    FROM public.profiles p
    WHERE p.id = v_bill.user_id;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_public_payment_details"(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_payment_details"(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text) TO "anon";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_payment_details"(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_shared_bill(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_result jsonb;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

    THEN

        RAISE EXCEPTION
            'Invalid bill reference'
            USING ERRCODE = '22023';

    END IF;


    SELECT jsonb_build_object(

        'id', s.id,

        'bill',

        fairshare_private.shared_bill_row(b),

        'sender',

        jsonb_build_object(
            'display_name', p.display_name
        )

    )

    INTO v_result

    FROM public.bill_shares AS s

    JOIN public.bills AS b
        ON b.id = s.bill_id
        AND b.user_id = s.sender_id

    LEFT JOIN public.profiles AS p
        ON p.id = s.sender_id

    WHERE s.receiver_id = v_actor

      AND (

          b.id = p_bill_id

          OR s.id::text = p_bill_id

      )

    ORDER BY
        (b.id = p_bill_id) DESC,
        s.created_at DESC,
        s.id

    LIMIT 1;


    -- Missing and unauthorized bills
    -- produce the same result.

    RETURN v_result;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_shared_bill"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_shared_bill"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_get_verified_bill_members(p_bill_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_result jsonb;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

    THEN

        RAISE EXCEPTION
            'Invalid bill reference'
            USING ERRCODE = '22023';

    END IF;


    SELECT COALESCE(

        jsonb_agg(

            jsonb_build_object(

                'memberId', v.member_id,

                'accountId', v.account_id,

                'verifiedAt', v.verified_at

            )

            ORDER BY v.member_id

        ),

        '[]'::jsonb

    )

    INTO v_result

    FROM
        fairshare_private.bill_member_verifications AS v

    JOIN public.bills AS b

        ON b.id = v.bill_id

    JOIN public.bill_shares AS s

        ON s.id = v.share_id

        AND s.bill_id = v.bill_id

        AND s.sender_id = b.user_id

        AND s.receiver_id = v.account_id

    WHERE v.bill_id = p_bill_id

      AND (

          b.user_id = v_actor

          OR v.account_id = v_actor

      )

      AND fairshare_private.valid_member_account_claim(

          b.data,

          v.member_id,

          v.account_id

      );


    RETURN v_result;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_get_verified_bill_members"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_verified_bill_members"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_is_bill_owner(p_bill_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.bills AS b
        WHERE b.id = p_bill_id
          AND b.user_id = auth.uid()
    );
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_list_bill_share_access(p_bill_id text, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, receiver_id uuid, display_name text, avatar_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT
        s.id,
        s.receiver_id,
        p.display_name,
        CASE
            WHEN p.avatar_url ~* '^https://'
            THEN p.avatar_url
            ELSE NULL
        END
    FROM public.bill_shares s

    JOIN public.bills b
      ON b.id = s.bill_id
     AND b.user_id = s.sender_id

    LEFT JOIN public.profiles p
      ON p.id = s.receiver_id

    WHERE auth.uid() IS NOT NULL
      AND length(p_bill_id) BETWEEN 1 AND 200
      AND s.bill_id = p_bill_id
      AND b.user_id = auth.uid()
      AND s.sender_id = auth.uid()
      AND (p_after IS NULL OR s.id > p_after)

    ORDER BY s.id
    LIMIT 51;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_list_bill_share_access"(p_bill_id text, p_after uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_bill_share_access"(p_bill_id text, p_after uuid) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_list_history_light()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_user_id uuid := auth.uid();

    v_owned jsonb;

    v_received jsonb;

BEGIN

    IF v_user_id IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '28000';

    END IF;


    -- Preserve the existing owned-bill projection.

    SELECT COALESCE(

        jsonb_agg(

            jsonb_build_object(

                'id', b.id,

                'user_id', b.user_id,

                'title', b.title,

                'data',

                public.fairshare_project_history_data(
                    b.data
                ),

                'summary', b.summary,

                'created_at', b.created_at,

                'transfer_confirmations',
                    b.transfer_confirmations,

                'settled_transfers',
                    b.settled_transfers

            )

            ORDER BY
                b.created_at DESC,
                b.id

        ),

        '[]'::jsonb

    )

    INTO v_owned

    FROM public.bills AS b

    WHERE b.user_id = v_user_id;


    -- Received bills use a separate allowlist.
    -- No raw summary, email, bank fields,
    -- QR data or legacy payment-state objects.

    SELECT COALESCE(

        jsonb_agg(

            jsonb_build_object(

                'id', s.id,

                'bill',

                fairshare_private.shared_bill_row(b),

                'sender',

                jsonb_build_object(
                    'display_name', p.display_name
                )

            )

            ORDER BY
                s.created_at DESC,
                s.id

        ),

        '[]'::jsonb

    )

    INTO v_received

    FROM public.bill_shares AS s

    JOIN public.bills AS b
        ON b.id = s.bill_id
        AND b.user_id = s.sender_id

    LEFT JOIN public.profiles AS p
        ON p.id = s.sender_id

    WHERE s.receiver_id = v_user_id;


    RETURN jsonb_build_object(

        'owned', v_owned,

        'received', v_received

    );

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_list_history_light"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_history_light"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_history_light"() TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_list_received_share_refs()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_result jsonb;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    SELECT COALESCE(

        jsonb_agg(

            to_jsonb(r)

            ORDER BY
                r.created_at DESC,
                r.id

        ),

        '[]'::jsonb

    )

    INTO v_result

    FROM (

        SELECT

            s.id,

            s.bill_id,

            s.sender_id,

            s.created_at,

            jsonb_build_object(

                'id', b.id,

                'title', b.title

            ) AS bill

        FROM public.bill_shares AS s

        JOIN public.bills AS b
            ON b.id = s.bill_id
            AND b.user_id = s.sender_id

        WHERE s.receiver_id = v_actor

        ORDER BY
            s.created_at DESC,
            s.id

        LIMIT 30

    ) AS r;


    RETURN v_result;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_list_received_share_refs"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_received_share_refs"() TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_project_history_data(p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    '__historyProjection', true,
    'id', p_data->'id',
    'title', p_data->'title',
    'date', p_data->'date',
    'currency', p_data->'currency',
    'mode', p_data->'mode',
    'category', p_data->'category',
    'paidByMemberId', p_data->'paidByMemberId',
    'splitMode', p_data->'splitMode',
    'taxPercent', p_data->'taxPercent',
    'tipPercent', p_data->'tipPercent',
    'items', CASE
      WHEN jsonb_typeof(p_data->'items') = 'array'
      THEN p_data->'items' ELSE '[]'::jsonb
    END,
    'expenses', CASE
      WHEN jsonb_typeof(p_data->'expenses') = 'array'
      THEN p_data->'expenses' ELSE '[]'::jsonb
    END,
    'members', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', m.member->'id',
        'name', m.member->'name',
        'userId', m.member->'userId',
        'email', m.member->'email',
        'avatarColor', m.member->'avatarColor',
        'avatar_url', CASE
          WHEN left(coalesce(m.member->>'avatar_url', ''), 5) = 'data:'
          THEN NULL ELSE m.member->'avatar_url'
        END,
        'account_number', m.member->'account_number',
        'phone_number', m.member->'phone_number'
      ) ORDER BY m.position), '[]'::jsonb)
      FROM jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(p_data->'members') = 'array'
          THEN p_data->'members' ELSE '[]'::jsonb
        END
      ) WITH ORDINALITY AS m(member, position)
    ),
    'timelineMembers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', m.member->'id',
        'name', m.member->'name',
        'userId', m.member->'userId',
        'email', m.member->'email',
        'avatarColor', m.member->'avatarColor',
        'avatar_url', CASE
          WHEN left(coalesce(m.member->>'avatar_url', ''), 5) = 'data:'
          THEN NULL ELSE m.member->'avatar_url'
        END,
        'account_number', m.member->'account_number',
        'phone_number', m.member->'phone_number'
      ) ORDER BY m.position), '[]'::jsonb)
      FROM jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(p_data->'timelineMembers') = 'array'
          THEN p_data->'timelineMembers' ELSE '[]'::jsonb
        END
      ) WITH ORDINALITY AS m(member, position)
    )
  );
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_remove_bill_share(p_share_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill_id text;
    v_owner uuid;
    v_count integer;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_share_id IS NULL THEN
        RAISE EXCEPTION 'Invalid share reference'
            USING ERRCODE = '22023';
    END IF;

    SELECT s.bill_id
    INTO v_bill_id
    FROM public.bill_shares s
    JOIN public.bills b
        ON b.id = s.bill_id
       AND b.user_id = s.sender_id
    WHERE s.id = p_share_id
      AND (
          s.sender_id = v_actor
          OR s.receiver_id = v_actor
      );

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    -- Use the same bill-first lock order
    -- as payment and sharing operations.

    SELECT b.user_id
    INTO v_owner
    FROM public.bills b
    WHERE b.id = v_bill_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    DELETE FROM public.bill_shares s
    WHERE s.id = p_share_id
      AND s.bill_id = v_bill_id
      AND s.sender_id = v_owner
      AND (
          s.sender_id = v_actor
          OR s.receiver_id = v_actor
      );

    GET DIAGNOSTICS v_count = ROW_COUNT;

    -- Existing triggers and foreign keys invalidate
    -- related payment grants and identity verification.

    RETURN v_count = 1;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_remove_bill_share"(p_share_id uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_remove_bill_share"(p_share_id uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_remove_bill_share"(p_share_id uuid) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_remove_friendship(p_friendship_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_email text;

    v_count integer;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_friendship_id IS NULL THEN

        RAISE EXCEPTION
            'Invalid friendship reference'
            USING ERRCODE = '22023';

    END IF;


    v_email :=
        public.fairshare_verified_actor_email();


    DELETE FROM public.friendships AS f

    WHERE f.id = p_friendship_id

      AND (

          f.user_id = v_actor

          OR f.friend_id = v_actor

          OR (

              f.friend_id IS NULL

              AND f.status = 'pending'

              AND v_email IS NOT NULL

              AND lower(
                  btrim(f.friend_email)
              ) = v_email

          )

      );


    GET DIAGNOSTICS
        v_count = ROW_COUNT;


    RETURN v_count = 1;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_remove_friendship"(p_friendship_id uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_remove_friendship"(p_friendship_id uuid) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_reserve_ocr(p_user_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_now timestamptz;
    v_existing public.ocr_usage%ROWTYPE;
    v_usage_id uuid;
    v_user_count integer;
    v_global_count integer;
    v_last_request timestamptz;
BEGIN

    IF p_user_id IS NULL
       OR p_request_id IS NULL
    THEN
        RAISE EXCEPTION
            'Invalid OCR request'
            USING ERRCODE = '22023';
    END IF;


    IF NOT EXISTS (
        SELECT 1
        FROM auth.users AS u
        WHERE u.id = p_user_id
    ) THEN
        RAISE EXCEPTION
            'OCR account unavailable'
            USING ERRCODE = '42501';
    END IF;


    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            'fairshare:ocr:reservation:v1',
            0
        )
    );


    v_now := clock_timestamp();


    UPDATE public.ocr_usage
    SET
        status = 'expired',
        lease_expires_at = NULL,
        completed_at = v_now,
        error_code = 'LEASE_EXPIRED'
    WHERE user_id = p_user_id
      AND status = 'processing'
      AND lease_expires_at <= v_now;


    SELECT *
    INTO v_existing
    FROM public.ocr_usage
    WHERE user_id = p_user_id
      AND request_id = p_request_id;


    IF FOUND THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'code', 'DUPLICATE_REQUEST',
            'status', v_existing.status
        );
    END IF;


    IF EXISTS (
        SELECT 1
        FROM public.ocr_usage
        WHERE user_id = p_user_id
          AND status = 'processing'
    ) THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'code', 'CONCURRENT_REQUEST_BLOCKED'
        );
    END IF;


    SELECT
        count(*)::integer,
        max(created_at)
    INTO
        v_user_count,
        v_last_request
    FROM public.ocr_usage
    WHERE user_id = p_user_id
      AND created_at >=
          v_now - interval '24 hours';


    IF v_user_count >= 20 THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'code', 'RATE_LIMIT_EXCEEDED'
        );
    END IF;


    IF v_last_request IS NOT NULL
       AND v_last_request >
           v_now - interval '5 seconds'
    THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'code', 'CONCURRENT_REQUEST_BLOCKED'
        );
    END IF;


    SELECT count(*)::integer
    INTO v_global_count
    FROM public.ocr_usage
    WHERE created_at >=
        v_now - interval '24 hours';


    IF v_global_count >= 300 THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'code', 'GLOBAL_RATE_LIMIT'
        );
    END IF;


    INSERT INTO public.ocr_usage (
        user_id,
        request_id,
        status,
        created_at,
        lease_expires_at,
        completed_at
    )
    VALUES (
        p_user_id,
        p_request_id,
        'processing',
        v_now,
        v_now + interval '90 seconds',
        NULL
    )
    RETURNING id INTO v_usage_id;


    RETURN jsonb_build_object(
        'allowed', true,
        'usageId', v_usage_id,
        'remaining', 19 - v_user_count
    );

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_reserve_ocr"(p_user_id uuid, p_request_id uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_reserve_ocr"(p_user_id uuid, p_request_id uuid) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_resolve_public_payment_qr(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_owner uuid;
    v_reference text;
    v_details jsonb;
BEGIN
    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
       OR p_token IS NULL
       OR p_token !~ '^[a-f0-9]{64}$'
       OR p_from_member_id IS NULL
       OR length(p_from_member_id)
          NOT BETWEEN 1 AND 200
       OR p_to_member_id IS NULL
       OR length(p_to_member_id)
          NOT BETWEEN 1 AND 200
       OR p_from_member_id = p_to_member_id
    THEN
        RETURN NULL;
    END IF;

    SELECT
        b.user_id,
        p.russia_qr_url

    INTO v_owner, v_reference

    FROM public.bills b

    JOIN public.fairshare_public_bill_links l
      ON l.bill_id = b.id
     AND l.created_by = b.user_id

    JOIN public.profiles p
      ON p.id = b.user_id

    WHERE b.id = p_bill_id
      AND b.data->>'currency' = 'RUB'
      AND l.payment_qr_allowed IS TRUE
      AND l.payment_recipient_member_id =
          p_to_member_id
      AND l.token_hash = extensions.digest(
          pg_catalog.decode(p_token, 'hex'),
          'sha256'
      )
      AND l.revoked_at IS NULL
      AND l.expires_at > statement_timestamp();

    IF NOT FOUND
       OR v_reference IS NULL
       OR length(v_reference) > 1024
       OR v_reference !~
          '^https://[^/]+/storage/v1/object/authenticated/payment-qr/'
    THEN
        RETURN NULL;
    END IF;

    -- Reuse the current ledger and verified-recipient
    -- authorization from SQL 140.

    v_details :=
        public.fairshare_get_public_payment_details(
            p_bill_id,
            p_token,
            p_from_member_id,
            p_to_member_id
        );

    IF jsonb_typeof(v_details)
        IS DISTINCT FROM 'object'
    THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'ownerId', v_owner,
        'reference', v_reference
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_resolve_public_payment_qr"(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_resolve_public_payment_qr"(p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_respond_friend_request(p_request_id uuid, p_status text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();
    v_email text;

    v_request public.friendships%ROWTYPE;

    v_count integer;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_request_id IS NULL

       OR p_status IS NULL

       OR p_status NOT IN (
           'accepted',
           'rejected'
       )

    THEN

        RAISE EXCEPTION
            'Invalid friendship response'
            USING ERRCODE = '22023';

    END IF;


    v_email :=
        public.fairshare_verified_actor_email();


    IF v_email IS NULL THEN

        RAISE EXCEPTION
            'Verified email required'
            USING ERRCODE = '42501';

    END IF;


    -- Lock the invitation to prevent competing
    -- responses from changing the same record.

    SELECT f.*

    INTO v_request

    FROM public.friendships AS f

    WHERE f.id = p_request_id

    FOR UPDATE;


    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Invitation unavailable'
            USING ERRCODE = '42501';

    END IF;


    -- Only the actual recipient may respond.

    IF v_request.user_id = v_actor

       OR (

           v_request.friend_id IS NOT NULL

           AND v_request.friend_id <> v_actor

       )

       OR (

           v_request.friend_id IS NULL

           AND lower(
               btrim(v_request.friend_email)
           ) IS DISTINCT FROM v_email

       )

    THEN

        RAISE EXCEPTION
            'Invitation unavailable'
            USING ERRCODE = '42501';

    END IF;


    -- Repeating a completed response is safe.

    IF v_request.status = p_status

       AND v_request.friend_id = v_actor

    THEN

        RETURN true;

    END IF;


    IF v_request.status <> 'pending' THEN

        RAISE EXCEPTION
            'Invitation already processed'
            USING ERRCODE = '22023';

    END IF;


    -- The write guard independently validates
    -- the identity and state transition.

    UPDATE public.friendships

    SET
        status = p_status,
        friend_id = v_actor

    WHERE id = p_request_id

      AND status = 'pending';


    GET DIAGNOSTICS
        v_count = ROW_COUNT;


    IF v_count <> 1 THEN

        RAISE EXCEPTION
            'Invitation could not be updated';

    END IF;


    RETURN true;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_respond_friend_request"(p_request_id uuid, p_status text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_respond_friend_request"(p_request_id uuid, p_status text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_revoke_bill_member(p_bill_id text, p_member_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

       OR p_member_id IS NULL

       OR length(p_member_id)
          NOT BETWEEN 1 AND 200

    THEN

        RAISE EXCEPTION
            'Invalid member reference'
            USING ERRCODE = '22023';

    END IF;


    -- Match the lock order used by verification.

    PERFORM 1

    FROM public.bills

    WHERE id = p_bill_id

    FOR UPDATE;


    -- A user can revoke their own verification
    -- even if their access has changed.

    DELETE FROM
        fairshare_private.bill_member_verifications

    WHERE bill_id = p_bill_id

      AND member_id = p_member_id

      AND account_id = v_actor;


    RETURN FOUND;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_revoke_bill_member"(p_bill_id text, p_member_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_revoke_bill_member"(p_bill_id text, p_member_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_revoke_public_bill_links(p_bill_id text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_count integer;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION 'Invalid bill reference'
            USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND b.user_id = v_actor
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Only the bill owner can revoke links'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.fairshare_public_bill_links
    SET revoked_at = clock_timestamp()
    WHERE bill_id = p_bill_id
      AND revoked_at IS NULL;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_save_bill(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_saved_id text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF p_bill_id IS NULL
     OR length(p_bill_id) = 0
     OR length(p_bill_id) > 200
     OR p_title IS NULL
     OR length(p_title) = 0
     OR length(p_title) > 500
     OR pg_catalog.jsonb_typeof(p_data) <> 'object'
     OR pg_catalog.jsonb_typeof(p_summary) <> 'object'
     OR p_data->>'id' IS DISTINCT FROM p_bill_id
  THEN
    RAISE EXCEPTION 'Invalid bill payload'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.bills AS b (
    id,
    user_id,
    title,
    data,
    summary,
    updated_at
  )
  VALUES (
    p_bill_id,
    v_actor,
    p_title,
    p_data
      - 'transfer_confirmations'
      - 'settled_transfers',
    p_summary,
    now()
  )
  ON CONFLICT (id)
  DO UPDATE SET
    title = EXCLUDED.title,
    summary = EXCLUDED.summary,
    updated_at = now(),

    -- Keep all previously stored legacy payment values.
    -- Ignore stale legacy payment values sent by autosave.
    data = EXCLUDED.data
      || CASE
           WHEN b.data ? 'transfer_confirmations'
           THEN pg_catalog.jsonb_build_object(
             'transfer_confirmations',
             b.data->'transfer_confirmations'
           )
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN b.data ? 'settled_transfers'
           THEN pg_catalog.jsonb_build_object(
             'settled_transfers',
             b.data->'settled_transfers'
           )
           ELSE '{}'::jsonb
         END

  WHERE b.user_id = v_actor

  RETURNING b.id INTO v_saved_id;

  IF v_saved_id IS NULL THEN
    RAISE EXCEPTION 'Bill ownership conflict'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_saved_id;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_save_bill"(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_save_bill"(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_save_bill"(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_search_accounts(p_query text, p_limit integer DEFAULT 8)
 RETURNS TABLE(id uuid, username text, display_name text, avatar_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_viewer uuid := (SELECT auth.uid());
  v_query text := lower(btrim(coalesce(p_query, '')));
BEGIN
  IF v_viewer IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Bat buoc co @ va username day du.
  IF v_query !~ '^@[a-z][a-z0-9_]{2,23}$' THEN
    RETURN;
  END IF;

  -- Khong tim kiem theo prefix.
  RETURN QUERY
  SELECT
    p.id,
    p.username,
    p.display_name,
    CASE
      WHEN p.avatar_url LIKE 'https://%'
      THEN p.avatar_url
      ELSE NULL::text
    END
  FROM public.profiles AS p
  WHERE p.username = substring(v_query FROM 2)
    AND p.id <> v_viewer
  LIMIT 1;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_send_friend_request(p_email text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();
    v_email text;
    v_request_id uuid;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    v_email := lower(btrim(p_email));


    IF v_email IS NULL

       OR length(v_email)
          NOT BETWEEN 3 AND 254

       OR v_email !~
          '^[^[:space:]@]+@[^[:space:]@]+$'

    THEN

        RAISE EXCEPTION
            'Invalid invitation email'
            USING ERRCODE = '22023';

    END IF;


    -- Existing trigger validates verified email,
    -- self-invitations and duplicate relationships.

    INSERT INTO public.friendships (
        user_id,
        friend_email,
        status
    )

    VALUES (
        v_actor,
        v_email,
        'pending'
    )

    RETURNING id INTO v_request_id;


    RETURN v_request_id;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_send_friend_request"(p_email text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_send_friend_request"(p_email text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_set_financial_payment_status_v2(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;

    v_report
        fairshare_private.payment_reports_v2%ROWTYPE;

    v_title text;
    v_notification_data jsonb;

BEGIN

    -- All identity, revision and mutation checks
    -- are performed by the private transactional core.

    v_result :=
        fairshare_private.fin_v2_apply_payment_action(
            p_bill_id,
            p_transfer_key,
            p_action,
            p_revision_token
        );


    -- Validate the internal acknowledgement.

    IF v_result->>'calculationVersion'
        IS DISTINCT FROM
        'fairshare-financial-v2.0.0'

    OR v_result->>'key'
        IS DISTINCT FROM p_transfer_key

    OR v_result->>'revisionToken'
        IS DISTINCT FROM p_revision_token::text

    OR jsonb_typeof(v_result->'changed')
        IS DISTINCT FROM 'boolean'

    OR COALESCE(v_result->>'status', '')
        NOT IN ('pending', 'reported', 'confirmed')

    THEN

        RAISE EXCEPTION
            'Invalid internal payment acknowledgement';

    END IF;


    -- Repeated actions must not create
    -- duplicate notifications.

    IF NOT (v_result->>'changed')::boolean THEN
        RETURN v_result;
    END IF;


    -- Preserve the existing notification behavior.
    -- Only report and cancel_report affect notifications.

    IF p_action NOT IN ('report', 'cancel_report') THEN
        RETURN v_result;
    END IF;


    SELECT r.*
    INTO STRICT v_report

    FROM fairshare_private.payment_reports_v2 AS r

    WHERE r.bill_id = p_bill_id

      AND r.revision_token = p_revision_token

      AND r.transfer_key COLLATE "C" =
          p_transfer_key COLLATE "C";


    SELECT b.title
    INTO STRICT v_title

    FROM public.bills AS b
    WHERE b.id = p_bill_id;


    -- Exact financial revision and transfer identity.

    v_notification_data := jsonb_build_object(

        'billId', p_bill_id,

        'transferKey', p_transfer_key,

        'revisionToken', p_revision_token,

        'source', 'payment_rpc_v2',

        'calculationVersion',
            'fairshare-financial-v2.0.0'

    );


    IF p_action = 'report' THEN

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

            v_report.receiver_user_id,

            'transfer_reported',

            'transfer_reported',

            'Có thành viên đã báo chuyển tiền cho hóa đơn "'
                || COALESCE(v_title, 'FairShare')
                || '".',

            v_notification_data,

            false,

            clock_timestamp()

        WHERE NOT EXISTS (

            SELECT 1

            FROM public.notifications AS n

            WHERE n.user_id =
                v_report.receiver_user_id

              AND n.type = 'transfer_reported'

              AND n.data @> v_notification_data

        );


    ELSIF p_action = 'cancel_report' THEN

        DELETE FROM public.notifications AS n

        WHERE n.user_id =
            v_report.receiver_user_id

          AND n.type = 'transfer_reported'

          AND n.data @> v_notification_data;

    END IF;


    RETURN v_result;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_financial_payment_status_v2"(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_set_payment_consent(p_bill_id text, p_member_id text, p_revision_token uuid, p_allowed boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_bill public.bills%ROWTYPE;

    v_current_token uuid;

    v_share_id uuid;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

       OR p_member_id IS NULL

       OR length(p_member_id)
          NOT BETWEEN 1 AND 200

       OR p_revision_token IS NULL

       OR p_allowed IS NULL

    THEN

        RAISE EXCEPTION
            'Invalid consent request'
            USING ERRCODE = '22023';

    END IF;


    -- Serialize consent against financial edits
    -- and identity verification mutations.

    SELECT *

    INTO v_bill

    FROM public.bills AS b

    WHERE b.id = p_bill_id

      AND (

          b.user_id = v_actor

          OR EXISTS (

              SELECT 1

              FROM public.bill_shares AS s

              WHERE s.bill_id = b.id

                AND s.sender_id = b.user_id

                AND s.receiver_id = v_actor

          )

          OR (

              NOT p_allowed

              AND EXISTS (

                  SELECT 1

                  FROM
                      fairshare_private.bill_payment_consents
                      AS c

                  WHERE c.bill_id = b.id

                    AND c.account_id = v_actor

              )

          )

      )

    FOR UPDATE;


    IF NOT FOUND THEN

        RETURN false;

    END IF;


    SELECT revision_token

    INTO v_current_token

    FROM
        fairshare_private.bill_financial_revisions

    WHERE bill_id = p_bill_id;


    IF NOT FOUND

       OR v_current_token
          IS DISTINCT FROM p_revision_token

    THEN

        RETURN false;

    END IF;


    -- Revocation affects only the actor's consent.

    IF NOT p_allowed THEN

        DELETE FROM
            fairshare_private.bill_payment_consents

        WHERE bill_id = p_bill_id

          AND member_id = p_member_id

          AND account_id = v_actor

          AND revision_token = p_revision_token;


        RETURN FOUND;

    END IF;


    -- Keep the share and verification alive
    -- until the consent transaction completes.

    IF v_bill.user_id <> v_actor THEN

        SELECT s.id

        INTO v_share_id

        FROM public.bill_shares AS s

        WHERE s.bill_id = p_bill_id

          AND s.sender_id = v_bill.user_id

          AND s.receiver_id = v_actor

        FOR KEY SHARE;


        IF NOT FOUND THEN

            RETURN false;

        END IF;


        PERFORM 1

        FROM
            fairshare_private.bill_member_verifications AS v

        WHERE v.bill_id = p_bill_id

          AND v.member_id = p_member_id

          AND v.account_id = v_actor

          AND v.share_id = v_share_id

        FOR KEY SHARE;


        IF NOT FOUND THEN

            RETURN false;

        END IF;

    END IF;


    IF NOT fairshare_private.is_verified_bill_member(

        p_bill_id,

        p_member_id,

        v_actor

    ) THEN

        RETURN false;

    END IF;


    -- Never consent for an ambiguous identity.

    IF (

        SELECT count(DISTINCT i.member_id)

        FROM fairshare_private.bill_identity_records(
            v_bill.data
        ) AS i

        WHERE fairshare_private.is_verified_bill_member(

            p_bill_id,

            i.member_id,

            v_actor

        )

    ) <> 1 THEN

        RETURN false;

    END IF;


    -- Idempotent repeated consent.
    -- Preserve the original timestamp.

    IF fairshare_private.has_current_payment_consent(

        p_bill_id,

        p_member_id,

        v_actor

    ) THEN

        RETURN true;

    END IF;


    INSERT INTO
        fairshare_private.bill_payment_consents (

            bill_id,

            account_id,

            member_id,

            revision_token

        )

    VALUES (

        p_bill_id,

        v_actor,

        p_member_id,

        p_revision_token

    )

    ON CONFLICT DO NOTHING;


    RETURN FOUND;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_consent"(p_bill_id text, p_member_id text, p_revision_token uuid, p_allowed boolean) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_consent"(p_bill_id text, p_member_id text, p_revision_token uuid, p_allowed boolean) TO "authenticated";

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

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_permission"(p_bill_id text, p_payer_user_id uuid, p_allowed boolean) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_set_payment_permission_v2(p_bill_id text, p_payer_user_id uuid, p_revision_token uuid, p_allowed boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_transfer record;
    v_state jsonb;
    v_authorization jsonb;
    v_party uuid;
BEGIN
    IF v_actor IS NULL
       OR p_payer_user_id IS NULL
       OR p_payer_user_id = v_actor
       OR p_allowed IS NULL
       OR p_bill_id IS NULL
       OR p_revision_token IS NULL
    THEN
        RAISE EXCEPTION 'Invalid permission request'
            USING ERRCODE = '22023';
    END IF;

    -- Revocation is always restricted to the recipient.
    IF NOT p_allowed THEN
        DELETE FROM fairshare_private.payment_permissions_v2
        WHERE bill_id = p_bill_id
          AND recipient_user_id = v_actor
          AND payer_user_id = p_payer_user_id;

        RETURN false;
    END IF;

    SELECT * INTO v_bill
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND (
          b.user_id = v_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = v_actor
          )
      )
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO STRICT v_transfer
    FROM fairshare_private.payment_ledger(
        v_bill.data, v_bill.user_id
    )
    WHERE payer_user_id = p_payer_user_id
      AND receiver_user_id = v_actor
      AND amount > 0;

    FOR v_party IN
        SELECT x
        FROM unnest(ARRAY[v_actor,p_payer_user_id]) x
        ORDER BY x
    LOOP
        IF v_party <> v_bill.user_id THEN
            PERFORM 1
            FROM public.bill_shares s
            WHERE s.bill_id = p_bill_id
              AND s.sender_id = v_bill.user_id
              AND s.receiver_id = v_party
            FOR SHARE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Share unavailable'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END LOOP;

    v_authorization :=
        fairshare_private.payment_authorization(
            p_bill_id,
            v_transfer.transfer_key,
            v_actor,
            p_revision_token
        );

    IF NOT COALESCE(
        (v_authorization->>'canInitiateConfirm')::boolean,
        false
    ) THEN
        RAISE EXCEPTION 'Payment relationship unavailable'
            USING ERRCODE = '42501';
    END IF;

    v_state := fairshare_private.payment_state_v2(
        p_bill_id,
        v_transfer.transfer_key,
        p_revision_token
    );

    IF v_state IS NULL
       OR COALESCE((v_state->>'locked')::boolean, true)
       OR v_state->>'status' = 'confirmed'
    THEN
        RAISE EXCEPTION 'Payment is unavailable or completed'
            USING ERRCODE = '22023';
    END IF;

    PERFORM fairshare_private.verify_payment_actor(
        p_bill_id, v_transfer.to_member_id
    );

    INSERT INTO fairshare_private.payment_permissions_v2 (
        bill_id,
        revision_token,
        recipient_user_id,
        payer_user_id,
        from_member_id,
        to_member_id
    )
    VALUES (
        p_bill_id,
        p_revision_token,
        v_actor,
        p_payer_user_id,
        v_transfer.from_member_id,
        v_transfer.to_member_id
    )
    ON CONFLICT (
        bill_id, recipient_user_id, payer_user_id
    ) DO NOTHING;

    RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_permission_v2"(p_bill_id text, p_payer_user_id uuid, p_revision_token uuid, p_allowed boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_set_payment_status(p_bill_id text, p_transfer_key text, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_bill public.bills%ROWTYPE;
  v_revision text;
  v_tx record;
  v_report public.fairshare_payment_reports%ROWTYPE;
  v_now timestamptz := now();
  v_payer_at timestamptz;
  v_receiver_at timestamptz;
  v_new_report boolean := false;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Login required'
      USING ERRCODE = '42501';
  END IF;

  IF p_action IS NULL
     OR p_action NOT IN (
       'report',
       'cancel_report',
       'confirm',
       'undo_confirmation'
     )
  THEN
    RAISE EXCEPTION 'Invalid action'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_bill
  FROM public.bills
  WHERE id = p_bill_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bill unavailable'
      USING ERRCODE = '42501';
  END IF;

  IF v_actor <> v_bill.user_id
     AND NOT EXISTS (
       SELECT 1
       FROM public.bill_shares s
       WHERE s.bill_id = p_bill_id
         AND s.receiver_id = v_actor
     )
  THEN
    RAISE EXCEPTION 'No access to this bill'
      USING ERRCODE = '42501';
  END IF;

  v_revision := md5(
    (
      v_bill.data
      - 'transfer_confirmations'
      - 'settled_transfers'
      - 'updatedAt'
      - 'updated_at'
    )::text
  );

  FOR v_tx IN
    SELECT *
    FROM fairshare_private.payment_ledger(
      v_bill.data, v_bill.user_id
    )
  LOOP
    EXIT WHEN v_tx.transfer_key = p_transfer_key;
  END LOOP;

  IF NOT FOUND
     OR v_tx.transfer_key IS DISTINCT FROM p_transfer_key
  THEN
    RAISE EXCEPTION 'Unknown or outdated transfer'
      USING ERRCODE = '22023';
  END IF;

  IF (
    COALESCE(
      v_bill.transfer_confirmations->v_tx.transfer_key,
      v_bill.data->'transfer_confirmations'->v_tx.transfer_key
    )->>'payerConfirmed'
  ) = 'true'
  OR (
    COALESCE(
      v_bill.transfer_confirmations->v_tx.transfer_key,
      v_bill.data->'transfer_confirmations'->v_tx.transfer_key
    )->>'receiverConfirmed'
  ) = 'true'
  OR (
    COALESCE(
      v_bill.settled_transfers,
      v_bill.data->'settled_transfers',
      '[]'::jsonb
    ) ? v_tx.transfer_key
  )
  THEN
    RAISE EXCEPTION
      'Existing legacy payment must be reconciled first'
      USING ERRCODE = '22023';
  END IF;

  IF v_tx.payer_user_id IS NULL
     OR v_tx.receiver_user_id IS NULL
     OR v_tx.payer_user_id = v_tx.receiver_user_id
  THEN
    RAISE EXCEPTION
      'Unverified payer/recipient identity'
      USING ERRCODE = '42501';
  END IF;

  IF p_action IN ('report', 'cancel_report')
     AND v_actor <> v_tx.payer_user_id
  THEN
    RAISE EXCEPTION 'Only payer may report transfer'
      USING ERRCODE = '42501';
  END IF;

  IF p_action IN ('confirm', 'undo_confirmation')
     AND v_actor <> v_tx.receiver_user_id
  THEN
    RAISE EXCEPTION
      'Only receiver may confirm transfer'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_report
  FROM public.fairshare_payment_reports r
  WHERE r.bill_id = p_bill_id
    AND r.transfer_key = p_transfer_key
  FOR UPDATE;

  v_payer_at := CASE
    WHEN v_report.financial_revision = v_revision
    THEN v_report.payer_reported_at
    ELSE NULL
  END;

  v_receiver_at := CASE
    WHEN v_report.financial_revision = v_revision
    THEN v_report.receiver_confirmed_at
    ELSE NULL
  END;

  IF p_action = 'report' THEN
    IF v_payer_at IS NULL THEN
      v_payer_at := v_now;
      v_new_report := true;
    END IF;

  ELSIF p_action = 'cancel_report' THEN
    IF v_receiver_at IS NOT NULL THEN
      RAISE EXCEPTION
        'Receiver already confirmed payment'
        USING ERRCODE = '22023';
    END IF;

    v_payer_at := NULL;

  ELSIF p_action = 'confirm' THEN
    IF v_payer_at IS NULL THEN
      RAISE EXCEPTION
        'Payer has not reported payment'
        USING ERRCODE = '22023';
    END IF;

    IF v_receiver_at IS NULL THEN
      v_receiver_at := v_now;
    END IF;

  ELSE
    v_receiver_at := NULL;
  END IF;

  INSERT INTO public.fairshare_payment_reports (
    bill_id,
    transfer_key,
    financial_revision,
    payer_user_id,
    receiver_user_id,
    payer_reported_at,
    receiver_confirmed_at,
    updated_at
  )
  VALUES (
    p_bill_id,
    p_transfer_key,
    v_revision,
    v_tx.payer_user_id,
    v_tx.receiver_user_id,
    v_payer_at,
    v_receiver_at,
    v_now
  )
  ON CONFLICT (bill_id, transfer_key)
  DO UPDATE SET
    financial_revision = EXCLUDED.financial_revision,
    payer_user_id = EXCLUDED.payer_user_id,
    receiver_user_id = EXCLUDED.receiver_user_id,
    payer_reported_at = EXCLUDED.payer_reported_at,
    receiver_confirmed_at = EXCLUDED.receiver_confirmed_at,
    updated_at = v_now;

  -- Notifications are written in the same transaction
  -- as the authoritative payment status.

  IF p_action = 'report' AND v_new_report THEN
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
      v_tx.receiver_user_id,
      'transfer_reported',
      'transfer_reported',
      'Có thành viên đã báo chuyển tiền cho hóa đơn "' ||
        COALESCE(v_bill.title, 'Hóa đơn') || '".',
      pg_catalog.jsonb_build_object(
        'billId', p_bill_id,
        'transferKey', p_transfer_key,
        'source', 'payment_rpc'
      ),
      false,
      v_now
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.notifications n
      WHERE n.user_id = v_tx.receiver_user_id
        AND n.type = 'transfer_reported'
        AND n.data @> pg_catalog.jsonb_build_object(
          'billId', p_bill_id,
          'transferKey', p_transfer_key
        )
    );

  ELSIF p_action = 'cancel_report' THEN
    DELETE FROM public.notifications n
    WHERE n.user_id = v_tx.receiver_user_id
      AND n.type = 'transfer_reported'
      AND n.data @> pg_catalog.jsonb_build_object(
        'billId', p_bill_id,
        'transferKey', p_transfer_key
      );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'status',
    CASE
      WHEN v_receiver_at IS NOT NULL THEN 'confirmed'
      WHEN v_payer_at IS NOT NULL THEN 'reported'
      ELSE 'pending'
    END,
    'key',
    p_transfer_key
  );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_set_payment_status_v2(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_bill public.bills%ROWTYPE;
    v_transfer record;
    v_authorization jsonb;
    v_member_id text;
BEGIN
    IF v_actor IS NULL
       OR p_action IS NULL
       OR p_action NOT IN (
           'report', 'cancel_report',
           'confirm', 'undo_confirmation'
       )
    THEN
        RAISE EXCEPTION 'Invalid payment action'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_bill
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND (
          b.user_id = v_actor
          OR EXISTS (
              SELECT 1
              FROM public.bill_shares s
              WHERE s.bill_id = b.id
                AND s.sender_id = b.user_id
                AND s.receiver_id = v_actor
          )
      )
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill unavailable'
            USING ERRCODE = '42501';
    END IF;

    v_authorization :=
        fairshare_private.payment_authorization(
            p_bill_id, p_transfer_key,
            v_actor, p_revision_token
        );

    IF v_authorization IS NULL
       OR NOT COALESCE(
           (v_authorization->>'revisionCurrent')::boolean,
           false
       )
    THEN
        RAISE EXCEPTION 'Financial revision expired'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO STRICT v_transfer
    FROM fairshare_private.payment_ledger(
        v_bill.data, v_bill.user_id
    )
    WHERE transfer_key = p_transfer_key;

    IF p_action IN ('report', 'cancel_report') THEN
        IF v_transfer.payer_user_id IS DISTINCT FROM v_actor THEN
            RAISE EXCEPTION 'Payer access required'
                USING ERRCODE = '42501';
        END IF;
        v_member_id := v_transfer.from_member_id;
    ELSE
        IF v_transfer.receiver_user_id IS DISTINCT FROM v_actor THEN
            RAISE EXCEPTION 'Receiver access required'
                USING ERRCODE = '42501';
        END IF;
        v_member_id := v_transfer.to_member_id;
    END IF;

    PERFORM fairshare_private.verify_payment_actor(
        p_bill_id, v_member_id
    );

    RETURN public.fairshare_set_payment_status_v2_core(
        p_bill_id,
        p_transfer_key,
        p_action,
        p_revision_token
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_status_v2"(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_set_payment_status_v2_core(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_bill public.bills%ROWTYPE;

    v_transfer record;

    v_auth jsonb;

    v_state jsonb;

    v_report
        fairshare_private.payment_reports_v2%ROWTYPE;

    v_payer_at timestamptz;

    v_receiver_at timestamptz;

    v_now timestamptz;

    v_new_report boolean := false;

    v_party uuid;

    v_share_id uuid;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

       OR p_transfer_key IS NULL

       OR length(p_transfer_key)
          NOT BETWEEN 1 AND 500

       OR p_revision_token IS NULL

       OR p_action IS NULL

       OR p_action NOT IN (

           'report',

           'cancel_report',

           'confirm',

           'undo_confirmation'

       )

    THEN

        RAISE EXCEPTION
            'Invalid payment request'
            USING ERRCODE = '22023';

    END IF;


    -- Serialize all mutations for this bill.

    SELECT *

    INTO v_bill

    FROM public.bills AS b

    WHERE b.id = p_bill_id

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

    FOR UPDATE;


    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Bill unavailable'
            USING ERRCODE = '42501';

    END IF;


    IF NOT EXISTS (

        SELECT 1

        FROM
            fairshare_private.bill_financial_revisions

        WHERE bill_id = p_bill_id

          AND revision_token =
              p_revision_token

    ) THEN

        RAISE EXCEPTION
            'Financial revision expired'
            USING ERRCODE = '22023';

    END IF;


    SELECT *

    INTO STRICT v_transfer

    FROM fairshare_private.payment_ledger(

        v_bill.data,

        v_bill.user_id

    )

    WHERE transfer_key =
        p_transfer_key;


    -- Reject missing or equal account identities.

    IF v_transfer.payer_user_id IS NULL

       OR v_transfer.receiver_user_id IS NULL

       OR v_transfer.payer_user_id =
           v_transfer.receiver_user_id

    THEN

        RAISE EXCEPTION
            'Payment identity unavailable'
            USING ERRCODE = '42501';

    END IF;


    IF p_action IN (
        'report',
        'cancel_report'
    )

       AND v_actor <>
           v_transfer.payer_user_id

    THEN

        RAISE EXCEPTION
            'Payer access required'
            USING ERRCODE = '42501';

    END IF;


    IF p_action IN (
        'confirm',
        'undo_confirmation'
    )

       AND v_actor <>
           v_transfer.receiver_user_id

    THEN

        RAISE EXCEPTION
            'Receiver access required'
            USING ERRCODE = '42501';

    END IF;


    -- Lock existing share relationships.
    -- Use consistent account ordering.

    FOR v_party IN

        SELECT u.account_id

        FROM unnest(

            ARRAY[

                v_transfer.payer_user_id,

                v_transfer.receiver_user_id

            ]::uuid[]

        ) AS u(account_id)

        ORDER BY u.account_id

    LOOP

        IF v_party = v_bill.user_id THEN
            CONTINUE;
        END IF;


        SELECT s.id

        INTO v_share_id

        FROM public.bill_shares AS s

        WHERE s.bill_id = p_bill_id

          AND s.sender_id = v_bill.user_id

          AND s.receiver_id = v_party

        FOR KEY SHARE;


        IF NOT FOUND THEN

            RAISE EXCEPTION
                'Payment share unavailable'
                USING ERRCODE = '42501';

        END IF;

    END LOOP;


    -- Recheck authorization after locks.

    v_auth :=
        fairshare_private.payment_authorization(

            p_bill_id,

            p_transfer_key,

            v_actor,

            p_revision_token

        );


    IF v_auth IS NULL

       OR NOT COALESCE(

           (v_auth->>'revisionCurrent')::boolean,

           false

       )

    THEN

        RAISE EXCEPTION
            'Payment authorization unavailable'
            USING ERRCODE = '42501';

    END IF;


    -- Forward actions require both parties'
    -- verified identities and current consent.

    IF p_action IN ('report', 'confirm') THEN

        IF NOT COALESCE(

            (
                v_auth->>

                CASE

                    WHEN p_action = 'report'

                        THEN 'canReport'

                    ELSE 'canConfirm'

                END

            )::boolean,

            false

        ) THEN

            RAISE EXCEPTION
                'Verified identity and current consent required'
                USING ERRCODE = '42501';

        END IF;

    ELSE

        -- Corrections do not require renewed
        -- financial consent, but the actor's
        -- identity must still be verified.

        IF NOT COALESCE(

            (
                v_auth->>

                CASE

                    WHEN p_action = 'cancel_report'

                        THEN 'payerIdentityVerified'

                    ELSE 'receiverIdentityVerified'

                END

            )::boolean,

            false

        ) THEN

            RAISE EXCEPTION
                'Verified identity required'
                USING ERRCODE = '42501';

        END IF;

    END IF;


    v_state :=
        fairshare_private.payment_state_v2(

            p_bill_id,

            p_transfer_key,

            p_revision_token

        );


    IF v_state IS NULL

       OR COALESCE(

           (v_state->>'locked')::boolean,

           true

       )

    THEN

        RAISE EXCEPTION
            'Existing payment requires reconciliation'
            USING ERRCODE = '22023';

    END IF;


    -- Load only the report belonging to the
    -- exact current revision.

    SELECT *

    INTO v_report

    FROM fairshare_private.payment_reports_v2

    WHERE bill_id = p_bill_id

      AND transfer_key = p_transfer_key

      AND revision_token =
          p_revision_token

    FOR UPDATE;


    IF FOUND THEN

        IF v_report.payer_user_id
            IS DISTINCT FROM
                v_transfer.payer_user_id

           OR v_report.receiver_user_id
            IS DISTINCT FROM
                v_transfer.receiver_user_id

           OR v_report.from_member_id
            IS DISTINCT FROM
                v_transfer.from_member_id

           OR v_report.to_member_id
            IS DISTINCT FROM
                v_transfer.to_member_id

           OR v_report.amount
            IS DISTINCT FROM
                v_transfer.amount

        THEN

            RAISE EXCEPTION
                'Payment report identity mismatch';

        END IF;

    END IF;


    v_payer_at :=
        v_report.payer_reported_at;

    v_receiver_at :=
        v_report.receiver_confirmed_at;

    v_now := clock_timestamp();


    -- Explicit payment state machine.

    CASE p_action

        WHEN 'report' THEN

            IF v_payer_at IS NULL THEN

                v_payer_at := v_now;

                v_new_report := true;

            END IF;


        WHEN 'cancel_report' THEN

            IF v_receiver_at IS NOT NULL THEN

                RAISE EXCEPTION
                    'Receiver already confirmed'
                    USING ERRCODE = '22023';

            END IF;


            IF v_payer_at IS NULL THEN

                RETURN jsonb_build_object(

                    'key', p_transfer_key,

                    'revisionToken', p_revision_token,

                    'status', 'pending'

                );

            END IF;


            v_payer_at := NULL;


        WHEN 'confirm' THEN

            IF v_payer_at IS NULL THEN

                RAISE EXCEPTION
                    'Payer has not reported payment'
                    USING ERRCODE = '22023';

            END IF;


            IF v_receiver_at IS NULL THEN

                v_receiver_at :=
                    greatest(v_now, v_payer_at);

            END IF;


        WHEN 'undo_confirmation' THEN

            IF v_receiver_at IS NULL THEN

                RETURN jsonb_build_object(

                    'key', p_transfer_key,

                    'revisionToken', p_revision_token,

                    'status',

                        CASE

                            WHEN v_payer_at IS NULL

                                THEN 'pending'

                            ELSE 'reported'

                        END

                );

            END IF;


            v_receiver_at := NULL;

    END CASE;


    INSERT INTO
        fairshare_private.payment_reports_v2 (

            bill_id,

            revision_token,

            transfer_key,

            from_member_id,

            to_member_id,

            payer_user_id,

            receiver_user_id,

            amount,

            payer_reported_at,

            receiver_confirmed_at,

            updated_at

        )

    VALUES (

        p_bill_id,

        p_revision_token,

        p_transfer_key,

        v_transfer.from_member_id,

        v_transfer.to_member_id,

        v_transfer.payer_user_id,

        v_transfer.receiver_user_id,

        v_transfer.amount,

        v_payer_at,

        v_receiver_at,

        v_now

    )

    ON CONFLICT (

        bill_id,

        revision_token,

        transfer_key

    )

    DO UPDATE SET

        payer_reported_at =
            EXCLUDED.payer_reported_at,

        receiver_confirmed_at =
            EXCLUDED.receiver_confirmed_at,

        updated_at =
            EXCLUDED.updated_at;


    -- Notifications belong to the same
    -- financial revision as the report.

    IF p_action = 'report'

       AND v_new_report

    THEN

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

            v_transfer.receiver_user_id,

            'transfer_reported',

            'transfer_reported',

            'Có thành viên đã báo chuyển tiền cho hóa đơn "' ||

                COALESCE(
                    v_bill.title,
                    'FairShare'
                ) ||

                '".',

            jsonb_build_object(

                'billId', p_bill_id,

                'transferKey', p_transfer_key,

                'revisionToken', p_revision_token,

                'source', 'payment_rpc_v2'

            ),

            false,

            v_now

        WHERE NOT EXISTS (

            SELECT 1

            FROM public.notifications AS n

            WHERE n.user_id =
                v_transfer.receiver_user_id

              AND n.type =
                  'transfer_reported'

              AND n.data @> jsonb_build_object(

                  'billId', p_bill_id,

                  'transferKey', p_transfer_key,

                  'revisionToken', p_revision_token,

                  'source', 'payment_rpc_v2'

              )

        );


    ELSIF p_action = 'cancel_report' THEN

        DELETE FROM public.notifications AS n

        WHERE n.user_id =
            v_transfer.receiver_user_id

          AND n.type =
              'transfer_reported'

          AND n.data @> jsonb_build_object(

              'billId', p_bill_id,

              'transferKey', p_transfer_key,

              'revisionToken', p_revision_token,

              'source', 'payment_rpc_v2'

          );

    END IF;


    RETURN jsonb_build_object(

        'key',
            p_transfer_key,

        'revisionToken',
            p_revision_token,

        'status',

            CASE

                WHEN v_receiver_at IS NOT NULL

                    THEN 'confirmed'

                WHEN v_payer_at IS NOT NULL

                    THEN 'reported'

                ELSE 'pending'

            END

    );

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_status_v2_core"(p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fairshare_set_username(p_username text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid;
  v_username text;
BEGIN
  v_user_id := (SELECT auth.uid());

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_username := lower(trim(p_username));
  v_username := trim(leading '@' FROM v_username);

  IF v_username !~ '^[a-z][a-z0-9_]{2,23}$' THEN
    RAISE EXCEPTION
      'Username must be 3-24 characters: a-z, 0-9, _';
  END IF;

  UPDATE public.profiles
  SET username = v_username
  WHERE id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  RETURN v_username;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_set_username"(p_username text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_username"(p_username text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_username"(p_username text) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_share_bill(p_bill_id text, p_receiver_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_receivers uuid[];
    v_count integer;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
       OR p_receiver_ids IS NULL
       OR cardinality(p_receiver_ids)
          NOT BETWEEN 1 AND 100
       OR array_ndims(p_receiver_ids)
          IS DISTINCT FROM 1
    THEN
        RAISE EXCEPTION 'Invalid sharing request'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(p_receiver_ids) AS r(id)
        WHERE r.id IS NULL
           OR r.id = v_actor
    ) THEN
        RAISE EXCEPTION 'Invalid share recipient'
            USING ERRCODE = '22023';
    END IF;

    -- Serialize sharing operations on this bill.
    -- Only its actual owner may create shares.

    PERFORM 1
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND b.user_id = v_actor
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill ownership required'
            USING ERRCODE = '42501';
    END IF;

    SELECT array_agg(DISTINCT r.id ORDER BY r.id)
    INTO v_receivers
    FROM unnest(p_receiver_ids) AS r(id);

    -- Reject the entire request if a recipient
    -- does not correspond to an existing account.

    IF EXISTS (
        SELECT 1
        FROM unnest(v_receivers) AS r(id)
        WHERE NOT EXISTS (
            SELECT 1
            FROM auth.users u
            WHERE u.id = r.id
        )
    ) THEN
        RAISE EXCEPTION 'Invalid share recipient'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.bill_shares (
        bill_id,
        sender_id,
        receiver_id
    )
    SELECT
        p_bill_id,
        v_actor,
        r.id
    FROM unnest(v_receivers) AS r(id)
    ORDER BY r.id
    ON CONFLICT (bill_id, receiver_id)
    DO NOTHING;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    -- The existing AFTER INSERT trigger sends
    -- notifications only for newly created shares.

    RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_share_bill"(p_bill_id text, p_receiver_ids uuid[]) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_share_bill"(p_bill_id text, p_receiver_ids uuid[]) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_share_bill"(p_bill_id text, p_receiver_ids uuid[]) TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_verified_actor_email()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

    SELECT lower(btrim(u.email))

    FROM auth.users AS u

    WHERE u.id = auth.uid()
      AND u.email_confirmed_at IS NOT NULL;

$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_verified_actor_email"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_verified_actor_email"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_verified_actor_email"() TO "authenticated";

CREATE OR REPLACE FUNCTION public.fairshare_verify_bill_member(p_bill_id text, p_member_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE

    v_actor uuid := auth.uid();

    v_bill public.bills%ROWTYPE;

    v_share_id uuid;

BEGIN

    IF v_actor IS NULL THEN

        RAISE EXCEPTION
            'Authentication required'
            USING ERRCODE = '42501';

    END IF;


    IF p_bill_id IS NULL

       OR length(p_bill_id)
          NOT BETWEEN 1 AND 200

       OR p_member_id IS NULL

       OR length(p_member_id)
          NOT BETWEEN 1 AND 200

    THEN

        RAISE EXCEPTION
            'Invalid member reference'
            USING ERRCODE = '22023';

    END IF;


    -- Serialize verification against bill updates.

    SELECT *

    INTO v_bill

    FROM public.bills

    WHERE id = p_bill_id

    FOR UPDATE;


    IF NOT FOUND

       OR v_bill.user_id = v_actor

    THEN

        RETURN false;

    END IF;


    -- The actor must hold an existing share
    -- issued by the actual bill owner.

    SELECT s.id

    INTO v_share_id

    FROM public.bill_shares AS s

    WHERE s.bill_id = p_bill_id

      AND s.sender_id = v_bill.user_id

      AND s.receiver_id = v_actor

    FOR KEY SHARE;


    IF NOT FOUND THEN

        RETURN false;

    END IF;


    -- Do not trust a client-supplied account ID.
    -- The account is always derived from auth.uid().

    IF NOT fairshare_private.valid_member_account_claim(

        v_bill.data,

        p_member_id,

        v_actor

    ) THEN

        RETURN false;

    END IF;


    -- Reject a member ID that belongs to
    -- another existing account.

    IF EXISTS (

        SELECT 1

        FROM auth.users AS u

        WHERE u.id::text = lower(p_member_id)

          AND u.id <> v_actor

    ) THEN

        RETURN false;

    END IF;


    -- Repeated confirmation is idempotent.
    -- Never overwrite another account's binding.

    IF EXISTS (

        SELECT 1

        FROM fairshare_private.bill_member_verifications AS v

        WHERE v.bill_id = p_bill_id

          AND v.member_id = p_member_id

          AND v.account_id = v_actor

          AND v.share_id = v_share_id

    ) THEN

        RETURN true;

    END IF;


    INSERT INTO
        fairshare_private.bill_member_verifications (

            bill_id,

            member_id,

            account_id,

            share_id

        )

    VALUES (

        p_bill_id,

        p_member_id,

        v_actor,

        v_share_id

    )

    ON CONFLICT DO NOTHING;


    RETURN FOUND;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."fairshare_verify_bill_member"(p_bill_id text, p_member_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_verify_bill_member"(p_bill_id text, p_member_id text) TO "authenticated";

CREATE OR REPLACE FUNCTION public.get_admin_overview_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_total_users INT;
  v_total_bills INT;
  v_total_shares INT;
  v_total_volume_vnd NUMERIC := 0;
  v_total_volume_rub NUMERIC := 0;
BEGIN
  -- Kiểm tra quyền Admin
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Admin only.';
  END IF;

  SELECT COUNT(*) INTO v_total_users FROM auth.users;
  SELECT COUNT(*) INTO v_total_bills FROM public.bills;
  SELECT COUNT(*) INTO v_total_shares FROM public.bill_shares;

  -- Quét tính tiền linh hoạt: kiểm tra cả VND và RUB trong cột data hoặc các trường liên quan
  SELECT 
    COALESCE(SUM(
      CASE 
        WHEN UPPER(COALESCE(bills.data->>'currency', 'VND')) = 'VND' 
        THEN COALESCE(
          (bills.data->>'totalAmount')::numeric, 
          (bills.data->>'total_amount')::numeric,
          0
        )
        ELSE 0 
      END
    ), 0),
    COALESCE(SUM(
      CASE 
        WHEN UPPER(COALESCE(bills.data->>'currency', '')) = 'RUB' 
        THEN COALESCE(
          (bills.data->>'totalAmount')::numeric, 
          (bills.data->>'total_amount')::numeric,
          0
        )
        ELSE 0 
      END
    ), 0)
  INTO v_total_volume_vnd, v_total_volume_rub
  FROM public.bills;

  RETURN jsonb_build_object(
    'total_users', v_total_users,
    'total_bills', v_total_bills,
    'total_shares', v_total_shares,
    'total_amount_vnd', v_total_volume_vnd,
    'total_amount_rub', v_total_volume_rub
  );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_admin_overview_stats"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."get_admin_overview_stats"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_admin_overview_stats"() TO "service_role";

CREATE OR REPLACE FUNCTION public.get_admin_users_list()
 RETURNS TABLE(id uuid, email text, display_name text, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, bills_count bigint, shared_count bigint, has_qr boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied. Admin only.';
  END IF;

  RETURN QUERY
  SELECT 
    u.id,
    u.email::TEXT,
    COALESCE(p.display_name, split_part(u.email::TEXT, '@', 1)) AS display_name,
    u.created_at,
    u.last_sign_in_at,
    COUNT(DISTINCT b.id) AS bills_count,
    COUNT(DISTINCT bs.id) AS shared_count,
    (p.custom_qr_url IS NOT NULL AND p.custom_qr_url != '' OR p.russia_qr_url IS NOT NULL AND p.russia_qr_url != '') AS has_qr
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  LEFT JOIN public.bills b ON b.user_id = u.id
  LEFT JOIN public.bill_shares bs ON bs.bill_id = b.id
  GROUP BY u.id, u.email, p.display_name, u.created_at, u.last_sign_in_at, p.custom_qr_url, p.russia_qr_url
  ORDER BY u.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_admin_users_list"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list"() TO "service_role";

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

REVOKE ALL ON FUNCTION "public"."get_admin_users_list_v2"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list_v2"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list_v2"() TO "service_role";

CREATE OR REPLACE FUNCTION public.handle_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."handle_updated_at"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "service_role";

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RETURN public.is_app_admin();
END;
$function$;

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "service_role";

CREATE OR REPLACE FUNCTION public.is_app_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN RETURN EXISTS ( SELECT 1 FROM public.app_admins WHERE user_id = auth.uid() ); END; $function$;

REVOKE ALL ON FUNCTION "public"."is_app_admin"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "service_role";

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."update_updated_at_column"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "service_role";

ALTER TABLE "fairshare_private"."bill_financial_revisions" ADD CONSTRAINT "bill_financial_revisions_pkey" PRIMARY KEY (bill_id);

ALTER TABLE "fairshare_private"."bill_member_verifications" ADD CONSTRAINT "bill_member_verifications_pkey" PRIMARY KEY (bill_id, member_id);

ALTER TABLE "fairshare_private"."bill_payment_consents" ADD CONSTRAINT "bill_payment_consents_pkey" PRIMARY KEY (bill_id, account_id);

ALTER TABLE "fairshare_private"."legacy_payment_report_revisions" ADD CONSTRAINT "legacy_payment_report_revisions_pkey" PRIMARY KEY (bill_id, transfer_key);

ALTER TABLE "fairshare_private"."payment_permissions_v2" ADD CONSTRAINT "payment_permissions_v2_pkey" PRIMARY KEY (bill_id, revision_token, recipient_user_id, payer_user_id);

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_pkey" PRIMARY KEY (bill_id, revision_token, transfer_key);

ALTER TABLE "fairshare_private"."snapshot_cleanup_backup" ADD CONSTRAINT "snapshot_cleanup_backup_pkey" PRIMARY KEY (entity_type, entity_id);

ALTER TABLE "public"."app_admins" ADD CONSTRAINT "app_admins_pkey" PRIMARY KEY (user_id);

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."bills" ADD CONSTRAINT "bills_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."fairshare_payment_permissions" ADD CONSTRAINT "fairshare_payment_permissions_pkey" PRIMARY KEY (bill_id, recipient_user_id, payer_user_id);

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_pkey" PRIMARY KEY (bill_id, transfer_key);

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."notifications" ADD CONSTRAINT "notifications_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."profiles" ADD CONSTRAINT "profiles_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_pkey" PRIMARY KEY (id);

ALTER TABLE "fairshare_private"."bill_financial_revisions" ADD CONSTRAINT "bill_financial_revisions_revision_token_key" UNIQUE (revision_token);

ALTER TABLE "fairshare_private"."bill_member_verifications" ADD CONSTRAINT "bill_member_verifications_bill_id_account_id_key" UNIQUE (bill_id, account_id);

ALTER TABLE "fairshare_private"."bill_payment_consents" ADD CONSTRAINT "bill_payment_consents_bill_id_member_id_key" UNIQUE (bill_id, member_id);

ALTER TABLE "fairshare_private"."payment_permissions_v2" ADD CONSTRAINT "payment_permissions_v2_pair_unique" UNIQUE (bill_id, recipient_user_id, payer_user_id);

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_bill_id_receiver_id_key" UNIQUE (bill_id, receiver_id);

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_token_hash_key" UNIQUE (token_hash);

ALTER TABLE "fairshare_private"."bill_financial_revisions" ADD CONSTRAINT "bill_financial_revisions_fingerprint_check" CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE "fairshare_private"."bill_financial_revisions" ADD CONSTRAINT "bill_financial_revisions_revision_number_check" CHECK ((revision_number >= 1));

ALTER TABLE "fairshare_private"."bill_member_verifications" ADD CONSTRAINT "bill_member_verifications_member_id_check" CHECK (((length(member_id) >= 1) AND (length(member_id) <= 200)));

ALTER TABLE "fairshare_private"."bill_payment_consents" ADD CONSTRAINT "bill_payment_consents_member_id_check" CHECK (((length(member_id) >= 1) AND (length(member_id) <= 200)));

ALTER TABLE "fairshare_private"."legacy_payment_report_revisions" ADD CONSTRAINT "legacy_payment_report_revisions_amount_check" CHECK ((amount > (0)::numeric));

ALTER TABLE "fairshare_private"."payment_permissions_v2" ADD CONSTRAINT "payment_permissions_v2_check" CHECK ((recipient_user_id <> payer_user_id));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_amount_check" CHECK ((amount > (0)::numeric));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_check" CHECK ((payer_user_id <> receiver_user_id));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_check1" CHECK ((from_member_id <> to_member_id));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_check2" CHECK (((receiver_confirmed_at IS NULL) OR ((payer_reported_at IS NOT NULL) AND (receiver_confirmed_at >= payer_reported_at))));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_from_member_id_check" CHECK (((length(from_member_id) >= 1) AND (length(from_member_id) <= 200)));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_to_member_id_check" CHECK (((length(to_member_id) >= 1) AND (length(to_member_id) <= 200)));

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_transfer_key_check" CHECK (((length(transfer_key) >= 1) AND (length(transfer_key) <= 500)));

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_no_self_share" CHECK ((sender_id <> receiver_id));

ALTER TABLE "public"."fairshare_payment_permissions" ADD CONSTRAINT "payment_permission_distinct_users" CHECK ((recipient_user_id <> payer_user_id));

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_accepted_receiver" CHECK (((status <> 'accepted'::text) OR (friend_id IS NOT NULL)));

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_email_not_empty" CHECK (((length(btrim(friend_email)) >= 1) AND (length(btrim(friend_email)) <= 254)));

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_no_self" CHECK (((friend_id IS NULL) OR (user_id <> friend_id)));

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text])));

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_completion_order" CHECK (((completed_at IS NULL) OR (completed_at >= created_at)));

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_lease_order" CHECK (((lease_expires_at IS NULL) OR (lease_expires_at > created_at)));

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_secure_request_required" CHECK ((request_id IS NOT NULL)) NOT VALID;

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_valid_error" CHECK (((error_code IS NULL) OR (error_code = ANY (ARRAY['PROVIDER_UNAVAILABLE'::text, 'PROVIDER_RATE_LIMIT'::text, 'PROVIDER_TIMEOUT'::text, 'INVALID_AI_RESPONSE'::text, 'INTERNAL_ERROR'::text, 'LEASE_EXPIRED'::text]))));

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_valid_lifecycle" CHECK ((((status = 'processing'::text) AND (request_id IS NOT NULL) AND (lease_expires_at IS NOT NULL) AND (completed_at IS NULL) AND (error_code IS NULL)) OR ((status = ANY (ARRAY['succeeded'::text, 'failed'::text, 'expired'::text])) AND (lease_expires_at IS NULL) AND (completed_at IS NOT NULL))));

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_valid_status" CHECK ((status = ANY (ARRAY['processing'::text, 'succeeded'::text, 'failed'::text, 'expired'::text])));

ALTER TABLE "public"."profiles" ADD CONSTRAINT "profiles_username_format" CHECK (((username IS NULL) OR (username ~ '^[a-z][a-z0-9_]{2,23}$'::text)));

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_valid_message" CHECK (((length(btrim(message)) >= 1) AND (length(btrim(message)) <= 4000)));

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_valid_rating" CHECK (((rating IS NULL) OR ((rating >= 1) AND (rating <= 5))));

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_valid_reply" CHECK (((admin_reply IS NULL) OR ((length(btrim(admin_reply)) >= 1) AND (length(btrim(admin_reply)) <= 4000))));

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_valid_status" CHECK ((status = ANY (ARRAY['pending'::text, 'resolved'::text])));

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_valid_type" CHECK ((type = ANY (ARRAY['support'::text, 'bug'::text, 'feedback'::text])));

ALTER TABLE "fairshare_private"."bill_financial_revisions" ADD CONSTRAINT "bill_financial_revisions_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."bill_member_verifications" ADD CONSTRAINT "bill_member_verifications_account_id_fkey" FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."bill_member_verifications" ADD CONSTRAINT "bill_member_verifications_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."bill_member_verifications" ADD CONSTRAINT "bill_member_verifications_share_id_fkey" FOREIGN KEY (share_id) REFERENCES bill_shares(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."bill_payment_consents" ADD CONSTRAINT "bill_payment_consents_account_id_fkey" FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."bill_payment_consents" ADD CONSTRAINT "bill_payment_consents_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."legacy_payment_report_revisions" ADD CONSTRAINT "legacy_payment_report_revisions_bill_id_transfer_key_fkey" FOREIGN KEY (bill_id, transfer_key) REFERENCES fairshare_payment_reports(bill_id, transfer_key) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."payment_permissions_v2" ADD CONSTRAINT "payment_permissions_v2_bill_fk" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."payment_permissions_v2" ADD CONSTRAINT "payment_permissions_v2_payer_fk" FOREIGN KEY (payer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."payment_permissions_v2" ADD CONSTRAINT "payment_permissions_v2_recipient_fk" FOREIGN KEY (recipient_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_payer_user_id_fkey" FOREIGN KEY (payer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "fairshare_private"."payment_reports_v2" ADD CONSTRAINT "payment_reports_v2_receiver_user_id_fkey" FOREIGN KEY (receiver_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."app_admins" ADD CONSTRAINT "app_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_receiver_id_fkey" FOREIGN KEY (receiver_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_sender_id_profiles_fkey" FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."bills" ADD CONSTRAINT "bills_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_permissions" ADD CONSTRAINT "fairshare_payment_permissions_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_permissions" ADD CONSTRAINT "fairshare_payment_permissions_payer_user_id_fkey" FOREIGN KEY (payer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_permissions" ADD CONSTRAINT "fairshare_payment_permissions_recipient_user_id_fkey" FOREIGN KEY (recipient_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_payer_user_id_fkey" FOREIGN KEY (payer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_receiver_user_id_fkey" FOREIGN KEY (receiver_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_friend_id_fkey" FOREIGN KEY (friend_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."profiles" ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX bill_member_verifications_account_idx ON fairshare_private.bill_member_verifications USING btree (account_id);

CREATE INDEX bill_member_verifications_share_idx ON fairshare_private.bill_member_verifications USING btree (share_id);

CREATE INDEX bill_payment_consents_account_idx ON fairshare_private.bill_payment_consents USING btree (account_id);

CREATE INDEX payment_permissions_v2_payer_idx ON fairshare_private.payment_permissions_v2 USING btree (bill_id, payer_user_id);

CREATE INDEX payment_permissions_v2_recipient_idx ON fairshare_private.payment_permissions_v2 USING btree (bill_id, recipient_user_id);

CREATE INDEX payment_reports_v2_payer_idx ON fairshare_private.payment_reports_v2 USING btree (payer_user_id);

CREATE INDEX payment_reports_v2_receiver_idx ON fairshare_private.payment_reports_v2 USING btree (receiver_user_id);

CREATE INDEX payment_reports_v2_transfer_idx ON fairshare_private.payment_reports_v2 USING btree (bill_id, transfer_key);

CREATE INDEX fairshare_payment_permissions_payer_idx ON public.fairshare_payment_permissions USING btree (payer_user_id, bill_id);

CREATE INDEX fairshare_public_bill_links_bill_idx ON public.fairshare_public_bill_links USING btree (bill_id);

CREATE UNIQUE INDEX friendships_active_email_uidx ON public.friendships USING btree (user_id, lower(btrim(friend_email))) WHERE (status = ANY (ARRAY['pending'::text, 'accepted'::text]));

CREATE UNIQUE INDEX friendships_active_pair_uidx ON public.friendships USING btree (LEAST(user_id, friend_id), GREATEST(user_id, friend_id)) WHERE ((friend_id IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'accepted'::text])));

CREATE INDEX friendships_receiver_status_idx ON public.friendships USING btree (friend_id, status);

CREATE INDEX idx_notifications_is_read ON public.notifications USING btree (is_read);

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);

CREATE INDEX idx_ocr_usage_user_created ON public.ocr_usage USING btree (user_id, created_at DESC);

CREATE INDEX ocr_usage_created_idx ON public.ocr_usage USING btree (created_at DESC);

CREATE UNIQUE INDEX ocr_usage_one_processing_uidx ON public.ocr_usage USING btree (user_id) WHERE (status = 'processing'::text);

CREATE UNIQUE INDEX ocr_usage_user_request_uidx ON public.ocr_usage USING btree (user_id, request_id) WHERE (request_id IS NOT NULL);

CREATE UNIQUE INDEX profiles_username_lower_uq ON public.profiles USING btree (lower(username)) WHERE (username IS NOT NULL);

CREATE INDEX support_messages_user_created_idx ON public.support_messages USING btree (user_id, created_at DESC);

CREATE TRIGGER fairshare_invalidate_revision_consents AFTER UPDATE OF revision_token ON fairshare_private.bill_financial_revisions FOR EACH ROW WHEN ((old.revision_token IS DISTINCT FROM new.revision_token)) EXECUTE FUNCTION fairshare_private.invalidate_revision_consents();

CREATE TRIGGER fairshare_invalidate_identity_consents AFTER DELETE ON fairshare_private.bill_member_verifications FOR EACH ROW EXECUTE FUNCTION fairshare_private.invalidate_identity_consents();

CREATE TRIGGER fairshare_invalidate_payment_grants_on_identity AFTER DELETE ON fairshare_private.bill_member_verifications FOR EACH ROW EXECUTE FUNCTION fairshare_private.invalidate_payment_grants();

CREATE TRIGGER fairshare_invalidate_payment_grants_on_share AFTER DELETE OR UPDATE ON public.bill_shares FOR EACH ROW EXECUTE FUNCTION fairshare_private.invalidate_payment_grants();

CREATE TRIGGER fairshare_notify_bill_shared AFTER INSERT ON public.bill_shares FOR EACH ROW EXECUTE FUNCTION fairshare_private.notify_bill_shared();

CREATE TRIGGER fairshare_guard_bill_payment_snapshots BEFORE INSERT OR UPDATE OF data ON public.bills FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_bill_payment_snapshots();

CREATE TRIGGER fairshare_invalidate_member_verifications AFTER UPDATE OF data, user_id ON public.bills FOR EACH ROW WHEN (((old.data IS DISTINCT FROM new.data) OR (old.user_id IS DISTINCT FROM new.user_id))) EXECUTE FUNCTION fairshare_private.invalidate_member_verifications();

CREATE TRIGGER fairshare_invalidate_payment_grants_on_edit AFTER UPDATE OF data, user_id ON public.bills FOR EACH ROW EXECUTE FUNCTION fairshare_private.invalidate_payment_grants();

CREATE TRIGGER fairshare_track_financial_revision AFTER INSERT OR UPDATE OF data, user_id ON public.bills FOR EACH ROW EXECUTE FUNCTION fairshare_private.track_financial_revision();

CREATE TRIGGER update_bills_updated_at BEFORE UPDATE ON public.bills FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER fairshare_guard_friendship_write BEFORE INSERT OR UPDATE ON public.friendships FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_friendship_write();

CREATE TRIGGER fairshare_guard_group_payment_snapshots BEFORE INSERT OR UPDATE OF member_groups ON public.profiles FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_group_payment_snapshots();

CREATE TRIGGER on_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER fairshare_guard_support_reply BEFORE UPDATE OF admin_reply, status, replied_at ON public.support_messages FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_support_reply();

CREATE TRIGGER fairshare_guard_support_submission BEFORE INSERT ON public.support_messages FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_support_submission();

CREATE TRIGGER fairshare_notify_support_reply AFTER UPDATE OF admin_reply ON public.support_messages FOR EACH ROW EXECUTE FUNCTION fairshare_private.notify_support_reply();

CREATE POLICY "Users can read own admin membership" ON "public"."app_admins" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Senders can create bill shares" ON "public"."bill_shares" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((sender_id = ( SELECT auth.uid() AS uid)) AND (sender_id <> receiver_id) AND fairshare_is_bill_owner(bill_id)));

CREATE POLICY "Users can delete their bill shares" ON "public"."bill_shares" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((sender_id = ( SELECT auth.uid() AS uid)) OR (receiver_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "Users can view their bill shares" ON "public"."bill_shares" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((sender_id = ( SELECT auth.uid() AS uid)) OR (receiver_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "bills_delete_owner" ON "public"."bills" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "bills_select_owner" ON "public"."bills" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "friendships_delete_participant" ON "public"."friendships" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((user_id = ( SELECT auth.uid() AS uid)) OR (friend_id = ( SELECT auth.uid() AS uid)) OR ((friend_id IS NULL) AND (status = 'pending'::text) AND (lower(btrim(friend_email)) = ( SELECT fairshare_verified_actor_email() AS fairshare_verified_actor_email)))));

CREATE POLICY "friendships_insert_pending" ON "public"."friendships" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (status = 'pending'::text) AND (friend_id IS NULL)));

CREATE POLICY "friendships_respond_recipient" ON "public"."friendships" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((status = 'pending'::text) AND (user_id <> ( SELECT auth.uid() AS uid)) AND ((friend_id = ( SELECT auth.uid() AS uid)) OR ((friend_id IS NULL) AND (lower(btrim(friend_email)) = ( SELECT fairshare_verified_actor_email() AS fairshare_verified_actor_email)))))) WITH CHECK (((friend_id = ( SELECT auth.uid() AS uid)) AND (user_id <> ( SELECT auth.uid() AS uid)) AND (status = ANY (ARRAY['accepted'::text, 'rejected'::text]))));

CREATE POLICY "friendships_select_participant" ON "public"."friendships" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = ( SELECT auth.uid() AS uid)) OR (friend_id = ( SELECT auth.uid() AS uid)) OR ((friend_id IS NULL) AND (status = 'pending'::text) AND (lower(btrim(friend_email)) = ( SELECT fairshare_verified_actor_email() AS fairshare_verified_actor_email)))));

CREATE POLICY "notifications_select_own" ON "public"."notifications" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "notifications_update_own_read" ON "public"."notifications" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Users can read own ocr usage" ON "public"."ocr_usage" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));

CREATE POLICY "profiles_insert_own" ON "public"."profiles" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profiles_select_own" ON "public"."profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "profiles_update_own" ON "public"."profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((id = ( SELECT auth.uid() AS uid))) WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "support_messages_insert_account" ON "public"."support_messages" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (status = 'pending'::text) AND (admin_reply IS NULL) AND (replied_at IS NULL)));

CREATE POLICY "support_messages_insert_guest" ON "public"."support_messages" AS PERMISSIVE FOR INSERT TO "anon" WITH CHECK (((user_id IS NULL) AND (user_email = 'guest'::text) AND (status = 'pending'::text) AND (admin_reply IS NULL) AND (replied_at IS NULL)));

CREATE POLICY "support_messages_select_admin" ON "public"."support_messages" AS PERMISSIVE FOR SELECT TO "authenticated" USING (( SELECT is_app_admin() AS is_app_admin));

CREATE POLICY "support_messages_select_own" ON "public"."support_messages" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "support_messages_update_admin" ON "public"."support_messages" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (( SELECT is_app_admin() AS is_app_admin)) WITH CHECK (( SELECT is_app_admin() AS is_app_admin));

CREATE POLICY "bill_avatar_archive_owner_insert" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((bucket_id = 'bill-avatar-archive'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "bill_avatar_archive_owner_select" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((bucket_id = 'bill-avatar-archive'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "fairshare_avatar_owner_insert" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "fairshare_avatar_owner_select" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "fairshare_avatar_owner_update" ON "storage"."objects" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))) WITH CHECK (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "fairshare_avatar_read_scope" ON "storage"."objects" AS RESTRICTIVE FOR SELECT TO "anon", "authenticated" USING (((bucket_id <> 'avatars'::text) OR ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "fairshare_avatar_write_scope_insert" ON "storage"."objects" AS RESTRICTIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (((bucket_id <> 'avatars'::text) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))));

CREATE POLICY "fairshare_avatar_write_scope_update" ON "storage"."objects" AS RESTRICTIVE FOR UPDATE TO "anon", "authenticated" USING (((bucket_id <> 'avatars'::text) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))) WITH CHECK (((bucket_id <> 'avatars'::text) OR ((( SELECT auth.uid() AS uid) IS NOT NULL) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))));

CREATE POLICY "fairshare_block_public_qr_insert" ON "storage"."objects" AS RESTRICTIVE FOR INSERT TO "anon", "authenticated" WITH CHECK ((NOT ((bucket_id = 'avatars'::text) AND (name ~* '(^|/)(russia_qr|custom_qr|payment_qr|payment-qr)(_|-|\.|$)'::text))));

CREATE POLICY "fairshare_block_public_qr_update" ON "storage"."objects" AS RESTRICTIVE FOR UPDATE TO "anon", "authenticated" USING (true) WITH CHECK ((NOT ((bucket_id = 'avatars'::text) AND (name ~* '(^|/)(russia_qr|custom_qr|payment_qr|payment-qr)(_|-|\.|$)'::text))));

CREATE POLICY "payment_qr_owner_insert" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((bucket_id = 'payment-qr'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "payment_qr_owner_select" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((bucket_id = 'payment-qr'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('avatars', 'avatars', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('bill-avatar-archive', 'bill-avatar-archive', false, 2097152, ARRAY['image/jpeg']::text[]);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('payment-qr', 'payment-qr', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]);

ALTER PUBLICATION supabase_realtime SET TABLE "public"."bill_shares", "public"."bills", "public"."notifications";

COMMIT;
