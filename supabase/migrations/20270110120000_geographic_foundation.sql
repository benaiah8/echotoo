-- LOCAL ONLY. Do not apply without an explicit deploy step.
-- L5.1 geographic foundation. Additive and inert.
--
-- Does not read or write existing rows. Does not classify historical posts.
-- Does not alter public.locations, feed RPCs, People RPCs, tag catalog,
-- interest preferences, RLS on existing tables, or the admin audit check.
-- Does not add extensions. Production already has PostGIS 3.3.7 and
-- pg_trgm. This file assumes both are installed.
--
-- Locking: nullable ADD COLUMN with no default is metadata-only on
-- Postgres 11+. New indexes are on empty tables, or on posts (~790 rows).
-- CREATE INDEX is not CONCURRENTLY because migrations run in a transaction.
-- Expect a short lock on posts while those two partial indexes build.
--
-- Rollback, only after confirming nothing reads these objects:
--   ALTER TABLE public.posts
--     DROP CONSTRAINT IF EXISTS posts_discovery_pool_shape_ck,
--     DROP CONSTRAINT IF EXISTS posts_discovery_country_ck,
--     DROP CONSTRAINT IF EXISTS posts_discovery_timezone_ck,
--     DROP CONSTRAINT IF EXISTS posts_discovery_point_ck;
--   DROP INDEX IF EXISTS public.posts_discovery_point_gix;
--   DROP INDEX IF EXISTS public.posts_discovery_country_idx;
--   ALTER TABLE public.posts
--     DROP COLUMN IF EXISTS discovery_place_id,
--     DROP COLUMN IF EXISTS discovery_country_code,
--     DROP COLUMN IF EXISTS discovery_point,
--     DROP COLUMN IF EXISTS discovery_label,
--     DROP COLUMN IF EXISTS discovery_timezone,
--     DROP COLUMN IF EXISTS discovery_pool;
--   DROP TABLE IF EXISTS public.geo_tag_scopes;
--   DROP TABLE IF EXISTS public.managed_publishing_cities;
--   DROP TABLE IF EXISTS public.user_discovery_preferences;
--   DROP TABLE IF EXISTS public.geo_country_boundaries;
--   DROP TABLE IF EXISTS public.geo_places;
--   DROP TABLE IF EXISTS public.geo_admin1_regions;
-- Do not drop PostGIS, pg_trgm, or public.locations.

-- ---------------------------------------------------------------------------
-- Admin-1 names (GeoNames admin1CodesASCII.txt). Loaded before cities.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.geo_admin1_regions (
  country_code text NOT NULL,
  admin1_code text NOT NULL,
  name text NOT NULL,
  ascii_name text NOT NULL,
  source_revision text NOT NULL,
  PRIMARY KEY (country_code, admin1_code),
  CONSTRAINT geo_admin1_regions_country_ck CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT geo_admin1_regions_code_ck CHECK (char_length(admin1_code) BETWEEN 1 AND 20)
);

COMMENT ON TABLE public.geo_admin1_regions IS
  'GeoNames admin1 names. Reference data. Not a user location. No client grants.';

-- ---------------------------------------------------------------------------
-- Populated places (GeoNames cities500). geoname_id is the stable key.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.geo_places (
  geoname_id integer PRIMARY KEY,
  name text NOT NULL,
  ascii_name text NOT NULL,
  alternate_names text[] NOT NULL DEFAULT '{}'::text[],
  country_code text NOT NULL,
  admin1_code text,
  admin1_name text,
  point geography(Point, 4326) NOT NULL,
  population bigint NOT NULL DEFAULT 0,
  timezone text NOT NULL,
  source_revision text NOT NULL,
  source_date date,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT geo_places_country_ck CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT geo_places_population_ck CHECK (population >= 0),
  CONSTRAINT geo_places_timezone_ck CHECK (
    timezone ~ '^[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)+$'
    OR timezone = 'UTC'
  ),
  CONSTRAINT geo_places_point_ck CHECK (
    ST_Y(point::geometry) BETWEEN -90 AND 90
    AND ST_X(point::geometry) BETWEEN -180 AND 180
  ),
  CONSTRAINT geo_places_alternate_names_ck CHECK (
    cardinality(alternate_names) <= 20
  ),
  CONSTRAINT geo_places_admin1_fk
    FOREIGN KEY (country_code, admin1_code)
    REFERENCES public.geo_admin1_regions (country_code, admin1_code)
    ON DELETE RESTRICT
);

