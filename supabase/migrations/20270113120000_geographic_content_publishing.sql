-- Local only. Not applied to production.
-- Trusted geographic publishing. The client sends a geo_places id.
-- Country, point, label, timezone, and pool are copied from that row.
-- International publication stays closed. A non-ET place may be stored
-- on a draft. A published row with a non-ET place is rejected.
-- Changing managed_publishing_cities does not update posts.
-- Activity venue text is not a column this file writes.

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT false;
$function$;

COMMENT ON FUNCTION public.discovery_international_publishing_enabled() IS
  'Separate from discovery_international_release_enabled. Both stay false until a later release.';

CREATE TABLE IF NOT EXISTS public.discovery_write_guard (
  pid integer PRIMARY KEY,
  armed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.discovery_write_guard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.discovery_write_guard FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.discovery_write_guard IS
  'Armed only by set_post_discovery_place for this backend process. Clients cannot insert.';

CREATE OR REPLACE FUNCTION public.posts_guard_discovery_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_changed boolean;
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

  IF coalesce(NEW.status, 'published') = 'published'
     AND NEW.discovery_pool = 'verified'
     AND NEW.discovery_country_code IS DISTINCT FROM 'ET'
     AND NOT public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'international publishing is not active'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS posts_guard_discovery_write ON public.posts;
CREATE TRIGGER posts_guard_discovery_write
  BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.posts_guard_discovery_write();

REVOKE ALL ON FUNCTION public.posts_guard_discovery_write()
  FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.set_post_discovery_place(uuid, integer);
CREATE OR REPLACE FUNCTION public.set_post_discovery_place(
  p_post_id uuid,
  p_place_id integer,
  p_wall_clock jsonb DEFAULT NULL,
  p_client_instants timestamptz[] DEFAULT NULL
)
RETURNS TABLE (
  post_id uuid,
  discovery_place_id integer,
  discovery_country_code text,
  discovery_label text,
  discovery_timezone text,
  discovery_pool text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_author uuid;
  v_status text;
  v_country text;
  v_label text;
  v_tz text;
  v_point geography(Point, 4326);
  v_dates jsonb := NULL;
  v_item jsonb;
  v_index integer := 0;
  v_instant timestamptz;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_post_id IS NULL OR p_place_id IS NULL THEN
    RAISE EXCEPTION 'Missing post or place' USING ERRCODE = '22023';
  END IF;

  SELECT p.author_id, coalesce(p.status, 'published')
    INTO v_author, v_status
  FROM public.posts p
  WHERE p.id = p_post_id;

  IF v_author IS NULL THEN
    RAISE EXCEPTION 'Post not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_author IS DISTINCT FROM v_actor
     AND NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT g.country_code, g.name, g.timezone, g.point
    INTO v_country, v_label, v_tz, v_point
  FROM public.geo_places g
  WHERE g.geoname_id = p_place_id;

  IF v_country IS NULL THEN
    RAISE EXCEPTION 'Unknown place' USING ERRCODE = '22023';
  END IF;

  IF v_status = 'published'
     AND v_country IS DISTINCT FROM 'ET'
     AND NOT public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'international publishing is not active'
      USING ERRCODE = '42501';
  END IF;

  IF p_wall_clock IS NOT NULL THEN
    v_dates := '[]'::jsonb;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_wall_clock) AS wall(value)
    LOOP
      v_index := v_index + 1;
      IF p_client_instants IS NOT NULL THEN
        PERFORM public.reject_inconsistent_event_instant(
          p_place_id,
          (v_item ->> 'year')::integer,
          (v_item ->> 'month')::integer,
          (v_item ->> 'day')::integer,
          (v_item ->> 'hours')::integer,
          (v_item ->> 'minutes')::integer,
          p_client_instants[v_index]
        );
      END IF;
      v_instant := public.schedule_event_in_place(
        p_place_id,
        (v_item ->> 'year')::integer,
        (v_item ->> 'month')::integer,
        (v_item ->> 'day')::integer,
        (v_item ->> 'hours')::integer,
        (v_item ->> 'minutes')::integer
      );
      v_dates := v_dates || to_jsonb(v_instant);
    END LOOP;
  END IF;

  INSERT INTO public.discovery_write_guard (pid)
  VALUES (pg_backend_pid())
  ON CONFLICT (pid) DO UPDATE SET armed_at = now();

  UPDATE public.posts
  SET discovery_place_id = p_place_id,
      discovery_country_code = v_country,
      discovery_point = v_point,
      discovery_label = v_label,
      discovery_timezone = v_tz,
      discovery_pool = 'verified',
      selected_dates = COALESCE(v_dates, selected_dates),
      updated_at = now()
  WHERE id = p_post_id;

  DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

  post_id := p_post_id;
  discovery_place_id := p_place_id;
  discovery_country_code := v_country;
  discovery_label := v_label;
  discovery_timezone := v_tz;
  discovery_pool := 'verified';
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_post_discovery_place(uuid, integer, jsonb, timestamptz[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_post_discovery_place(uuid, integer, jsonb, timestamptz[])
  TO authenticated;

CREATE OR REPLACE FUNCTION public.get_managed_publishing_city(p_user_id uuid)
RETURNS TABLE (
  user_id uuid,
  publishing_place_id integer,
  name text,
  admin1_name text,
  country_code text,
  timezone text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing account' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT c.user_id, c.publishing_place_id, g.name, g.admin1_name,
         g.country_code, g.timezone
  FROM public.managed_publishing_cities c
  JOIN public.geo_places g ON g.geoname_id = c.publishing_place_id
  WHERE c.user_id = p_user_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_managed_publishing_city(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_managed_publishing_city(uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.set_managed_publishing_city(
  p_user_id uuid,
  p_place_id integer
)
RETURNS TABLE (
  user_id uuid,
  publishing_place_id integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT public.is_report_reviewer() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_place_id IS NULL THEN
    RAISE EXCEPTION 'Missing account or place' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.user_id = p_user_id AND pr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Target user profile not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.geo_places g WHERE g.geoname_id = p_place_id
  ) THEN
    RAISE EXCEPTION 'Unknown place' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.managed_publishing_cities AS city (user_id, publishing_place_id)
  VALUES (p_user_id, p_place_id)
  ON CONFLICT ON CONSTRAINT managed_publishing_cities_pkey DO UPDATE
    SET publishing_place_id = EXCLUDED.publishing_place_id,
        updated_at = now();

  INSERT INTO public.admin_post_action_audit (
    action, target_post_id, actor_user_id, metadata
  ) VALUES (
    'set_publishing_city',
    NULL,
    v_actor,
    jsonb_build_object('user_id', p_user_id, 'publishing_place_id', p_place_id)
  );

  user_id := p_user_id;
  publishing_place_id := p_place_id;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_managed_publishing_city(uuid, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_managed_publishing_city(uuid, integer)
  TO authenticated;

ALTER TABLE public.admin_post_action_audit
  DROP CONSTRAINT IF EXISTS admin_post_action_audit_action_check;
ALTER TABLE public.admin_post_action_audit
  ADD CONSTRAINT admin_post_action_audit_action_check CHECK (
    action = ANY (
      ARRAY[
        'transfer_ownership'::text,
        'delete_post'::text,
        'edit_post'::text,
        'set_publishing_city'::text
      ]
    )
  );
