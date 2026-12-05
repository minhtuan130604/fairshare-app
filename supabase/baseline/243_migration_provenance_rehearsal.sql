-- SQL243: P6.7 R2, isolated replay test ONLY, not a deployable migration.
-- No customer records, no new grants, no permanent function or table, no app RPC upgrade.
-- The direct UPDATEs below deliberately rehearse triggers on FOUR SYNTHETIC rows under postgres.
-- Never reuse them as a production migration path. Transaction rollback is unconditional on success;
-- psql ON_ERROR_STOP exits on any failed assertion and connection termination rolls back on failure.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog, public, extensions;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '90s';
DO $guard$
BEGIN
 IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN
   RAISE EXCEPTION 'SQL243 LOCAL REPLAY DATABASE AND POSTGRES ONLY';
 END IF;
 IF EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users)
    OR EXISTS(SELECT 1 FROM fairshare_private.bill_financial_revisions)
    OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests) THEN
   RAISE EXCEPTION 'SQL243 CLEAN REPLAY REQUIRED';
 END IF;
 IF has_function_privilege('authenticated','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'SQL243 UNEXPECTED V2 CLIENT GRANT';
 END IF;
END $guard$;

CREATE TEMP TABLE migration_cases (
 id text PRIMARY KEY, source jsonb NOT NULL, candidate jsonb NOT NULL,
 summary jsonb NOT NULL, expected_wire jsonb NOT NULL
) ON COMMIT DROP;
-- Golden wire fixtures generated from the exact committed R1 converter at 5458d0e.
-- Same business inputs as financialMigrationProvenanceV2.test.ts, no production data.
INSERT INTO migration_cases VALUES
  ('sql243-single-vnd',
   $json${"id":"sql243-single-vnd","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"SINGLE","currency":"VND","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":5,"taxPercent":10}$json$::jsonb,
   $json${"id":"sql243-single-vnd","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"SINGLE","currency":"VND","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":"120","quantity":"1","assignedMemberIds":["a","b"]}],"tipPercent":"5","taxPercent":"10","calculationVersion":"fairshare-financial-v2.0.0","taxBase":"SUBTOTAL"}$json$::jsonb,
   $json${"title":"Migration fixture","currency":"VND","total":138,"memberCount":2}$json$::jsonb,
   $json${"calculationVersion":"fairshare-financial-v2.0.0","currency":"VND","minorUnitScale":1,"status":"complete","taxPolicy":{"defaultBase":"SUBTOTAL","expenses":[{"expenseId":"single","taxBase":"SUBTOTAL"}]},"roundingPolicy":"LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID","totals":{"subtotal":"120","service":"6","tax":"12","total":"138","itemCount":1},"memberBreakdowns":[{"memberId":"a","subtotal":"60","service":"3","tax":"6","owed":"69","paid":"138","netBalance":"69"},{"memberId":"b","subtotal":"60","service":"3","tax":"6","owed":"69","paid":"0","netBalance":"-69"}],"settlements":[{"fromMemberId":"b","toMemberId":"a","amount":"69"}],"issues":[]}$json$::jsonb),
  ('sql243-single-rub',
   $json${"id":"sql243-single-rub","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"SINGLE","currency":"RUB","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":5,"taxPercent":10}$json$::jsonb,
   $json${"id":"sql243-single-rub","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"SINGLE","currency":"RUB","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":"120","quantity":"1","assignedMemberIds":["a","b"]}],"tipPercent":"5","taxPercent":"10","calculationVersion":"fairshare-financial-v2.0.0","taxBase":"SUBTOTAL"}$json$::jsonb,
   $json${"title":"Migration fixture","currency":"RUB","total":138,"memberCount":2}$json$::jsonb,
   $json${"calculationVersion":"fairshare-financial-v2.0.0","currency":"RUB","minorUnitScale":100,"status":"complete","taxPolicy":{"defaultBase":"SUBTOTAL","expenses":[{"expenseId":"single","taxBase":"SUBTOTAL"}]},"roundingPolicy":"LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID","totals":{"subtotal":"12000","service":"600","tax":"1200","total":"13800","itemCount":1},"memberBreakdowns":[{"memberId":"a","subtotal":"6000","service":"300","tax":"600","owed":"6900","paid":"13800","netBalance":"6900"},{"memberId":"b","subtotal":"6000","service":"300","tax":"600","owed":"6900","paid":"0","netBalance":"-6900"}],"settlements":[{"fromMemberId":"b","toMemberId":"a","amount":"6900"}],"issues":[]}$json$::jsonb),
  ('sql243-timeline-vnd',
   $json${"id":"sql243-timeline-vnd","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"TIMELINE","currency":"VND","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":5,"taxPercent":10,"expenses":[{"id":"e1","title":"e1","time":"12:00","payerId":"a","participantIds":["a","b"],"items":[{"id":"item-e1","name":"item-e1","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":0,"taxPercent":0},{"id":"e2","title":"e2","time":"12:00","payerId":"b","participantIds":["a","b"],"items":[{"id":"item-e2","name":"item-e2","price":80,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":0,"taxPercent":0}]}$json$::jsonb,
   $json${"id":"sql243-timeline-vnd","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"TIMELINE","currency":"VND","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":5,"taxPercent":10,"expenses":[{"id":"e1","title":"e1","time":"12:00","payerId":"a","participantIds":["a","b"],"items":[{"id":"item-e1","name":"item-e1","price":"120","quantity":"1","assignedMemberIds":["a","b"]}],"tipPercent":"0","taxPercent":"0"},{"id":"e2","title":"e2","time":"12:00","payerId":"b","participantIds":["a","b"],"items":[{"id":"item-e2","name":"item-e2","price":"80","quantity":"1","assignedMemberIds":["a","b"]}],"tipPercent":"0","taxPercent":"0"}],"calculationVersion":"fairshare-financial-v2.0.0","taxBase":"SUBTOTAL"}$json$::jsonb,
   $json${"title":"Migration fixture","currency":"VND","total":200,"memberCount":2}$json$::jsonb,
   $json${"calculationVersion":"fairshare-financial-v2.0.0","currency":"VND","minorUnitScale":1,"status":"complete","taxPolicy":{"defaultBase":"SUBTOTAL","expenses":[{"expenseId":"e1","taxBase":"SUBTOTAL"},{"expenseId":"e2","taxBase":"SUBTOTAL"}]},"roundingPolicy":"LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID","totals":{"subtotal":"200","service":"0","tax":"0","total":"200","itemCount":2},"memberBreakdowns":[{"memberId":"a","subtotal":"100","service":"0","tax":"0","owed":"100","paid":"120","netBalance":"20"},{"memberId":"b","subtotal":"100","service":"0","tax":"0","owed":"100","paid":"80","netBalance":"-20"}],"settlements":[{"fromMemberId":"b","toMemberId":"a","amount":"20"}],"issues":[]}$json$::jsonb),
  ('sql243-timeline-rub',
   $json${"id":"sql243-timeline-rub","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"TIMELINE","currency":"RUB","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":5,"taxPercent":10,"expenses":[{"id":"e1","title":"e1","time":"12:00","payerId":"a","participantIds":["a","b"],"items":[{"id":"item-e1","name":"item-e1","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":0,"taxPercent":0},{"id":"e2","title":"e2","time":"12:00","payerId":"b","participantIds":["a","b"],"items":[{"id":"item-e2","name":"item-e2","price":80,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":0,"taxPercent":0}]}$json$::jsonb,
   $json${"id":"sql243-timeline-rub","title":"Migration fixture","date":"2026-01-01","user_id":"10000000-0000-4000-8000-000000000001","mode":"TIMELINE","currency":"RUB","splitMode":"ITEMIZED","members":[{"id":"a","name":"a","avatarColor":"","userId":"10000000-0000-4000-8000-000000000001"},{"id":"b","name":"b","avatarColor":""}],"paidByMemberId":"a","items":[{"id":"i","name":"i","price":120,"quantity":1,"assignedMemberIds":["a","b"]}],"tipPercent":5,"taxPercent":10,"expenses":[{"id":"e1","title":"e1","time":"12:00","payerId":"a","participantIds":["a","b"],"items":[{"id":"item-e1","name":"item-e1","price":"120","quantity":"1","assignedMemberIds":["a","b"]}],"tipPercent":"0","taxPercent":"0"},{"id":"e2","title":"e2","time":"12:00","payerId":"b","participantIds":["a","b"],"items":[{"id":"item-e2","name":"item-e2","price":"80","quantity":"1","assignedMemberIds":["a","b"]}],"tipPercent":"0","taxPercent":"0"}],"calculationVersion":"fairshare-financial-v2.0.0","taxBase":"SUBTOTAL"}$json$::jsonb,
   $json${"title":"Migration fixture","currency":"RUB","total":200,"memberCount":2}$json$::jsonb,
   $json${"calculationVersion":"fairshare-financial-v2.0.0","currency":"RUB","minorUnitScale":100,"status":"complete","taxPolicy":{"defaultBase":"SUBTOTAL","expenses":[{"expenseId":"e1","taxBase":"SUBTOTAL"},{"expenseId":"e2","taxBase":"SUBTOTAL"}]},"roundingPolicy":"LINE_COMPONENT_HALF_UP_LARGEST_REMAINDER_ID","totals":{"subtotal":"20000","service":"0","tax":"0","total":"20000","itemCount":2},"memberBreakdowns":[{"memberId":"a","subtotal":"10000","service":"0","tax":"0","owed":"10000","paid":"12000","netBalance":"2000"},{"memberId":"b","subtotal":"10000","service":"0","tax":"0","owed":"10000","paid":"8000","netBalance":"-2000"}],"settlements":[{"fromMemberId":"b","toMemberId":"a","amount":"2000"}],"issues":[]}$json$::jsonb);

-- Temporary reader for this rehearsal only. No SECURITY DEFINER and no exposure to clients.
-- Native jsonb equality, not the JS canonical encoding/hash, is the database comparison.
CREATE FUNCTION pg_temp.fs243_snapshot(p_bill_id text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $snapshot$
 SELECT jsonb_build_object(
   'row', to_jsonb(b),
   'financialRevision', to_jsonb(r) || jsonb_build_object('revision_number',r.revision_number::text),
   'related', jsonb_build_object(
     'billShares',(SELECT count(*) FROM public.bill_shares WHERE bill_id=b.id),
     'publicLinks',(SELECT count(*) FROM public.fairshare_public_bill_links WHERE bill_id=b.id),
     'legacyPaymentReports',(SELECT count(*) FROM public.fairshare_payment_reports WHERE bill_id=b.id),
     'legacyPaymentPermissions',(SELECT count(*) FROM public.fairshare_payment_permissions WHERE bill_id=b.id),
     'legacyReportRevisions',(SELECT count(*) FROM fairshare_private.legacy_payment_report_revisions WHERE bill_id=b.id),
     'v2PaymentReports',(SELECT count(*) FROM fairshare_private.payment_reports_v2 WHERE bill_id=b.id),
     'v2PaymentPermissions',(SELECT count(*) FROM fairshare_private.payment_permissions_v2 WHERE bill_id=b.id),
     'memberVerifications',(SELECT count(*) FROM fairshare_private.bill_member_verifications WHERE bill_id=b.id),
     'paymentConsents',(SELECT count(*) FROM fairshare_private.bill_payment_consents WHERE bill_id=b.id),
     'saveRequests',(SELECT count(*) FROM fairshare_private.bill_save_requests WHERE bill_id=b.id),
     'cleanupBackups',(SELECT count(*) FROM fairshare_private.snapshot_cleanup_backup WHERE entity_id=b.id)))
 FROM public.bills b JOIN fairshare_private.bill_financial_revisions r ON r.bill_id=b.id
 WHERE b.id=p_bill_id;
$snapshot$;
REVOKE ALL ON FUNCTION pg_temp.fs243_snapshot(text) FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO auth.users(id,aud,role,email,created_at,updated_at) VALUES
 ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','sql243-owner@example.invalid',now(),now());
INSERT INTO public.profiles(id,display_name) VALUES
 ('10000000-0000-4000-8000-000000000001','Migration fixture owner') ON CONFLICT(id) DO NOTHING;

DO $test$
DECLARE
 a constant uuid := '10000000-0000-4000-8000-000000000001';
 c record;
 before_snapshot jsonb; after_snapshot jsonb; restored jsonb; stale jsonb;
 before_revision jsonb; after_revision jsonb; restored_revision jsonb;
 wire jsonb; old_ledger jsonb; new_ledger jsonb; expected_ledger jsonb;
 zero_counts constant jsonb := '{"billShares":0,"publicLinks":0,"legacyPaymentReports":0,"legacyPaymentPermissions":0,"legacyReportRevisions":0,"v2PaymentReports":0,"v2PaymentPermissions":0,"memberVerifications":0,"paymentConsents":0,"saveRequests":0,"cleanupBackups":0}';
 n integer := 0; case_start integer;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 FOR c IN SELECT * FROM pg_temp.migration_cases ORDER BY id LOOP
  case_start:=n;
  IF c.id NOT LIKE 'sql243-%' OR c.source->>'id' IS DISTINCT FROM c.id OR c.candidate->>'id' IS DISTINCT FROM c.id THEN RAISE EXCEPTION 'FAIL fixture boundary'; END IF;
  -- 1. Existing V1 persistence produces the expected business payload and summary.
  IF public.fairshare_save_bill(c.id,c.source->>'title',c.source,c.summary) IS DISTINCT FROM c.id THEN RAISE EXCEPTION 'FAIL legacy fixture save'; END IF;
  before_snapshot:=pg_temp.fs243_snapshot(c.id);
  before_revision:=before_snapshot->'financialRevision';
  IF before_snapshot IS NULL OR before_snapshot->'row'->'data' IS DISTINCT FROM c.source
     OR before_snapshot->'row'->'summary' IS DISTINCT FROM c.summary
     OR before_snapshot->'row'->>'user_id' IS DISTINCT FROM a::text
     OR before_revision->>'fingerprint' IS DISTINCT FROM fairshare_private.financial_fingerprint(c.source,a) THEN RAISE EXCEPTION 'FAIL source snapshot %',c.id; END IF; n:=n+1;
  -- 2. All relation counts, column payment history and legacy save token are clean.
  IF before_snapshot->'related' IS DISTINCT FROM zero_counts
     OR before_snapshot->'row'->'transfer_confirmations' IS DISTINCT FROM '{}'::jsonb
     OR before_snapshot->'row'->'settled_transfers' IS DISTINCT FROM '[]'::jsonb
     OR before_snapshot->'row'->'save_revision_token' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'FAIL legacy history %',c.id; END IF; n:=n+1;
  -- 3. Independent PostgreSQL V2 wire matches the complete TS result.
  wire:=fairshare_private.fin_v2_calculate_wire(c.candidate);
  IF wire IS DISTINCT FROM c.expected_wire THEN RAISE EXCEPTION 'FAIL TS/SQL V2 wire %',c.id; END IF; n:=n+1;
  -- 4. Stored total and member count match server computation exactly, not a rounded display.
  IF (c.summary->>'total')::numeric IS DISTINCT FROM (wire->'totals'->>'total')::numeric/(wire->>'minorUnitScale')::numeric
     OR c.summary->>'currency' IS DISTINCT FROM wire->>'currency'
     OR (c.summary->>'memberCount')::integer IS DISTINCT FROM (SELECT count(*)::integer FROM fairshare_private.fin_v2_member_claims(c.candidate,a)) THEN RAISE EXCEPTION 'FAIL server historical summary %',c.id; END IF; n:=n+1;
  -- 5. Compare complete transfer pairs and exact major amounts across SQL V1, SQL V2, TS V2.
  -- Old rounded transfer keys and unverified account claims are NOT reused or treated as equivalent authorization.
  SELECT coalesce(jsonb_agg(jsonb_build_array(from_member_id,to_member_id,amount) ORDER BY from_member_id COLLATE "C",to_member_id COLLATE "C"),'[]'::jsonb)
    INTO old_ledger FROM fairshare_private.payment_ledger(c.source,a);
  SELECT coalesce(jsonb_agg(jsonb_build_array(from_member_id,to_member_id,amount) ORDER BY from_member_id COLLATE "C",to_member_id COLLATE "C"),'[]'::jsonb)
    INTO new_ledger FROM fairshare_private.payment_ledger_versioned_preview(c.candidate,a);
  SELECT coalesce(jsonb_agg(jsonb_build_array(t->>'fromMemberId',t->>'toMemberId',(t->>'amount')::numeric/(wire->>'minorUnitScale')::numeric)
    ORDER BY (t->>'fromMemberId') COLLATE "C",(t->>'toMemberId') COLLATE "C"),'[]'::jsonb)
    INTO expected_ledger FROM jsonb_array_elements(wire->'settlements') AS t;
  IF old_ledger IS DISTINCT FROM expected_ledger OR new_ledger IS DISTINCT FROM expected_ledger THEN RAISE EXCEPTION 'FAIL SQL ledger parity %',c.id; END IF; n:=n+1;
  -- 6. Existing V2 save RPC cannot upgrade the legacy row through a duplicate create.
  BEGIN
    PERFORM public.fairshare_save_financial_bill_v2(c.id,c.source->>'title',c.candidate,NULL,gen_random_uuid());
    RAISE EXCEPTION 'FAIL V2 RPC converted legacy';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM before_snapshot THEN RAISE EXCEPTION 'FAIL V2 RPC side effect'; END IF; n:=n+1;
  -- 7. Existing V1 save RPC rejects a V2 payload; no hidden conversion or request ledger.
  BEGIN
    PERFORM public.fairshare_save_bill(c.id,c.source->>'title',c.candidate,c.summary);
    RAISE EXCEPTION 'FAIL V1 RPC accepted V2';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM before_snapshot THEN RAISE EXCEPTION 'FAIL V1 RPC side effect'; END IF; n:=n+1;
  -- 8. Metadata-only edit keeps the old financial revision, yet the complete snapshot changes.
  BEGIN
    UPDATE public.bills SET title='Changed fixture',data=jsonb_set(data,'{title}','"Changed fixture"'::jsonb),summary=jsonb_set(summary,'{title}','"Changed fixture"'::jsonb)
      WHERE id=c.id AND user_id=a;
    stale:=pg_temp.fs243_snapshot(c.id);
    IF stale IS NOT DISTINCT FROM before_snapshot OR stale->'financialRevision' IS DISTINCT FROM before_revision THEN RAISE EXCEPTION 'FAIL metadata stale detection'; END IF;
    RAISE SQLSTATE 'FS001' USING MESSAGE='rollback temporary metadata fixture';
  EXCEPTION WHEN SQLSTATE 'FS001' THEN NULL; END;
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM before_snapshot THEN RAISE EXCEPTION 'FAIL metadata subtransaction cleanup'; END IF; n:=n+1;
  -- 9. Even an expired/revoked link invalidates the source; active-only counting is unsafe.
  BEGIN
    INSERT INTO public.fairshare_public_bill_links(bill_id,token_hash,created_by,expires_at,revoked_at)
      VALUES(c.id,extensions.digest(c.id,'sha256'),a,now()-interval '1 day',now());
    stale:=pg_temp.fs243_snapshot(c.id);
    IF stale IS NOT DISTINCT FROM before_snapshot OR stale->'related'->>'publicLinks' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'FAIL revoked link stale detection'; END IF;
    RAISE SQLSTATE 'FS002' USING MESSAGE='rollback temporary link fixture';
  EXCEPTION WHEN SQLSTATE 'FS002' THEN NULL; END;
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM before_snapshot THEN RAISE EXCEPTION 'FAIL link subtransaction cleanup'; END IF; n:=n+1;
  -- 10. REHEARSAL ONLY: postgres updates one known synthetic fixture; no reusable migration API.
  -- Native preimage equality after row lock; relation checks are NOT a concurrent writer protocol.
  PERFORM 1 FROM public.bills WHERE id=c.id AND user_id=a FOR UPDATE;
  IF NOT FOUND OR pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM before_snapshot THEN RAISE EXCEPTION 'FAIL stale fixture before rehearsal'; END IF;
  UPDATE public.bills SET data=c.candidate,summary=c.summary WHERE id=c.id AND user_id=a;
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL fixture upgrade'; END IF;
  after_snapshot:=pg_temp.fs243_snapshot(c.id); after_revision:=after_snapshot->'financialRevision';
  IF after_snapshot->'row'->'data' IS DISTINCT FROM c.candidate OR after_snapshot->'row'->'summary' IS DISTINCT FROM c.summary
     OR after_snapshot->'row'->'created_at' IS DISTINCT FROM before_snapshot->'row'->'created_at'
     OR after_snapshot->'row'->>'save_revision_token' IS NULL OR after_revision->>'revision_token' IS NOT DISTINCT FROM before_revision->>'revision_token'
     OR (after_revision->>'revision_number')::bigint IS DISTINCT FROM (before_revision->>'revision_number')::bigint+1
     OR after_revision->>'fingerprint' IS DISTINCT FROM fairshare_private.financial_fingerprint(c.candidate,a)
     OR after_revision->>'fingerprint' IS NOT DISTINCT FROM before_revision->>'fingerprint'
     OR after_snapshot->'related' IS DISTINCT FROM zero_counts THEN RAISE EXCEPTION 'FAIL postimage and revisions %',c.id; END IF; n:=n+1;
  -- 11. Existing legacy RPC cannot downgrade the rehearsed V2 fixture.
  BEGIN
    PERFORM public.fairshare_save_bill(c.id,c.source->>'title',c.source,c.summary);
    RAISE EXCEPTION 'FAIL legacy downgrade';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM after_snapshot THEN RAISE EXCEPTION 'FAIL downgrade side effect'; END IF; n:=n+1;
  -- 12. Post-migration metadata change gets a new save token and blocks rollback.
  BEGIN
    UPDATE public.bills SET title='Edited V2 fixture',data=jsonb_set(data,'{title}','"Edited V2 fixture"'::jsonb),summary=jsonb_set(summary,'{title}','"Edited V2 fixture"'::jsonb)
      WHERE id=c.id AND user_id=a;
    stale:=pg_temp.fs243_snapshot(c.id);
    IF stale IS NOT DISTINCT FROM after_snapshot OR stale->'financialRevision' IS DISTINCT FROM after_revision
       OR stale->'row'->>'save_revision_token' IS NOT DISTINCT FROM after_snapshot->'row'->>'save_revision_token' THEN RAISE EXCEPTION 'FAIL stale rollback detection'; END IF;
    RAISE SQLSTATE 'FS003' USING MESSAGE='rollback temporary V2 edit';
  EXCEPTION WHEN SQLSTATE 'FS003' THEN NULL; END;
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM after_snapshot THEN RAISE EXCEPTION 'FAIL V2 edit subtransaction cleanup'; END IF; n:=n+1;
  -- 13. Restore original business columns only; trigger generates a FRESH financial revision.
  IF pg_temp.fs243_snapshot(c.id) IS DISTINCT FROM after_snapshot THEN RAISE EXCEPTION 'FAIL stale fixture rollback'; END IF;
  UPDATE public.bills SET title=before_snapshot->'row'->>'title',data=before_snapshot->'row'->'data',summary=before_snapshot->'row'->'summary'
    WHERE id=c.id AND user_id=a;
  restored:=pg_temp.fs243_snapshot(c.id); restored_revision:=restored->'financialRevision';
  IF restored->'row'->'data' IS DISTINCT FROM c.source OR restored->'row'->'summary' IS DISTINCT FROM c.summary
     OR restored->'row'->'title' IS DISTINCT FROM before_snapshot->'row'->'title'
     OR restored->'row'->'user_id' IS DISTINCT FROM before_snapshot->'row'->'user_id'
     OR restored->'row'->'created_at' IS DISTINCT FROM before_snapshot->'row'->'created_at'
     OR restored->'row'->'save_revision_token' IS DISTINCT FROM 'null'::jsonb
     OR restored_revision->>'revision_token' IS NOT DISTINCT FROM before_revision->>'revision_token'
     OR restored_revision->>'revision_token' IS NOT DISTINCT FROM after_revision->>'revision_token'
     OR (restored_revision->>'revision_number')::bigint IS DISTINCT FROM (after_revision->>'revision_number')::bigint+1
     OR restored_revision->>'fingerprint' IS DISTINCT FROM before_revision->>'fingerprint'
     OR restored->'related' IS DISTINCT FROM zero_counts
     OR restored->'row'->'transfer_confirmations' IS DISTINCT FROM '{}'::jsonb
     OR restored->'row'->'settled_transfers' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'FAIL rollback business/revision parity %',c.id; END IF; n:=n+1;
  IF n-case_start<>13 THEN RAISE EXCEPTION 'FAIL case assertion count'; END IF;
  RAISE NOTICE 'SQL243 % PASS: 13 assertions',c.id;
 END LOOP;
 IF n<>52 THEN RAISE EXCEPTION 'FAIL assertion count %',n; END IF;
 IF (SELECT count(*) FROM public.bills)<>4 OR (SELECT count(*) FROM fairshare_private.bill_financial_revisions)<>4
    OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests) THEN RAISE EXCEPTION 'FAIL fixture row count'; END IF; n:=n+1;
 RAISE NOTICE 'SQL243 PASS: % assertions, rolling back all fixtures',n;
END $test$;
ROLLBACK;
DO $cleanup$
BEGIN
 IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres'
    OR EXISTS(SELECT 1 FROM public.bills) OR EXISTS(SELECT 1 FROM auth.users)
    OR EXISTS(SELECT 1 FROM fairshare_private.bill_financial_revisions)
    OR EXISTS(SELECT 1 FROM fairshare_private.bill_save_requests)
    OR EXISTS(SELECT 1 FROM public.fairshare_public_bill_links)
    OR has_function_privilege('authenticated','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.fairshare_save_financial_bill_v2(text,text,jsonb,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'FAIL SQL243 cleanup'; END IF;
 RAISE NOTICE 'SQL243 FINAL PASS: 54/54 assertions, clean replay, client grants remain revoked';
END $cleanup$;
