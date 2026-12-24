-- FairShare closed Financial V2 delta, source checkpoint 0e8a33b.
-- Production installation candidate: project rywxyndbvsruvmzyvqsj only.
-- Operator must confirm the project in Supabase before execution.
-- Prerequisite: save the pre-release function definitions and a database recovery point.
-- No RPC enabling, no R22 installation, no legacy bill conversion, no fixture writes.
-- Based on the local rehearsal and DELETE runtime acceptance which rolled back successfully.
-- This version COMMITS after the existing preflight and postflight assertions pass.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '90s';

DO $scope$
BEGIN
    IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Expected postgres owner'; END IF;
    IF current_database() <> 'postgres' THEN RAISE EXCEPTION 'Expected production database name postgres'; END IF;
    IF to_regclass('fairshare_private.bill_save_requests') IS NOT NULL
       OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.bills'::regclass
                 AND attname IN ('save_revision_token','legacy_save_revision_token')
                 AND NOT attisdropped)
       OR to_regprocedure('public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)') IS NOT NULL
    THEN RAISE EXCEPTION 'Not the expected pre-release schema'; END IF;
    IF to_regprocedure('fairshare_private.track_bill_save_revision()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: fairshare_private.track_bill_save_revision()'; END IF;
    IF to_regprocedure('public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)'; END IF;
    IF to_regprocedure('public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)'; END IF;
    IF to_regprocedure('fairshare_private.project_shared_v2_items(jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: fairshare_private.project_shared_v2_items(jsonb)'; END IF;
    IF to_regprocedure('fairshare_private.project_shared_v2_bill(jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: fairshare_private.project_shared_v2_bill(jsonb)'; END IF;
    IF to_regprocedure('fairshare_private.history_financial_payment_status_v2(text)') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: fairshare_private.history_financial_payment_status_v2(text)'; END IF;
    IF EXISTS (
        SELECT 1 FROM public.bills WHERE data ? 'calculationVersion'
    ) THEN RAISE EXCEPTION 'Versioned rows already exist; stop and review'; END IF;
    IF has_table_privilege(
    'anon', 'public.bills',
    'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'
)
OR has_table_privilege(
    'authenticated', 'public.bills',
    'INSERT,UPDATE,TRUNCATE'
)
OR has_any_column_privilege(
    'anon', 'public.bills', 'SELECT,INSERT,UPDATE'
)
OR has_any_column_privilege(
    'authenticated', 'public.bills', 'INSERT,UPDATE'
)
OR NOT has_table_privilege(
    'authenticated', 'public.bills', 'DELETE'
)
OR NOT has_table_privilege(
    'authenticated', 'public.bills', 'SELECT'
)
THEN
    RAISE EXCEPTION 'Unexpected client bill privileges';
END IF;

IF NOT EXISTS (
    SELECT 1
    FROM pg_class
    WHERE oid = 'public.bills'::regclass
      AND relrowsecurity
      AND NOT relforcerowsecurity
      AND relowner = 'postgres'::regrole
)
OR EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated')
      AND (rolbypassrls OR rolsuper)
)
THEN
    RAISE EXCEPTION 'Unexpected bills RLS configuration';
END IF;

IF (
    SELECT count(*)
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'bills'
) <> 2
OR (
    SELECT count(*)
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'bills'
      AND permissive = 'PERMISSIVE'
      AND roles = ARRAY['authenticated']::name[]
      AND (
          (policyname = 'bills_delete_owner' AND cmd = 'DELETE')
          OR
          (policyname = 'bills_select_owner' AND cmd = 'SELECT')
      )
      AND qual = '(user_id = ( SELECT auth.uid() AS uid))'
      AND with_check IS NULL
) <> 2
THEN
    RAISE EXCEPTION 'Unexpected production bills policies';
END IF;
END;
$scope$;

DO $triggers$
BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.bills'::regclass AND NOT tgisinternal) <> 5
       OR EXISTS (
           SELECT 1 FROM (VALUES
        ('fairshare_guard_bill_payment_snapshots', 'CREATE TRIGGER fairshare_guard_bill_payment_snapshots BEFORE INSERT OR UPDATE OF data ON public.bills FOR EACH ROW EXECUTE FUNCTION fairshare_private.guard_bill_payment_snapshots()', 'O'),
        ('fairshare_invalidate_member_verifications', 'CREATE TRIGGER fairshare_invalidate_member_verifications AFTER UPDATE OF data, user_id ON public.bills FOR EACH ROW WHEN (((old.data IS DISTINCT FROM new.data) OR (old.user_id IS DISTINCT FROM new.user_id))) EXECUTE FUNCTION fairshare_private.invalidate_member_verifications()', 'O'),
        ('fairshare_invalidate_payment_grants_on_edit', 'CREATE TRIGGER fairshare_invalidate_payment_grants_on_edit AFTER UPDATE OF data, user_id ON public.bills FOR EACH ROW EXECUTE FUNCTION fairshare_private.invalidate_payment_grants()', 'O'),
        ('fairshare_track_financial_revision', 'CREATE TRIGGER fairshare_track_financial_revision AFTER INSERT OR UPDATE OF data, user_id ON public.bills FOR EACH ROW EXECUTE FUNCTION fairshare_private.track_financial_revision()', 'O'),
        ('update_bills_updated_at', 'CREATE TRIGGER update_bills_updated_at BEFORE UPDATE ON public.bills FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()', 'O')
           ) AS expected(name, definition, enabled)
           WHERE NOT EXISTS (
               SELECT 1 FROM pg_trigger t WHERE t.tgrelid='public.bills'::regclass
               AND NOT t.tgisinternal AND t.tgname=expected.name
               AND pg_get_triggerdef(t.oid)=expected.definition AND t.tgenabled::text=expected.enabled
           )
       )
    THEN RAISE EXCEPTION 'Unexpected bills trigger inventory'; END IF;
END;
$triggers$;

DO $preflight$
DECLARE
    r record;
    f oid;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ('fairshare_private.fin_v2_allocate(numeric, text[], numeric[])', 'e4c011557b055b6ee9c59257f781e4be', false, false, false, false),
        ('fairshare_private.fin_v2_apply_payment_action(text, text, text, uuid)', 'cc7fbcd17bc89961f04a73d09fd8f240', false, false, false, false),
        ('fairshare_private.fin_v2_authoritative_ledger(text, uuid)', '333f70163ef843b549c9cd3ea47120c9', false, false, false, false),
        ('fairshare_private.fin_v2_calculate(jsonb)', '5a04cbaf48501fd1bafe20ea93b811b2', false, false, false, false),
        ('fairshare_private.fin_v2_calculate_bill(jsonb)', '9521ad663eb4b5a083ef78750e34e03e', false, false, false, false),
        ('fairshare_private.fin_v2_calculate_strict(jsonb)', '139eeb562722ae86966bc54905e52ddf', false, false, false, false),
        ('fairshare_private.fin_v2_calculate_wire(jsonb)', '19077e0052286a8aaa037eac4674b816', false, false, false, false),
        ('fairshare_private.fin_v2_check_decimal(jsonb, text)', 'bc424a2bd591913e4a0055d5bf3c71a7', false, false, false, false),
        ('fairshare_private.fin_v2_check_ids(jsonb, text, text[])', 'ebff615630ca8cc137483dbcac2db33d', false, false, false, false),
        ('fairshare_private.fin_v2_classify_payment_state(boolean, boolean, boolean, boolean, boolean)', '01c6e8af0f0211efb547d7dfa759800c', false, false, false, false),
        ('fairshare_private.fin_v2_currency_scale(text)', '087fd944ea76024607259587774247bd', false, false, false, false),
        ('fairshare_private.fin_v2_expense_members(jsonb, text, text, text[])', '15e9f6698890cd232b6c0c1c5a73e04d', false, false, false, false),
        ('fairshare_private.fin_v2_expense_totals(jsonb, text, text)', '74af754be176c38948c3bdd5d683507a', false, false, false, false),
        ('fairshare_private.fin_v2_guard_resources(jsonb)', '70c8e2edbdd88e8f844d04c31148d9ab', false, false, false, false),
        ('fairshare_private.fin_v2_guard_total(text, numeric)', '41e9d53d16684a9f3f8e5b87289d7da3', false, false, false, false),
        ('fairshare_private.fin_v2_line_minor(jsonb, jsonb, integer)', '1ffc8bbcec8a61c7f0121683d7de2271', false, false, false, false),
        ('fairshare_private.fin_v2_member_claims(jsonb, uuid)', '4231b946f277828e905b1c2908b2084d', false, false, false, false),
        ('fairshare_private.fin_v2_member_sort_key(text)', '0f88b0c9aa140d4fede2c0f08263aad5', false, false, false, false),
        ('fairshare_private.fin_v2_minor_text(numeric)', '239b276ec509f58f0c63d4ec4fa53f11', false, false, false, false),
        ('fairshare_private.fin_v2_parse_decimal(jsonb)', '0f3a6effd30aa320b24b5ea6bcce250d', false, false, false, false),
        ('fairshare_private.fin_v2_payment_authorization(text, text, uuid)', '06073dfa3c1f6ff3bcf55add4c45a7d5', false, false, false, false),
        ('fairshare_private.fin_v2_payment_batch(text, uuid)', '756e84cb5afa0f2493bd8404056c3fd3', false, false, false, false),
        ('fairshare_private.fin_v2_payment_state(text, text, uuid)', '7b351f91725414e5385429a34aa8632e', false, false, false, false),
        ('fairshare_private.fin_v2_payment_transition(text, timestamp with time zone, timestamp with time zone, timestamp with time zone, boolean)', 'e322513d9a7cde015a4aca91d8cfebc5', false, false, false, false),
        ('fairshare_private.fin_v2_project_bill(jsonb)', 'cb6601ccd3f3059e79422dd1bde8ce08', false, false, false, false),
        ('fairshare_private.fin_v2_project_items(jsonb)', '96d45e17d3966d7186d2a7936dac1f9a', false, false, false, false),
        ('fairshare_private.fin_v2_project_members(jsonb, jsonb)', '41212301efabda0fafae9f937494d4c4', false, false, false, false),
        ('fairshare_private.fin_v2_round_half_up(numeric, numeric)', '306aba664623012e89ab415bda0c380d', false, false, false, false),
        ('fairshare_private.fin_v2_settle(jsonb)', 'a0139dc01001e1f350a8ca12c7fb179f', false, false, false, false),
        ('fairshare_private.fin_v2_settlement_wire(jsonb, uuid)', 'cec66c6c3c20122dd7f8dea4e7e02f0d', false, false, false, false),
        ('fairshare_private.fin_v2_transfer_key(text, text, text, numeric)', '1d2d26333ca9f51835330728c9aa2b2d', false, false, false, false),
        ('fairshare_private.fin_v2_validate(jsonb)', '6d12b435eac7889c3a776616ee531a9b', false, false, false, false),
        ('fairshare_private.fin_v2_verified_members(text)', '462a00cb5c1c7de773c4378f3178f59f', false, false, false, false),
        ('fairshare_private.history_secure_payment_summary(text)', '2de5c96fd8419035456f961f30d264bc', false, false, false, false),
        ('fairshare_private.payment_ledger(jsonb,uuid)', '6d6952c7a8f9f697092949b19d93555f', false, false, false, false),
        ('fairshare_private.project_shared_bill(jsonb)', 'efcd35ea3910f3c03c213813ceddacb7', false, false, false, false),
        ('fairshare_private.shared_bill_row(public.bills)', 'b26b8b0dcce9275b38b8e4ce735fdaf6', false, false, false, false),
        ('public.fairshare_create_public_bill_link(text)', 'c8a30715b192585c7954f823160a3b89', true, true, false, true),
        ('public.fairshare_get_financial_payment_ledger_v2(text)', 'ead94f0f82359640cbece2e6af4b9c3f', true, false, false, false),
        ('public.fairshare_get_public_bill(text,text)', 'ce62796e070562d391818c41752bd362', true, true, true, true),
        ('public.fairshare_get_shared_bill(text)', '9d4f33b959645b181f558f9bb883488b', true, true, false, false),
        ('public.fairshare_list_history_light()', '699715aea1fbbb50a3132d7b112a2077', true, true, false, true),
        ('public.fairshare_save_bill(text,text,jsonb,jsonb)', 'e4c8ff6311ba6525aeb3e00b01bdacef', true, true, false, true),
        ('public.fairshare_set_financial_payment_status_v2(text, text, text, uuid)', 'c76ed9bfc6e29ecbbb4c45656a52771f', true, false, false, false),
        ('public.fairshare_share_bill(text, uuid[])', '55087b24fc5faecf380d8f38155b4fcb', true, true, false, true)
    ) AS expected(signature, fingerprint, definer, auth_exec, anon_exec, service_exec)
    LOOP
        f := to_regprocedure(r.signature);
        IF f IS NULL
          OR md5(replace(pg_get_functiondef(f), chr(13), '')) IS DISTINCT FROM r.fingerprint
          OR (SELECT prosecdef FROM pg_proc WHERE oid=f) IS DISTINCT FROM r.definer
          OR has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM r.auth_exec
          OR has_function_privilege('anon', f, 'EXECUTE') IS DISTINCT FROM r.anon_exec
          OR has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM r.service_exec
        THEN RAISE EXCEPTION 'Definition or permission mismatch: %', r.signature;
        END IF;
    END LOOP;
END;
$preflight$;
LOCK TABLE public.bills IN ACCESS EXCLUSIVE MODE;

CREATE POLICY fairshare_block_versioned_direct_delete
ON public.bills
AS RESTRICTIVE
FOR DELETE
TO authenticated
USING (NOT (data ? 'calculationVersion'::text));

ALTER TABLE public.bills ADD COLUMN save_revision_token uuid;

CREATE FUNCTION fairshare_private.track_bill_save_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.data->'calculationVersion' IS DISTINCT FROM to_jsonb('fairshare-financial-v2.0.0'::text) THEN
    NEW.save_revision_token := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.save_revision_token := gen_random_uuid();
  ELSIF OLD.save_revision_token IS NULL OR
    ROW(OLD.user_id, OLD.title, OLD.data, OLD.summary)
      IS DISTINCT FROM ROW(NEW.user_id, NEW.title, NEW.data, NEW.summary) THEN
    NEW.save_revision_token := gen_random_uuid();
  ELSE
    NEW.save_revision_token := OLD.save_revision_token;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION fairshare_private.track_bill_save_revision() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER zz_fairshare_track_save_revision BEFORE INSERT OR UPDATE ON public.bills
FOR EACH ROW EXECUTE FUNCTION fairshare_private.track_bill_save_revision();

CREATE FUNCTION public.fairshare_save_financial_bill_v2(p_bill_id text, p_title text, p_data jsonb, p_expected_save_revision uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_row public.bills%ROWTYPE;
  v_data jsonb;
  v_result jsonb;
  v_summary jsonb;
  v_member_count integer;
  v_revision uuid;
  v_revision_number bigint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_bill_id IS NULL OR octet_length(p_bill_id) NOT BETWEEN 1 AND 200
     OR btrim(p_bill_id) = '' OR p_title IS NULL OR btrim(p_title) = ''
     OR length(p_title) > 500 OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
     OR p_data->'calculationVersion' IS DISTINCT FROM to_jsonb('fairshare-financial-v2.0.0'::text)
     OR p_data->'id' IS DISTINCT FROM to_jsonb(p_bill_id)
     OR coalesce(p_data->>'user_id', v_actor::text) <> v_actor::text
     OR coalesce(p_data->'isSharedBill', 'false'::jsonb) <> 'false'::jsonb
     OR coalesce(p_data->'__historyProjection', 'false'::jsonb) <> 'false'::jsonb THEN
    RAISE EXCEPTION 'Invalid V2 save payload' USING ERRCODE = '22023';
  END IF;
  PERFORM fairshare_private.fin_v2_guard_resources(p_data);

  IF p_expected_save_revision IS NOT NULL THEN
    SELECT b.* INTO v_row FROM public.bills b
    WHERE b.id = p_bill_id AND b.user_id = v_actor FOR UPDATE OF b;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Bill not available' USING ERRCODE = '42501';
    END IF;
    IF v_row.data->'calculationVersion' IS DISTINCT FROM to_jsonb('fairshare-financial-v2.0.0'::text) THEN
      RAISE EXCEPTION 'Legacy conversion not supported' USING ERRCODE = '22023';
    END IF;
    IF v_row.save_revision_token IS DISTINCT FROM p_expected_save_revision THEN
      RAISE EXCEPTION 'SAVE_REVISION_CONFLICT' USING ERRCODE = '40001';
    END IF;
  END IF;

  -- Payment state and transport-only metadata are not document write authority.
  v_data := (p_data - ARRAY['transfer_confirmations','settled_transfers','isSharedBill',
    '__historyProjection','save_revision_token','sharedBy','shareId'])
    || jsonb_build_object('id', p_bill_id, 'title', p_title, 'user_id', v_actor);
  v_result := fairshare_private.fin_v2_calculate_strict(v_data);
  IF jsonb_typeof(v_result->'totals') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Valid monetary totals required' USING ERRCODE = '22023';
  END IF;
  SELECT count(*)::integer INTO v_member_count
  FROM fairshare_private.fin_v2_member_claims(v_data, v_actor);
  v_summary := jsonb_build_object('title',p_title,'currency',v_result->>'currency',
    'total',(v_result->'totals'->>'total')::numeric / (v_result->>'minorUnitScale')::numeric,
    'memberCount',v_member_count);

  IF p_expected_save_revision IS NULL THEN
    INSERT INTO public.bills (id,user_id,title,data,summary)
    VALUES (p_bill_id,v_actor,p_title,v_data,v_summary)
    ON CONFLICT (id) DO NOTHING RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'SAVE_REVISION_CONFLICT' USING ERRCODE = '40001';
    END IF;
  ELSE
    -- Preserve old embedded payment history; never take payment values from input.
    v_data := v_data
      || CASE WHEN v_row.data ? 'transfer_confirmations' THEN jsonb_build_object('transfer_confirmations',v_row.data->'transfer_confirmations') ELSE '{}'::jsonb END
      || CASE WHEN v_row.data ? 'settled_transfers' THEN jsonb_build_object('settled_transfers',v_row.data->'settled_transfers') ELSE '{}'::jsonb END;
    IF ROW(v_row.title,v_row.data,v_row.summary) IS DISTINCT FROM ROW(p_title,v_data,v_summary) THEN
      UPDATE public.bills SET title=p_title,data=v_data,summary=v_summary
      WHERE id=p_bill_id AND user_id=v_actor RETURNING * INTO STRICT v_row;
    END IF;
  END IF;

  SELECT revision_token,revision_number INTO STRICT v_revision,v_revision_number
  FROM fairshare_private.bill_financial_revisions WHERE bill_id=p_bill_id;
  IF v_row.save_revision_token IS NULL OR v_revision IS NULL THEN
    RAISE EXCEPTION 'Missing server revision';
  END IF;
  RETURN jsonb_build_object('billId',v_row.id,'ownerId',v_actor,
    'calculationVersion','fairshare-financial-v2.0.0',
    'saveRevisionToken',v_row.save_revision_token,'revisionToken',v_revision,
    'revisionNumber',v_revision_number::text,'data',v_row.data,'summary',v_row.summary);
END;
$function$;
REVOKE ALL ON FUNCTION public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE fairshare_private.bill_save_requests (
    owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    bill_id text NOT NULL,
    request_payload jsonb NOT NULL,
    acknowledgement jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, request_id)
);
ALTER TABLE fairshare_private.bill_save_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fairshare_private.bill_save_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fairshare_save_financial_bill_v2(p_bill_id text, p_title text, p_data jsonb, p_expected_save_revision uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 a uuid := auth.uid();
 payload jsonb;
 stored fairshare_private.bill_save_requests%ROWTYPE;
 result jsonb;
 fresh boolean;
BEGIN
 IF a IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=a) THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_bill_id IS NULL OR octet_length(p_bill_id) NOT BETWEEN 1 AND 200 OR btrim(p_bill_id)='' OR p_title IS NULL OR length(p_title)>500 OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid save request' USING ERRCODE='22023'; END IF;
 PERFORM fairshare_private.fin_v2_guard_resources(p_data);
 payload := jsonb_build_object('billId',p_bill_id,'title',p_title,'data',p_data,'expectedSaveRevision',p_expected_save_revision);
 INSERT INTO fairshare_private.bill_save_requests(owner_id,request_id,bill_id,request_payload)
 VALUES(a,p_request_id,p_bill_id,payload) ON CONFLICT(owner_id,request_id) DO NOTHING;
 fresh := FOUND;
 SELECT * INTO STRICT stored FROM fairshare_private.bill_save_requests WHERE owner_id=a AND request_id=p_request_id FOR UPDATE;
 IF NOT fresh THEN
   IF stored.request_payload IS DISTINCT FROM payload THEN RAISE EXCEPTION 'SAVE_REQUEST_MISMATCH' USING ERRCODE='22023'; END IF;
   -- A replay is an acknowledgement of the original commit, not a current snapshot.
   IF NOT EXISTS(SELECT 1 FROM public.bills WHERE id=p_bill_id AND user_id=a AND data->>'calculationVersion'='fairshare-financial-v2.0.0') THEN RAISE EXCEPTION 'Bill not available' USING ERRCODE='42501'; END IF;
   IF stored.acknowledgement IS NULL THEN RAISE EXCEPTION 'Missing acknowledgement'; END IF;
   RETURN stored.acknowledgement;
 END IF;
 result := public.fairshare_save_financial_bill_v2(p_bill_id,p_title,p_data,p_expected_save_revision) || jsonb_build_object('requestId',p_request_id);
 UPDATE fairshare_private.bill_save_requests SET acknowledgement=result WHERE owner_id=a AND request_id=p_request_id;
 RETURN result;
END $function$;
REVOKE ALL ON FUNCTION public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fairshare_private.project_shared_v2_items(p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT COALESCE(
        jsonb_agg(
            fairshare_private.safe_bill_scalars(
                i.value,
                ARRAY['id', 'name', 'price', 'quantity'],
                ARRAY[]::text[]
            )
            || jsonb_build_object(
                'assignedMemberIds',
                i.value->'assignedMemberIds'
            )
            ORDER BY i.pos
        ),
        '[]'::jsonb
    )
    FROM jsonb_array_elements(p_items)
         WITH ORDINALITY AS i(value, pos);
$function$;
REVOKE ALL ON FUNCTION fairshare_private.project_shared_v2_items(jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fairshare_private.project_shared_v2_bill(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
    v_input jsonb;
    v_marker jsonb;
BEGIN
    v_marker := jsonb_build_object(
        'calculationVersion',
        CASE
            WHEN jsonb_typeof(
                p_data->'calculationVersion'
            ) = 'string'
            THEN p_data->'calculationVersion'
            ELSE 'null'::jsonb
        END,
        'members', '[]'::jsonb,
        'items', '[]'::jsonb,
        'expenses', '[]'::jsonb
    );

    IF p_data->'calculationVersion'
       IS DISTINCT FROM
       '"fairshare-financial-v2.0.0"'::jsonb
    THEN
        RETURN v_marker;
    END IF;

    PERFORM fairshare_private.fin_v2_calculate_strict(
        p_data
    );

    v_input :=
        fairshare_private.fin_v2_project_bill(p_data);

    v_result :=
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
                'taxBase',
                'calculationVersion'
            ],
            ARRAY[]::text[]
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
            'items', '[]'::jsonb,
            'expenses', '[]'::jsonb
        );

    IF p_data->>'mode' = 'SINGLE' THEN
        v_result := v_result || jsonb_build_object(
            'paidByMemberId', p_data->'paidByMemberId',
            'tipPercent', p_data->'tipPercent',
            'taxPercent', p_data->'taxPercent',
            'items',
                fairshare_private.project_shared_v2_items(
                    p_data->'items'
                )
        );
    ELSE
        v_result := v_result || jsonb_build_object(
            'expenses',
            (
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
                                'category',
                                'taxBase',
                                'tipPercent',
                                'taxPercent'
                            ],
                            ARRAY[]::text[]
                        )
                        || jsonb_build_object(
                            'participantIds',
                                e.value->'participantIds',
                            'items',
                                fairshare_private.project_shared_v2_items(
                                    e.value->'items'
                                )
                        )
                        ORDER BY e.pos
                    ),
                    '[]'::jsonb
                )
                FROM jsonb_array_elements(
                    p_data->'expenses'
                ) WITH ORDINALITY AS e(value, pos)
            )
        );
    END IF;

    IF fairshare_private.fin_v2_project_bill(v_result)
       IS DISTINCT FROM v_input
    THEN
        RAISE EXCEPTION 'Shared projection mismatch'
            USING ERRCODE = '22023';
    END IF;

    RETURN v_result;

