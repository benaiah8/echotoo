-- Local only. Not applied to production.
-- City search, city selection, approximate resolution, and the signed-in
-- user's private discovery preference. Tables stay revoked. International
-- discovery remains disabled by discovery_international_release_enabled().

CREATE OR REPLACE FUNCTION public.geo_place_lookup_text(
  p_name text,
  p_ascii text,
  p_alternate text[]
)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT lower(coalesce(p_name, ''))
    || ' ' || lower(coalesce(p_ascii, ''))
    || ' ' || lower(coalesce(array_to_string(p_alternate, ' '), ''));
$function$;

CREATE INDEX IF NOT EXISTS geo_places_lookup_trgm
  ON public.geo_places USING gin (
    public.geo_place_lookup_text(name, ascii_name, alternate_names) gin_trgm_ops
  );

DROP FUNCTION IF EXISTS public.search_discovery_cities(text, integer, integer);

CREATE OR REPLACE FUNCTION public.search_discovery_cities(
  p_query text,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  geoname_id integer,
  name text,
  admin1_name text,
  country_code text,
  country_name text,
  timezone text,
  latitude double precision,
  longitude double precision,
  matched_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH matched AS (
    SELECT
      p.geoname_id,
      p.name,
      p.admin1_name,
      p.country_code,
      p.timezone,
      p.population,
      p.point,
      p.alternate_names,
      (p.name ILIKE btrim(p_query) || '%' OR p.ascii_name ILIKE btrim(p_query) || '%') AS prefix_match
    FROM public.geo_places p
    WHERE char_length(btrim(COALESCE(p_query, ''))) BETWEEN 2 AND 40
      AND (
        p.name ILIKE btrim(p_query) || '%'
        OR p.ascii_name ILIKE btrim(p_query) || '%'
        OR public.geo_place_lookup_text(p.name, p.ascii_name, p.alternate_names)
          ILIKE '%' || lower(btrim(p_query)) || '%'
      )
    ORDER BY prefix_match DESC, p.population DESC, p.name ASC, p.geoname_id ASC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 20)
    OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  )
  SELECT
    matched.geoname_id,
    matched.name,
    matched.admin1_name,
    matched.country_code,
    boundary.name AS country_name,
    matched.timezone,
    ST_Y(matched.point::geometry) AS latitude,
    ST_X(matched.point::geometry) AS longitude,
    (
      SELECT alt
      FROM unnest(matched.alternate_names) AS alt
      WHERE lower(alt) LIKE lower(btrim(p_query)) || '%'
      ORDER BY char_length(alt), alt
      LIMIT 1
    ) AS matched_name
  FROM matched
  LEFT JOIN public.geo_country_boundaries boundary
    ON boundary.iso_a2 = matched.country_code;
$function$;

