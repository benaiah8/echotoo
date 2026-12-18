-- Disposable lab only. Synthetic ids. Both international gates end false.
-- The schema snapshot omitted primary keys. The client draft upsert needs posts.id.

DO $keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'posts_pkey') THEN
    ALTER TABLE public.posts ADD CONSTRAINT posts_pkey PRIMARY KEY (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_pkey') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_reviewers_pkey') THEN
    ALTER TABLE public.report_reviewers ADD CONSTRAINT report_reviewers_pkey PRIMARY KEY (user_id);
  END IF;
END
$keys$;

-- This is the client publish order: prepare a draft, assign the city with the
-- client's wall clock and instant, then publish that same draft.

DELETE FROM public.post_likes
WHERE post_id IN (
  'c1000000-0000-0000-0000-000000000001',
  'c1000000-0000-0000-0000-000000000002',
  'c1000000-0000-0000-0000-000000000003',
  'c1000000-0000-0000-0000-000000000004'
);
DELETE FROM public.follows
WHERE follower_id = 'a3333333-3333-3333-3333-333333333333'
  AND following_id = 'a2222222-2222-2222-2222-222222222222';
DELETE FROM public.activities
WHERE post_id IN (
  'c1000000-0000-0000-0000-000000000001',
  'c1000000-0000-0000-0000-000000000002',
  'c1000000-0000-0000-0000-000000000003',
  'c1000000-0000-0000-0000-000000000004'
);
DELETE FROM public.posts
WHERE id IN (
  'c1000000-0000-0000-0000-000000000001',
  'c1000000-0000-0000-0000-000000000002',
  'c1000000-0000-0000-0000-000000000003',
  'c1000000-0000-0000-0000-000000000004'
);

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

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

SELECT public.set_my_profile_location(true, 'manual', 344979);

-- Local Ethiopian normal post.
SELECT created FROM public.owner_prepare_content_draft(
  'c1000000-0000-0000-0000-000000000001',
  jsonb_build_object('type', 'experience', 'caption', 'addis coffee', 'visibility', 'public')
);
SELECT discovery_country_code FROM public.set_post_discovery_place(
  'c1000000-0000-0000-0000-000000000001', 344979, NULL, NULL
);
SELECT created FROM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000001');
SELECT created FROM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000001');

-- Remote normal post. Assignment can be stored on the draft. Publication cannot
-- while the publishing gate is false, so the row stays a draft.
SELECT created FROM public.owner_prepare_content_draft(
  'c1000000-0000-0000-0000-000000000002',
  jsonb_build_object('type', 'experience', 'caption', 'vegas note', 'visibility', 'public')
);
SELECT discovery_country_code FROM public.set_post_discovery_place(
  'c1000000-0000-0000-0000-000000000002', 5506956, NULL, NULL
);
DO $body$
BEGIN
  PERFORM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000002');
  RAISE EXCEPTION 'remote normal post published while the gate was closed';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;

-- Unknown place: the draft remains and publication is not attempted.
SELECT created FROM public.owner_prepare_content_draft(
  'c1000000-0000-0000-0000-000000000004',
  jsonb_build_object('type', 'experience', 'caption', 'missing city', 'visibility', 'public')
);
DO $body$
BEGIN
  PERFORM public.set_post_discovery_place(
    'c1000000-0000-0000-0000-000000000004', 1, NULL, NULL
  );
  RAISE EXCEPTION 'unknown place was accepted';
EXCEPTION
  WHEN invalid_parameter_value THEN
    NULL;
END;
$body$;

-- Las Vegas event from the Addis author. The client instant is 19:00 on
-- 15 July 2027 in America/Los_Angeles: 2027-07-16T02:00:00Z.
SELECT created FROM public.owner_prepare_content_draft(
  'c1000000-0000-0000-0000-000000000003',
  jsonb_build_object(
    'type', 'hangout',
    'caption', 'vegas night',
    'visibility', 'public',
    'activities', jsonb_build_array(jsonb_build_object('title', 'Show', 'location_name', 'Strip'))
  )
);
SELECT discovery_timezone FROM public.set_post_discovery_place(
  'c1000000-0000-0000-0000-000000000003',
  5506956,
  jsonb_build_array(jsonb_build_object('year', 2027, 'month', 7, 'day', 15, 'hours', 19, 'minutes', 0)),
  ARRAY['2027-07-16T02:00:00.000Z'::timestamptz]
);
DO $body$
BEGIN
  PERFORM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000003');
  RAISE EXCEPTION 'Las Vegas event published while the gate was closed';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;

