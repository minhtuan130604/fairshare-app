-- Manual release gate. Executed on staging first; apply separately on approved production.
-- No changes to the existing claim RPC, financial functions, tables, or RLS.
BEGIN;

CREATE FUNCTION public.fairshare_get_first_sign_in_guide_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT jsonb_build_object(
        'single', COALESCE(bool_or(NOT single_bill_claimed), false),
        'group', COALESCE(bool_or(NOT group_bill_claimed), false),
        'reports', COALESCE(bool_or(NOT reports_claimed), false)
    )
    FROM fairshare_private.first_sign_in_guide
    WHERE user_id = auth.uid()
      AND first_session_id =
          nullif(auth.jwt()->>'session_id', '')::uuid
      AND signup_handoff <> 1;
$function$;

REVOKE ALL
ON FUNCTION public.fairshare_get_first_sign_in_guide_status()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.fairshare_get_first_sign_in_guide_status()
TO authenticated;

COMMIT;

-- Expected: true, false. Do not execute the creation script twice.
SELECT
    has_function_privilege('authenticated', 'public.fairshare_get_first_sign_in_guide_status()', 'EXECUTE') AS authenticated_execute,
    has_function_privilege('anon', 'public.fairshare_get_first_sign_in_guide_status()', 'EXECUTE') AS anon_execute;
