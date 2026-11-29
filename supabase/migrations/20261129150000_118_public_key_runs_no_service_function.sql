-- 118: the public key (it is in the site's code, anyone has it) runs no function that works with the owner's rights.
-- Found 29.11.2026: the restore of 28.11 into the own server had added the default rights for the public key on top of
-- the original ones, and the admin, billing and memory functions answered anybody from the internet. The rights were
-- put back from the original dump that day; this migration keeps it closed in every database built from here.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS f FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prorettype <> 'pg_catalog.trigger'::regtype
      AND has_function_privilege('anon', p.oid, 'execute')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.f);
  END LOOP;
END $$;

-- The report of costs by person was open to people from the start (040 took away only PUBLIC): it is for the service.
REVOKE ALL ON FUNCTION public.get_memory_lifecycle_cost_by_users(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_memory_lifecycle_cost_by_users(timestamptz) TO service_role;
REVOKE ALL ON public.v_analytics_memory_lifecycle_cost_by_user FROM PUBLIC, anon, authenticated;