EXCEPTION WHEN invalid_parameter_value THEN
    RETURN v_marker;
END;
$function$;
REVOKE ALL ON FUNCTION fairshare_private.project_shared_v2_bill(jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fairshare_private.history_financial_payment_status_v2(p_bill_id text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
    v_revision uuid;
    v_batch jsonb;
    v_transfers jsonb;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN 'UNKNOWN';
    END IF;
    SELECT r.revision_token INTO v_revision
    FROM public.bills AS b
    JOIN fairshare_private.bill_financial_revisions AS r
        ON r.bill_id = b.id
    WHERE b.id = p_bill_id
        AND b.user_id = auth.uid()
        AND b.data->>'calculationVersion' = 'fairshare-financial-v2.0.0';

    IF NOT FOUND OR v_revision IS NULL THEN
        RETURN 'UNKNOWN';
    END IF;
    v_batch := fairshare_private.fin_v2_payment_batch(p_bill_id, v_revision);

    IF v_batch->>'billId' IS DISTINCT FROM p_bill_id
        OR v_batch->>'revisionToken' IS DISTINCT FROM v_revision::text
        OR v_batch->'historicalReviewRequired' IS DISTINCT FROM 'false'::jsonb
    THEN
        RETURN 'UNKNOWN';
    END IF;

    v_transfers := v_batch->'transfers';
    IF jsonb_typeof(v_transfers) IS DISTINCT FROM 'array' THEN
        RETURN 'UNKNOWN';
    END IF;
    IF jsonb_array_length(v_transfers) = 0 THEN
        RETURN 'NONE';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_transfers) AS tx(value)
        WHERE COALESCE(tx.value->>'status', '')
            NOT IN ('pending', 'reported', 'confirmed')
            OR tx.value->'locked' IS DISTINCT FROM 'false'::jsonb
            OR tx.value->'historicalReviewRequired' IS DISTINCT FROM 'false'::jsonb
            OR (
                tx.value->>'status' IN ('reported', 'confirmed')
                AND (
                    tx.value->>'source' IS DISTINCT FROM 'v2'
                    OR tx.value->'authorizationReady' IS DISTINCT FROM 'true'::jsonb
                )
            )
    ) THEN
        RETURN 'UNKNOWN';
    END IF;

    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_transfers) AS tx(value)
        WHERE tx.value->>'status' <> 'confirmed'
    ) THEN
        RETURN 'PENDING';
    END IF;
    RETURN 'PAID';
