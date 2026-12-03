-- FairShare reconstructed baseline, 2026-12-03. LOCAL/STAGING ONLY.

-- Requires a fresh Supabase PostgreSQL 17+ database, existing managed Auth/Storage schemas.

-- Not a production migration. Preserves audited ACLs, including known remaining risks.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

DO $$ BEGIN IF current_setting('server_version_num')::integer < 170000 THEN RAISE EXCEPTION 'PostgreSQL 17+ required'; END IF; IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('app_admins', 'bill_shares', 'bills', 'fairshare_payment_reports', 'fairshare_public_bill_links', 'friendships', 'notifications', 'ocr_usage', 'profiles', 'support_messages')) THEN RAISE EXCEPTION 'Baseline requires empty application tables'; END IF; END $$;

CREATE SCHEMA fairshare_private AUTHORIZATION postgres;

REVOKE ALL ON SCHEMA fairshare_private FROM PUBLIC, anon, authenticated, service_role;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE "public"."app_admins" (
  "user_id" uuid NOT NULL,
  "role" text DEFAULT 'super_admin'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."app_admins" OWNER TO postgres;

ALTER TABLE "public"."app_admins" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."bill_shares" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "bill_id" text NOT NULL,
  "sender_id" uuid NOT NULL,
  "receiver_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."bill_shares" OWNER TO postgres;

ALTER TABLE "public"."bill_shares" ENABLE ROW LEVEL SECURITY;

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

ALTER TABLE "public"."bills" OWNER TO postgres;

ALTER TABLE "public"."bills" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."bills" REPLICA IDENTITY FULL;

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

ALTER TABLE "public"."fairshare_payment_reports" OWNER TO postgres;

ALTER TABLE "public"."fairshare_payment_reports" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."fairshare_public_bill_links" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "bill_id" text NOT NULL,
  "token_hash" bytea NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
  "revoked_at" timestamp with time zone
);

ALTER TABLE "public"."fairshare_public_bill_links" OWNER TO postgres;

ALTER TABLE "public"."fairshare_public_bill_links" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."friendships" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "friend_email" text NOT NULL,
  "friend_id" uuid,
  "status" text DEFAULT 'pending'::text,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."friendships" OWNER TO postgres;

ALTER TABLE "public"."friendships" ENABLE ROW LEVEL SECURITY;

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

ALTER TABLE "public"."notifications" OWNER TO postgres;

ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."notifications" REPLICA IDENTITY FULL;

CREATE TABLE "public"."ocr_usage" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "public"."ocr_usage" OWNER TO postgres;

ALTER TABLE "public"."ocr_usage" ENABLE ROW LEVEL SECURITY;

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

ALTER TABLE "public"."profiles" OWNER TO postgres;

ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."support_messages" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid,
  "user_email" text,
  "user_name" text,
  "type" text DEFAULT 'support'::text,
  "message" text NOT NULL,
  "rating" integer,
  "status" text DEFAULT 'pending'::text,
  "admin_reply" text,
  "replied_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE "public"."support_messages" OWNER TO postgres;

ALTER TABLE "public"."support_messages" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."app_admins" ADD CONSTRAINT "app_admins_pkey" PRIMARY KEY (user_id);

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_bill_id_receiver_id_key" UNIQUE (bill_id, receiver_id);

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_no_self_share" CHECK ((sender_id <> receiver_id));

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."bills" ADD CONSTRAINT "bills_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_pkey" PRIMARY KEY (bill_id, transfer_key);

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_token_hash_key" UNIQUE (token_hash);

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text])));

ALTER TABLE "public"."notifications" ADD CONSTRAINT "notifications_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."profiles" ADD CONSTRAINT "profiles_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."profiles" ADD CONSTRAINT "profiles_username_format" CHECK (((username IS NULL) OR (username ~ '^[a-z][a-z0-9_]{2,23}$'::text)));

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_pkey" PRIMARY KEY (id);