COMMENT ON TABLE public.geo_places IS
  'GeoNames cities500 populated places. City centroid, not a user GPS fix. Refresh by geoname_id upsert. Do not delete a row a post still references.';

CREATE INDEX IF NOT EXISTS geo_places_point_gix
  ON public.geo_places USING gist (point);

CREATE INDEX IF NOT EXISTS geo_places_country_name_idx
  ON public.geo_places (country_code, name);

-- pg_trgm is already installed on production. This block does not add it.
-- Qualify the operator class so search_path cannot hide it.
DO $$
DECLARE
  op_schema text;
BEGIN
  SELECT n.nspname INTO op_schema
  FROM pg_opclass o
  JOIN pg_namespace n ON n.oid = o.opcnamespace
  WHERE o.opcname = 'gin_trgm_ops'
  ORDER BY n.nspname
  LIMIT 1;

  IF op_schema IS NULL THEN
    RAISE EXCEPTION 'gin_trgm_ops is not installed; pg_trgm is required and this migration does not add extensions';
  END IF;

  EXECUTE format(
    'CREATE INDEX IF NOT EXISTS geo_places_name_trgm ON public.geo_places USING gin (name %I.gin_trgm_ops)',
    op_schema
  );
  EXECUTE format(
    'CREATE INDEX IF NOT EXISTS geo_places_ascii_trgm ON public.geo_places USING gin (ascii_name %I.gin_trgm_ops)',
    op_schema
  );
END $$;

-- ---------------------------------------------------------------------------
-- Country boundaries (Natural Earth admin-0). Multipolygon covers islands.
-- Import must ST_MakeValid and ST_Multi before insert. This check rejects
-- anything still invalid. No client grants.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.geo_country_boundaries (
  iso_a2 text PRIMARY KEY,
  name text NOT NULL,
  boundary geometry(MultiPolygon, 4326) NOT NULL,
  source_revision text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT geo_country_boundaries_iso_ck CHECK (iso_a2 ~ '^[A-Z]{2}$'),
  CONSTRAINT geo_country_boundaries_valid_ck CHECK (ST_IsValid(boundary))
);

COMMENT ON TABLE public.geo_country_boundaries IS
  'Natural Earth country polygons for point-in-country. Not a city boundary and not a user location.';

CREATE INDEX IF NOT EXISTS geo_country_boundaries_gix
  ON public.geo_country_boundaries USING gist (boundary);

-- ---------------------------------------------------------------------------
-- Private discovery preferences. No rows in this phase. No client access.
-- The center is a rounded browsing point, never a public profile column.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_discovery_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  origin text NOT NULL,
  mode text NOT NULL,
  country_code text,
  place_id integer REFERENCES public.geo_places (geoname_id) ON DELETE RESTRICT,
  center geography(Point, 4326),
  radius_m integer NOT NULL DEFAULT 50000,
  home_place_id integer REFERENCES public.geo_places (geoname_id) ON DELETE RESTRICT,
  timezone text,
  center_accuracy_m integer,
  center_updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_discovery_preferences_origin_ck
    CHECK (origin IN ('legacy_addis', 'chosen')),
  CONSTRAINT user_discovery_preferences_mode_ck
    CHECK (mode IN ('auto', 'manual')),
  CONSTRAINT user_discovery_preferences_country_ck
    CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT user_discovery_preferences_radius_ck
    CHECK (radius_m BETWEEN 5000 AND 100000),
  CONSTRAINT user_discovery_preferences_accuracy_ck
    CHECK (center_accuracy_m IS NULL OR center_accuracy_m >= 0),
  CONSTRAINT user_discovery_preferences_timezone_ck CHECK (
    timezone IS NULL
    OR timezone ~ '^[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)+$'
    OR timezone = 'UTC'
  ),
  CONSTRAINT user_discovery_preferences_center_ck CHECK (
    center IS NULL
    OR (
      ST_Y(center::geometry) BETWEEN -90 AND 90
      AND ST_X(center::geometry) BETWEEN -180 AND 180
    )
  )
);

COMMENT ON TABLE public.user_discovery_preferences IS
  'Private browsing location. RPC-only once readers exist. Not populated in L5.1. Center is not a residence and is not on profiles.';

