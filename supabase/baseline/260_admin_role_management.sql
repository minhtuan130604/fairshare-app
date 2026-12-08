-- P11B.3: only an existing verified super_admin may manage ordinary admin membership.
BEGIN;
LOCK TABLE public.app_admins IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF to_regprocedure('public.fairshare_reserve_admin_translation(uuid)') IS NULL OR
    to_regprocedure('public.fairshare_admin_audit_recent(integer)') IS NULL THEN
  RAISE EXCEPTION 'Apply SQL252 and SQL258 first';
 END IF;
 IF EXISTS(SELECT 1 FROM public.app_admins WHERE role NOT IN ('admin','super_admin')) THEN
  RAISE EXCEPTION 'Unknown existing admin role; inspect before migration';
 END IF;
 IF EXISTS(SELECT 1 FROM public.app_admins) AND NOT EXISTS(SELECT 1 FROM public.app_admins a JOIN auth.users u ON u.id=a.user_id WHERE a.role='super_admin' AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)) THEN
  RAISE EXCEPTION 'No verified super_admin; resolve before migration';
 END IF;
 IF has_table_privilege('authenticated','public.app_admins','INSERT,UPDATE,DELETE,TRUNCATE') OR has_table_privilege('anon','public.app_admins','INSERT,UPDATE,DELETE,TRUNCATE') THEN
  RAISE EXCEPTION 'Unexpected client membership write privilege';
 END IF;
END $guard$;
-- Keep existing membership semantics and defaults. Reject unknown roles at the data boundary.
ALTER TABLE public.app_admins ADD CONSTRAINT fairshare_app_admins_role_check CHECK(role IN ('admin','super_admin'));
-- Extend SQL252 audit shape without changing the existing read RPC.
ALTER TABLE fairshare_private.admin_audit_events DROP CONSTRAINT admin_audit_events_check;
ALTER TABLE fairshare_private.admin_audit_events ADD CONSTRAINT admin_audit_events_check CHECK (
 (action IN ('user_deleted','support_replied','admin_granted','admin_revoked') AND target_id IS NOT NULL AND recipient_count IS NULL)
 OR (action='broadcast_sent' AND target_id IS NULL AND recipient_count IS NOT NULL AND recipient_count>0)
);
CREATE FUNCTION public.fairshare_admin_set_role(p_target_user_id uuid,p_expected_role text,p_new_role text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $role$
DECLARE v_actor uuid:=auth.uid(); v_current text; v_verified boolean;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_admins a JOIN auth.users u ON u.id=a.user_id WHERE a.user_id=v_actor AND a.role='super_admin' AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)) THEN
  RAISE EXCEPTION 'Super admin authorization required' USING ERRCODE='42501';
 END IF;
 IF p_target_user_id IS NULL OR p_expected_role IS NULL OR p_new_role IS NULL OR p_expected_role NOT IN ('user','admin') OR p_new_role NOT IN ('user','admin') THEN
  RAISE EXCEPTION 'Invalid role request' USING ERRCODE='22023';
 END IF;
 IF p_target_user_id=v_actor THEN RAISE EXCEPTION 'Cannot change own role' USING ERRCODE='42501'; END IF;
 -- Same lock as SQL252 account deletion; conflicts with membership updates and inserts.
 LOCK TABLE public.app_admins IN SHARE ROW EXCLUSIVE MODE;
 IF NOT EXISTS(SELECT 1 FROM public.app_admins a JOIN auth.users u ON u.id=a.user_id WHERE a.user_id=v_actor AND a.role='super_admin' AND u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false)) THEN
  RAISE EXCEPTION 'Super admin authorization required' USING ERRCODE='42501';
 END IF;
 SELECT a.role INTO v_current FROM public.app_admins a WHERE a.user_id=p_target_user_id;
 IF v_current='super_admin' THEN RAISE EXCEPTION 'Protected super admin' USING ERRCODE='42501'; END IF;
 v_current:=coalesce(v_current,'user');
 IF v_current<>p_expected_role THEN RAISE EXCEPTION 'Role changed; refresh before retry' USING ERRCODE='40001'; END IF;
 SELECT u.email_confirmed_at IS NOT NULL AND NOT coalesce(u.is_anonymous,false) INTO v_verified FROM auth.users u WHERE u.id=p_target_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Target account not found' USING ERRCODE='P0002'; END IF;
 IF p_new_role='admin' AND NOT v_verified THEN RAISE EXCEPTION 'Verified target required' USING ERRCODE='42501'; END IF;
 IF v_current=p_new_role THEN RETURN v_current; END IF;
 IF p_new_role='admin' THEN
  INSERT INTO public.app_admins(user_id,role) VALUES(p_target_user_id,'admin');
 ELSE
  DELETE FROM public.app_admins WHERE user_id=p_target_user_id AND role='admin';
  IF NOT FOUND THEN RAISE EXCEPTION 'Role changed' USING ERRCODE='40001'; END IF;
 END IF;
 INSERT INTO fairshare_private.admin_audit_events(actor_id,action,target_id) VALUES(v_actor,CASE WHEN p_new_role='admin' THEN 'admin_granted' ELSE 'admin_revoked' END,p_target_user_id);
 RETURN p_new_role;
END $role$;
REVOKE ALL ON FUNCTION public.fairshare_admin_set_role(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_admin_set_role(uuid,text,text) TO authenticated;
COMMIT;