ALTER TABLE "public"."app_admins" ADD CONSTRAINT "app_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES public.bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_receiver_id_fkey" FOREIGN KEY (receiver_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bill_shares" ADD CONSTRAINT "bill_shares_sender_id_profiles_fkey" FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE "public"."bills" ADD CONSTRAINT "bills_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES public.bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_payer_user_id_fkey" FOREIGN KEY (payer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_payment_reports" ADD CONSTRAINT "fairshare_payment_reports_receiver_user_id_fkey" FOREIGN KEY (receiver_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_bill_id_fkey" FOREIGN KEY (bill_id) REFERENCES public.bills(id) ON DELETE CASCADE;

ALTER TABLE "public"."fairshare_public_bill_links" ADD CONSTRAINT "fairshare_public_bill_links_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_friend_id_fkey" FOREIGN KEY (friend_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."friendships" ADD CONSTRAINT "friendships_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."ocr_usage" ADD CONSTRAINT "ocr_usage_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."profiles" ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."support_messages" ADD CONSTRAINT "support_messages_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX fairshare_public_bill_links_bill_idx ON public.fairshare_public_bill_links USING btree (bill_id);

CREATE INDEX idx_notifications_is_read ON public.notifications USING btree (is_read);

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);

CREATE INDEX idx_ocr_usage_user_created ON public.ocr_usage USING btree (user_id, created_at DESC);

CREATE UNIQUE INDEX profiles_username_lower_uq ON public.profiles USING btree (lower(username)) WHERE (username IS NOT NULL);

CREATE OR REPLACE FUNCTION fairshare_private.public_safe_items(p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', v.item->'id',
        'name', v.item->'name',
        'price', v.item->'price',
        'quantity', v.item->'quantity',
        'assignedMemberIds',
          CASE
            WHEN pg_catalog.jsonb_typeof(
              v.item->'assignedMemberIds'
            ) = 'array'
            THEN v.item->'assignedMemberIds'
            ELSE '[]'::jsonb
          END
      )
      ORDER BY v.ord
    ),
    '[]'::jsonb
  )
  FROM pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(p_items) = 'array'
      THEN p_items
      ELSE '[]'::jsonb
    END
  ) WITH ORDINALITY AS v(item, ord);
$function$;

ALTER FUNCTION "fairshare_private"."public_safe_items"(p_items jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION "fairshare_private"."public_safe_items"(p_items jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "fairshare_private"."public_safe_items"(p_items jsonb) TO "postgres";

CREATE OR REPLACE FUNCTION fairshare_private.public_safe_expenses(p_expenses jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', v.expense->'id',
        'title', v.expense->'title',
        'date', v.expense->'date',
        'payerId', v.expense->'payerId',
        'participantIds',
          CASE
            WHEN pg_catalog.jsonb_typeof(
              v.expense->'participantIds'
            ) = 'array'
            THEN v.expense->'participantIds'
            ELSE '[]'::jsonb
          END,
        'taxPercent', v.expense->'taxPercent',
        'tipPercent', v.expense->'tipPercent',
        'items',
          fairshare_private.public_safe_items(
            v.expense->'items'
          )
      )
      ORDER BY v.ord
    ),
    '[]'::jsonb
  )
  FROM pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(p_expenses) = 'array'
      THEN p_expenses
      ELSE '[]'::jsonb
    END
  ) WITH ORDINALITY AS v(expense, ord);
$function$;