EXCEPTION WHEN OTHERS THEN
    RETURN 'UNKNOWN';
END;
$function$;
REVOKE ALL ON FUNCTION fairshare_private.history_financial_payment_status_v2(text) FROM PUBLIC, anon, authenticated, service_role;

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

  IF p_data ? 'calculationVersion' THEN
    RAISE EXCEPTION 'VERSIONED_SAVE_REQUIRES_CAS' USING ERRCODE = '22023';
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
    AND NOT (b.data ? 'calculationVersion')

  RETURNING b.id INTO v_saved_id;

  IF v_saved_id IS NULL THEN
    RAISE EXCEPTION 'Bill ownership conflict'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_saved_id;
END;
$function$;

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
      AND NOT (b.data ? 'calculationVersion')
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
      AND NOT (b.data ? 'calculationVersion')
      AND l.token_hash = extensions.digest(
          pg_catalog.decode(p_token, 'hex'),
          'sha256'
      )
      AND l.revoked_at IS NULL
      AND l.expires_at > statement_timestamp();

    RETURN v_result;
END;
$function$;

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
  IF p_data ? 'calculationVersion' THEN
    RAISE EXCEPTION 'VERSIONED_PAYMENT_REQUIRES_EXACT_LEDGER' USING ERRCODE = '22023';
  END IF;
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

