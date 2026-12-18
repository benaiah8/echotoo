-- Disposable lab only. Synthetic ids. International gates end false.

DELETE FROM public.notifications
WHERE entity_id IN (
  'a5555555-5555-5555-5555-555555555555',
  'a5555555-5555-5555-5555-555555555556',
  'a6666666-6666-6666-6666-666666666661',
  'a6666666-6666-6666-6666-666666666662'
);
DELETE FROM public.admin_post_action_audit
WHERE target_post_id IN (
  'a5555555-5555-5555-5555-555555555555',
  'a5555555-5555-5555-5555-555555555556'
);
DELETE FROM public.activities
WHERE post_id IN (
  'a5555555-5555-5555-5555-555555555555',
  'a5555555-5555-5555-5555-555555555556'
);
DELETE FROM public.posts
WHERE id IN (
  'a5555555-5555-5555-5555-555555555555',
  'a5555555-5555-5555-5555-555555555556',
  'a6666666-6666-6666-6666-666666666661',
  'a6666666-6666-6666-6666-666666666662'
);
-- Expects the production public schema, the geographic functions, and
-- 20270115120000_publish_draft_with_its_place.sql to already be loaded.

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, point, timezone, source_revision
) VALUES
  (344979, 'Addis Ababa', 'Addis Ababa', 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Africa/Addis_Ababa', 'lab'),
  (5506956, 'Las Vegas', 'Las Vegas', 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'America/Los_Angeles', 'lab')
ON CONFLICT (geoname_id) DO NOTHING;

INSERT INTO auth.users (id) VALUES
  ('a1111111-1111-1111-1111-111111111111'),
  ('a4444444-4444-4444-4444-444444444444'),
  ('a8888888-8888-8888-8888-888888888888')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, user_id, username, display_name)
VALUES
  ('a2222222-2222-2222-2222-222222222222', 'a1111111-1111-1111-1111-111111111111', 'addisauthor', 'Addis Author'),
  ('a3333333-3333-3333-3333-333333333333', 'a4444444-4444-4444-4444-444444444444', 'vegasauthor', 'Vegas Author'),
  ('a9999999-9999-9999-9999-999999999999', 'a8888888-8888-8888-8888-888888888888', 'labreviewer', 'Lab Reviewer')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.report_reviewers (user_id)
VALUES ('a8888888-8888-8888-8888-888888888888')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.user_discovery_preferences (
  user_id, origin, mode, country_code, place_id, home_place_id, timezone, radius_m
) VALUES
  ('a1111111-1111-1111-1111-111111111111', 'chosen', 'auto', 'ET', 344979, 344979, 'Africa/Addis_Ababa', 50000),
  ('a4444444-4444-4444-4444-444444444444', 'chosen', 'manual', 'US', 5506956, 5506956, 'America/Los_Angeles', 50000)
ON CONFLICT (user_id) DO NOTHING;

CREATE TEMP TABLE l65c_publish_flips (n integer NOT NULL);
INSERT INTO l65c_publish_flips VALUES (0);

CREATE OR REPLACE FUNCTION public.l65c_count_publish()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND coalesce(OLD.status, '') IS DISTINCT FROM 'published'
     AND coalesce(NEW.status, '') = 'published' THEN
    UPDATE l65c_publish_flips SET n = n + 1;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS l65c_count_publish ON public.posts;
CREATE TRIGGER l65c_count_publish
  AFTER UPDATE OF status ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.l65c_count_publish();

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

-- Legacy client path still publishes without a city.
SELECT created FROM public.owner_create_post(
  'a6666666-6666-6666-6666-666666666661',
  jsonb_build_object('type', 'experience', 'caption', 'legacy addis note', 'visibility', 'public')
);

-- Las Vegas draft, then a refused publication.
SELECT created FROM public.owner_prepare_content_draft(
  'a5555555-5555-5555-5555-555555555555',
  jsonb_build_object(
    'type', 'hangout',
    'caption', 'vegas night',
    'visibility', 'public',
    'is_recurring', false,
    'activities', jsonb_build_array(jsonb_build_object('title', 'Show', 'location_name', 'Strip'))
  )
);

SELECT discovery_country_code FROM public.set_post_discovery_place(
  'a5555555-5555-5555-5555-555555555555',
  5506956,
  jsonb_build_array(jsonb_build_object('year', 2026, 'month', 7, 'day', 15, 'hours', 19, 'minutes', 0)),
  NULL
);

DO $body$
BEGIN
  PERFORM public.publish_draft_with_its_place('a5555555-5555-5555-5555-555555555555');
  RAISE EXCEPTION 'Las Vegas publish should have been rejected';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;