ALTER FUNCTION "fairshare_private"."public_safe_expenses"(p_expenses jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION "fairshare_private"."public_safe_expenses"(p_expenses jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "fairshare_private"."public_safe_expenses"(p_expenses jsonb) TO "postgres";

CREATE OR REPLACE FUNCTION public.is_app_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN RETURN EXISTS ( SELECT 1 FROM public.app_admins WHERE user_id = auth.uid() ); END; $function$;

ALTER FUNCTION "public"."is_app_admin"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."is_app_admin"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."is_app_admin"() TO "service_role";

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

ALTER FUNCTION "public"."is_admin"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "service_role";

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

ALTER FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_project_history_data"(p_data jsonb) TO "service_role";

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

ALTER FUNCTION "fairshare_private"."payment_ledger"(p_data jsonb, p_owner uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "fairshare_private"."payment_ledger"(p_data jsonb, p_owner uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "fairshare_private"."payment_ledger"(p_data jsonb, p_owner uuid) TO "postgres";

CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;    IF target_user_id = auth.uid() THEN RAISE EXCEPTION 'Không thể tự xóa tài khoản Admin đang đăng nhập'; END IF;    DELETE FROM auth.users WHERE id = target_user_id; END; $function$;

ALTER FUNCTION "public"."admin_delete_user"(target_user_id uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_delete_user"(target_user_id uuid) TO "service_role";

CREATE OR REPLACE FUNCTION public.admin_get_stats()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ DECLARE v_users INT; v_bills INT; v_shares INT; v_pending INT; BEGIN IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;    SELECT COUNT(*) INTO v_users FROM auth.users; SELECT COUNT(*) INTO v_bills FROM public.bills; SELECT COUNT(*) INTO v_shares FROM public.bill_shares; SELECT COUNT(*) INTO v_pending FROM public.support_messages WHERE status = 'pending';    RETURN json_build_object( 'totalUsers', v_users, 'totalBills', v_bills, 'totalShares', v_shares, 'pendingMessages', v_pending ); END; $function$;

ALTER FUNCTION "public"."admin_get_stats"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."admin_get_stats"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."admin_get_stats"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_get_stats"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_get_stats"() TO "service_role";

CREATE OR REPLACE FUNCTION public.admin_get_users()
 RETURNS TABLE(id uuid, email text, display_name text, role text, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, bill_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN IF NOT public.is_app_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;    RETURN QUERY SELECT u.id, u.email::TEXT, COALESCE(p.display_name, u.raw_user_meta_data->>'display_name', split_part(u.email, '@', 1))::TEXT AS display_name, COALESCE(a.role, 'user')::TEXT AS role, u.created_at, u.last_sign_in_at, (SELECT COUNT(*) FROM public.bills b WHERE b.user_id = u.id) AS bill_count FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id LEFT JOIN public.app_admins a ON a.user_id = u.id ORDER BY u.created_at DESC; END; $function$;

ALTER FUNCTION "public"."admin_get_users"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."admin_get_users"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."admin_get_users"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_get_users"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_get_users"() TO "service_role";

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
  IF v_actor IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.bills b
       WHERE b.id = p_bill_id
         AND b.user_id = v_actor
     )
  THEN
    RAISE EXCEPTION
      'Only the bill owner can create a share link'
      USING ERRCODE = '42501';
  END IF;

  IF (
    SELECT count(*)
    FROM public.fairshare_public_bill_links
    WHERE bill_id = p_bill_id
      AND revoked_at IS NULL
      AND expires_at > now()
  ) >= 20
  THEN
    RAISE EXCEPTION 'Too many active links for this bill'
      USING ERRCODE = '22023';
  END IF;

  v_token := pg_catalog.encode(
    extensions.gen_random_bytes(32), 'hex'
  );

  v_hash := extensions.digest(
    pg_catalog.decode(v_token, 'hex'), 'sha256'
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

ALTER FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_create_public_bill_link"(p_bill_id text) TO "service_role";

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

ALTER FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_payment_ledger"(p_bill_id text) TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_get_public_bill(p_bill_id text, p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  -- Invalid tokens return no data.
  IF p_bill_id IS NULL
     OR p_token IS NULL
     OR p_token !~ '^[a-f0-9]{64}$'
  THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.fairshare_public_bill_links l
    WHERE l.bill_id = p_bill_id
      AND l.token_hash = extensions.digest(
        pg_catalog.decode(p_token, 'hex'),
        'sha256'
      )
      AND l.revoked_at IS NULL
      AND l.expires_at > now()
  )
  THEN
    RETURN NULL;
  END IF;

  -- Never return full bills.data.
  -- All member, item and expense fields are whitelisted.

  SELECT pg_catalog.jsonb_build_object(
    'id', b.id,
    'title', b.title,
    'created_at', b.created_at,

    'data', pg_catalog.jsonb_build_object(
      'id', b.data->'id',
      'title', b.data->'title',
      'date', b.data->'date',
      'currency', b.data->'currency',
      'mode', b.data->'mode',
      'splitMode', b.data->'splitMode',
      'paidByMemberId', b.data->'paidByMemberId',
      'taxPercent', b.data->'taxPercent',
      'tipPercent', b.data->'tipPercent',
      'category', b.data->'category',

      'members', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', m.value->'id',
            'name', m.value->'name',
            'avatarColor', m.value->'avatarColor'
          )
          ORDER BY m.ordinality
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(
              b.data->'members'
            ) = 'array'
            THEN b.data->'members'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS m(value, ordinality)
      ), '[]'::jsonb),

      'timelineMembers', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', m.value->'id',
            'name', m.value->'name',
            'avatarColor', m.value->'avatarColor'
          )
          ORDER BY m.ordinality
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(
              b.data->'timelineMembers'
            ) = 'array'
            THEN b.data->'timelineMembers'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS m(value, ordinality)
      ), '[]'::jsonb),

      'items',
        fairshare_private.public_safe_items(
          b.data->'items'
        ),

      'expenses',
        fairshare_private.public_safe_expenses(
          b.data->'expenses'
        )
    )
  )
  INTO v_result
  FROM public.bills b
  WHERE b.id = p_bill_id;

  RETURN v_result;
END;
$function$;

ALTER FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "anon";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_get_public_bill"(p_bill_id text, p_token text) TO "service_role";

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

