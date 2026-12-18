-- Local only. Not applied to production.
-- Do not run this file until a geographic release explicitly includes it.
--
-- public.search_discovery_cities orders inside a CTE, then joins
-- geo_country_boundaries without repeating that order, so the top page
-- comes back unstable. A query such as "vegas" can list Honduras and
-- Venezuela before Las Vegas, Nevada.
--
-- This replacement keeps the same signature and grants.
-- A word prefix ("vegas" inside "Las Vegas") ranks with a name prefix.
-- The outer query repeats prefix, population, name, and geoname id.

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
      (
        p.name ILIKE btrim(p_query) || '%'
        OR p.ascii_name ILIKE btrim(p_query) || '%'
        OR p.name ILIKE '% ' || btrim(p_query) || '%'
        OR p.ascii_name ILIKE '% ' || btrim(p_query) || '%'
      ) AS prefix_match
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
    ON boundary.iso_a2 = matched.country_code
  ORDER BY matched.prefix_match DESC, matched.population DESC, matched.name ASC, matched.geoname_id ASC;
$function$;
