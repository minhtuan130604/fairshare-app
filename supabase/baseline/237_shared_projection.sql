-- SQL237: local replay only; version-preserving shared projection.
BEGIN;
SET LOCAL search_path = pg_catalog, public, extensions;
DO $guard$
BEGIN
 IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres'
 OR EXISTS (SELECT 1 FROM public.bills) OR EXISTS (SELECT 1 FROM auth.users) THEN
   RAISE EXCEPTION 'Clean local replay required';
 END IF;
END;
$guard$;
CREATE FUNCTION fairshare_private.project_shared_v2_items(p_items jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
 SELECT COALESCE(jsonb_agg(
   fairshare_private.safe_bill_scalars(i.value, ARRAY['id','name','price','quantity'], ARRAY[]::text[])
   || jsonb_build_object('assignedMemberIds',i.value->'assignedMemberIds')
   ORDER BY i.pos), '[]'::jsonb)
 FROM jsonb_array_elements(p_items) WITH ORDINALITY AS i(value,pos);
$fn$;
REVOKE ALL ON FUNCTION fairshare_private.project_shared_v2_items(jsonb) FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION fairshare_private.project_shared_bill(p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $fn$
DECLARE
 v_result jsonb;
 v_input jsonb;
 v_marker jsonb;
BEGIN
 IF NOT (p_data ? 'calculationVersion') THEN
   RETURN (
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

        )
   );
 END IF;
 -- Unsupported or malformed data must never be treated as legacy.
 v_marker := jsonb_build_object('calculationVersion',
   CASE WHEN jsonb_typeof(p_data->'calculationVersion')='string'
     THEN p_data->'calculationVersion' ELSE 'null'::jsonb END,
   'members','[]'::jsonb,'items','[]'::jsonb,'expenses','[]'::jsonb);
 IF p_data->'calculationVersion' IS DISTINCT FROM '"fairshare-financial-v2.0.0"'::jsonb THEN
   RETURN v_marker;
 END IF;
 PERFORM fairshare_private.fin_v2_calculate_strict(p_data);
 v_input := fairshare_private.fin_v2_project_bill(p_data);
 v_result := fairshare_private.safe_bill_scalars(p_data,
   ARRAY['id','title','date','currency','mode','splitMode','category','taxBase','calculationVersion'],
   ARRAY[]::text[])
   || jsonb_build_object(
   'members',fairshare_private.safe_shared_members(p_data->'members'),
   'timelineMembers',fairshare_private.safe_shared_members(p_data->'timelineMembers'),
   'items','[]'::jsonb,'expenses','[]'::jsonb);
 IF p_data->>'mode' = 'SINGLE' THEN
   v_result := v_result || jsonb_build_object('paidByMemberId',p_data->'paidByMemberId',
     'tipPercent',p_data->'tipPercent','taxPercent',p_data->'taxPercent',
     'items',fairshare_private.project_shared_v2_items(p_data->'items'));
 ELSE
   v_result := v_result || jsonb_build_object('expenses',(
     SELECT COALESCE(jsonb_agg(
       fairshare_private.safe_bill_scalars(e.value,
         ARRAY['id','title','date','time','payerId','category','taxBase','tipPercent','taxPercent'],ARRAY[]::text[])
       || jsonb_build_object('participantIds',e.value->'participantIds',
          'items',fairshare_private.project_shared_v2_items(e.value->'items'))
       ORDER BY e.pos),'[]'::jsonb)
     FROM jsonb_array_elements(p_data->'expenses') WITH ORDINALITY AS e(value,pos)));
 END IF;
 IF fairshare_private.fin_v2_project_bill(v_result) IS DISTINCT FROM v_input THEN
   RAISE EXCEPTION 'Shared projection mismatch' USING ERRCODE='22023';
 END IF;
 RETURN v_result;
EXCEPTION WHEN invalid_parameter_value THEN
 RETURN v_marker;
END;
$fn$;
-- Existing ACL is preserved by CREATE OR REPLACE.
DO $test$
DECLARE
 a uuid := '10000000-0000-4000-8000-000000000001';
 b uuid := '10000000-0000-4000-8000-000000000002';
 c uuid := '10000000-0000-4000-8000-000000000003';
 d jsonb; t jsonb; p jsonb; r jsonb; token text; n integer:=0;
BEGIN
 BEGIN
 INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES
 (a,'authenticated','authenticated','p65a@example.invalid',now(),now()),
 (b,'authenticated','authenticated','p65b@example.invalid',now(),now()),
 (c,'authenticated','authenticated','p65c@example.invalid',now(),now());
 INSERT INTO public.profiles(id,display_name) VALUES (a,'Owner'),(b,'Receiver'),(c,'Outsider') ON CONFLICT(id) DO NOTHING;
 d := jsonb_build_object('id','p65-v2','title','Test','mode','SINGLE','currency','RUB','splitMode','ITEMIZED',
 'calculationVersion','fairshare-financial-v2.0.0','taxBase','SUBTOTAL_PLUS_SERVICE',
 'paidByMemberId','a','tipPercent','10','taxPercent','20',
 'members',jsonb_build_array(jsonb_build_object('id','a','name','Owner','userId',a,'account_number','SECRET'),jsonb_build_object('id','b','name','Receiver','userId',b,'phone_number','SECRET')),
 'items',jsonb_build_array(jsonb_build_object('id','i','name','Item','price','1.25','quantity','1','assignedMemberIds',jsonb_build_array('b'),'secret','SECRET')),
 'secret','SECRET');
 p:=fairshare_private.project_shared_bill(d);
 IF fairshare_private.fin_v2_project_bill(p) IS DISTINCT FROM fairshare_private.fin_v2_project_bill(d) THEN RAISE EXCEPTION 'SINGLE parity'; END IF; n:=n+1;
 IF p::text LIKE '%SECRET%' THEN RAISE EXCEPTION 'Private data leak'; END IF; n:=n+1;
 IF fairshare_private.fin_v2_calculate_strict(p) IS DISTINCT FROM fairshare_private.fin_v2_calculate_strict(d) THEN RAISE EXCEPTION 'Exact calculation mismatch'; END IF; n:=n+1;
 t:=d || jsonb_build_object('mode','TIMELINE','expenses',jsonb_build_array(jsonb_build_object('id','e','payerId','a','participantIds',jsonb_build_array('a','b'),'taxBase','SUBTOTAL','tipPercent','0','taxPercent','5','items',d->'items')));
 p:=fairshare_private.project_shared_bill(t);
 IF fairshare_private.fin_v2_project_bill(p) IS DISTINCT FROM fairshare_private.fin_v2_project_bill(t) OR p::text LIKE '%SECRET%' THEN RAISE EXCEPTION 'TIMELINE parity/privacy'; END IF; n:=n+1;
 p:=fairshare_private.project_shared_bill(d || '{"calculationVersion":"future"}'::jsonb);
 IF p->>'calculationVersion' IS DISTINCT FROM 'future' OR p->'items' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unsupported version fallback'; END IF; n:=n+1;
 p:=fairshare_private.project_shared_bill(d || '{"taxPercent":12}'::jsonb);
 IF NOT (p ? 'calculationVersion') OR p ? 'taxBase' THEN RAISE EXCEPTION 'Malformed version fallback'; END IF; n:=n+1;
 INSERT INTO public.bills(id,user_id,title,data) VALUES ('p65-v2',a,'Test',d);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF public.fairshare_share_bill('p65-v2',ARRAY[b]) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Share failed'; END IF; n:=n+1;
 BEGIN PERFORM public.fairshare_create_public_bill_link('p65-v2'); RAISE EXCEPTION 'Public V2 mint allowed'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 -- Seed a capability directly to test read guard independently of mint guard.
 token:=repeat('a',64);
 INSERT INTO public.fairshare_public_bill_links(bill_id,created_by,token_hash) VALUES ('p65-v2',a,extensions.digest(decode(token,'hex'),'sha256'));
 IF public.fairshare_get_public_bill('p65-v2',token) IS NOT NULL THEN RAISE EXCEPTION 'Public V2 read allowed'; END IF; n:=n+1;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 r:=public.fairshare_get_shared_bill('p65-v2');
 IF r IS NULL OR r->'bill'->'data'->>'calculationVersion' IS DISTINCT FROM 'fairshare-financial-v2.0.0' OR r::text LIKE '%SECRET%' THEN RAISE EXCEPTION 'Shared read mismatch'; END IF; n:=n+1;
 r:=public.fairshare_list_history_light();
 IF r->'received'->0->'bill'->'data'->>'calculationVersion' IS DISTINCT FROM 'fairshare-financial-v2.0.0' THEN RAISE EXCEPTION 'History version missing'; END IF; n:=n+1;
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 IF public.fairshare_get_shared_bill('p65-v2') IS NOT NULL THEN RAISE EXCEPTION 'Outsider read'; END IF; n:=n+1;
 RAISE EXCEPTION USING ERRCODE='P7001',MESSAGE='fixture rollback';
 EXCEPTION WHEN SQLSTATE 'P7001' THEN NULL;
 END;
 IF n<>12 THEN RAISE EXCEPTION 'Unexpected assertion count %',n; END IF;
 RAISE NOTICE 'SQL237 PASS: %/12 assertions; fixtures rolled back',n;
END;
$test$;
COMMIT;
