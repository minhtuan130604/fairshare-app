-- P11B.5: extend legacy support table without rewriting historical tickets.
BEGIN;
DO $guard$
BEGIN
 IF to_regprocedure('public.fairshare_admin_activity_metrics(integer)') IS NULL OR to_regprocedure('public.fairshare_admin_audit_recent(integer)') IS NULL THEN RAISE EXCEPTION 'Apply SQL252 and SQL262 first'; END IF;
END $guard$;
ALTER TABLE public.support_messages ADD COLUMN priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical'));
-- Preserve baseline submission guard, identity normalization, rate limits and separate guest/account RLS.
ALTER POLICY support_messages_insert_account ON public.support_messages WITH CHECK (
 user_id = auth.uid() AND status='pending' AND admin_reply IS NULL AND replied_at IS NULL AND priority='normal'
);
ALTER POLICY support_messages_insert_guest ON public.support_messages WITH CHECK (
 user_id IS NULL AND user_email='guest' AND status='pending' AND admin_reply IS NULL AND replied_at IS NULL AND priority='normal'
);
ALTER TABLE public.support_messages DROP CONSTRAINT support_messages_valid_status;
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_valid_status CHECK(status IN ('pending','in_progress','resolved','closed'));
-- Keep the existing reply guard's immutable-field and timestamp protections, allowing status-only triage.
CREATE OR REPLACE FUNCTION fairshare_private.guard_support_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $guard_reply$
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.user_email IS DISTINCT FROM OLD.user_email OR NEW.user_name IS DISTINCT FROM OLD.user_name OR NEW.type IS DISTINCT FROM OLD.type OR NEW.message IS DISTINCT FROM OLD.message OR NEW.rating IS DISTINCT FROM OLD.rating OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'Support request fields are immutable' USING ERRCODE='42501'; END IF;
 IF NEW.status IS NULL OR NEW.status NOT IN ('pending','in_progress','resolved','closed') THEN RAISE EXCEPTION 'Invalid support status' USING ERRCODE='22023'; END IF;
 IF NEW.admin_reply IS NOT DISTINCT FROM OLD.admin_reply THEN
  NEW.replied_at := OLD.replied_at;
 ELSE
  NEW.admin_reply := btrim(NEW.admin_reply);
  IF NEW.admin_reply IS NULL OR length(NEW.admin_reply) NOT BETWEEN 1 AND 4000 OR NEW.status IS DISTINCT FROM 'resolved' THEN RAISE EXCEPTION 'Invalid support reply' USING ERRCODE='22023'; END IF;
  NEW.replied_at := now();
 END IF;
 RETURN NEW;
END $guard_reply$;
REVOKE ALL ON FUNCTION fairshare_private.guard_support_reply() FROM PUBLIC,anon,authenticated,service_role;
-- Restrict direct updates to the existing reply fields; the RLS admin policy still applies.
REVOKE UPDATE ON public.support_messages FROM PUBLIC,anon,authenticated;
GRANT UPDATE(admin_reply,status,replied_at) ON public.support_messages TO authenticated;
CREATE INDEX support_messages_queue_idx ON public.support_messages(type,status,created_at DESC,id DESC);
-- Preserve the existing direct legacy reply workflow (pending -> resolved).
-- New clients use this optimistic-concurrency RPC for status/priority changes.
ALTER TABLE fairshare_private.admin_audit_events DROP CONSTRAINT admin_audit_events_check;
ALTER TABLE fairshare_private.admin_audit_events ADD CONSTRAINT admin_audit_events_check CHECK (
 (action IN ('user_deleted','support_replied','admin_granted','admin_revoked','support_triaged') AND target_id IS NOT NULL AND recipient_count IS NULL)
 OR (action='broadcast_sent' AND target_id IS NULL AND recipient_count IS NOT NULL AND recipient_count>0)
);
-- Audit triage even when a legacy admin client updates status directly.
CREATE FUNCTION fairshare_private.audit_support_triage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $audit$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status OR NEW.priority IS DISTINCT FROM OLD.priority THEN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF NEW.status IS NULL OR NEW.status NOT IN ('pending','in_progress','resolved','closed') THEN RAISE EXCEPTION 'Invalid support status' USING ERRCODE='22023'; END IF;
  IF NOT (NEW.admin_reply IS DISTINCT FROM OLD.admin_reply AND NEW.status='resolved' AND NEW.priority=OLD.priority) THEN
   INSERT INTO fairshare_private.admin_audit_events(actor_id,action,target_id) VALUES(auth.uid(),'support_triaged',NEW.id);
  END IF;
 END IF;
 RETURN NEW;