-- Restoring the draft does not add another activity.
SELECT created FROM public.owner_prepare_content_draft(
  'c1000000-0000-0000-0000-000000000003',
  jsonb_build_object(
    'type', 'hangout',
    'caption', 'vegas night',
    'visibility', 'public',
    'activities', jsonb_build_array(jsonb_build_object('title', 'Duplicate'))
  )
);

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

SELECT created FROM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000002');
SELECT created FROM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000002');
SELECT created FROM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000003');
SELECT created FROM public.publish_draft_with_its_place('c1000000-0000-0000-0000-000000000003');

-- A later client retry sees the published row and must not assign or publish again.
SELECT created FROM public.owner_prepare_content_draft(
  'c1000000-0000-0000-0000-000000000003',
  jsonb_build_object('type', 'hangout', 'caption', 'vegas night', 'visibility', 'public')
);

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

-- Caption edit of a published international post, with the publishing gate closed.
SELECT updated FROM public.owner_republish_post(
  'c1000000-0000-0000-0000-000000000003',
  jsonb_build_object('type', 'hangout', 'caption', 'vegas night edited', 'visibility', 'public')
);

-- Changing the published Ethiopian post to Las Vegas is refused, and the row stays.
DO $body$
BEGIN
  PERFORM public.set_post_discovery_place(
    'c1000000-0000-0000-0000-000000000001', 5506956, NULL, NULL
  );
  RAISE EXCEPTION 'published city change was accepted while the gate was closed';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

-- Schedule edit goes through the place RPC, then a caption republish that does
-- not send selected_dates. 19:00 on 15 January 2027 is 2027-01-16T03:00:00Z.
SELECT discovery_timezone FROM public.set_post_discovery_place(
  'c1000000-0000-0000-0000-000000000003',
  5506956,
  jsonb_build_array(jsonb_build_object('year', 2027, 'month', 1, 'day', 15, 'hours', 19, 'minutes', 0)),
  ARRAY['2027-01-16T03:00:00.000Z'::timestamptz]
);
SELECT updated FROM public.owner_republish_post(
  'c1000000-0000-0000-0000-000000000003',
  jsonb_build_object('type', 'hangout', 'caption', 'vegas night rescheduled', 'visibility', 'public')
);

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

UPDATE public.posts
SET like_count = 1
WHERE id = 'c1000000-0000-0000-0000-000000000003';
INSERT INTO public.post_likes (user_id, post_id)
VALUES ('a4444444-4444-4444-4444-444444444444', 'c1000000-0000-0000-0000-000000000003');
INSERT INTO public.follows (follower_id, following_id, status)
VALUES (
  'a3333333-3333-3333-3333-333333333333',
  'a2222222-2222-2222-2222-222222222222',
  'approved'
);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a4444444-4444-4444-4444-444444444444', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT public.set_my_profile_location(true, 'manual', 5506956);

DO $body$
BEGIN
  PERFORM public.admin_transfer_post_ownership(
    'c1000000-0000-0000-0000-000000000003',
    'a4444444-4444-4444-4444-444444444444'
  );
  RAISE EXCEPTION 'unauthorized transfer was accepted';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;

SELECT set_config('request.jwt.claim.sub', 'a8888888-8888-8888-8888-888888888888', false);
SELECT did_change, new_author_id FROM public.admin_transfer_post_ownership(
  'c1000000-0000-0000-0000-000000000003',
  'a4444444-4444-4444-4444-444444444444'
);
SELECT did_change FROM public.admin_transfer_post_ownership(
  'c1000000-0000-0000-0000-000000000003',
  'a4444444-4444-4444-4444-444444444444'
);

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a4444444-4444-4444-4444-444444444444', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);

