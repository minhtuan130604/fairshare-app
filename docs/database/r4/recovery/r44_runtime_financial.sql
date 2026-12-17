-- R4.4 financial trigger and snapshot runtime phase.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'fairshare_r42_replay' OR current_user <> 'supabase_admin' THEN RAISE EXCEPTION 'Wrong financial test target'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000011','a4400000-0000-0000-0000-000000000012'))
     OR EXISTS (SELECT 1 FROM public.profiles WHERE id IN ('a4400000-0000-0000-0000-000000000011','a4400000-0000-0000-0000-000000000012'))
     OR EXISTS (SELECT 1 FROM public.bills WHERE id='r44-financial-bill')
     OR EXISTS (SELECT 1 FROM public.bill_shares WHERE id='00000000-0000-0000-0000-000000000011')
     OR EXISTS (SELECT 1 FROM fairshare_private.bill_financial_revisions WHERE bill_id='r44-financial-bill')
     OR EXISTS (SELECT 1 FROM fairshare_private.bill_member_verifications WHERE bill_id='r44-financial-bill')
     OR EXISTS (SELECT 1 FROM fairshare_private.payment_permissions_v2 WHERE bill_id='r44-financial-bill') THEN RAISE EXCEPTION 'Financial fixture collision'; END IF;
END $$;
INSERT INTO auth.users (id,aud,role,email,created_at,updated_at) VALUES ('a4400000-0000-0000-0000-000000000011','authenticated','authenticated','r44-finance@example.invalid',now(),now());
INSERT INTO auth.users (id,aud,role,email,created_at,updated_at) VALUES ('a4400000-0000-0000-0000-000000000012','authenticated','authenticated','r44-payer@example.invalid',now(),now());
INSERT INTO public.profiles (id,display_name) VALUES ('a4400000-0000-0000-0000-000000000011','R44 finance');
INSERT INTO public.profiles (id,display_name) VALUES ('a4400000-0000-0000-0000-000000000012','R44 payer');
INSERT INTO public.bills (id,user_id,title,data,summary)
VALUES ('r44-financial-bill','a4400000-0000-0000-0000-000000000011','Financial fixture',jsonb_build_object('id','r44-financial-bill','members',jsonb_build_array(jsonb_build_object('id','m1','userId','a4400000-0000-0000-0000-000000000012'),jsonb_build_object('id','m2','userId','a4400000-0000-0000-0000-000000000011')),'items',jsonb_build_array()),'{}');
INSERT INTO public.bill_shares (id,bill_id,sender_id,receiver_id) VALUES ('00000000-0000-0000-0000-000000000011','r44-financial-bill','a4400000-0000-0000-0000-000000000011','a4400000-0000-0000-0000-000000000012');
DO $$
DECLARE n bigint;
BEGIN
  SELECT revision_number INTO n FROM fairshare_private.bill_financial_revisions WHERE bill_id='r44-financial-bill';
  IF n <> 1 THEN RAISE EXCEPTION 'financial revision trigger did not create revision'; END IF;
  IF NOT fairshare_private.valid_member_account_claim((SELECT data FROM public.bills WHERE id='r44-financial-bill'),'m1','a4400000-0000-0000-0000-000000000012') THEN RAISE EXCEPTION 'fixture member claim was not preserved after snapshot guard'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a4400000-0000-0000-0000-000000000012',false);
SELECT public.fairshare_verify_bill_member('r44-financial-bill','m1') AS verification_ack;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM fairshare_private.bill_member_verifications WHERE bill_id='r44-financial-bill') <> 1 THEN RAISE EXCEPTION 'member verification was not persisted'; END IF;
END $$;
SELECT 'r44 financial probe before presentation update' AS probe,
       r.fingerprint, r.revision_number, r.revision_token,
       fairshare_private.valid_member_account_claim(b.data,'m1','a4400000-0000-0000-0000-000000000012') AS claim_valid,
       (SELECT count(*) FROM fairshare_private.bill_member_verifications v WHERE v.bill_id=b.id) AS verification_count,
       (SELECT count(*) FROM fairshare_private.payment_permissions_v2 p WHERE p.bill_id=b.id) AS grant_count
