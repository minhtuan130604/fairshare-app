\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database()<>'fairshare_r42_replay' OR current_user<>'supabase_admin' THEN RAISE EXCEPTION 'Wrong financial rollback verification target'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('a4400000-0000-0000-0000-000000000011','a4400000-0000-0000-0000-000000000012')) OR EXISTS (SELECT 1 FROM public.bills WHERE id='r44-financial-bill') OR EXISTS (SELECT 1 FROM public.bill_shares WHERE id='00000000-0000-0000-0000-000000000011') OR EXISTS (SELECT 1 FROM public.profiles WHERE id='a4400000-0000-0000-0000-000000000011') THEN RAISE EXCEPTION 'Financial test rollback left fixture state'; END IF;
END $$;
SELECT 'r44_financial_rollback_pass' AS result;
