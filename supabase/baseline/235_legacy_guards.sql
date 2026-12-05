-- SQL235 local only: legacy RPC boundaries. No new grants.
BEGIN;
SET LOCAL lock_timeout='10s';
DO $guard$ BEGIN
 IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN RAISE EXCEPTION 'LOCAL REPLAY ONLY'; END IF;
 IF EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'CLEAN REPLAY REQUIRED'; END IF;
END $guard$;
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
DO $test$
DECLARE
 a uuid:='10000000-0000-4000-8000-000000000001';
 b uuid:='10000000-0000-4000-8000-000000000002';
 bill text:='f1-legacy-guard'; d jsonb; legacy jsonb; ack jsonb; before_row jsonb; n int:=0;
BEGIN
 BEGIN
 INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES(a,'authenticated','authenticated','f1-owner@example.invalid',now(),now()),(b,'authenticated','authenticated','f1-other@example.invalid',now(),now());
 INSERT INTO public.profiles(id,display_name) VALUES(a,'Test owner'),(b,'Test other') ON CONFLICT(id) DO NOTHING;
 d:=jsonb_build_object('id',bill,'calculationVersion','fairshare-financial-v2.0.0','mode','SINGLE','currency','RUB','splitMode','ITEMIZED','taxBase','SUBTOTAL','paidByMemberId','a','tipPercent','0','taxPercent','0','members',jsonb_build_array(jsonb_build_object('id','a','name','Owner','userId',a),jsonb_build_object('id','b','name','Guest')),'items',jsonb_build_array(jsonb_build_object('id','item-1','name','Item','price','1.25','quantity','1','assignedMemberIds',jsonb_build_array('b'))));
 PERFORM set_config('request.jwt.claim.sub',a::text,true);

 legacy:= (d-'calculationVersion') || jsonb_build_object('id','f1-legacy-control');
 IF public.fairshare_save_bill('f1-legacy-control','Legacy',legacy,'{}'::jsonb) IS DISTINCT FROM 'f1-legacy-control' THEN RAISE EXCEPTION 'FAIL legacy create'; END IF; n:=n+1;
 IF public.fairshare_save_bill('f1-legacy-control','Legacy edit',legacy,'{}'::jsonb) IS DISTINCT FROM 'f1-legacy-control' THEN RAISE EXCEPTION 'FAIL legacy update'; END IF; n:=n+1;
 BEGIN PERFORM public.fairshare_save_bill(bill,'Bad V2',d,'{}'::jsonb); RAISE EXCEPTION 'FAIL legacy V2 create'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 IF EXISTS(SELECT 1 FROM public.bills WHERE id=bill) THEN RAISE EXCEPTION 'FAIL unexpected row'; END IF; n:=n+1;
 ack:=public.fairshare_save_financial_bill_v2(bill,'Exact',d,NULL,gen_random_uuid());
 SELECT to_jsonb(x) INTO before_row FROM public.bills x WHERE id=bill;
 BEGIN PERFORM public.fairshare_save_bill(bill,'Downgrade',d-'calculationVersion','{}'::jsonb); RAISE EXCEPTION 'FAIL downgrade'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_save_bill(bill,'Bypass',d,'{}'::jsonb); RAISE EXCEPTION 'FAIL bypass'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 IF (SELECT to_jsonb(x) FROM public.bills x WHERE id=bill) IS DISTINCT FROM before_row THEN RAISE EXCEPTION 'FAIL row changed'; END IF; n:=n+1;
 BEGIN PERFORM * FROM fairshare_private.payment_ledger(d,a); RAISE EXCEPTION 'FAIL legacy ledger V2'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 BEGIN PERFORM * FROM fairshare_private.payment_ledger(jsonb_set(d,'{calculationVersion}','null'::jsonb),a); RAISE EXCEPTION 'FAIL null version'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 IF (SELECT count(*) FROM fairshare_private.payment_ledger(legacy,a))<>1 THEN RAISE EXCEPTION 'FAIL legacy ledger'; END IF; n:=n+1;
 IF (SELECT jsonb_array_length(public.fairshare_get_financial_payment_ledger_v2(bill)->'transfers')) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'FAIL exact ledger'; END IF; n:=n+1;
 IF has_table_privilege('authenticated','public.bills','INSERT') OR has_table_privilege('authenticated','public.bills','UPDATE') OR NOT has_function_privilege('authenticated','public.fairshare_save_bill(text,text,jsonb,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'FAIL ACL'; END IF; n:=n+1;
 RAISE EXCEPTION 'rollback fixtures' USING ERRCODE='P7001';
 EXCEPTION WHEN SQLSTATE 'P7001' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF; n:=n+1;
 IF n<>13 THEN RAISE EXCEPTION 'FAIL count %',n; END IF;
 RAISE NOTICE 'SQL235 PASS: %/13 assertions; fixtures rolled back',n;
END $test$;
COMMIT;
