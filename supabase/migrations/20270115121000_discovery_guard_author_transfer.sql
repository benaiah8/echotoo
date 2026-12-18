-- Unapplied. Does not change the deployed guard file.
-- The deployed guard rejects every update of a published non-ET post while
-- international publishing is closed, including an author-only transfer.
-- This replacement still rejects a new international publication and any
-- change to the geographic columns. An ownership update that leaves those
-- columns and the schedule untouched is allowed.

CREATE OR REPLACE FUNCTION public.posts_guard_discovery_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_changed boolean;
  v_publishing boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_changed := NEW.discovery_place_id IS NOT NULL
      OR NEW.discovery_country_code IS NOT NULL
      OR NEW.discovery_point IS NOT NULL
      OR NEW.discovery_label IS NOT NULL
      OR NEW.discovery_timezone IS NOT NULL
      OR NEW.discovery_pool IS NOT NULL;
  ELSE
    v_changed := NEW.discovery_place_id IS DISTINCT FROM OLD.discovery_place_id
      OR NEW.discovery_country_code IS DISTINCT FROM OLD.discovery_country_code
      OR NEW.discovery_point IS DISTINCT FROM OLD.discovery_point
      OR NEW.discovery_label IS DISTINCT FROM OLD.discovery_label
      OR NEW.discovery_timezone IS DISTINCT FROM OLD.discovery_timezone
      OR NEW.discovery_pool IS DISTINCT FROM OLD.discovery_pool;
  END IF;

  IF v_changed AND NOT EXISTS (
    SELECT 1
    FROM public.discovery_write_guard g
    WHERE g.pid = pg_backend_pid()
  ) THEN
    RAISE EXCEPTION 'discovery fields are server-managed'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.discovery_pool = 'verified'
     AND NEW.selected_dates IS DISTINCT FROM OLD.selected_dates
     AND NOT EXISTS (
       SELECT 1 FROM public.discovery_write_guard g WHERE g.pid = pg_backend_pid()
     ) THEN
    RAISE EXCEPTION 'event schedule is server-managed'
      USING ERRCODE = '42501';
  END IF;

  v_publishing := TG_OP = 'INSERT'
    OR coalesce(OLD.status, '') IS DISTINCT FROM 'published'
    OR v_changed;
  IF coalesce(NEW.status, 'published') = 'published'
     AND NEW.discovery_pool = 'verified'
     AND NEW.discovery_country_code IS DISTINCT FROM 'ET'
     AND v_publishing
     AND NOT public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'international publishing is not active'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.posts_guard_discovery_write()
  FROM PUBLIC, anon, authenticated;
