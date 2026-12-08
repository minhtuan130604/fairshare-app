-- P11B.4: UTC calendar-day authenticated app activity; no event payloads.
BEGIN;
DO $guard$
BEGIN
 IF to_regprocedure('public.fairshare_admin_set_role(uuid,text,text)') IS NULL OR to_regprocedure('public.is_app_admin()') IS NULL THEN
  RAISE EXCEPTION 'Apply SQL260 first';
 END IF;
END $guard$;
CREATE TABLE fairshare_private.user_activity_days (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 activity_day date NOT NULL,
 PRIMARY KEY(user_id,activity_day)
);
CREATE INDEX user_activity_days_day_idx ON fairshare_private.user_activity_days(activity_day,user_id);
CREATE TABLE fairshare_private.activity_collection_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 started_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO fairshare_private.activity_collection_state(singleton) VALUES(true);
ALTER TABLE fairshare_private.user_activity_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE fairshare_private.activity_collection_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fairshare_private.user_activity_days,fairshare_private.activity_collection_state FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fairshare_record_activity_day()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $activity$
DECLARE v_user uuid:=auth.uid(); v_day date:=(statement_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
 IF v_user IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=v_user AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)) THEN
  RAISE EXCEPTION 'Verified account required' USING ERRCODE='42501';
 END IF;
 INSERT INTO fairshare_private.user_activity_days(user_id,activity_day) VALUES(v_user,v_day) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $activity$;
REVOKE ALL ON FUNCTION public.fairshare_record_activity_day() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_record_activity_day() TO authenticated;
-- Bounded aggregates only. Signup counts refer to currently existing non-guest accounts,
-- not historical lifetime registrations (deleted accounts are absent).
CREATE FUNCTION public.fairshare_admin_activity_metrics(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $metrics$
DECLARE v_day date:=(statement_timestamp() AT TIME ZONE 'UTC')::date;
 v_start timestamptz; v_first date; v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_app_admin(),false) THEN
  RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501';
 END IF;
 IF p_days IS NULL OR p_days NOT IN (7,30,90) THEN RAISE EXCEPTION 'Invalid chart range' USING ERRCODE='22023'; END IF;
 SELECT started_at INTO STRICT v_start FROM fairshare_private.activity_collection_state WHERE singleton;
 -- A deployment day is partial; first fully covered UTC day is the next day.
 v_first:=(v_start AT TIME ZONE 'UTC')::date+1;
 WITH windows AS (
  SELECT n, period, v_day-(n-1)-period*n AS lo, v_day-period*n AS hi
  FROM (VALUES(1),(7),(30)) AS lengths(n) CROSS JOIN (VALUES(0),(1)) AS periods(period)
 ), active AS (
  SELECT w.n,w.period,CASE WHEN w.lo>=v_first THEN count(DISTINCT a.user_id) ELSE NULL END AS users
  FROM windows w LEFT JOIN fairshare_private.user_activity_days a ON a.activity_day BETWEEN w.lo AND w.hi
  GROUP BY w.n,w.period,w.lo
 ), signups AS (
  SELECT w.n,w.period,count(u.id) AS users FROM windows w LEFT JOIN auth.users u
  ON u.created_at >= (w.lo::timestamp AT TIME ZONE 'UTC') AND u.created_at < ((w.hi+1)::timestamp AT TIME ZONE 'UTC')
   AND NOT coalesce(u.is_anonymous,false) GROUP BY w.n,w.period
 ), dates AS (SELECT v_day-i AS day FROM generate_series(0,p_days-1) i),
 daily_activity AS (SELECT activity_day,count(*) AS users FROM fairshare_private.user_activity_days WHERE activity_day BETWEEN v_day-(p_days-1) AND v_day GROUP BY activity_day),
 daily_signups AS (SELECT (created_at AT TIME ZONE 'UTC')::date AS day,count(*) AS users FROM auth.users WHERE NOT coalesce(is_anonymous,false) AND created_at >= ((v_day-(p_days-1))::timestamp AT TIME ZONE 'UTC') AND created_at < ((v_day+1)::timestamp AT TIME ZONE 'UTC') GROUP BY 1)
 SELECT jsonb_build_object('timezone','UTC','as_of',statement_timestamp(),'collection_started_at',v_start,'first_full_day',v_first,'current_day_partial',true,'signup_basis','existing_non_guest_accounts',
 'active_windows',(SELECT jsonb_object_agg(n::text||CASE WHEN period=0 THEN '_current' ELSE '_previous' END,users) FROM active),
 'signup_windows',(SELECT jsonb_object_agg(n::text||CASE WHEN period=0 THEN '_current' ELSE '_previous' END,users) FROM signups),
 'daily',(SELECT jsonb_agg(jsonb_build_object('day',d.day,'active',CASE WHEN d.day>=v_first THEN coalesce(a.users,0) ELSE NULL END,'signups',coalesce(s.users,0)) ORDER BY d.day) FROM dates d LEFT JOIN daily_activity a ON a.activity_day=d.day LEFT JOIN daily_signups s ON s.day=d.day)) INTO v_result;
 RETURN v_result;
END $metrics$;
REVOKE ALL ON FUNCTION public.fairshare_admin_activity_metrics(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_activity_metrics(integer) TO authenticated;
COMMIT;