CREATE TEMP TABLE l69c_discovery (
  name text PRIMARY KEY,
  n integer NOT NULL
);
INSERT INTO l69c_discovery
SELECT 'legacy_event', count(*)
FROM jsonb_array_elements(public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, 'a4444444-4444-4444-4444-444444444444',
  NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL
)->'posts') p
WHERE p->>'id' = 'c1000000-0000-0000-0000-000000000003';
INSERT INTO l69c_discovery
SELECT 'legacy_remote_post', count(*)
FROM jsonb_array_elements(public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, 'a4444444-4444-4444-4444-444444444444',
  NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL
)->'posts') p
WHERE p->>'id' = 'c1000000-0000-0000-0000-000000000002';
INSERT INTO l69c_discovery
SELECT 'legacy_local_post', count(*)
FROM jsonb_array_elements(public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, 'a4444444-4444-4444-4444-444444444444',
  NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL
)->'posts') p
WHERE p->>'id' = 'c1000000-0000-0000-0000-000000000001';
INSERT INTO l69c_discovery
SELECT 'us_event', count(*)
FROM jsonb_array_elements(public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, 'a4444444-4444-4444-4444-444444444444',
  NULL, 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000
)->'posts') p
WHERE p->>'id' = 'c1000000-0000-0000-0000-000000000003';
INSERT INTO l69c_discovery
SELECT 'us_remote_post', count(*)
FROM jsonb_array_elements(public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, 'a4444444-4444-4444-4444-444444444444',
  NULL, 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000
)->'posts') p
WHERE p->>'id' = 'c1000000-0000-0000-0000-000000000002';
INSERT INTO l69c_discovery
SELECT 'draft_hidden', count(*)
FROM jsonb_array_elements(public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, 'a4444444-4444-4444-4444-444444444444',
  NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL
)->'posts') p
WHERE p->>'id' = 'c1000000-0000-0000-0000-000000000004';
INSERT INTO l69c_discovery
SELECT 'calendar_july', coalesce(sum(event_count), 0)::integer
FROM public.get_home_hangout_occurrence_day_counts(
  DATE '2027-07-01', 'a4444444-4444-4444-4444-444444444444', false,
  'America/Los_Angeles', 'international', 'US', -115.14, 36.17, 50000
);
INSERT INTO l69c_discovery
SELECT 'calendar_january', coalesce(sum(event_count), 0)::integer
FROM public.get_home_hangout_occurrence_day_counts(
  DATE '2027-01-01', 'a4444444-4444-4444-4444-444444444444', false,
  'America/Los_Angeles', 'international', 'US', -115.14, 36.17, 50000
);

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

DO $body$
DECLARE
  v_status text;
  v_country text;
  v_place integer;
  v_tz text;
  v_point text;
  v_dates text;
  v_caption text;
  v_author uuid;
  v_likes integer;
  v_like_rows integer;
  v_activities integer;
  v_posts integer;
  v_follow integer;
  v_addis_city text;
  v_vegas_city text;
  v_publish boolean;
  v_release boolean;
  v_n integer;