-- A draft can be assigned while international publishing stays closed.
SELECT created FROM public.owner_prepare_content_draft(
  'a5555555-5555-5555-5555-555555555556',
  jsonb_build_object('type', 'hangout', 'caption', 'vegas draft', 'visibility', 'public')
);
SELECT discovery_country_code FROM public.set_post_discovery_place(
  'a5555555-5555-5555-5555-555555555556',
  5506956,
  jsonb_build_array(jsonb_build_object('year', 2026, 'month', 1, 'day', 15, 'hours', 19, 'minutes', 0)),
  NULL
);
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a8888888-8888-8888-8888-888888888888', false);
SELECT did_change FROM public.admin_transfer_post_ownership(
  'a5555555-5555-5555-5555-555555555556',
  'a4444444-4444-4444-4444-444444444444'
);
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

-- Ethiopian post publishes while the international gate stays false.
SELECT created FROM public.owner_prepare_content_draft(
  'a6666666-6666-6666-6666-666666666662',
  jsonb_build_object('type', 'experience', 'caption', 'addis coffee', 'visibility', 'public')
);
SELECT discovery_country_code FROM public.set_post_discovery_place(
  'a6666666-6666-6666-6666-666666666662',
  344979,
  NULL,
  NULL
);
SELECT created FROM public.publish_draft_with_its_place('a6666666-6666-6666-6666-666666666662');
SELECT created FROM public.publish_draft_with_its_place('a6666666-6666-6666-6666-666666666662');

-- Retry of the draft does not add another activity.
SELECT created FROM public.owner_prepare_content_draft(
  'a5555555-5555-5555-5555-555555555555',
  jsonb_build_object(
    'type', 'hangout',
    'caption', 'vegas night',
    'visibility', 'public',
    'activities', jsonb_build_array(jsonb_build_object('title', 'Duplicate'))
  )
);

RESET ROLE;

DO $body$
DECLARE
  v_legacy_status text;
  v_legacy_country text;
  v_vegas_status text;
  v_vegas_country text;
  v_vegas_tz text;
  v_vegas_dates text;
  v_vegas_public integer;
  v_et_status text;
  v_et_country text;
  v_flips integer;
  v_activities integer;
  v_search integer;
  v_draft_author uuid;
  v_draft_status text;
  v_draft_dates text;
BEGIN
  SELECT status, discovery_country_code
    INTO v_legacy_status, v_legacy_country
  FROM public.posts WHERE id = 'a6666666-6666-6666-6666-666666666661';
  IF v_legacy_status IS DISTINCT FROM 'published' OR v_legacy_country IS NOT NULL THEN
    RAISE EXCEPTION 'legacy publish mismatch % %', v_legacy_status, v_legacy_country;
  END IF;

  SELECT status, discovery_country_code, discovery_timezone, selected_dates::text
    INTO v_vegas_status, v_vegas_country, v_vegas_tz, v_vegas_dates
  FROM public.posts WHERE id = 'a5555555-5555-5555-5555-555555555555';
  IF v_vegas_status IS DISTINCT FROM 'draft'
     OR v_vegas_country IS DISTINCT FROM 'US'
     OR v_vegas_tz IS DISTINCT FROM 'America/Los_Angeles'
     OR v_vegas_dates NOT LIKE '%2026-07-16T02:00:00%' THEN
    RAISE EXCEPTION 'vegas draft mismatch % % % %', v_vegas_status, v_vegas_country, v_vegas_tz, v_vegas_dates;
  END IF;

  SELECT count(*) INTO v_vegas_public
  FROM public.posts
  WHERE id = 'a5555555-5555-5555-5555-555555555555'
    AND coalesce(status, 'published') = 'published';
  IF v_vegas_public <> 0 THEN
    RAISE EXCEPTION 'vegas draft became public';
  END IF;

  SELECT count(*) INTO v_activities
  FROM public.activities
  WHERE post_id = 'a5555555-5555-5555-5555-555555555555';
  IF v_activities <> 1 THEN
    RAISE EXCEPTION 'draft retry duplicated activities: %', v_activities;
  END IF;

  SELECT status, discovery_country_code
    INTO v_et_status, v_et_country
  FROM public.posts WHERE id = 'a6666666-6666-6666-6666-666666666662';
  IF v_et_status IS DISTINCT FROM 'published' OR v_et_country IS DISTINCT FROM 'ET' THEN
    RAISE EXCEPTION 'ethiopia publish mismatch % %', v_et_status, v_et_country;
  END IF;

  SELECT n INTO v_flips FROM l65c_publish_flips;
  IF v_flips <> 1 THEN
    RAISE EXCEPTION 'publish notification window ran % times', v_flips;
  END IF;

  SELECT author_id, status, selected_dates::text
    INTO v_draft_author, v_draft_status, v_draft_dates
  FROM public.posts WHERE id = 'a5555555-5555-5555-5555-555555555556';
  IF v_draft_author IS DISTINCT FROM 'a4444444-4444-4444-4444-444444444444'
     OR v_draft_status IS DISTINCT FROM 'draft'
     OR v_draft_dates NOT LIKE '%2026-01-16T03:00:00%' THEN
    RAISE EXCEPTION 'draft transfer mismatch % % %', v_draft_author, v_draft_status, v_draft_dates;
  END IF;

  SELECT count(*) INTO v_search
  FROM public.profiles
  WHERE deleted_at IS NULL
    AND (username ILIKE '%author%' OR display_name ILIKE '%author%');
  IF v_search <> 2 THEN
    RAISE EXCEPTION 'global profile lookup returned %', v_search;
  END IF;
