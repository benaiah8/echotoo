-- Local only. Not applied to production.
-- Shared discovery eligibility. It does not read profiles, preferences, or
-- client-supplied proof of residence. The center is the discovery center a
-- later RPC passes in, not an author location.
--
-- One CASE expression hides ST_DWithin from the planner, so each mode has its
-- own SQL predicate. Call resolve_discovery_viewer once, then the predicate
-- for that mode, before ranking, pagination, and limits.
--
-- A local plan on seven rows with seq scans disabled showed the international
-- predicate inlined to an index scan on posts_discovery_point_gix. The same
-- plan kept a single Ethiopian OR on a sequential scan, because the legacy
-- arm has no point. Ethiopian discovery therefore has two predicates. A later
-- RPC should UNION ALL them so the verified arm can use the spatial index.
--
-- legacy: null pool, et_legacy, and verified Ethiopia. No radius.
-- ethiopia: null pool and et_legacy everywhere in Ethiopia; verified Ethiopia
--   must fall inside the radius. Other countries are out.
-- international: verified rows in the selected non-ET country and radius.
-- unset: no rows. Ethiopia is not a silent fallback.
--
-- Default radius is 50 km. Allowed radius is 5–100 km.
-- Rollback: DROP FUNCTION the four functions below. Do not change list RPCs
-- in this file.

CREATE OR REPLACE FUNCTION public.resolve_discovery_viewer(
  p_mode text,
  p_country_code text DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,
  p_radius_m integer DEFAULT NULL
)
RETURNS TABLE (
  mode text,
  country_code text,
  center geography(Point, 4326),
  radius_m integer
)
LANGUAGE plpgsql
STABLE
AS $function$
DECLARE
  v_mode text := lower(btrim(COALESCE(p_mode, '')));
  v_country text := NULLIF(upper(btrim(COALESCE(p_country_code, ''))), '');
  v_radius integer := p_radius_m;
  v_center geography(Point, 4326);
BEGIN
  IF v_mode NOT IN ('legacy', 'ethiopia', 'international', 'unset') THEN
    RAISE EXCEPTION 'discovery mode is invalid' USING ERRCODE = '22023';
  END IF;

  IF p_longitude IS NOT NULL OR p_latitude IS NOT NULL THEN
    IF p_longitude IS NULL OR p_latitude IS NULL
      OR p_latitude < -90 OR p_latitude > 90
      OR p_longitude < -180 OR p_longitude > 180 THEN
      RAISE EXCEPTION 'discovery center is invalid' USING ERRCODE = '22023';
    END IF;
    v_center := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;
  END IF;

  IF v_mode = 'legacy' OR v_mode = 'unset' THEN
    IF v_country IS NOT NULL OR v_center IS NOT NULL OR p_radius_m IS NOT NULL THEN
      RAISE EXCEPTION 'discovery identity is contradictory' USING ERRCODE = '22023';
    END IF;
    mode := v_mode;
    country_code := NULL;
    center := NULL;
    radius_m := NULL;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_center IS NULL THEN
    RAISE EXCEPTION 'discovery center is required' USING ERRCODE = '22023';
  END IF;
  IF v_radius IS NULL THEN
    v_radius := 50000;
  END IF;
  IF v_radius < 5000 OR v_radius > 100000 THEN
    RAISE EXCEPTION 'discovery radius is invalid' USING ERRCODE = '22023';
  END IF;

  IF v_mode = 'ethiopia' THEN
    IF v_country IS NOT NULL AND v_country <> 'ET' THEN
      RAISE EXCEPTION 'discovery identity is contradictory' USING ERRCODE = '22023';
    END IF;
    mode := 'ethiopia';
    country_code := 'ET';
    center := v_center;
    radius_m := v_radius;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_country IS NULL OR v_country !~ '^[A-Z]{2}$' OR v_country = 'ET' THEN
    RAISE EXCEPTION 'discovery country is invalid' USING ERRCODE = '22023';
  END IF;
  mode := 'international';
  country_code := v_country;
  center := v_center;
  radius_m := v_radius;
  RETURN NEXT;
END
$function$;