CREATE OR REPLACE FUNCTION public.get_discovery_city(p_geoname_id integer)
RETURNS TABLE (
  geoname_id integer,
  name text,
  admin1_name text,
  country_code text,
  timezone text,
  latitude double precision,
  longitude double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    p.geoname_id,
    p.name,
    p.admin1_name,
    p.country_code,
    p.timezone,
    ST_Y(p.point::geometry),
    ST_X(p.point::geometry)
  FROM public.geo_places p
  WHERE p.geoname_id = p_geoname_id;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_discovery_location(
  p_longitude double precision,
  p_latitude double precision
)
RETURNS TABLE (
  country_code text,
  country_confidence text,
  geoname_id integer,
  name text,
  admin1_name text,
  timezone text,
  distance_m integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_point geography(Point, 4326);
  v_country text;
  v_confidence text;
  v_country_count integer;
  v_coast_count integer;
  v_place integer;
  v_name text;
  v_admin text;
  v_timezone text;
  v_distance integer;
BEGIN
  IF p_longitude IS NULL OR p_latitude IS NULL
     OR p_latitude < -90 OR p_latitude > 90
     OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'discovery center is invalid' USING ERRCODE = '22023';
  END IF;
  v_point := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;

  SELECT count(*)::integer, min(b.iso_a2)
  INTO v_country_count, v_country
  FROM public.geo_country_boundaries b
  WHERE ST_Covers(b.boundary, v_point::geometry);

  IF v_country_count = 1 THEN
    v_confidence := 'polygon';
  ELSE
    SELECT count(*)::integer, min(b.iso_a2)
    INTO v_coast_count, v_country
    FROM public.geo_country_boundaries b
    WHERE ST_DWithin(b.boundary::geography, v_point, 10000);
    IF v_country_count = 0 AND v_coast_count = 1 THEN
      v_confidence := 'coast';
    ELSE
      v_confidence := 'none';
      v_country := NULL;
    END IF;
  END IF;

  SELECT p.geoname_id, p.name, p.admin1_name, p.timezone,
         round(ST_Distance(p.point, v_point))::integer
  INTO v_place, v_name, v_admin, v_timezone, v_distance
  FROM public.geo_places p
  ORDER BY p.point <-> v_point
  LIMIT 1;

  IF v_distance IS NULL OR v_distance > 100000 THEN
    v_place := NULL;
    v_name := NULL;
    v_admin := NULL;
    v_timezone := NULL;
    v_distance := NULL;
  END IF;

  country_code := v_country;
  country_confidence := v_confidence;
  geoname_id := v_place;
  name := v_name;
  admin1_name := v_admin;
  timezone := v_timezone;
  distance_m := v_distance;
  RETURN NEXT;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_my_discovery_preference()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'origin', pref.origin,
      'mode', pref.mode,
      'country_code', pref.country_code,
      'place_id', pref.place_id,
      'radius_m', pref.radius_m,
      'home_place_id', pref.home_place_id,
      'timezone', pref.timezone,
      'center_accuracy_m', pref.center_accuracy_m,
      'latitude', ST_Y(pref.center::geometry),
      'longitude', ST_X(pref.center::geometry)
    )
    FROM public.user_discovery_preferences pref
    WHERE pref.user_id = v_uid
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.set_my_discovery_preference(
  p_mode text,
  p_country_code text,
  p_place_id integer,
  p_longitude double precision,
  p_latitude double precision,
  p_radius_m integer,
  p_timezone text,
  p_accuracy_m integer,
  p_home_place_id integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_mode text := lower(btrim(COALESCE(p_mode, '')));
  v_country text := NULLIF(upper(btrim(COALESCE(p_country_code, ''))), '');
  v_center geography(Point, 4326);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF v_mode NOT IN ('auto', 'manual') THEN
    RAISE EXCEPTION 'discovery preference is invalid' USING ERRCODE = '22023';
  END IF;
  IF p_radius_m < 5000 OR p_radius_m > 100000 THEN
    RAISE EXCEPTION 'discovery radius is invalid' USING ERRCODE = '22023';
  END IF;
  IF p_longitude IS NULL OR p_latitude IS NULL
     OR p_latitude < -90 OR p_latitude > 90
     OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'discovery center is invalid' USING ERRCODE = '22023';
  END IF;
  IF v_country IS NULL OR v_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'discovery country is invalid' USING ERRCODE = '22023';
  END IF;
  IF p_place_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.geo_places WHERE geoname_id = p_place_id AND country_code = v_country
  ) THEN
    RAISE EXCEPTION 'discovery city is invalid' USING ERRCODE = '22023';
  END IF;
  IF p_home_place_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.geo_places WHERE geoname_id = p_home_place_id
  ) THEN
    RAISE EXCEPTION 'home city is invalid' USING ERRCODE = '22023';
  END IF;
  v_center := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;
  INSERT INTO public.user_discovery_preferences (
    user_id, origin, mode, country_code, place_id, center, radius_m,
    home_place_id, timezone, center_accuracy_m, center_updated_at
  ) VALUES (
    v_uid, 'chosen', v_mode, v_country, p_place_id, v_center, p_radius_m,
    p_home_place_id, p_timezone, p_accuracy_m, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    origin = 'chosen',
    mode = EXCLUDED.mode,
    country_code = EXCLUDED.country_code,
    place_id = EXCLUDED.place_id,
    center = EXCLUDED.center,
    radius_m = EXCLUDED.radius_m,
    home_place_id = EXCLUDED.home_place_id,
    timezone = EXCLUDED.timezone,
    center_accuracy_m = EXCLUDED.center_accuracy_m,
    center_updated_at = now(),
    updated_at = now();
  RETURN public.get_my_discovery_preference();
END
$function$;

REVOKE ALL ON FUNCTION public.geo_place_lookup_text(text, text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_discovery_cities(text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_discovery_city(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_discovery_location(double precision, double precision) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_discovery_preference() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.search_discovery_cities(text, integer, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_discovery_city(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_discovery_location(double precision, double precision) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_discovery_preference() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer) TO authenticated;