CREATE OR REPLACE FUNCTION fairshare_private.project_shared_bill(p_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE
        WHEN p_data ? 'calculationVersion'
        THEN fairshare_private.project_shared_v2_bill(p_data)
        ELSE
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
            )
    END;
$function$;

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

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'user_id', b.user_id,
                'title', b.title,
                'data',
                    CASE
                        WHEN b.data ? 'calculationVersion'
                        THEN
                            fairshare_private.project_shared_bill(
                                b.data
                            )
                            || jsonb_build_object(
                                '__historyProjection',
                                true
                            )
                        ELSE
                            public.fairshare_project_history_data(
                                b.data
                            )
                    END,
                'summary', b.summary,
                'created_at', b.created_at,
                'transfer_confirmations',
                    CASE
                        WHEN b.data ? 'calculationVersion'
                        THEN NULL
                        ELSE b.transfer_confirmations
                    END,
                'settled_transfers',
                    CASE
                        WHEN b.data ? 'calculationVersion'
                        THEN NULL
                        ELSE b.settled_transfers
                    END,
                'secure_confirmed_transfer_keys',
                    payment.value->'keys',
                'financial_payment_status_v2',
                    payment.value->>'v2Status',
                'secure_payment_status',
                    CASE
                        WHEN b.data ? 'calculationVersion'
                        THEN 'UNKNOWN'
                        ELSE payment.value->>'status'
                    END
            )
            ORDER BY b.created_at DESC, b.id
        ),
        '[]'::jsonb
    )
    INTO v_owned
    FROM public.bills AS b
    LEFT JOIN LATERAL (
        SELECT CASE
            WHEN b.data ? 'calculationVersion'
            THEN jsonb_build_object(
                'v2Status',
                fairshare_private.history_financial_payment_status_v2(b.id)
            )
            ELSE fairshare_private.history_secure_payment_summary(
                b.id
            )
        END AS value
        OFFSET 0
    ) AS payment ON true
    WHERE b.user_id = v_user_id;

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
            ORDER BY s.created_at DESC, s.id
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

