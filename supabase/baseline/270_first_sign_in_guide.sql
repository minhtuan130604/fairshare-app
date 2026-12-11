BEGIN;

CREATE TABLE fairshare_private.first_sign_in_guide (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_session_id uuid
);

ALTER TABLE fairshare_private.first_sign_in_guide ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fairshare_private.first_sign_in_guide FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fairshare_private.record_first_sign_in_guide()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  INSERT INTO fairshare_private.first_sign_in_guide (user_id, first_session_id)
  SELECT u.id, NEW.id
  FROM auth.users AS u
  WHERE u.id = NEW.user_id
    AND u.created_at >= TG_ARGV[0]::timestamptz
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$function$;

-- The fixed install time excludes accounts that already existed before rollout.
DO $install$
BEGIN
  EXECUTE format(
    'CREATE TRIGGER fairshare_record_first_sign_in_guide
       AFTER INSERT ON auth.sessions
       FOR EACH ROW EXECUTE FUNCTION fairshare_private.record_first_sign_in_guide(%L)',
    statement_timestamp()
  );
END;
$install$;

CREATE FUNCTION public.fairshare_claim_first_sign_in_guide()
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  account_id uuid := auth.uid();
  session_id uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
BEGIN
  UPDATE fairshare_private.first_sign_in_guide
  SET first_session_id = NULL
  WHERE user_id = account_id
    AND first_session_id = session_id;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION fairshare_private.record_first_sign_in_guide() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fairshare_claim_first_sign_in_guide() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_claim_first_sign_in_guide() TO authenticated;

COMMIT;
