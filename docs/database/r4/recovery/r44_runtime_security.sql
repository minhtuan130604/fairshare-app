-- R4.4 sequential local runtime harness. Run through r44_runtime_security.cmd.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'fairshare_r42_replay' THEN RAISE EXCEPTION 'Unexpected R4.4 runtime database'; END IF;
  IF current_user <> 'supabase_admin' THEN RAISE EXCEPTION 'Expected supabase_admin session'; END IF;
  IF to_regprocedure('public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)') IS NULL THEN RAISE EXCEPTION 'CAS RPC missing'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000001','a4400000-0000-0000-0000-000000000002')) OR EXISTS (SELECT 1 FROM public.profiles WHERE id IN ('a4400000-0000-0000-0000-000000000001','a4400000-0000-0000-0000-000000000002')) THEN RAISE EXCEPTION 'Synthetic user or profile collision'; END IF;
  IF EXISTS (SELECT 1 FROM public.bills WHERE id IN ('r44-runtime-bill','r44-other-owner-bill','r44-rollback-bill')) THEN RAISE EXCEPTION 'Synthetic bill collision'; END IF;
  IF EXISTS (SELECT 1 FROM public.bill_shares WHERE id='00000000-0000-0000-0000-000000000044') THEN RAISE EXCEPTION 'Synthetic share collision'; END IF;
  IF EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE request_id::text LIKE 'a4400000-0000-0000-0000-0000000001%') THEN RAISE EXCEPTION 'Synthetic request collision'; END IF;
END $$;
INSERT INTO auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
VALUES ('a4400000-0000-0000-0000-000000000001','authenticated','authenticated','r44-owner@example.invalid','',now(),'{}','{}',now(),now()),
       ('a4400000-0000-0000-0000-000000000002','authenticated','authenticated','r44-other@example.invalid','',now(),'{}','{}',now(),now());
INSERT INTO public.profiles (id,display_name)
VALUES ('a4400000-0000-0000-0000-000000000001','R44 owner'),
       ('a4400000-0000-0000-0000-000000000002','R44 other');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000001',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',NULL,'a4400000-0000-0000-0000-000000000101','Runtime bill',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid(),'items',jsonb_build_array()),'{}') AS create_ack \gset
DO $$ BEGIN IF (SELECT count(*) FROM public.bills WHERE id='r44-runtime-bill') <> 1 THEN RAISE EXCEPTION 'owner authenticated read denied'; END IF; END $$;
RESET ROLE;
SELECT set_config('r44.create_ack', :'create_ack', true);
DO $$ BEGIN IF current_setting('r44.create_ack')::jsonb->>'status' <> 'saved' OR current_setting('r44.create_ack')::jsonb->>'billId' <> 'r44-runtime-bill' THEN RAISE EXCEPTION 'create response mismatch'; END IF; END $$;
INSERT INTO public.bill_shares (id,bill_id,sender_id,receiver_id)
VALUES ('00000000-0000-0000-0000-000000000044','r44-runtime-bill','a4400000-0000-0000-0000-000000000001','a4400000-0000-0000-0000-000000000002');
DO $$ BEGIN
  IF (SELECT count(*) FROM public.bills WHERE id='r44-runtime-bill' AND user_id='a4400000-0000-0000-0000-000000000001') <> 1 THEN RAISE EXCEPTION 'create state missing'; END IF;
  IF (SELECT count(*) FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000101') <> 1 THEN RAISE EXCEPTION 'create receipt missing'; END IF;
  IF (SELECT count(*) FROM fairshare_private.bill_financial_revisions WHERE bill_id='r44-runtime-bill') <> 1 THEN RAISE EXCEPTION 'financial revision missing'; END IF;
END $$;
SELECT legacy_save_revision_token AS owner_revision FROM public.bills WHERE id='r44-runtime-bill' \gset
SELECT :'owner_revision' AS initial_revision \gset

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000001',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',:'owner_revision','a4400000-0000-0000-0000-000000000102','Runtime bill updated',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid(),'items',jsonb_build_array(jsonb_build_object('name','updated'))),'{}') AS update_ack \gset
RESET ROLE;
SELECT set_config('r44.update_ack', :'update_ack', true);
SELECT set_config('r44.initial_revision', :'initial_revision', true);
DO $$ BEGIN
  IF current_setting('r44.update_ack')::jsonb->>'status' <> 'saved' THEN RAISE EXCEPTION 'update response mismatch'; END IF;
  IF (SELECT title FROM public.bills WHERE id='r44-runtime-bill') <> 'Runtime bill updated' THEN RAISE EXCEPTION 'update state missing'; END IF;
  IF (SELECT legacy_save_revision_token FROM public.bills WHERE id='r44-runtime-bill') = current_setting('r44.initial_revision')::uuid THEN RAISE EXCEPTION 'revision did not advance'; END IF;
END $$;
SELECT legacy_save_revision_token AS owner_revision FROM public.bills WHERE id='r44-runtime-bill' \gset

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000001',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',NULL,'a4400000-0000-0000-0000-000000000101','Runtime bill',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid(),'items',jsonb_build_array()),'{}') AS retry_ack \gset
RESET ROLE;
SELECT set_config('r44.retry_ack', :'retry_ack', true);
DO $$ BEGIN IF current_setting('r44.retry_ack')::jsonb IS DISTINCT FROM current_setting('r44.create_ack')::jsonb THEN RAISE EXCEPTION 'retry acknowledgement mismatch'; END IF; END $$;
DO $$ BEGIN
  IF (SELECT count(*) FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000101') <> 1 THEN RAISE EXCEPTION 'retry created duplicate receipt'; END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000002',false);
