BEGIN;

ALTER TABLE fairshare_private.first_sign_in_guide
  ADD COLUMN IF NOT EXISTS reports_claimed boolean NOT NULL DEFAULT false;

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
    AND NOT group_bill_claimed
    AND NOT reports_claimed;
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fairshare_claim_first_sign_in_bill_guide(p_kind text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  account_id uuid := auth.uid();
  session_id uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('single', 'group', 'reports') THEN
    RETURN false;
  END IF;

  UPDATE fairshare_private.first_sign_in_guide
  SET single_bill_claimed = single_bill_claimed OR p_kind = 'single',
      group_bill_claimed = group_bill_claimed OR p_kind = 'group',
      reports_claimed = reports_claimed OR p_kind = 'reports'
  WHERE user_id = account_id
    AND first_session_id = session_id
    AND signup_handoff <> 1
    AND CASE p_kind
      WHEN 'single' THEN NOT single_bill_claimed
      WHEN 'group' THEN NOT group_bill_claimed
      WHEN 'reports' THEN NOT reports_claimed
    END;
  RETURN FOUND;
END;
$function$;

COMMIT;
