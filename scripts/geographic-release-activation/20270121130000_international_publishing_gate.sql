-- Activation only. Do not apply until international discovery is already open
-- and the fresh-load reassignment check has been accepted.
-- A published non-Ethiopia place stays rejected until this body is SELECT true.
-- Rollback restores the closed constant. Confirm from a new database session.

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT true;
$function$;

COMMENT ON FUNCTION public.discovery_international_publishing_enabled() IS
  'Server-owned international publishing switch. Separate from discovery_international_release_enabled. Rollback restores the closed constant.';