SELECT public.fairshare_mutate_legacy_bill_r22('save','r44-other-owner-bill',NULL,'a4400000-0000-0000-0000-000000000101','Other owner bill',jsonb_build_object('id','r44-other-owner-bill','user_id',auth.uid()),'{}') AS isolated_ack \gset
RESET ROLE;
SELECT set_config('r44.isolated_ack', :'isolated_ack', true);
DO $$ BEGIN
  IF current_setting('r44.isolated_ack')::jsonb->>'status' <> 'saved' OR current_setting('r44.isolated_ack')::jsonb->>'ownerId' <> 'a4400000-0000-0000-0000-000000000002' THEN RAISE EXCEPTION 'owner receipt isolation response mismatch'; END IF;
  IF (SELECT count(*) FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000101') <> 2 THEN RAISE EXCEPTION 'receipt was not isolated by owner'; END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000001',false);
SELECT set_config('r44.expected_revision', :'initial_revision', true);
DO $$ BEGIN
  BEGIN
    PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',NULL,'a4400000-0000-0000-0000-000000000101','Changed',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid()),'{}');
    RAISE EXCEPTION 'changed request payload accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  BEGIN
    PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',current_setting('r44.expected_revision')::uuid,'a4400000-0000-0000-0000-000000000103','Stale',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid()),'{}');
    RAISE EXCEPTION 'stale revision accepted';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT title FROM public.bills WHERE id='r44-runtime-bill') <> 'Runtime bill updated' THEN RAISE EXCEPTION 'stale mutation changed latest state'; END IF;
  IF EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000103') THEN RAISE EXCEPTION 'stale mutation wrote receipt'; END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000002',false);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.bills WHERE id='r44-runtime-bill') THEN RAISE EXCEPTION 'non-owner can read bill'; END IF;
  BEGIN PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',NULL,'a4400000-0000-0000-0000-000000000104','Receiver edit',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid()),'{}'); RAISE EXCEPTION 'shared receiver mutated original bill'; EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub',NULL,false);
DO $$ BEGIN BEGIN PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-anon-bill',NULL,'a4400000-0000-0000-0000-000000000105','Anon','{}','{}'); RAISE EXCEPTION 'anon RPC accepted'; EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END; END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$ BEGIN BEGIN EXECUTE 'SELECT 1 FROM fairshare_private.r22_legacy_receipts'; RAISE EXCEPTION 'authenticated private table read accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN BEGIN EXECUTE 'SELECT 1 FROM fairshare_private.r22_legacy_tombstones'; RAISE EXCEPTION 'service_role private table read accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
DO $$ BEGIN
  IF has_function_privilege('service_role','public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'service_role CAS EXECUTE is granted'; END IF;
  IF has_function_privilege('anon','public.fairshare_mutate_legacy_bill_r22(text,text,uuid,uuid,text,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'anon CAS EXECUTE is granted'; END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000001',false);
SELECT public.fairshare_mutate_legacy_bill_r22('delete','r44-runtime-bill',:'owner_revision','a4400000-0000-0000-0000-000000000106',NULL,NULL,NULL) AS delete_ack \gset
SELECT public.fairshare_mutate_legacy_bill_r22('delete','r44-runtime-bill',:'owner_revision','a4400000-0000-0000-0000-000000000106',NULL,NULL,NULL) AS delete_retry_ack \gset
RESET ROLE;
SELECT set_config('r44.delete_ack', :'delete_ack', true);
SELECT set_config('r44.delete_retry_ack', :'delete_retry_ack', true);
DO $$ BEGIN
  IF current_setting('r44.delete_ack')::jsonb->>'status' <> 'deleted' OR current_setting('r44.delete_ack')::jsonb->>'billId' <> 'r44-runtime-bill' THEN RAISE EXCEPTION 'delete response mismatch'; END IF;
  IF current_setting('r44.delete_retry_ack')::jsonb IS DISTINCT FROM current_setting('r44.delete_ack')::jsonb THEN RAISE EXCEPTION 'delete retry response mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM public.bills WHERE id='r44-runtime-bill') THEN RAISE EXCEPTION 'delete state remains'; END IF;
  IF (SELECT count(*) FROM fairshare_private.r22_legacy_tombstones WHERE bill_id='r44-runtime-bill') <> 1 THEN RAISE EXCEPTION 'delete tombstone missing'; END IF;
  IF (SELECT count(*) FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000106') <> 1 THEN RAISE EXCEPTION 'delete retry receipt mismatch'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000001',false);
DO $$ BEGIN BEGIN PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-runtime-bill',NULL,'a4400000-0000-0000-0000-000000000107','Recreate',jsonb_build_object('id','r44-runtime-bill','user_id',auth.uid()),'{}'); RAISE EXCEPTION 'tombstoned recreation accepted'; EXCEPTION WHEN SQLSTATE '40001' THEN NULL; END; END $$;
DO $$ BEGIN BEGIN PERFORM public.fairshare_mutate_legacy_bill_r22('save','r44-rollback-bill',NULL,'a4400000-0000-0000-0000-000000000108','Rollback',jsonb_build_object('id','wrong-id','user_id',auth.uid()),'{}'); RAISE EXCEPTION 'invalid payload accepted'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END; END $$;
RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.bills WHERE id='r44-rollback-bill') OR EXISTS (SELECT 1 FROM fairshare_private.r22_legacy_receipts WHERE request_id='a4400000-0000-0000-0000-000000000108') THEN RAISE EXCEPTION 'failed mutation left partial state'; END IF;
END $$;

ROLLBACK;
SELECT 'r44_runtime_sequential_pass' AS result;
