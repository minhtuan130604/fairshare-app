-- P6.4F.1A / SQL233. Local replay only. Never apply to production.
-- Install and self-test atomically; test rows are rolled back before COMMIT.
BEGIN;
SET LOCAL search_path = pg_catalog, public, extensions;
SET LOCAL lock_timeout = '10s';
DO $guard$
BEGIN
  IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'LOCAL REPLAY DATABASE AND POSTGRES ROLE REQUIRED';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bills) OR EXISTS (SELECT 1 FROM auth.users) THEN
    RAISE EXCEPTION 'CLEAN LOCAL REPLAY REQUIRED';
  END IF;
END;
$guard$;

ALTER TABLE public.bills ADD COLUMN save_revision_token uuid;

CREATE FUNCTION fairshare_private.track_bill_save_revision()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $fn$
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
$fn$;
REVOKE ALL ON FUNCTION fairshare_private.track_bill_save_revision() FROM PUBLIC, anon, authenticated, service_role;
-- Alphabetical order: after the existing BEFORE data sanitizer.
CREATE TRIGGER zz_fairshare_track_save_revision BEFORE INSERT OR UPDATE ON public.bills
FOR EACH ROW EXECUTE FUNCTION fairshare_private.track_bill_save_revision();

CREATE FUNCTION public.fairshare_save_financial_bill_v2(
  p_bill_id text, p_title text, p_data jsonb, p_expected_save_revision uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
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
$fn$;
REVOKE ALL ON FUNCTION public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Integration assertions run under postgres with synthetic JWT; no RPC grant.
DO $test$
DECLARE
  a uuid := '10000000-0000-4000-8000-000000000001';
  b uuid := '10000000-0000-4000-8000-000000000002';
  bill text := 'f1-cas-test';
  d jsonb;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb;
  t1 uuid; t2 uuid;
  n integer := 0;
BEGIN
  BEGIN
    INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES
      (a,'authenticated','authenticated','f1-owner@example.invalid',now(),now()),
      (b,'authenticated','authenticated','f1-other@example.invalid',now(),now());
    INSERT INTO public.profiles(id,display_name) VALUES (a,'Test owner'),(b,'Test other') ON CONFLICT(id) DO NOTHING;
    d := jsonb_build_object('id',bill,'calculationVersion','fairshare-financial-v2.0.0',
      'mode','SINGLE','currency','RUB','splitMode','ITEMIZED','taxBase','SUBTOTAL',
      'paidByMemberId','a','tipPercent','0','taxPercent','0',
      'members',jsonb_build_array(jsonb_build_object('id','a','name','Owner','userId',a),jsonb_build_object('id','b','name','Guest')),
      'items',jsonb_build_array(jsonb_build_object('id','item-1','name','Item','price','1.25','quantity','1','assignedMemberIds',jsonb_build_array('b'))));
    PERFORM set_config('request.jwt.claim.sub',a::text,true);
    r1 := public.fairshare_save_financial_bill_v2(bill,'First',d,NULL);
    t1 := (r1->>'saveRevisionToken')::uuid;
    IF t1 IS NULL OR r1->>'ownerId' IS DISTINCT FROM a::text OR (r1->'summary'->>'total')::numeric IS DISTINCT FROM 1.25 THEN RAISE EXCEPTION 'FAIL create %',r1; END IF; n:=n+1;
    r2 := public.fairshare_save_financial_bill_v2(bill,'First',d,t1);
    IF r2 IS DISTINCT FROM r1 THEN RAISE EXCEPTION 'FAIL no-op'; END IF; n:=n+1;
    r3 := public.fairshare_save_financial_bill_v2(bill,'Renamed',d,t1);
    t2 := (r3->>'saveRevisionToken')::uuid;
    IF t2 IS NULL OR t2=t1 OR r3->>'revisionToken' IS DISTINCT FROM r1->>'revisionToken' THEN RAISE EXCEPTION 'FAIL metadata CAS'; END IF; n:=n+1;
    BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Stale',d,t1); RAISE EXCEPTION 'FAIL stale accepted'; EXCEPTION WHEN serialization_failure THEN n:=n+1; END;
    BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Duplicate',d,NULL); RAISE EXCEPTION 'FAIL duplicate create'; EXCEPTION WHEN serialization_failure THEN n:=n+1; END;
    PERFORM set_config('request.jwt.claim.sub',b::text,true);
    BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Other',d,t2); RAISE EXCEPTION 'FAIL other owner'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
    PERFORM set_config('request.jwt.claim.sub',a::text,true);
    BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Numeric',jsonb_set(d,'{items,0,price}','1.35'::jsonb),t2); RAISE EXCEPTION 'FAIL raw numeric'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
    r4 := public.fairshare_save_financial_bill_v2(bill,'Renamed',jsonb_set(d,'{items,0,price}','"1.35"'::jsonb),t2);
    IF r4->>'saveRevisionToken' IS NOT DISTINCT FROM t2::text OR r4->>'revisionToken' IS NOT DISTINCT FROM r3->>'revisionToken' OR (r4->'summary'->>'total')::numeric IS DISTINCT FROM 1.35 THEN RAISE EXCEPTION 'FAIL financial CAS'; END IF; n:=n+1;
    IF (SELECT count(*) FROM public.bills WHERE id=bill) <> 1 THEN RAISE EXCEPTION 'FAIL row count'; END IF; n:=n+1;
    IF has_function_privilege('authenticated','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)','EXECUTE') OR has_function_privilege('anon','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)','EXECUTE') OR has_function_privilege('service_role','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid)','EXECUTE') THEN RAISE EXCEPTION 'FAIL RPC ACL'; END IF; n:=n+1;
    RAISE EXCEPTION 'Rollback fixture' USING ERRCODE='P7001';
  EXCEPTION WHEN SQLSTATE 'P7001' THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.bills) THEN RAISE EXCEPTION 'FAIL fixture cleanup'; END IF; n:=n+1;
  IF n<>11 THEN RAISE EXCEPTION 'FAIL assertion count %',n; END IF;
  RAISE NOTICE 'SQL233 PASS: %/11 assertions; local CAS installed; fixtures rolled back',n;
END;
$test$;
COMMIT;
