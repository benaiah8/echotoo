-- LOCAL TEST ONLY. Synthetic rows. Run after the geographic foundation migration.
-- Each check records one row. Expected failures are caught.

CREATE TABLE IF NOT EXISTS public.geo_l51e_checks (
  name text PRIMARY KEY,
  ok boolean NOT NULL,
  detail text NOT NULL
);

TRUNCATE public.geo_l51e_checks;

INSERT INTO public.geo_l51e_checks (name, ok, detail)
SELECT 'postgis geography type',
       EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'geo_places'
           AND column_name = 'point' AND udt_name = 'geography'
       ),
       'geo_places.point';

INSERT INTO public.geo_l51e_checks (name, ok, detail)
SELECT 'country boundary multipolygon',
       EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'geo_country_boundaries'
           AND column_name = 'boundary' AND udt_name = 'geometry'
       ),
       'geo_country_boundaries.boundary';

INSERT INTO public.geo_l51e_checks (name, ok, detail)
SELECT 'gist and trigram indexes',
       (
         SELECT count(*) FROM pg_indexes
         WHERE indexname IN (
           'geo_places_point_gix',
           'geo_country_boundaries_gix',
           'geo_places_name_trgm',
           'geo_places_ascii_trgm',
           'posts_discovery_point_gix'
         )
       ) = 5,
       (
         SELECT string_agg(indexname, ', ' ORDER BY indexname)
         FROM pg_indexes
         WHERE indexname LIKE 'geo_%' OR indexname LIKE 'posts_discovery%'
       );

INSERT INTO public.geo_l51e_checks (name, ok, detail)
SELECT 'trigram operator class is schema-qualified',
       EXISTS (
         SELECT 1
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_opclass o ON o.oid = ANY (i.indclass)
         JOIN pg_namespace n ON n.oid = o.opcnamespace
         WHERE c.relname = 'geo_places_name_trgm'
           AND o.opcname = 'gin_trgm_ops'
           AND n.nspname <> ''
       ),
       COALESCE((
         SELECT n.nspname || '.' || o.opcname
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_opclass o ON o.oid = ANY (i.indclass)
         JOIN pg_namespace n ON n.oid = o.opcnamespace
         WHERE c.relname = 'geo_places_name_trgm'
         LIMIT 1
       ), 'missing');

INSERT INTO public.geo_l51e_checks (name, ok, detail)
SELECT 'rls enabled and no policies',
       (
         SELECT count(*) FROM pg_class
         WHERE relname IN (
           'geo_places', 'geo_admin1_regions', 'geo_country_boundaries',
           'user_discovery_preferences', 'managed_publishing_cities', 'geo_tag_scopes'
         ) AND relrowsecurity
       ) = 6
       AND NOT EXISTS (
         SELECT 1 FROM pg_policies
         WHERE tablename IN (
           'geo_places', 'geo_admin1_regions', 'geo_country_boundaries',
           'user_discovery_preferences', 'managed_publishing_cities', 'geo_tag_scopes'
         )
       ),
       'six tables';

INSERT INTO public.geo_l51e_checks (name, ok, detail)
SELECT 'anon and authenticated have no table privileges',
       NOT has_table_privilege('anon', 'public.geo_places', 'SELECT')
       AND NOT has_table_privilege('authenticated', 'public.user_discovery_preferences', 'SELECT')
       AND NOT has_table_privilege('authenticated', 'public.managed_publishing_cities', 'INSERT')
       AND NOT has_table_privilege('anon', 'public.geo_country_boundaries', 'SELECT'),
       'revoked';

INSERT INTO auth.users (id) VALUES ('00000000-0000-4000-8000-000000000001')
ON CONFLICT DO NOTHING;

INSERT INTO public.geo_admin1_regions (country_code, admin1_code, name, ascii_name, source_revision)
VALUES ('US', 'NV', 'Nevada', 'Nevada', 'synthetic')
ON CONFLICT DO NOTHING;

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, admin1_code, admin1_name,
  point, population, timezone, source_revision
) VALUES (
  5506956, 'Las Vegas', 'Las Vegas', 'US', 'NV', 'Nevada',
  ST_GeogFromText('SRID=4326;POINT(-115.13722 36.17497)'),
  641903, 'America/Los_Angeles', 'synthetic'
) ON CONFLICT (geoname_id) DO NOTHING;

DO $$
BEGIN
  INSERT INTO public.posts (body) VALUES ('old client');
  IF EXISTS (
    SELECT 1 FROM public.posts
    WHERE body = 'old client'
      AND discovery_pool IS NULL
      AND discovery_place_id IS NULL
      AND discovery_country_code IS NULL
      AND discovery_point IS NULL
      AND discovery_label IS NULL
      AND discovery_timezone IS NULL
  ) THEN
    INSERT INTO public.geo_l51e_checks VALUES ('old client insert keeps null geography', true, 'ok');
  ELSE
    INSERT INTO public.geo_l51e_checks VALUES ('old client insert keeps null geography', false, 'columns were not null');
  END IF;
