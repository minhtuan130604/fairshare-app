\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='10s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN RAISE EXCEPTION 'LOCAL REPLAY ONLY'; END IF;
 IF EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests) THEN RAISE EXCEPTION 'CLEAN REPLAY REQUIRED'; END IF;
 IF has_function_privilege('authenticated','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected existing RPC grant'; END IF;
END $guard$;
INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES
 ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','sql238-owner@example.invalid',now(),now()),
 ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','sql238-other@example.invalid',now(),now());
INSERT INTO public.profiles(id,display_name) VALUES ('10000000-0000-4000-8000-000000000001','Test owner'),('10000000-0000-4000-8000-000000000002','Test other') ON CONFLICT(id) DO NOTHING;
GRANT EXECUTE ON FUNCTION public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid) TO authenticated;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
 a uuid:='10000000-0000-4000-8000-000000000001';
 b uuid:='10000000-0000-4000-8000-000000000002';
 bill text; mode_name text; d jsonb; edited jsonb; r1 jsonb; r2 jsonb; t1 uuid; t2 uuid;
 q1 uuid; q2 uuid; n int:=0;
BEGIN
 IF current_user <> 'authenticated' THEN RAISE EXCEPTION 'Wrong role'; END IF;
 FOREACH mode_name IN ARRAY ARRAY['SINGLE','TIMELINE'] LOOP
  bill:='sql238-'||lower(mode_name); q1:=gen_random_uuid(); q2:=gen_random_uuid();
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  d:=jsonb_build_object('id',bill,'calculationVersion','fairshare-financial-v2.0.0','mode',mode_name,'currency','RUB','splitMode','ITEMIZED','taxBase','SUBTOTAL','paidByMemberId','a','tipPercent','0','taxPercent','0','members',jsonb_build_array(jsonb_build_object('id','a','name','Owner','userId',a),jsonb_build_object('id','b','name','Guest')),'items',jsonb_build_array(jsonb_build_object('id','item-1','name','Item','price','1.25','quantity','1','assignedMemberIds',jsonb_build_array('b'))));
  IF mode_name='TIMELINE' THEN
   d:=d||jsonb_build_object('expenses',jsonb_build_array(jsonb_build_object('id','e','payerId','a','participantIds',jsonb_build_array('a','b'),'taxBase','SUBTOTAL','tipPercent','0','taxPercent','0','items',d->'items')));
  END IF;
  r1:=public.fairshare_save_financial_bill_v2(bill,'First',d,NULL,q1); t1:=(r1->>'saveRevisionToken')::uuid;
  IF t1 IS NULL OR r1->>'requestId' IS DISTINCT FROM q1::text OR r1->>'ownerId' IS DISTINCT FROM a::text OR (r1->'summary'->>'total')::numeric IS DISTINCT FROM 1.25 THEN RAISE EXCEPTION 'FAIL % create',mode_name; END IF; n:=n+1;
  IF NOT EXISTS(SELECT 1 FROM public.bills WHERE id=bill AND user_id=a AND save_revision_token=t1 AND data=r1->'data') THEN RAISE EXCEPTION 'FAIL owner read'; END IF; n:=n+1;
  IF public.fairshare_save_financial_bill_v2(bill,'First',d,NULL,q1) IS DISTINCT FROM r1 THEN RAISE EXCEPTION 'FAIL replay'; END IF; n:=n+1;
  edited:=jsonb_set(d,CASE WHEN mode_name='SINGLE' THEN ARRAY['items','0','price'] ELSE ARRAY['expenses','0','items','0','price'] END,to_jsonb('2.35'::text));
  r2:=public.fairshare_save_financial_bill_v2(bill,'Edited',edited,t1,q2); t2:=(r2->>'saveRevisionToken')::uuid;
  IF t2 IS NULL OR t2=t1 OR r2->>'revisionToken' IS NOT DISTINCT FROM r1->>'revisionToken' OR (r2->'summary'->>'total')::numeric IS DISTINCT FROM 2.35 THEN RAISE EXCEPTION 'FAIL % edit',mode_name; END IF; n:=n+1;
  IF public.fairshare_save_financial_bill_v2(bill,'Edited',edited,t1,q2) IS DISTINCT FROM r2 THEN RAISE EXCEPTION 'FAIL edit replay'; END IF; n:=n+1;
  BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Stale',d,t1,gen_random_uuid()); RAISE EXCEPTION 'FAIL stale accepted'; EXCEPTION WHEN serialization_failure THEN n:=n+1; END;
  BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Mismatch',edited,t1,q2); RAISE EXCEPTION 'FAIL mismatch accepted'; EXCEPTION WHEN invalid_parameter_value THEN n:=n+1; END;
  IF public.fairshare_save_financial_bill_v2(bill,'First',d,NULL,q1) IS DISTINCT FROM r1 OR NOT EXISTS(SELECT 1 FROM public.bills WHERE id=bill AND save_revision_token=t2 AND data=r2->'data') THEN RAISE EXCEPTION 'FAIL stale acknowledgement changed row'; END IF; n:=n+1;
  BEGIN UPDATE public.bills SET title='Bypass' WHERE id=bill; RAISE EXCEPTION 'FAIL direct update accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  IF EXISTS(SELECT 1 FROM public.bills WHERE id=bill) THEN RAISE EXCEPTION 'FAIL outsider read'; END IF; n:=n+1;
  BEGIN PERFORM public.fairshare_save_financial_bill_v2(bill,'Edited',edited,t2,gen_random_uuid()); RAISE EXCEPTION 'FAIL outsider save'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
  RAISE NOTICE 'SQL238 % PASS: 11 assertions',mode_name;
 END LOOP;
 IF n<>22 THEN RAISE EXCEPTION 'FAIL assertion count %',n; END IF;
END $test$;
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT count(*) FROM public.bills)<>2 OR (SELECT count(*) FROM fairshare_private.bill_save_requests)<>4 THEN RAISE EXCEPTION 'FAIL committed row/request count'; END IF;
 RAISE NOTICE 'SQL238 PASS: 23 assertions, rolling back all fixtures and temporary grant';
END $verify$;
ROLLBACK;
DO $cleanup$
BEGIN
 IF EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests) OR has_function_privilege('authenticated','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'FAIL cleanup'; END IF;
 RAISE NOTICE 'SQL238 FINAL PASS: 24/24 assertions, clean replay and RPC grant revoked';
END $cleanup$;