FROM public.bills b JOIN fairshare_private.bill_financial_revisions r ON r.bill_id=b.id
WHERE b.id='r44-financial-bill';
UPDATE public.bills SET data=jsonb_set(data,'{members,0,name}','"Updated payer display name"'::jsonb,true) WHERE id='r44-financial-bill';
DO $$ BEGIN
  IF (SELECT revision_number FROM fairshare_private.bill_financial_revisions WHERE bill_id='r44-financial-bill') <> 1 THEN RAISE EXCEPTION 'presentation-only edit changed financial revision'; END IF;
  IF NOT fairshare_private.valid_member_account_claim((SELECT data FROM public.bills WHERE id='r44-financial-bill'),'m1','a4400000-0000-0000-0000-000000000012') THEN RAISE EXCEPTION 'presentation-only edit changed member claim'; END IF;
  IF (SELECT count(*) FROM fairshare_private.bill_member_verifications WHERE bill_id='r44-financial-bill') <> 1 THEN RAISE EXCEPTION 'presentation-only edit invalidated member verification'; END IF;
END $$;
INSERT INTO fairshare_private.payment_permissions_v2 (bill_id,revision_token,recipient_user_id,payer_user_id,from_member_id,to_member_id)
SELECT 'r44-financial-bill',revision_token,'a4400000-0000-0000-0000-000000000011','a4400000-0000-0000-0000-000000000012','m1','m2'
FROM fairshare_private.bill_financial_revisions WHERE bill_id='r44-financial-bill';
DO $$ BEGIN
  IF NOT fairshare_private.payment_claim_valid('r44-financial-bill','m1','a4400000-0000-0000-0000-000000000012') THEN RAISE EXCEPTION 'payer claim fixture is invalid'; END IF;
  IF (SELECT count(*) FROM fairshare_private.payment_permissions_v2 WHERE bill_id='r44-financial-bill') <> 1 THEN RAISE EXCEPTION 'payment grant fixture did not persist'; END IF;
END $$;
SELECT 'r44 financial probe after presentation update and grant setup' AS probe,
       r.fingerprint, r.revision_number, r.revision_token,
       fairshare_private.valid_member_account_claim(b.data,'m1','a4400000-0000-0000-0000-000000000012') AS claim_valid,
       (SELECT count(*) FROM fairshare_private.bill_member_verifications v WHERE v.bill_id=b.id) AS verification_count,
       (SELECT count(*) FROM fairshare_private.payment_permissions_v2 p WHERE p.bill_id=b.id) AS grant_count
FROM public.bills b JOIN fairshare_private.bill_financial_revisions r ON r.bill_id=b.id
WHERE b.id='r44-financial-bill';
UPDATE public.bills SET data=jsonb_build_object('id','r44-financial-bill','members',jsonb_build_array(jsonb_build_object('id','m2','userId','a4400000-0000-0000-0000-000000000011')),'items',jsonb_build_array()) WHERE id='r44-financial-bill';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM fairshare_private.bill_member_verifications WHERE bill_id='r44-financial-bill') THEN RAISE EXCEPTION 'member verification invalidation did not run'; END IF;
  IF EXISTS (SELECT 1 FROM fairshare_private.payment_permissions_v2 WHERE bill_id='r44-financial-bill') THEN RAISE EXCEPTION 'payment grant invalidation did not run'; END IF;
  IF (SELECT revision_number FROM fairshare_private.bill_financial_revisions WHERE bill_id='r44-financial-bill') <> 2 THEN RAISE EXCEPTION 'financial revision did not advance after financial edit'; END IF;
END $$;
SELECT 'r44 financial probe after identity-changing update' AS probe,
       r.fingerprint, r.revision_number, r.revision_token,
       fairshare_private.valid_member_account_claim(b.data,'m1','a4400000-0000-0000-0000-000000000012') AS claim_valid,
       (SELECT count(*) FROM fairshare_private.bill_member_verifications v WHERE v.bill_id=b.id) AS verification_count,
       (SELECT count(*) FROM fairshare_private.payment_permissions_v2 p WHERE p.bill_id=b.id) AS grant_count
FROM public.bills b JOIN fairshare_private.bill_financial_revisions r ON r.bill_id=b.id
WHERE b.id='r44-financial-bill';
ROLLBACK;
SELECT 'r44_runtime_financial_pass' AS result;
