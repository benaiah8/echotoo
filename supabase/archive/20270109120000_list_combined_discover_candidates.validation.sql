-- Combined RPC validation (human-authorized). SELECT / RPC only.
-- No Vault secret, no destructive fixtures.
--
-- Preconditions: Combined migration applied in isolation (no db push).

SELECT
  to_regprocedure(
    'public.list_combined_discover_candidates(integer,text,text,date,date,integer)'
  ) IS NOT NULL AS combined_exists,
  has_function_privilege(
    'anon',
    'public.list_combined_discover_candidates(integer,text,text,date,date,integer)',
    'EXECUTE'
  ) AS anon_exec, -- false
  has_function_privilege(
    'authenticated',
    'public.list_combined_discover_candidates(integer,text,text,date,date,integer)',
    'EXECUTE'
  ) AS auth_exec; -- true

SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'list_combined_discover_candidates',
    'list_discover_pair_up_candidates',
    'list_open_plan_candidates'
  )
ORDER BY 1, 2;

-- As authenticated: bad window / garbage cursor → empty, error null.
-- SELECT public.list_combined_discover_candidates(10, NULL, NULL, NULL, NULL, 9);
-- SELECT public.list_combined_discover_candidates(10, 'not-a-cursor', NULL, NULL, NULL, 0);
-- page0 next_cursor: base64url JSON with v=4, sv/b/r/rel/tg/ft/t/i/k/ko, no box.
