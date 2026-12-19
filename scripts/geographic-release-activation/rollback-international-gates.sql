-- Rollback only. Restores both gates to closed. Run the gate that must close.
-- Confirm from a new database session. A schema reload notification is not proof.

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT false;
$function$;

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT false;
$function$;