DO $postflight$
DECLARE
    r record;
    f oid;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ('fairshare_private.fin_v2_allocate(numeric, text[], numeric[])', 'e4c011557b055b6ee9c59257f781e4be', false, false, false, false),
        ('fairshare_private.fin_v2_apply_payment_action(text, text, text, uuid)', 'cc7fbcd17bc89961f04a73d09fd8f240', false, false, false, false),
        ('fairshare_private.fin_v2_authoritative_ledger(text, uuid)', '333f70163ef843b549c9cd3ea47120c9', false, false, false, false),
        ('fairshare_private.fin_v2_calculate(jsonb)', '5a04cbaf48501fd1bafe20ea93b811b2', false, false, false, false),
        ('fairshare_private.fin_v2_calculate_bill(jsonb)', '9521ad663eb4b5a083ef78750e34e03e', false, false, false, false),
        ('fairshare_private.fin_v2_calculate_strict(jsonb)', '139eeb562722ae86966bc54905e52ddf', false, false, false, false),
        ('fairshare_private.fin_v2_calculate_wire(jsonb)', '19077e0052286a8aaa037eac4674b816', false, false, false, false),
        ('fairshare_private.fin_v2_check_decimal(jsonb, text)', 'bc424a2bd591913e4a0055d5bf3c71a7', false, false, false, false),
        ('fairshare_private.fin_v2_check_ids(jsonb, text, text[])', 'ebff615630ca8cc137483dbcac2db33d', false, false, false, false),
        ('fairshare_private.fin_v2_classify_payment_state(boolean, boolean, boolean, boolean, boolean)', '01c6e8af0f0211efb547d7dfa759800c', false, false, false, false),
        ('fairshare_private.fin_v2_currency_scale(text)', '087fd944ea76024607259587774247bd', false, false, false, false),
        ('fairshare_private.fin_v2_expense_members(jsonb, text, text, text[])', '15e9f6698890cd232b6c0c1c5a73e04d', false, false, false, false),
        ('fairshare_private.fin_v2_expense_totals(jsonb, text, text)', '74af754be176c38948c3bdd5d683507a', false, false, false, false),
        ('fairshare_private.fin_v2_guard_resources(jsonb)', '70c8e2edbdd88e8f844d04c31148d9ab', false, false, false, false),
        ('fairshare_private.fin_v2_guard_total(text, numeric)', '41e9d53d16684a9f3f8e5b87289d7da3', false, false, false, false),
        ('fairshare_private.fin_v2_line_minor(jsonb, jsonb, integer)', '1ffc8bbcec8a61c7f0121683d7de2271', false, false, false, false),
        ('fairshare_private.fin_v2_member_claims(jsonb, uuid)', '4231b946f277828e905b1c2908b2084d', false, false, false, false),
        ('fairshare_private.fin_v2_member_sort_key(text)', '0f88b0c9aa140d4fede2c0f08263aad5', false, false, false, false),
        ('fairshare_private.fin_v2_minor_text(numeric)', '239b276ec509f58f0c63d4ec4fa53f11', false, false, false, false),
        ('fairshare_private.fin_v2_parse_decimal(jsonb)', '0f3a6effd30aa320b24b5ea6bcce250d', false, false, false, false),
        ('fairshare_private.fin_v2_payment_authorization(text, text, uuid)', '06073dfa3c1f6ff3bcf55add4c45a7d5', false, false, false, false),
        ('fairshare_private.fin_v2_payment_batch(text, uuid)', '756e84cb5afa0f2493bd8404056c3fd3', false, false, false, false),
        ('fairshare_private.fin_v2_payment_state(text, text, uuid)', '7b351f91725414e5385429a34aa8632e', false, false, false, false),
        ('fairshare_private.fin_v2_payment_transition(text, timestamp with time zone, timestamp with time zone, timestamp with time zone, boolean)', 'e322513d9a7cde015a4aca91d8cfebc5', false, false, false, false),
        ('fairshare_private.fin_v2_project_bill(jsonb)', 'cb6601ccd3f3059e79422dd1bde8ce08', false, false, false, false),
        ('fairshare_private.fin_v2_project_items(jsonb)', '96d45e17d3966d7186d2a7936dac1f9a', false, false, false, false),
        ('fairshare_private.fin_v2_project_members(jsonb, jsonb)', '41212301efabda0fafae9f937494d4c4', false, false, false, false),
        ('fairshare_private.fin_v2_round_half_up(numeric, numeric)', '306aba664623012e89ab415bda0c380d', false, false, false, false),
        ('fairshare_private.fin_v2_settle(jsonb)', 'a0139dc01001e1f350a8ca12c7fb179f', false, false, false, false),
        ('fairshare_private.fin_v2_settlement_wire(jsonb, uuid)', 'cec66c6c3c20122dd7f8dea4e7e02f0d', false, false, false, false),
        ('fairshare_private.fin_v2_transfer_key(text, text, text, numeric)', '1d2d26333ca9f51835330728c9aa2b2d', false, false, false, false),
        ('fairshare_private.fin_v2_validate(jsonb)', '6d12b435eac7889c3a776616ee531a9b', false, false, false, false),
        ('fairshare_private.fin_v2_verified_members(text)', '462a00cb5c1c7de773c4378f3178f59f', false, false, false, false),
        ('fairshare_private.history_financial_payment_status_v2(text)', '3a489ff96ac096d8ee373089981cbae9', false, false, false, false),
        ('fairshare_private.history_secure_payment_summary(text)', '2de5c96fd8419035456f961f30d264bc', false, false, false, false),
        ('fairshare_private.payment_ledger(jsonb,uuid)', '4556fc212135355471b860e4a5bafcb6', false, false, false, false),
        ('fairshare_private.project_shared_bill(jsonb)', '871d3539422ee6c55742f607850b5b87', false, false, false, false),
        ('fairshare_private.project_shared_v2_bill(jsonb)', 'd2c3c530518bc5f24588f9ad322e1e4f', false, false, false, false),
        ('fairshare_private.project_shared_v2_items(jsonb)', 'e8c29f3e3bed47c3af94ed54bee066fe', false, false, false, false),
        ('fairshare_private.shared_bill_row(public.bills)', 'b26b8b0dcce9275b38b8e4ce735fdaf6', false, false, false, false),
        ('fairshare_private.track_bill_save_revision()', '3a75f7f67ca666ea07bb9ad3b34a8fed', false, false, false, false),
        ('public.fairshare_create_public_bill_link(text)', 'cd48c68ac381b71ef0b0d2bd941d0add', true, true, false, true),
        ('public.fairshare_get_financial_payment_ledger_v2(text)', 'ead94f0f82359640cbece2e6af4b9c3f', true, false, false, false),
        ('public.fairshare_get_public_bill(text,text)', 'd82b6abca5f03f485d7bf258506fbbd5', true, true, true, true),
        ('public.fairshare_get_shared_bill(text)', '9d4f33b959645b181f558f9bb883488b', true, true, false, false),
        ('public.fairshare_list_history_light()', 'd0caab2ae0ae4db9006377e3e3411e2f', true, true, false, true),
        ('public.fairshare_save_bill(text,text,jsonb,jsonb)', '2bb3e65ee8dc2e310c79d50258caee7a', true, true, false, true),
        ('public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)', 'cd78a296dace94d3908d2a58fa5379a3', true, false, false, false),
        ('public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)', '5c28dd1a47696699af6d74a5ba1f2758', true, false, false, false),
        ('public.fairshare_set_financial_payment_status_v2(text, text, text, uuid)', 'c76ed9bfc6e29ecbbb4c45656a52771f', true, false, false, false),
        ('public.fairshare_share_bill(text, uuid[])', '55087b24fc5faecf380d8f38155b4fcb', true, true, false, true)
    ) AS expected(signature, fingerprint, definer, auth_exec, anon_exec, service_exec)
    LOOP
        f := to_regprocedure(r.signature);
        IF f IS NULL
          OR md5(replace(pg_get_functiondef(f), chr(13), '')) IS DISTINCT FROM r.fingerprint
          OR (SELECT prosecdef FROM pg_proc WHERE oid=f) IS DISTINCT FROM r.definer
          OR has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM r.auth_exec
          OR has_function_privilege('anon', f, 'EXECUTE') IS DISTINCT FROM r.anon_exec
          OR has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM r.service_exec
        THEN RAISE EXCEPTION 'Definition or permission mismatch: %', r.signature;
        END IF;
    END LOOP;
