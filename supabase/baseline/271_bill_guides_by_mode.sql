BEGIN;

ALTER TABLE fairshare_private.first_sign_in_guide
  ADD COLUMN IF NOT EXISTS single_bill_claimed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_bill_claimed boolean NOT NULL DEFAULT false;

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
    AND CASE p_kind WHEN 'single' THEN NOT single_bill_claimed ELSE NOT group_bill_claimed END;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.fairshare_claim_first_sign_in_bill_guide(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fairshare_claim_first_sign_in_bill_guide(text) TO authenticated;

COMMIT;