-- ---------------------------------------------------------------------------
-- Editorial publishing city for a managed account. Not the operator's GPS.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.managed_publishing_cities (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  publishing_place_id integer NOT NULL
    REFERENCES public.geo_places (geoname_id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.managed_publishing_cities IS
  'Editorial default city for a managed account. Changing this row does not move existing posts. Not the account operator physical location.';

-- ---------------------------------------------------------------------------
-- Future tag availability. Empty. Tokens stay global; this table only scopes
-- where a token is suggested. Not read by the catalog in this phase.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.geo_tag_scopes (
  tag text NOT NULL,
  scope_kind text NOT NULL,
  scope_code text NOT NULL DEFAULT '',
  PRIMARY KEY (tag, scope_kind, scope_code),
  CONSTRAINT geo_tag_scopes_tag_ck CHECK (
    tag ~ '^[a-z0-9][a-z0-9 _-]{0,23}$'
  ),
  CONSTRAINT geo_tag_scopes_kind_ck CHECK (
    scope_kind IN ('global', 'country', 'admin1', 'place')
  )
);

COMMENT ON TABLE public.geo_tag_scopes IS
  'Geographic availability for an existing tag token. No rows and no catalog reads in L5.1.';

-- ---------------------------------------------------------------------------
-- Nullable post geography. Existing rows stay NULL (unclassified).
-- A NULL pool cannot carry a partial place. CHECK treats NULL as passing,
-- so the unclassified branch must require every geographic field to be NULL.
-- et_legacy is only that flag. verified requires a complete place.
-- No trigger copies profile or preference data onto posts.
-- Activity location_name / location_url are untouched.
-- discovery_point is the content place (city centroid), never a device fix.
-- ---------------------------------------------------------------------------
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS discovery_place_id integer
    REFERENCES public.geo_places (geoname_id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS discovery_country_code text,
  ADD COLUMN IF NOT EXISTS discovery_point geography(Point, 4326),
  ADD COLUMN IF NOT EXISTS discovery_label text,
  ADD COLUMN IF NOT EXISTS discovery_timezone text,
  ADD COLUMN IF NOT EXISTS discovery_pool text;

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_discovery_pool_shape_ck;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_discovery_pool_shape_ck CHECK (
    (
      discovery_pool IS NULL
      AND discovery_place_id IS NULL
      AND discovery_country_code IS NULL
      AND discovery_point IS NULL
      AND discovery_label IS NULL
      AND discovery_timezone IS NULL
    )
    OR (
      discovery_pool = 'et_legacy'
      AND discovery_place_id IS NULL
      AND discovery_country_code IS NULL
      AND discovery_point IS NULL
      AND discovery_label IS NULL
      AND discovery_timezone IS NULL
    )
    OR (
      discovery_pool = 'verified'
      AND discovery_place_id IS NOT NULL
      AND discovery_country_code IS NOT NULL
      AND discovery_point IS NOT NULL
      AND discovery_timezone IS NOT NULL
      AND discovery_label IS NOT NULL
    )
  );

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_discovery_country_ck;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_discovery_country_ck CHECK (
    discovery_country_code IS NULL OR discovery_country_code ~ '^[A-Z]{2}$'
  );

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_discovery_timezone_ck;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_discovery_timezone_ck CHECK (
    discovery_timezone IS NULL
    OR discovery_timezone ~ '^[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)+$'
    OR discovery_timezone = 'UTC'
  );

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_discovery_point_ck;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_discovery_point_ck CHECK (
    discovery_point IS NULL
    OR (
      ST_Y(discovery_point::geometry) BETWEEN -90 AND 90
      AND ST_X(discovery_point::geometry) BETWEEN -180 AND 180
    )
  );

COMMENT ON COLUMN public.posts.discovery_pool IS
  'NULL = not classified. et_legacy = Ethiopian discovery association with no coordinate. verified = real place. L5.1 does not set this.';
COMMENT ON COLUMN public.posts.discovery_point IS
  'Content place. Not the author device location and not updated when a profile changes.';

CREATE INDEX IF NOT EXISTS posts_discovery_point_gix
  ON public.posts USING gist (discovery_point)
  WHERE discovery_point IS NOT NULL;

CREATE INDEX IF NOT EXISTS posts_discovery_country_idx
  ON public.posts (discovery_country_code)
  WHERE discovery_country_code IS NOT NULL;

-- ---------------------------------------------------------------------------
-- No direct client access. Future SECURITY DEFINER RPCs are the read path.
-- RLS with zero policies denies anon and authenticated even if a grant is
-- added later by mistake, until a policy exists.
-- ---------------------------------------------------------------------------
ALTER TABLE public.geo_admin1_regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.geo_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.geo_country_boundaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_discovery_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.managed_publishing_cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.geo_tag_scopes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.geo_admin1_regions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.geo_places FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.geo_country_boundaries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.user_discovery_preferences FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.managed_publishing_cities FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.geo_tag_scopes FROM PUBLIC, anon, authenticated;