END;
$postflight$;

DO $verify$
DECLARE
    role_name text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='fairshare_private.bill_save_requests'::regclass AND relrowsecurity)
       OR EXISTS (SELECT 1 FROM fairshare_private.bill_save_requests)
       OR EXISTS (SELECT 1 FROM public.bills WHERE save_revision_token IS NOT NULL OR data ? 'calculationVersion')
    THEN RAISE EXCEPTION 'Unexpected data or RLS postcondition'; END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF has_table_privilege(role_name,'fairshare_private.bill_save_requests',
            'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        THEN RAISE EXCEPTION 'Unexpected save request table ACL: %', role_name;
        END IF;
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.bills'::regclass
        AND tgname='zz_fairshare_track_save_revision' AND tgenabled='O')
    THEN RAISE EXCEPTION 'Missing save revision trigger'; END IF;
END;
$verify$;

SELECT 'CLOSED_V2_DELTA_POSTFLIGHT_PASS_BEFORE_COMMIT' AS result;
DO $delete_policy_verify$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'bills'
          AND policyname = 'fairshare_block_versioned_direct_delete'
          AND permissive = 'RESTRICTIVE'
          AND cmd = 'DELETE'
          AND roles = ARRAY['authenticated']::name[]
          AND qual = '(NOT (data ? ''calculationVersion''::text))'
    )
    OR NOT has_table_privilege(
        'authenticated', 'public.bills', 'DELETE'
    )
    OR has_table_privilege(
        'authenticated', 'public.bills', 'INSERT,UPDATE'
    )
    OR has_any_column_privilege(
        'authenticated', 'public.bills', 'INSERT,UPDATE'
    )
    THEN
        RAISE EXCEPTION 'V2 delete protection verification failed';
    END IF;
END;
$delete_policy_verify$;

SELECT 'V2_DELETE_POLICY_VERIFIED' AS result;

COMMIT;

SELECT 'V2_CLOSED_PRODUCTION_DELTA_INSTALLED' AS result;
