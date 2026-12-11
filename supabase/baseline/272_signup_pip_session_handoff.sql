BEGIN;

-- 0: original auth session; 1: signup discarded it; 2: handed off once.
ALTER TABLE fairshare_private.first_sign_in_guide
  ADD COLUMN IF NOT EXISTS signup_handoff smallint NOT NULL DEFAULT 0 CHECK (signup_handoff BETWEEN 0 AND 2);

CREATE OR REPLACE FUNCTION public.fairshare_release_signup_guide_session()
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  account_id uuid := auth.uid();
  session_id uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
BEGIN
  UPDATE fairshare_private.first_sign_in_guide
  SET signup_handoff = 1
  WHERE user_id = account_id
    AND first_session_id = session_id
    AND signup_handoff = 0
    AND NOT single_bill_claimed
    AND NOT group_bill_claimed;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.fairshare_release_signup_guide_session() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_release_signup_guide_session() TO authenticated;

CREATE OR REPLACE FUNCTION fairshare_private.record_first_sign_in_guide()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  INSERT INTO fairshare_private.first_sign_in_guide AS guide (user_id, first_session_id)
  SELECT u.id, NEW.id
  FROM auth.users AS u
  WHERE u.id = NEW.user_id
    AND u.created_at >= TG_ARGV[0]::timestamptz
  ON CONFLICT (user_id) DO UPDATE
  SET first_session_id = EXCLUDED.first_session_id, signup_handoff = 2
  WHERE guide.signup_handoff = 1;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fairshare_claim_first_sign_in_bill_guide(p_kind text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  account_id uuid := auth.uid();
  session_id uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('single', 'group') THEN
    RETURN false;
  END IF;

  UPDATE fairshare_private.first_sign_in_guide
  SET single_bill_claimed = single_bill_claimed OR p_kind = 'single',
      group_bill_claimed = group_bill_claimed OR p_kind = 'group'
  WHERE user_id = account_id
    AND first_session_id = session_id
    AND signup_handoff <> 1
    AND CASE p_kind WHEN 'single' THEN NOT single_bill_claimed ELSE NOT group_bill_claimed END;
  RETURN FOUND;
END;
$function$;

COMMIT;