END $$;

DO $$
BEGIN
  INSERT INTO public.posts (body, discovery_pool)
  VALUES ('legacy', 'et_legacy');
  INSERT INTO public.geo_l51e_checks VALUES ('et_legacy all null is accepted', true, 'ok');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.geo_l51e_checks VALUES ('et_legacy all null is accepted', false, SQLERRM);
END $$;

DO $$
BEGIN
  INSERT INTO public.posts (body, discovery_pool, discovery_label)
  VALUES ('bad legacy', 'et_legacy', 'Addis Ababa');
  INSERT INTO public.geo_l51e_checks VALUES ('et_legacy rejects a label', false, 'insert was accepted');
EXCEPTION WHEN check_violation THEN
  INSERT INTO public.geo_l51e_checks VALUES ('et_legacy rejects a label', true, SQLERRM);
END $$;

DO $$
BEGIN
  INSERT INTO public.posts (body, discovery_point)
  VALUES ('partial', ST_GeogFromText('SRID=4326;POINT(-115.1 36.1)'));
  INSERT INTO public.geo_l51e_checks VALUES ('null pool rejects a point', false, 'insert was accepted');
EXCEPTION WHEN check_violation THEN
  INSERT INTO public.geo_l51e_checks VALUES ('null pool rejects a point', true, SQLERRM);
END $$;

DO $$
BEGIN
  INSERT INTO public.posts (
    body, discovery_pool, discovery_place_id, discovery_country_code,
    discovery_point, discovery_label, discovery_timezone
  ) VALUES (
    'verified', 'verified', 5506956, 'US',
    ST_GeogFromText('SRID=4326;POINT(-115.13722 36.17497)'),
    'Las Vegas', 'America/Los_Angeles'
  );
  INSERT INTO public.geo_l51e_checks VALUES ('verified complete place is accepted', true, 'ok');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.geo_l51e_checks VALUES ('verified complete place is accepted', false, SQLERRM);
END $$;

DO $$
BEGIN
  INSERT INTO public.posts (
    body, discovery_pool, discovery_place_id, discovery_country_code, discovery_label
  ) VALUES ('incomplete', 'verified', 5506956, 'US', 'Las Vegas');
  INSERT INTO public.geo_l51e_checks VALUES ('verified rejects a partial place', false, 'insert was accepted');
EXCEPTION WHEN check_violation THEN
  INSERT INTO public.geo_l51e_checks VALUES ('verified rejects a partial place', true, SQLERRM);
END $$;

DO $$
BEGIN
  INSERT INTO public.user_discovery_preferences (user_id, origin, mode, radius_m)
  VALUES ('00000000-0000-4000-8000-000000000001', 'legacy_addis', 'manual', 50000);
  INSERT INTO public.geo_l51e_checks VALUES ('default radius is accepted', true, 'ok');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.geo_l51e_checks VALUES ('default radius is accepted', false, SQLERRM);
END $$;

DO $$
BEGIN
  UPDATE public.user_discovery_preferences SET radius_m = 4999
  WHERE user_id = '00000000-0000-4000-8000-000000000001';
  INSERT INTO public.geo_l51e_checks VALUES ('radius below 5 km is rejected', false, 'update was accepted');
EXCEPTION WHEN check_violation THEN
  INSERT INTO public.geo_l51e_checks VALUES ('radius below 5 km is rejected', true, SQLERRM);
END $$;

DO $$
BEGIN
  UPDATE public.user_discovery_preferences SET radius_m = 100001
  WHERE user_id = '00000000-0000-4000-8000-000000000001';
  INSERT INTO public.geo_l51e_checks VALUES ('radius above 100 km is rejected', false, 'update was accepted');
EXCEPTION WHEN check_violation THEN
  INSERT INTO public.geo_l51e_checks VALUES ('radius above 100 km is rejected', true, SQLERRM);
END $$;

DO $$
BEGIN
  INSERT INTO public.managed_publishing_cities (user_id, publishing_place_id)
  VALUES ('00000000-0000-4000-8000-000000000001', 5506956);
  INSERT INTO public.geo_l51e_checks VALUES ('managed publishing city accepts a place', true, 'ok');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.geo_l51e_checks VALUES ('managed publishing city accepts a place', false, SQLERRM);
END $$;

DO $$
BEGIN
  DELETE FROM public.geo_places WHERE geoname_id = 5506956;
  INSERT INTO public.geo_l51e_checks VALUES ('referenced place cannot be deleted', false, 'delete was accepted');
EXCEPTION WHEN foreign_key_violation THEN
  INSERT INTO public.geo_l51e_checks VALUES ('referenced place cannot be deleted', true, SQLERRM);
END $$;

SELECT name, ok, detail FROM public.geo_l51e_checks ORDER BY name;
