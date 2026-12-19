-- Not applied. Deploy only through scripts/apply-search-discovery-cities-plan.ps1.
-- Do not include this file in a full database push.
--
-- Authenticated city search times out at the role statement_timeout of 8s.
-- The deployed body OR-combines a name prefix with
-- geo_place_lookup_text(...) ILIKE '%' || query || '%'.
-- pg_trgm cannot index a pattern shorter than 3 characters, so a
-- two-character search becomes a sequential scan of geo_places and a sort.
-- A three-character pattern such as "vegas" already uses the existing GIN
-- indexes. This replacement does not add an index and does not change
-- statement_timeout.
--
-- Prefix and word-prefix matches stay on geo_places_name_trgm and
-- geo_places_ascii_trgm. When those matches already fill the requested
-- page, the substring scan does not run. A needle of 3 or more characters
-- still searches alternate names through geo_places_lookup_trgm, and those
-- rows still sort after prefix matches.
-- A two-character needle keeps leading and word prefixes only. A
-- two-character match in the middle of a word cannot use pg_trgm, and
-- scanning every alternate name for it is the timeout.
--
-- Signature, grants, result columns, limit cap (20), and
-- prefix-then-population ordering stay as deployed.
-- Rollback is CREATE OR REPLACE of the body in
-- 20270114120000_discovery_city_search_order.sql. No index or grant to undo.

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
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_raw text := btrim(p_query);
  v_norm text := lower(v_raw);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 20);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_need integer;
  v_prefix_count integer;
BEGIN
  IF v_raw IS NULL OR char_length(v_raw) < 2 OR char_length(v_raw) > 40 THEN
    RETURN;
  END IF;
  v_need := v_limit + v_offset;

  -- A single OR of a prefix and a word prefix is planned as a sequential
  -- scan. Each pattern stays on its own GIN index, then UNION dedupes.
  SELECT count(*)::integer INTO v_prefix_count
  FROM (
    SELECT p.geoname_id
    FROM public.geo_places p
    WHERE p.name ILIKE v_raw || '%'
       OR p.ascii_name ILIKE v_raw || '%'
    UNION
    SELECT p.geoname_id
    FROM public.geo_places p
    WHERE p.name ILIKE '% ' || v_raw || '%'
       OR p.ascii_name ILIKE '% ' || v_raw || '%'
    LIMIT v_need
  ) prefix_probe;

  IF v_prefix_count >= v_need OR char_length(v_norm) < 3 THEN
    RETURN QUERY EXECUTE $page$
      WITH matched AS (
        SELECT
          p.geoname_id,
          p.name,
          p.admin1_name,
          p.country_code,
          p.timezone,
          p.population,
          p.point,
          p.alternate_names
        FROM (
          SELECT
            p.geoname_id, p.name, p.admin1_name, p.country_code, p.timezone,
            p.population, p.point, p.alternate_names
          FROM public.geo_places p
          WHERE p.name ILIKE $1 OR p.ascii_name ILIKE $1
          UNION
          SELECT
            p.geoname_id, p.name, p.admin1_name, p.country_code, p.timezone,
            p.population, p.point, p.alternate_names
          FROM public.geo_places p
          WHERE p.name ILIKE $2 OR p.ascii_name ILIKE $2
        ) p
        ORDER BY p.population DESC, p.name ASC, p.geoname_id ASC
        LIMIT $3
      )
      SELECT
        matched.geoname_id,
        matched.name,
        matched.admin1_name,
        matched.country_code,
        boundary.name,
        matched.timezone,
        ST_Y(matched.point::geometry),
        ST_X(matched.point::geometry),
        (
          SELECT alt
          FROM unnest(matched.alternate_names) AS alt
          WHERE lower(alt) LIKE $4
          ORDER BY char_length(alt), alt
          LIMIT 1
        )
      FROM matched
      LEFT JOIN public.geo_country_boundaries boundary
        ON boundary.iso_a2 = matched.country_code
      ORDER BY matched.population DESC, matched.name ASC, matched.geoname_id ASC
      OFFSET $5
      LIMIT $6
    $page$
    USING v_raw || '%', '% ' || v_raw || '%', v_need, v_norm || '%', v_offset, v_limit;
    RETURN;
  END IF;

  RETURN QUERY EXECUTE $page$
    WITH prefix AS (
      SELECT
        p.geoname_id,
        p.name,
        p.admin1_name,
        p.country_code,
        p.timezone,
        p.population,
        p.point,
        p.alternate_names,
        true AS prefix_match
      FROM (
        SELECT
          p.geoname_id, p.name, p.admin1_name, p.country_code, p.timezone,
          p.population, p.point, p.alternate_names
        FROM public.geo_places p
        WHERE p.name ILIKE $1 OR p.ascii_name ILIKE $1
        UNION
        SELECT
          p.geoname_id, p.name, p.admin1_name, p.country_code, p.timezone,
          p.population, p.point, p.alternate_names
        FROM public.geo_places p
        WHERE p.name ILIKE $2 OR p.ascii_name ILIKE $2
      ) p
    ),
    alias AS (
      SELECT
        p.geoname_id,
        p.name,
        p.admin1_name,
        p.country_code,
        p.timezone,
        p.population,
        p.point,
        p.alternate_names,
        false AS prefix_match
      FROM public.geo_places p
      WHERE public.geo_place_lookup_text(p.name, p.ascii_name, p.alternate_names) ILIKE $3
        AND NOT (
          p.name ILIKE $1
          OR p.ascii_name ILIKE $1
          OR p.name ILIKE $2
          OR p.ascii_name ILIKE $2
        )
      ORDER BY p.population DESC, p.name ASC, p.geoname_id ASC
      LIMIT $4
    ),
    matched AS (
      SELECT * FROM prefix
      UNION ALL
      SELECT * FROM alias
    )
    SELECT
      matched.geoname_id,
      matched.name,
      matched.admin1_name,
      matched.country_code,
      boundary.name,
      matched.timezone,
      ST_Y(matched.point::geometry),
      ST_X(matched.point::geometry),
      (
        SELECT alt
        FROM unnest(matched.alternate_names) AS alt
        WHERE lower(alt) LIKE $5
        ORDER BY char_length(alt), alt
        LIMIT 1
      )
    FROM matched
    LEFT JOIN public.geo_country_boundaries boundary
      ON boundary.iso_a2 = matched.country_code
    ORDER BY matched.prefix_match DESC, matched.population DESC, matched.name ASC, matched.geoname_id ASC
    OFFSET $6
    LIMIT $7
  $page$
  USING v_raw || '%', '% ' || v_raw || '%', '%' || v_norm || '%', v_need, v_norm || '%', v_offset, v_limit;
END
$function$;