BEGIN
  SELECT status, discovery_country_code, discovery_place_id
    INTO v_status, v_country, v_place
  FROM public.posts WHERE id = 'c1000000-0000-0000-0000-000000000001';
  IF v_status IS DISTINCT FROM 'published' OR v_country IS DISTINCT FROM 'ET' OR v_place IS DISTINCT FROM 344979 THEN
    RAISE EXCEPTION 'local post mismatch % % %', v_status, v_country, v_place;
  END IF;

  SELECT status, discovery_country_code, discovery_timezone
    INTO v_status, v_country, v_tz
  FROM public.posts WHERE id = 'c1000000-0000-0000-0000-000000000002';
  IF v_status IS DISTINCT FROM 'published' OR v_country IS DISTINCT FROM 'US' OR v_tz IS DISTINCT FROM 'America/Los_Angeles' THEN
    RAISE EXCEPTION 'remote post mismatch % % %', v_status, v_country, v_tz;
  END IF;

  SELECT status, author_id, discovery_country_code, discovery_place_id, discovery_timezone,
         ST_AsText(discovery_point::geometry), selected_dates::text, caption, like_count
    INTO v_status, v_author, v_country, v_place, v_tz, v_point, v_dates, v_caption, v_likes
  FROM public.posts WHERE id = 'c1000000-0000-0000-0000-000000000003';
  IF v_status IS DISTINCT FROM 'published'
     OR v_author IS DISTINCT FROM 'a4444444-4444-4444-4444-444444444444'
     OR v_country IS DISTINCT FROM 'US'
     OR v_place IS DISTINCT FROM 5506956
     OR v_tz IS DISTINCT FROM 'America/Los_Angeles'
     OR v_point NOT LIKE 'POINT(-115.14 36.17)%'
     OR v_dates NOT LIKE '%2027-01-16T03:00:00%'
     OR v_caption IS DISTINCT FROM 'vegas night rescheduled'
     OR v_likes IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'event transfer mismatch % % % % % % % %', v_author, v_country, v_tz, v_point, v_dates, v_caption, v_likes, v_status;
  END IF;

  SELECT count(*) INTO v_like_rows FROM public.post_likes
  WHERE post_id = 'c1000000-0000-0000-0000-000000000003';
  IF v_like_rows <> 1 THEN
    RAISE EXCEPTION 'like row changed %', v_like_rows;
  END IF;

  SELECT count(*) INTO v_activities FROM public.activities
  WHERE post_id = 'c1000000-0000-0000-0000-000000000003';
  IF v_activities <> 1 THEN
    RAISE EXCEPTION 'event activities %', v_activities;
  END IF;

  SELECT status, discovery_country_code INTO v_status, v_country
  FROM public.posts WHERE id = 'c1000000-0000-0000-0000-000000000004';
  IF v_status IS DISTINCT FROM 'draft' OR v_country IS NOT NULL THEN
    RAISE EXCEPTION 'failed assignment became public % %', v_status, v_country;
  END IF;

  SELECT count(*) INTO v_posts FROM public.posts
  WHERE id IN (
    'c1000000-0000-0000-0000-000000000001',
    'c1000000-0000-0000-0000-000000000002',
    'c1000000-0000-0000-0000-000000000003',
    'c1000000-0000-0000-0000-000000000004'
  );
  IF v_posts <> 4 THEN
    RAISE EXCEPTION 'post count %', v_posts;
  END IF;

  SELECT count(*) INTO v_follow FROM public.follows
  WHERE follower_id = 'a3333333-3333-3333-3333-333333333333'
    AND following_id = 'a2222222-2222-2222-2222-222222222222'
    AND status = 'approved';
  IF v_follow <> 1 THEN
    RAISE EXCEPTION 'follow changed';
  END IF;

  SELECT profile_city INTO v_addis_city FROM public.profiles
  WHERE user_id = 'a1111111-1111-1111-1111-111111111111';
  SELECT profile_city INTO v_vegas_city FROM public.profiles
  WHERE user_id = 'a4444444-4444-4444-4444-444444444444';
  IF v_addis_city IS DISTINCT FROM 'Addis Ababa' OR v_vegas_city IS DISTINCT FROM 'Las Vegas' THEN
    RAISE EXCEPTION 'profile cities moved % %', v_addis_city, v_vegas_city;
  END IF;

  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'legacy_event';
  IF v_n <> 0 THEN RAISE EXCEPTION 'event leaked into legacy %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'legacy_remote_post';
  IF v_n <> 1 THEN RAISE EXCEPTION 'followed remote post missing %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'legacy_local_post';
  IF v_n <> 1 THEN RAISE EXCEPTION 'local post missing from legacy %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'us_event';
  IF v_n <> 1 THEN RAISE EXCEPTION 'event missing from Las Vegas %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'us_remote_post';
  IF v_n <> 1 THEN RAISE EXCEPTION 'remote post missing from Las Vegas %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'draft_hidden';
  IF v_n <> 0 THEN RAISE EXCEPTION 'draft was discoverable %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'calendar_july';
  IF v_n <> 0 THEN RAISE EXCEPTION 'July calendar still counted the rescheduled event %', v_n; END IF;
  SELECT n INTO v_n FROM l69c_discovery WHERE name = 'calendar_january';
  IF v_n <> 1 THEN RAISE EXCEPTION 'January calendar missed the rescheduled event %', v_n; END IF;

  SELECT public.discovery_international_publishing_enabled() INTO v_publish;
  SELECT public.discovery_international_release_enabled() INTO v_release;
  IF v_publish OR v_release THEN
    RAISE EXCEPTION 'gates left open';
  END IF;
END;
$body$;