ALTER FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."fairshare_is_bill_owner"(p_bill_id text) TO "authenticated";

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
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '28000';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'user_id', b.user_id,
    'title', b.title,
    'data', public.fairshare_project_history_data(b.data),
    'summary', b.summary,
    'created_at', b.created_at,
    'transfer_confirmations', b.transfer_confirmations,
    'settled_transfers', b.settled_transfers
  ) ORDER BY b.created_at DESC), '[]'::jsonb)
  INTO v_owned
  FROM public.bills b
  WHERE b.user_id = v_user_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', bs.id,
    'bill', jsonb_build_object(
      'id', b.id,
      'user_id', b.user_id,
      'title', b.title,
      'data', public.fairshare_project_history_data(b.data),
      'summary', b.summary,
      'created_at', b.created_at,
      'transfer_confirmations', b.transfer_confirmations,
      'settled_transfers', b.settled_transfers
    ),
    'sender', jsonb_build_object('display_name', p.display_name)
  ) ORDER BY bs.created_at DESC), '[]'::jsonb)
  INTO v_received
  FROM public.bill_shares bs
  JOIN public.bills b ON b.id = bs.bill_id
  LEFT JOIN public.profiles p ON p.id = bs.sender_id
  WHERE bs.receiver_id = v_user_id;

  RETURN jsonb_build_object(
    'owned', v_owned,
    'received', v_received
  );
END;
$function$;

ALTER FUNCTION "public"."fairshare_list_history_light"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_list_history_light"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_history_light"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_history_light"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_list_history_light"() TO "service_role";

CREATE OR REPLACE FUNCTION public.fairshare_revoke_public_bill_links(p_bill_id text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.bills b
       WHERE b.id = p_bill_id
         AND b.user_id = auth.uid()
     )
  THEN
    RAISE EXCEPTION 'Only the bill owner can revoke links'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.fairshare_public_bill_links
  SET revoked_at = now()
  WHERE bill_id = p_bill_id
    AND revoked_at IS NULL;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN v_count;
END;
$function$;

ALTER FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_revoke_public_bill_links"(p_bill_id text) TO "service_role";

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