CREATE OR REPLACE FUNCTION public.post_matches_legacy_discovery(
  p_pool text,
  p_country_code text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT p_pool IS NULL
    OR p_pool = 'et_legacy'
    OR (p_pool = 'verified' AND p_country_code = 'ET');
$function$;

CREATE OR REPLACE FUNCTION public.post_matches_ethiopian_pool(
  p_pool text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT p_pool IS NULL OR p_pool = 'et_legacy';
$function$;

CREATE OR REPLACE FUNCTION public.post_matches_ethiopia_verified(
  p_pool text,
  p_country_code text,
  p_point geography,
  p_center geography,
  p_radius_m integer
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT p_pool = 'verified'
    AND p_country_code = 'ET'
    AND ST_DWithin(p_point, p_center, p_radius_m);
$function$;

CREATE OR REPLACE FUNCTION public.post_matches_international_discovery(
  p_pool text,
  p_country_code text,
  p_point geography,
  p_center geography,
  p_selected_country text,
  p_radius_m integer
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT p_pool = 'verified'
    AND p_country_code = p_selected_country
    AND ST_DWithin(p_point, p_center, p_radius_m);
$function$;

REVOKE ALL ON FUNCTION public.resolve_discovery_viewer(text, text, double precision, double precision, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_matches_legacy_discovery(text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_matches_ethiopian_pool(text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_matches_ethiopia_verified(text, text, geography, geography, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_matches_international_discovery(text, text, geography, geography, text, integer)
  FROM PUBLIC, anon, authenticated;

-- Server-owned release switch. A client mode, argument, or session setting
-- cannot turn this on. A later migration replaces the body with SELECT true.
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT false;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_active_discovery(
  p_mode text,
  p_country_code text DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,
  p_radius_m integer DEFAULT NULL
)
RETURNS TABLE (
  mode text,
  country_code text,
  center geography(Point, 4326),
  radius_m integer
)
LANGUAGE plpgsql
STABLE
AS $function$
DECLARE
  v_resolved record;
BEGIN
  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_resolved
  FROM public.resolve_discovery_viewer(
    p_mode, p_country_code, p_longitude, p_latitude, p_radius_m
  ) AS r;

  IF v_resolved.mode = 'international'
     AND NOT public.discovery_international_release_enabled() THEN
    RAISE EXCEPTION 'international discovery is not active'
      USING ERRCODE = '42501';
  END IF;

  mode := v_resolved.mode;
  country_code := v_resolved.country_code;
  center := v_resolved.center;
  radius_m := v_resolved.radius_m;
  RETURN NEXT;
END
$function$;

-- One candidate query for every discovery consumer. LANGUAGE sql so PostgreSQL
-- can inline the UNION ALL. A local plan showed this join at 24 ms with the
-- spatial index, versus 85 ms for EXISTS and a Function Scan for plpgsql.
CREATE OR REPLACE FUNCTION public.discovery_candidate_post_ids(
  p_mode text,
  p_country_code text,
  p_center geography,
  p_radius_m integer
)
RETURNS TABLE (id uuid)
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $function$
  SELECT p.id
  FROM public.posts p
  WHERE p_mode = 'legacy'
    AND public.post_matches_legacy_discovery(p.discovery_pool, p.discovery_country_code)
  UNION ALL
  SELECT p.id
  FROM public.posts p
  WHERE p_mode = 'ethiopia'
    AND public.post_matches_ethiopian_pool(p.discovery_pool)
  UNION ALL
  SELECT p.id
  FROM public.posts p
  WHERE p_mode = 'ethiopia'
    AND public.post_matches_ethiopia_verified(
      p.discovery_pool,
      p.discovery_country_code,
      p.discovery_point,
      p_center,
      p_radius_m
    )
  UNION ALL
  SELECT p.id
  FROM public.posts p
  WHERE p_mode = 'international'
    AND public.post_matches_international_discovery(
      p.discovery_pool,
      p.discovery_country_code,
      p.discovery_point,
      p_center,
      p_country_code,
      p_radius_m
    );
$function$;

REVOKE ALL ON FUNCTION public.discovery_international_release_enabled()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_active_discovery(text, text, double precision, double precision, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.discovery_candidate_post_ids(text, text, geography, integer)
  FROM PUBLIC, anon, authenticated;
