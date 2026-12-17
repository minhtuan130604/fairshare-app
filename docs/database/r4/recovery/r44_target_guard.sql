DO $guard$
BEGIN
  IF current_database() <> 'fairshare_r42_replay' THEN
    RAISE EXCEPTION 'Unexpected R4.4 target database';
  END IF;
  IF to_regclass('public.bills') IS NOT NULL OR to_regnamespace('fairshare_private') IS NOT NULL THEN
    RAISE EXCEPTION 'Application baseline already exists; refusing baseline replay';
  END IF;
  IF to_regnamespace('auth') IS NULL OR to_regnamespace('storage') IS NULL OR to_regnamespace('realtime') IS NULL THEN
    RAISE EXCEPTION 'Restored Supabase platform schemas are required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'Supabase API roles are required';
  END IF;
END
$guard$;
SELECT current_user AS effective_role, current_database() AS target_database;