END;
$body$;

-- Open the publishing gate only inside this lab, publish Las Vegas, then close it.
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT created, status FROM public.publish_draft_with_its_place('a5555555-5555-5555-5555-555555555555');
SELECT created FROM public.publish_draft_with_its_place('a5555555-5555-5555-5555-555555555555');
RESET ROLE;

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

DO $body$
DECLARE
  v_status text;
  v_country text;
  v_place integer;
  v_tz text;
  v_point text;
  v_label text;
  v_pool text;
  v_dates text;
  v_flips integer;
  v_publish_gate boolean;
  v_release_gate boolean;
BEGIN
  SELECT status, discovery_country_code, discovery_place_id, discovery_timezone,
         ST_AsText(discovery_point::geometry), discovery_label, discovery_pool, selected_dates::text
    INTO v_status, v_country, v_place, v_tz, v_point, v_label, v_pool, v_dates
  FROM public.posts WHERE id = 'a5555555-5555-5555-5555-555555555555';
  IF v_status IS DISTINCT FROM 'published'
     OR v_country IS DISTINCT FROM 'US'
     OR v_place IS DISTINCT FROM 5506956
     OR v_tz IS DISTINCT FROM 'America/Los_Angeles'
     OR v_pool IS DISTINCT FROM 'verified'
     OR v_label NOT LIKE 'Las Vegas%'
     OR v_dates NOT LIKE '%2026-07-16T02:00:00%' THEN
    RAISE EXCEPTION 'published vegas mismatch % % % % % % %', v_status, v_country, v_place, v_tz, v_pool, v_label, v_dates;
  END IF;
  SELECT n INTO v_flips FROM l65c_publish_flips;
  IF v_flips <> 2 THEN
    RAISE EXCEPTION 'second publication wrote again, flips %', v_flips;
  END IF;
  SELECT public.discovery_international_publishing_enabled() INTO v_publish_gate;
  SELECT public.discovery_international_release_enabled() INTO v_release_gate;
  IF v_publish_gate OR v_release_gate THEN
    RAISE EXCEPTION 'gates left open';
  END IF;
END;
$body$;

-- Reviewer transfers the Las Vegas post onto the Addis account, then the Vegas account.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a8888888-8888-8888-8888-888888888888', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT did_change, new_author_id FROM public.admin_transfer_post_ownership(
  'a5555555-5555-5555-5555-555555555555',
  'a4444444-4444-4444-4444-444444444444'
);
SELECT did_change, new_author_id FROM public.admin_transfer_post_ownership(
  'a5555555-5555-5555-5555-555555555555',
  'a1111111-1111-1111-1111-111111111111'
);
RESET ROLE;

DO $body$
DECLARE
  v_author uuid;
  v_country text;
  v_place integer;
  v_tz text;
  v_pool text;
  v_dates text;
  v_audit integer;
BEGIN
  SELECT author_id, discovery_country_code, discovery_place_id, discovery_timezone, discovery_pool, selected_dates::text
    INTO v_author, v_country, v_place, v_tz, v_pool, v_dates
  FROM public.posts WHERE id = 'a5555555-5555-5555-5555-555555555555';
  IF v_author IS DISTINCT FROM 'a1111111-1111-1111-1111-111111111111'
     OR v_country IS DISTINCT FROM 'US'
     OR v_place IS DISTINCT FROM 5506956
     OR v_tz IS DISTINCT FROM 'America/Los_Angeles'
     OR v_pool IS DISTINCT FROM 'verified'
     OR v_dates NOT LIKE '%2026-07-16T02:00:00%' THEN
    RAISE EXCEPTION 'transfer moved geography % % % % %', v_author, v_country, v_place, v_tz, v_dates;
  END IF;
  SELECT count(*) INTO v_audit
  FROM public.admin_post_action_audit
  WHERE target_post_id = 'a5555555-5555-5555-5555-555555555555'
    AND action = 'transfer_ownership';
  IF v_audit <> 2 THEN
    RAISE EXCEPTION 'audit count %', v_audit;
  END IF;
END;
$body$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
DO $body$
BEGIN
  PERFORM public.admin_transfer_post_ownership(
    'a5555555-5555-5555-5555-555555555555',
    'a4444444-4444-4444-4444-444444444444'
  );
  RAISE EXCEPTION 'unauthorized transfer was accepted';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;
RESET ROLE;