ALTER FUNCTION "public"."fairshare_save_bill"(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_save_bill"(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_save_bill"(p_bill_id text, p_title text, p_data jsonb, p_summary jsonb) TO "postgres";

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

ALTER FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_search_accounts"(p_query text, p_limit integer) TO "service_role";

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

ALTER FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_payment_status"(p_bill_id text, p_transfer_key text, p_action text) TO "service_role";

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

ALTER FUNCTION "public"."fairshare_set_username"(p_username text) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."fairshare_set_username"(p_username text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_username"(p_username text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_username"(p_username text) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."fairshare_set_username"(p_username text) TO "service_role";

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

ALTER FUNCTION "public"."get_admin_overview_stats"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."get_admin_overview_stats"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."get_admin_overview_stats"() TO "postgres";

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

ALTER FUNCTION "public"."get_admin_users_list"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."get_admin_users_list"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."get_admin_users_list"() TO "service_role";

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

ALTER FUNCTION "public"."handle_updated_at"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."handle_updated_at"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."handle_updated_at"() TO "service_role";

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

ALTER FUNCTION "public"."update_updated_at_column"() OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."update_updated_at_column"() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "anon";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "service_role";

CREATE TRIGGER update_bills_updated_at BEFORE UPDATE ON public.bills FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER on_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE POLICY "Users can read own admin membership" ON "public"."app_admins" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Senders can create bill shares" ON "public"."bill_shares" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((sender_id = ( SELECT auth.uid() AS uid)) AND (sender_id <> receiver_id) AND fairshare_is_bill_owner(bill_id)));

CREATE POLICY "Users can delete their bill shares" ON "public"."bill_shares" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((sender_id = ( SELECT auth.uid() AS uid)) OR (receiver_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "Users can view their bill shares" ON "public"."bill_shares" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((sender_id = ( SELECT auth.uid() AS uid)) OR (receiver_id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "Người dùng chỉ có thể quản lý hóa đơn của chí" ON "public"."bills" AS PERMISSIVE FOR ALL TO PUBLIC USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can delete own bills" ON "public"."bills" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert bills" ON "public"."bills" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can manage own bills" ON "public"."bills" AS PERMISSIVE FOR ALL TO "authenticated" USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can read shared bills" ON "public"."bills" AS PERMISSIVE FOR SELECT TO PUBLIC USING (((auth.uid() = user_id) OR (EXISTS ( SELECT 1
   FROM bill_shares
  WHERE ((bill_shares.bill_id = bills.id) AND (bill_shares.receiver_id = auth.uid()))))));

CREATE POLICY "Users can delete their friendships" ON "public"."friendships" AS PERMISSIVE FOR DELETE TO PUBLIC USING (((auth.uid() = user_id) OR (lower(friend_email) = lower((auth.jwt() ->> 'email'::text))) OR (auth.uid() = friend_id)));

CREATE POLICY "Users can insert friendships" ON "public"."friendships" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update received friendships" ON "public"."friendships" AS PERMISSIVE FOR UPDATE TO PUBLIC USING (((lower(friend_email) = lower((auth.jwt() ->> 'email'::text))) OR (auth.uid() = friend_id)));

CREATE POLICY "Users can view their friendships" ON "public"."friendships" AS PERMISSIVE FOR SELECT TO PUBLIC USING (((auth.uid() = user_id) OR (lower(friend_email) = lower((auth.jwt() ->> 'email'::text))) OR (auth.uid() = friend_id)));

CREATE POLICY "Authenticated users can insert notifications" ON "public"."notifications" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK ((auth.role() = 'authenticated'::text));

CREATE POLICY "Users can read their own notifications" ON "public"."notifications" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((auth.uid() = user_id));

CREATE POLICY "Users can update their own notifications" ON "public"."notifications" AS PERMISSIVE FOR UPDATE TO PUBLIC USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own ocr usage" ON "public"."ocr_usage" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can read own ocr usage" ON "public"."ocr_usage" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));

CREATE POLICY "Profiles access policy" ON "public"."profiles" AS PERMISSIVE FOR ALL TO "authenticated" USING ((auth.uid() = id)) WITH CHECK ((auth.uid() = id));

CREATE POLICY "Profiles are viewable by authenticated users" ON "public"."profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Users can insert their own profile" ON "public"."profiles" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK ((auth.uid() = id));

CREATE POLICY "Users can update their own profile" ON "public"."profiles" AS PERMISSIVE FOR UPDATE TO PUBLIC USING ((auth.uid() = id));

CREATE POLICY "Users can upsert own profile" ON "public"."profiles" AS PERMISSIVE FOR ALL TO PUBLIC USING ((auth.uid() = id)) WITH CHECK ((auth.uid() = id));

CREATE POLICY "Users can view their own profile" ON "public"."profiles" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((auth.uid() = id));

CREATE POLICY "Admin full access" ON "public"."support_messages" AS PERMISSIVE FOR ALL TO PUBLIC USING (is_app_admin());

CREATE POLICY "Users can insert support messages" ON "public"."support_messages" AS PERMISSIVE FOR INSERT TO PUBLIC WITH CHECK (true);

CREATE POLICY "Users can view own support messages" ON "public"."support_messages" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((auth.uid() = user_id));

REVOKE ALL ON TABLE "public"."app_admins" FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE "public"."app_admins" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_admins" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."app_admins" TO "service_role";

REVOKE ALL ON TABLE "public"."bill_shares" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, SELECT ON TABLE "public"."bill_shares" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bill_shares" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bill_shares" TO "service_role";

REVOKE ALL ON TABLE "public"."bills" FROM PUBLIC, anon, authenticated, service_role;

GRANT MAINTAIN ON TABLE "public"."bills" TO "anon";

GRANT DELETE, MAINTAIN, SELECT ON TABLE "public"."bills" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bills" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bills" TO "service_role";

REVOKE ALL ON TABLE "public"."fairshare_payment_reports" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."fairshare_payment_reports" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."fairshare_payment_reports" TO "service_role";

REVOKE ALL ON TABLE "public"."fairshare_public_bill_links" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."fairshare_public_bill_links" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."fairshare_public_bill_links" TO "service_role";

REVOKE ALL ON TABLE "public"."friendships" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."friendships" TO "anon";

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."friendships" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."friendships" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."friendships" TO "service_role";

REVOKE ALL ON TABLE "public"."notifications" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."notifications" TO "anon";

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."notifications" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "service_role";

REVOKE ALL ON TABLE "public"."ocr_usage" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."ocr_usage" TO "anon";

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."ocr_usage" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."ocr_usage" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."ocr_usage" TO "service_role";

REVOKE ALL ON TABLE "public"."profiles" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."profiles" TO "anon";

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."profiles" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";

REVOKE ALL ON TABLE "public"."support_messages" FROM PUBLIC, anon, authenticated, service_role;

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."support_messages" TO "anon";

GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE "public"."support_messages" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."support_messages" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."support_messages" TO "service_role";

COMMIT;
