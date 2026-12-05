-- P6.7 R3A: aggregate-only read-only screen, production baseline 20261205.
-- Run as postgres in Supabase SQL Editor. No data, identities, hashes, tokens or amounts returned.
-- This is NOT a full converter, tax evidence, parity certification or migration authorization.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;

WITH schema_gate AS MATERIALIZED (
 SELECT current_user = 'postgres' AND NOT EXISTS (
   SELECT 1 FROM information_schema.columns
   WHERE table_schema='public' AND table_name='bills' AND column_name='save_revision_token'
 ) AND to_regclass('fairshare_private.bill_save_requests') IS NULL AS ok
), eligible AS MATERIALIZED (
 SELECT b.id,b.user_id,b.title,b.data,b.summary,
 CASE
   WHEN jsonb_typeof(b.data) IS DISTINCT FROM 'object' THEN 'KEEP_INVALID_DATA'
   WHEN b.data ? 'calculationVersion' THEN 'KEEP_VERSION_MARKER'
   WHEN pg_column_size(b.data)>1048576 THEN 'REVIEW_PAYLOAD_LIMIT'
   WHEN b.data->>'mode' IS NULL OR b.data->>'mode' NOT IN ('SINGLE','TIMELINE') THEN 'KEEP_MODE'
   WHEN b.data->>'currency' IS NULL OR b.data->>'currency' NOT IN ('VND','RUB') THEN 'KEEP_CURRENCY'
   WHEN b.transfer_confirmations IS DISTINCT FROM '{}'::jsonb OR b.settled_transfers IS DISTINCT FROM '[]'::jsonb
     OR (b.data ? 'transfer_confirmations' AND b.data->'transfer_confirmations' IS DISTINCT FROM '{}'::jsonb)
     OR (b.data ? 'settled_transfers' AND b.data->'settled_transfers' IS DISTINCT FROM '[]'::jsonb) THEN 'KEEP_PAYMENT_HISTORY'
   WHEN EXISTS (SELECT 1 FROM public.fairshare_payment_reports r WHERE r.bill_id=b.id)
     OR EXISTS (SELECT 1 FROM public.fairshare_payment_permissions r WHERE r.bill_id=b.id)
     OR EXISTS (SELECT 1 FROM fairshare_private.legacy_payment_report_revisions r WHERE r.bill_id=b.id)
     OR EXISTS (SELECT 1 FROM fairshare_private.payment_reports_v2 r WHERE r.bill_id=b.id)
     OR EXISTS (SELECT 1 FROM fairshare_private.payment_permissions_v2 r WHERE r.bill_id=b.id)
     OR EXISTS (SELECT 1 FROM fairshare_private.bill_payment_consents r WHERE r.bill_id=b.id) THEN 'KEEP_PAYMENT_RELATION'
   WHEN EXISTS (SELECT 1 FROM public.fairshare_public_bill_links r WHERE r.bill_id=b.id) THEN 'KEEP_PUBLIC_LINK_HISTORY'
   WHEN EXISTS (SELECT 1 FROM public.bill_shares r WHERE r.bill_id=b.id)
     OR EXISTS (SELECT 1 FROM fairshare_private.bill_member_verifications r WHERE r.bill_id=b.id)
     OR (b.data ? 'isSharedBill' AND b.data->'isSharedBill' IS DISTINCT FROM 'false'::jsonb)
     OR b.data ? 'shareId' OR b.data ? 'sharedBy' THEN 'KEEP_SHARE_HISTORY'
   WHEN EXISTS (SELECT 1 FROM fairshare_private.snapshot_cleanup_backup r WHERE r.entity_id=b.id) THEN 'KEEP_CLEANUP_HISTORY'
   WHEN NOT EXISTS (SELECT 1 FROM fairshare_private.bill_financial_revisions r WHERE r.bill_id=b.id AND r.revision_number>0) THEN 'KEEP_REVISION_MISSING'
   WHEN b.data->>'splitMode' IS DISTINCT FROM 'ITEMIZED' THEN 'KEEP_SPLIT_MODE'
   WHEN b.data->>'id' IS DISTINCT FROM b.id OR b.data->>'title' IS DISTINCT FROM b.title
     OR (b.data ? 'user_id' AND b.data->>'user_id' IS DISTINCT FROM b.user_id::text)
     OR b.data ? 'save_revision_token'
     OR (b.data ? '__historyProjection' AND b.data->'__historyProjection' IS DISTINCT FROM 'false'::jsonb) THEN 'KEEP_ROW_IDENTITY'
   ELSE 'SCREEN'
 END AS first_gate
 FROM public.bills b CROSS JOIN schema_gate g WHERE g.ok
), shaped AS MATERIALIZED (
 SELECT e.*,CASE WHEN data->>'currency'='RUB' THEN 100::numeric ELSE 1::numeric END AS minor,
 CASE WHEN data->>'mode'='SINGLE' THEN jsonb_build_array(data)
      WHEN jsonb_typeof(data->'expenses')='array' THEN data->'expenses' ELSE '[]'::jsonb END AS expenses,
 CASE WHEN data->>'mode'='TIMELINE' AND data ? 'timelineMembers' THEN data->'timelineMembers' ELSE data->'members' END AS catalog
 FROM eligible e WHERE first_gate='SCREEN'
), expense_rows AS MATERIALIZED (
 SELECT s.id,s.minor,x.ordinality AS expense_no,x.value AS expense,
 CASE WHEN jsonb_typeof(x.value->'tipPercent')='number' THEN (x.value->>'tipPercent')::numeric END AS tip,
 CASE WHEN jsonb_typeof(x.value->'taxPercent')='number' THEN (x.value->>'taxPercent')::numeric END AS tax,
 CASE WHEN jsonb_typeof(x.value->'items')='array' THEN x.value->'items' ELSE '[]'::jsonb END AS items
 FROM shaped s CROSS JOIN LATERAL jsonb_array_elements(s.expenses) WITH ORDINALITY x
), item_rows AS MATERIALIZED (
 SELECT e.id,e.expense_no,e.minor,i.value AS item,
 CASE WHEN jsonb_typeof(i.value->'price')='number' THEN (i.value->>'price')::numeric END AS price,
 CASE WHEN jsonb_typeof(i.value->'quantity')='number' THEN (i.value->>'quantity')::numeric END AS qty,
 CASE WHEN jsonb_typeof(i.value->'assignedMemberIds')='array' THEN jsonb_array_length(i.value->'assignedMemberIds') ELSE 0 END AS assigned_count
 FROM expense_rows e CROSS JOIN LATERAL jsonb_array_elements(e.items) i
), bounded_items AS MATERIALIZED (
 SELECT i.*,CASE WHEN price>=0 AND price<1000000000000 AND qty>0 AND qty<10000000
   AND scale(trim_scale(price))<=4 AND scale(trim_scale(qty))<=4
   THEN trim_scale(price)*trim_scale(qty)*minor END AS line_minor
 FROM item_rows i
), item_checks AS MATERIALIZED (
 SELECT id,expense_no,count(*) AS item_count,
 bool_or(jsonb_typeof(item) IS DISTINCT FROM 'object' OR price IS NULL OR qty IS NULL OR price<0 OR qty<=0
    OR price>=1000000000000 OR qty>=10000000 OR scale(trim_scale(price))>4 OR scale(trim_scale(qty))>4
    -- Deliberately conservative 15 significant decimal digits; not proof of JS round-trip parity.
    OR length(regexp_replace(trim_scale(price)::text,'[^0-9]','','g'))>15
    OR length(regexp_replace(trim_scale(qty)::text,'[^0-9]','','g'))>15) AS raw_bad,
 bool_or(assigned_count=0 OR line_minor IS NULL OR mod(line_minor,1)<>0
    OR mod(line_minor,nullif(assigned_count,0)::numeric)<>0) AS allocation_bad,
 sum(line_minor) AS subtotal
 FROM bounded_items GROUP BY id,expense_no
), bounded_expenses AS MATERIALIZED (
 SELECT e.*,CASE WHEN tip BETWEEN 0 AND 100 AND scale(trim_scale(tip))<=4 THEN trim_scale(tip) END AS safe_tip,
 CASE WHEN tax BETWEEN 0 AND 100 AND scale(trim_scale(tax))<=4 THEN trim_scale(tax) END AS safe_tax
 FROM expense_rows e
), expense_checks AS MATERIALIZED (
 SELECT e.id,count(*) AS expense_count,sum(coalesce(i.item_count,0)) AS item_count,
 bool_or(jsonb_typeof(e.expense) IS DISTINCT FROM 'object' OR jsonb_typeof(e.expense->'items') IS DISTINCT FROM 'array'
    OR e.tip IS NULL OR e.tax IS NULL OR e.tip NOT BETWEEN 0 AND 100 OR e.tax NOT BETWEEN 0 AND 100
    OR scale(trim_scale(e.tip))>4 OR scale(trim_scale(e.tax))>4 OR coalesce(i.raw_bad,true)) AS raw_bad,
 bool_or(coalesce(i.allocation_bad,true) OR e.safe_tip IS NULL OR e.safe_tax IS NULL OR mod(i.subtotal*e.safe_tip,100)<>0 OR mod(i.subtotal*e.safe_tax,100)<>0) AS allocation_bad,
 bool_or(e.tip<>0 AND e.tax<>0) AS tax_base_can_matter,
 sum(i.subtotal*(100+e.safe_tip+e.safe_tax)/100) AS subtotal_policy_total_minor
 FROM bounded_expenses e LEFT JOIN item_checks i USING(id,expense_no) GROUP BY e.id
), results AS (
 SELECT id,first_gate AS reason FROM eligible WHERE first_gate<>'SCREEN'
 UNION ALL
 SELECT s.id,CASE
 WHEN jsonb_typeof(s.data->'members') IS DISTINCT FROM 'array' OR jsonb_typeof(s.catalog) IS DISTINCT FROM 'array'
   OR CASE WHEN jsonb_typeof(s.catalog)='array' THEN jsonb_array_length(s.catalog) NOT BETWEEN 1 AND 80 ELSE true END
   OR CASE WHEN jsonb_typeof(s.data->'members')='array' THEN jsonb_array_length(s.data->'members') NOT BETWEEN 1 AND 80 ELSE true END
   OR c.expense_count IS NULL OR c.expense_count>800 OR c.item_count NOT BETWEEN 1 AND 800 THEN 'REVIEW_SHAPE_OR_LIMIT'
 WHEN c.raw_bad IS DISTINCT FROM false THEN 'REVIEW_RAW_NUMERIC'
 WHEN c.allocation_bad IS DISTINCT FROM false THEN 'REVIEW_LINE_SHARE_OR_COMPONENT_PRECISION'
 WHEN c.subtotal_policy_total_minor IS NULL OR c.subtotal_policy_total_minor>1000000000000*s.minor THEN 'REVIEW_TOTAL_RANGE'
 WHEN jsonb_typeof(s.summary) IS DISTINCT FROM 'object' THEN 'REVIEW_SUMMARY_SHAPE'
 WHEN NOT (s.summary ?& ARRAY['title','currency','total','memberCount'])
   OR (s.summary - ARRAY['title','currency','total','memberCount']) <> '{}'::jsonb
   OR jsonb_typeof(s.summary->'total') IS DISTINCT FROM 'number'
   OR jsonb_typeof(s.summary->'memberCount') IS DISTINCT FROM 'number' THEN 'REVIEW_SUMMARY_SHAPE'
 WHEN s.summary->>'title' IS DISTINCT FROM s.title OR s.summary->>'currency' IS DISTINCT FROM s.data->>'currency'
   OR CASE WHEN jsonb_typeof(s.summary->'memberCount')='number' AND jsonb_typeof(s.catalog)='array'
           THEN (s.summary->>'memberCount')::numeric IS DISTINCT FROM jsonb_array_length(s.catalog)::numeric ELSE true END THEN 'REVIEW_SUMMARY_IDENTITY'
 -- A compounded tax policy is not assumed to be historical. Even matching totals cannot establish evidence.
 WHEN c.tax_base_can_matter IS DISTINCT FROM false THEN 'REVIEW_TAX_POLICY_MATERIAL'
 WHEN CASE WHEN jsonb_typeof(s.summary->'total')='number' THEN (s.summary->>'total')::numeric IS DISTINCT FROM c.subtotal_policy_total_minor/s.minor ELSE true END THEN 'REVIEW_SUMMARY_TOTAL'
 ELSE 'SCREEN_PASS_NEEDS_TAX_EVIDENCE_AND_FULL_PARITY'
 END FROM shaped s LEFT JOIN expense_checks c USING(id)
), report AS (
 SELECT reason AS outcome,count(*)::bigint AS bill_count FROM results GROUP BY reason
 UNION ALL SELECT 'TOTAL_SCREENED',count(*) FROM results
 UNION ALL SELECT 'SCHEMA_OR_ROLE_GATE_FAILED',0::bigint FROM schema_gate WHERE NOT ok
)
SELECT outcome,bill_count FROM report ORDER BY outcome;
ROLLBACK;
