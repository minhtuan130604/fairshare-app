-- SQL234: local only. Atomic idempotency wrapper, no grants to clients.
BEGIN;
SET LOCAL lock_timeout = '10s';
DO $guard$ BEGIN
 IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN RAISE EXCEPTION 'LOCAL REPLAY ONLY'; END IF;
 IF EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'CLEAN REPLAY REQUIRED'; END IF;
END $guard$;
CREATE TABLE fairshare_private.bill_save_requests (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 bill_id text NOT NULL,
 request_payload jsonb NOT NULL,
 acknowledgement jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,request_id)
);
ALTER TABLE fairshare_private.bill_save_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fairshare_private.bill_save_requests FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.fairshare_save_financial_bill_v2(p_bill_id text,p_title text,p_data jsonb,p_expected_save_revision uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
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
END $fn$;
REVOKE ALL ON FUNCTION public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $test$
DECLARE
 a uuid:='10000000-0000-4000-8000-000000000001';
 b uuid:='10000000-0000-4000-8000-000000000002';
 q1 uuid:=gen_random_uuid(); q2 uuid:=gen_random_uuid(); q3 uuid:=gen_random_uuid(); q4 uuid:=gen_random_uuid();
 bill text:='f1-idempotency-test'; d jsonb; r1 jsonb; r2 jsonb; t1 uuid; t2 uuid; n int:=0;
BEGIN
 BEGIN
 INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES(a,'authenticated','authenticated','f1-owner@example.invalid',now(),now()),(b,'authenticated','authenticated','f1-other@example.invalid',now(),now());
 INSERT INTO public.profiles(id,display_name) VALUES(a,'Test owner'),(b,'Test other') ON CONFLICT(id) DO NOTHING;
 d:=jsonb_build_object('id',bill,'calculationVersion','fairshare-financial-v2.0.0','mode','SINGLE','currency','RUB','splitMode','ITEMIZED','taxBase','SUBTOTAL','paidByMemberId','a','tipPercent','0','taxPercent','0','members',jsonb_build_array(jsonb_build_object('id','a','name','Owner','userId',a),jsonb_build_object('id','b','name','Guest')),'items',jsonb_build_array(jsonb_build_object('id','item-1','name','Item','price','1.25','quantity','1','assignedMemberIds',jsonb_build_array('b'))));
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 r1:=public.fairshare_save_financial_bill_v2(bill,'First',d,NULL,q1); t1:=(r1->>'saveRevisionToken')::uuid;
 IF t1 IS NULL OR r1->>'requestId' IS DISTINCT FROM q1::text THEN RAISE EXCEPTION 'FAIL create ack'; END IF; n:=n+1;
 IF public.fairshare_save_financial_bill_v2(bill,'First',d,NULL,q1) IS DISTINCT FROM r1 THEN RAISE EXCEPTION 'FAIL create replay'; END IF; n:=n+1;
 r2:=public.fairshare_save_financial_bill_v2(bill,'Second',d,t1,q2); t2:=(r2->>'saveRevisionToken')::uuid;
 IF t2 IS NULL OR t2=t1 THEN RAISE EXCEPTION 'FAIL update'; END IF; n:=n+1;
 IF public.fairshare_save_financial_bill_v2(bill,'Second',d,t1,q2) IS DISTINCT FROM r2 THEN RAISE EXCEPTION 'FAIL update replay'; END IF; n:=n+1;
 IF public.fairshare_save_financial_bill_v2(bill,'First',d,NULL,q1) IS DISTINCT FROM r1 OR (SELECT save_revision_token FROM public.bills WHERE id=bill) IS DISTINCT FROM t2 THEN RAISE EXCEPTION 'FAIL old ack replay'; END IF; n:=n+1;
 BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Mismatch',d,NULL,q1); RAISE EXCEPTION 'FAIL mismatch accepted'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Second',d,t1,q3); RAISE EXCEPTION 'FAIL stale accepted'; EXCEPTION WHEN serialization_failure THEN n:=n+1; END;
 IF EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests WHERE owner_id=a AND request_id=q3) THEN RAISE EXCEPTION 'FAIL failed request persisted'; END IF; n:=n+1;
 BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Numeric',jsonb_set(d,'{items,0,price}','1.35'::jsonb),t2,q4); RAISE EXCEPTION 'FAIL numeric accepted'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
 IF EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests WHERE owner_id=a AND request_id=q4) THEN RAISE EXCEPTION 'FAIL rejected payload persisted'; END IF; n:=n+1;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Second',d,t1,q2); RAISE EXCEPTION 'FAIL other account replay'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 IF (SELECT count(*) FROM fairshare_private.bill_save_requests)<>2 THEN RAISE EXCEPTION 'FAIL request count'; END IF; n:=n+1;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) x(role_name) WHERE has_function_privilege(role_name,'public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE') OR has_table_privilege(role_name,'fairshare_private.bill_save_requests','SELECT') OR has_table_privilege(role_name,'fairshare_private.bill_save_requests','INSERT')) THEN RAISE EXCEPTION 'FAIL ACL'; END IF; n:=n+1;
 RAISE EXCEPTION 'Rollback fixture' USING ERRCODE='P7001';
 EXCEPTION WHEN SQLSTATE 'P7001' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests) THEN RAISE EXCEPTION 'FAIL cleanup'; END IF; n:=n+1;
 IF n<>14 THEN RAISE EXCEPTION 'FAIL count %',n; END IF;
 RAISE NOTICE 'SQL234 PASS: %/14 assertions; fixtures rolled back',n;
END $test$;
COMMIT;
