-- Activation only. Do not apply until the release checkpoint.
-- Replaces the server-owned discovery gate. Callers keep their existing bodies.
-- A client argument cannot turn this on. Rollback restores the closed constant.
-- Because this function is IMMUTABLE SQL, a pooled backend can keep a plan
-- that still sees false. NOTIFY pgrst, 'reload schema' is not proof.
-- Confirm with a new database session after the reload.

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT true;
$function$;

COMMENT ON FUNCTION public.discovery_international_release_enabled() IS
  'Server-owned international discovery switch. Replaced for the global release. Rollback restores the closed constant.';
