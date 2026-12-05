-- Local replay only; preserve legacy grants.
BEGIN;
SET LOCAL lock_timeout='10s';
DO $guard$ BEGIN IF current_database() <> 'fairshare_baseline_replay' OR current_user <> 'postgres' THEN RAISE EXCEPTION 'LOCAL REPLAY ONLY'; END IF; END $guard$;
CREATE OR REPLACE FUNCTION public.fairshare_get_public_bill(p_bill_id text, p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_result jsonb;
BEGIN
    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
       OR p_token IS NULL
       OR length(p_token) <> 64
       OR p_token !~ '^[a-f0-9]{64}$'
    THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'id', b.id,
        'title', b.title,
        'created_at', b.created_at,

        'paymentRecipientMemberId',
            l.payment_recipient_member_id,

        'paymentQrAllowed',
            l.payment_qr_allowed
            AND l.payment_recipient_member_id IS NOT NULL,

        'data',
            fairshare_private.project_public_bill(
                b.data
            )
    )
    INTO v_result
    FROM public.bills b

    JOIN public.fairshare_public_bill_links l
      ON l.bill_id = b.id
     AND l.created_by = b.user_id

    WHERE b.id = p_bill_id
      AND NOT (b.data ? 'calculationVersion')
      AND l.token_hash = extensions.digest(
          pg_catalog.decode(p_token, 'hex'),
          'sha256'
      )
      AND l.revoked_at IS NULL
      AND l.expires_at > statement_timestamp();

    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fairshare_create_public_bill_link(p_bill_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_token text;
    v_hash bytea;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_bill_id IS NULL
       OR length(p_bill_id) NOT BETWEEN 1 AND 200
    THEN
        RAISE EXCEPTION 'Invalid bill reference'
            USING ERRCODE = '22023';
    END IF;

    PERFORM 1
    FROM public.bills b
    WHERE b.id = p_bill_id
      AND b.user_id = v_actor
      AND NOT (b.data ? 'calculationVersion')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Only the bill owner can create a share link'
            USING ERRCODE = '42501';
    END IF;

    IF (
        SELECT count(*)
        FROM public.fairshare_public_bill_links l
        WHERE l.bill_id = p_bill_id
          AND l.revoked_at IS NULL
          AND l.expires_at > clock_timestamp()
    ) >= 20 THEN
        RAISE EXCEPTION
            'Too many active links for this bill'
            USING ERRCODE = '22023';
    END IF;

    v_token := pg_catalog.encode(
        extensions.gen_random_bytes(32),
        'hex'
    );

    v_hash := extensions.digest(
        pg_catalog.decode(v_token, 'hex'),
        'sha256'
    );

    INSERT INTO public.fairshare_public_bill_links (
        bill_id,
        token_hash,
        created_by
    )
    VALUES (
        p_bill_id,
        v_hash,
        v_actor
    );

    RETURN v_token;
END;
$function$;
COMMIT;