END $audit$;
REVOKE ALL ON FUNCTION fairshare_private.audit_support_triage() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fairshare_audit_support_triage AFTER UPDATE OF status,priority ON public.support_messages FOR EACH ROW EXECUTE FUNCTION fairshare_private.audit_support_triage();
CREATE FUNCTION public.fairshare_admin_support_queue(p_type text,p_status text DEFAULT NULL,p_priority text DEFAULT NULL,p_limit integer DEFAULT 30,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $queue$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF p_type IS NULL OR p_type NOT IN ('support','bug','feedback') OR (p_status IS NOT NULL AND p_status NOT IN ('pending','in_progress','resolved','closed')) OR (p_priority IS NOT NULL AND p_priority NOT IN ('low','normal','high','critical')) OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid queue filters' USING ERRCODE='22023'; END IF;
 WITH matching AS (SELECT * FROM public.support_messages s WHERE s.type=p_type AND (p_status IS NULL OR s.status=p_status) AND (p_priority IS NULL OR s.priority=p_priority)),
 page AS (SELECT * FROM matching ORDER BY created_at DESC NULLS LAST,id DESC LIMIT p_limit OFFSET p_offset)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM matching),'items',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY created_at DESC NULLS LAST,id DESC) FROM page),'[]'::jsonb)) INTO v_result;
 RETURN v_result;
END $queue$;
REVOKE ALL ON FUNCTION public.fairshare_admin_support_queue(text,text,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_support_queue(text,text,text,integer,integer) TO authenticated;
CREATE FUNCTION public.fairshare_admin_triage_support(p_id uuid,p_expected_status text,p_expected_priority text,p_status text,p_priority text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $triage$
DECLARE v_row public.support_messages%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_status IS NULL OR p_status NOT IN ('pending','in_progress','resolved','closed') OR p_priority IS NULL OR p_priority NOT IN ('low','normal','high','critical') OR p_expected_priority IS NULL THEN RAISE EXCEPTION 'Invalid triage request' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_row FROM public.support_messages WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found' USING ERRCODE='P0002'; END IF;
 IF NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF v_row.status IS DISTINCT FROM p_expected_status OR v_row.priority IS DISTINCT FROM p_expected_priority THEN RAISE EXCEPTION 'Ticket changed; refresh' USING ERRCODE='40001'; END IF;
 IF v_row.status IS NOT DISTINCT FROM p_status AND v_row.priority=p_priority THEN RETURN jsonb_build_object('id',v_row.id,'status',v_row.status,'priority',v_row.priority); END IF;
 UPDATE public.support_messages SET status=p_status,priority=p_priority WHERE id=p_id;
 RETURN jsonb_build_object('id',p_id,'status',p_status,'priority',p_priority);
END $triage$;
REVOKE ALL ON FUNCTION public.fairshare_admin_triage_support(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_triage_support(uuid,text,text,text,text) TO authenticated;
-- Explicit reply endpoint for in-progress tickets; legacy pending replies continue to work.
CREATE FUNCTION public.fairshare_admin_reply_support(p_id uuid,p_expected_status text,p_reply text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $reply$
DECLARE v_row public.support_messages%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_expected_status IS NULL OR p_expected_status NOT IN ('pending','in_progress') OR p_reply IS NULL OR char_length(btrim(p_reply)) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Invalid reply' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_row FROM public.support_messages WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found' USING ERRCODE='P0002'; END IF;
 IF NOT coalesce(public.is_app_admin(),false) THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF v_row.status IS DISTINCT FROM p_expected_status OR v_row.admin_reply IS NOT NULL THEN RAISE EXCEPTION 'Ticket changed; refresh' USING ERRCODE='40001'; END IF;
 UPDATE public.support_messages SET admin_reply=btrim(p_reply),status='resolved',replied_at=clock_timestamp() WHERE id=p_id RETURNING * INTO v_row;
 RETURN jsonb_build_object('id',v_row.id,'status',v_row.status,'admin_reply',v_row.admin_reply,'replied_at',v_row.replied_at);
END $reply$;
REVOKE ALL ON FUNCTION public.fairshare_admin_reply_support(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_reply_support(uuid,text,text) TO authenticated;
COMMIT;
