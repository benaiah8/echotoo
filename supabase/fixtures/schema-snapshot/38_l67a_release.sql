-- Disposable lab only. Synthetic ids. Both gates end false.
-- The publishing function is opened only long enough to store one non-ET place, then closed.

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, point, timezone, source_revision
) VALUES
  (344979, 'Addis Ababa', 'Addis Ababa', 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Africa/Addis_Ababa', 'lab'),
  (5506956, 'Las Vegas', 'Las Vegas', 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'America/Los_Angeles', 'lab')
ON CONFLICT (geoname_id) DO NOTHING;

INSERT INTO auth.users (id) VALUES ('b1111111-1111-4111-8111-111111111111')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (user_id, username, display_name)
VALUES ('b1111111-1111-4111-8111-111111111111', 'l67a_viewer', 'Boundary Viewer')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.posts (
  id, author_id, type, caption, visibility, status, selected_dates, is_recurring
) VALUES
  ('b2222222-2222-4222-8222-222222222201', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'vegas request', 'public', 'published', '["2027-07-15T06:00:00+00"]'::jsonb, false),
  ('b2222222-2222-4222-8222-222222222202', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'addis boundary', 'public', 'published', '["2027-07-15T22:00:00+00"]'::jsonb, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.discovery_write_guard (pid)
VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();

UPDATE public.posts
SET discovery_place_id = 344979,
    discovery_country_code = 'ET',
    discovery_point = ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography,
    discovery_label = 'Addis Ababa',
    discovery_timezone = 'Africa/Addis_Ababa',
    discovery_pool = 'verified'
WHERE id = 'b2222222-2222-4222-8222-222222222202';

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

UPDATE public.posts
SET discovery_place_id = 5506956,
    discovery_country_code = 'US',
    discovery_point = ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
    discovery_label = 'Las Vegas',
    discovery_timezone = 'America/Los_Angeles',
    discovery_pool = 'verified'
WHERE id = 'b2222222-2222-4222-8222-222222222201';

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

INSERT INTO public.social_opportunities (
  id, kind, source_post_id, creator_id, status, discoverable_until
) VALUES
  ('b3333333-3333-4333-8333-333333333301', 'pair_up', 'b2222222-2222-4222-8222-222222222201', 'b1111111-1111-4111-8111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('b3333333-3333-4333-8333-333333333302', 'pair_up', 'b2222222-2222-4222-8222-222222222201', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('b3333333-3333-4333-8333-333333333303', 'pair_up', 'b2222222-2222-4222-8222-222222222202', 'b1111111-1111-4111-8111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('b3333333-3333-4333-8333-333333333304', 'pair_up', 'b2222222-2222-4222-8222-222222222202', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

SELECT set_config('request.jwt.claim.sub', 'b1111111-1111-4111-8111-111111111111', false);
SELECT public.express_pair_up_interest('b3333333-3333-4333-8333-333333333302') AS vegas_interest;
SELECT public.express_pair_up_interest('b3333333-3333-4333-8333-333333333304') AS addis_interest;

CREATE TEMP TABLE l67a_days (zone text, day date, opportunity_count integer);
INSERT INTO l67a_days
SELECT 'los_angeles', day, opportunity_count
FROM public.get_people_opportunity_day_counts(
  '2027-07-01', 'duo', NULL, NULL, 'international', 'US', -115.14::float8, 36.17::float8, 50000, 'America/Los_Angeles'
)
WHERE day IN ('2027-07-14', '2027-07-15', '2027-07-16');
INSERT INTO l67a_days
SELECT 'addis', day, opportunity_count
FROM public.get_people_opportunity_day_counts(
  '2027-07-01', 'duo', NULL, NULL, 'ethiopia', 'ET', 38.74::float8, 9.03::float8, 50000, 'Africa/Addis_Ababa'
)
WHERE day IN ('2027-07-14', '2027-07-15', '2027-07-16');

DO $$
DECLARE
  v_la15 integer;
  v_la14 integer;
  v_addis16 integer;
  v_addis15 integer;
  v_interest integer;
BEGIN
  SELECT COALESCE(sum(opportunity_count), 0) INTO v_la15 FROM l67a_days WHERE zone = 'los_angeles' AND day = '2027-07-15';
  SELECT COALESCE(sum(opportunity_count), 0) INTO v_la14 FROM l67a_days WHERE zone = 'los_angeles' AND day = '2027-07-14';
  SELECT COALESCE(sum(opportunity_count), 0) INTO v_addis16 FROM l67a_days WHERE zone = 'addis' AND day = '2027-07-16';
  SELECT COALESCE(sum(opportunity_count), 0) INTO v_addis15 FROM l67a_days WHERE zone = 'addis' AND day = '2027-07-15';
  IF v_la15 <> 1 OR v_la14 <> 0 OR v_addis16 <> 1 OR v_addis15 <> 0 THEN
    RAISE EXCEPTION 'timezone boundary mismatch la15 % la14 % addis16 % addis15 %', v_la15, v_la14, v_addis16, v_addis15;
  END IF;
  SELECT count(*) INTO v_interest
  FROM public.social_opportunity_interests
  WHERE from_opportunity_id = 'b3333333-3333-4333-8333-333333333301'
    AND to_opportunity_id = 'b3333333-3333-4333-8333-333333333302';
  IF v_interest <> 1 THEN
    RAISE EXCEPTION 'remote interest was not stored';
  END IF;
  IF public.discovery_international_release_enabled() OR public.discovery_international_publishing_enabled() THEN
    RAISE EXCEPTION 'gates left open';
  END IF;
END $$;

SELECT public.set_my_discovery_preference(
  'manual', 'US', 5506956, -115.14::float8, 36.17::float8, 50000, 'America/Los_Angeles', 1000, NULL
) AS saved_preference;
