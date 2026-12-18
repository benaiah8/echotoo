-- Synthetic authorization matrix against the loaded production schema.
-- No production rows. External HTTP stays disabled.

GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;

INSERT INTO auth.users (id) VALUES
  ('11111111-1111-1111-1111-111111111111'),
  ('44444444-4444-4444-4444-444444444444'),
  ('55555555-5555-5555-5555-555555555555'),
  ('66666666-6666-6666-6666-666666666666'),
  ('77777777-7777-7777-7777-777777777777'),
  ('88888888-8888-8888-8888-888888888888')
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (id, user_id, username, display_name, is_private) VALUES
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'lab_viewer', 'Lab Viewer', false),
  ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'lab_author', 'Lab Author', false),
  ('55555555-5555-5555-5555-555555555551', '55555555-5555-5555-5555-555555555555', 'lab_stranger', 'Lab Stranger', false),
  ('66666666-6666-6666-6666-666666666661', '66666666-6666-6666-6666-666666666666', 'lab_blocked', 'Lab Blocked', false),
  ('77777777-7777-7777-7777-777777777771', '77777777-7777-7777-7777-777777777777', 'lab_private', 'Lab Private', true),
  ('88888888-8888-8888-8888-888888888881', '88888888-8888-8888-8888-888888888888', 'lab_reviewer', 'Lab Reviewer', false)
ON CONFLICT DO NOTHING;

INSERT INTO public.report_reviewers (user_id) VALUES
  ('88888888-8888-8888-8888-888888888888')
ON CONFLICT DO NOTHING;

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, point, timezone, source_revision
) VALUES
  (344979, 'Addis Ababa', 'Addis Ababa', 'ET',
   ST_SetSRID(ST_MakePoint(38.7578, 9.0301), 4326)::geography,
   'Africa/Addis_Ababa', 'lab'),
  (5506956, 'Las Vegas', 'Las Vegas', 'US',
   ST_SetSRID(ST_MakePoint(-115.1398, 36.1699), 4326)::geography,
   'America/Los_Angeles', 'lab')
ON CONFLICT DO NOTHING;

INSERT INTO public.posts (
  id, author_id, type, caption, visibility, status, tags, is_recurring, recurrence_days
) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '44444444-4444-4444-4444-444444444444', 'hangout', 'wednesday addis', 'public', 'published', ARRAY['coffee'], true, ARRAY['WE']),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', '44444444-4444-4444-4444-444444444444', 'experience', 'injera note', 'public', 'published', ARRAY['injera'], false, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee2', '44444444-4444-4444-4444-444444444444', 'experience', 'unfollowed note', 'public', 'published', ARRAY['coffee'], false, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee3', '66666666-6666-6666-6666-666666666666', 'experience', 'blocked note', 'public', 'published', ARRAY['coffee'], false, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee5', '77777777-7777-7777-7777-777777777777', 'experience', 'private note', 'public', 'published', ARRAY['coffee'], false, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8', '44444444-4444-4444-4444-444444444444', 'experience', 'draft caption', 'public', 'draft', ARRAY['vegasnight'], false, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7', '44444444-4444-4444-4444-444444444444', 'hangout', 'vegas draft event', 'public', 'draft', ARRAY['vegasnight'], false, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.follows (follower_id, following_id, status) VALUES
  ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333', 'approved')
ON CONFLICT DO NOTHING;

INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id) VALUES
  ('11111111-1111-1111-1111-111111111111', '66666666-6666-6666-6666-666666666666')
ON CONFLICT DO NOTHING;

CREATE TEMP TABLE lab_results (step text PRIMARY KEY, detail text);
GRANT ALL ON TABLE lab_results TO anon, authenticated;

DO $$
DECLARE
  v_detail text;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    UPDATE public.posts SET discovery_country_code = 'US'
    WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('discovery_column_forge', v_detail);

  UPDATE public.posts SET caption = 'caption edited'
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  INSERT INTO lab_results VALUES ('caption_edit', 'allowed');
END $$;

DO $$
DECLARE
  v_detail text;
  v_country text;
  v_tz text;
  v_status text;
  v_author uuid;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM public.set_post_discovery_place(
    'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8',
    5506956,
    NULL,
    NULL
  );
  SELECT discovery_country_code, discovery_timezone, status, author_id
    INTO v_country, v_tz, v_status, v_author
  FROM public.posts
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  INSERT INTO lab_results VALUES (
    'author_assigns_place',
    v_country || ' ' || v_tz || ' status=' || v_status || ' author=' || v_author::text
  );

  BEGIN
    UPDATE public.posts
    SET selected_dates = '["2026-12-10T03:00:00+00"]'::jsonb
    WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('verified_schedule_forge', v_detail);

  BEGIN
    UPDATE public.posts SET status = 'published'
    WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('direct_international_publish', v_detail);

  BEGIN
    INSERT INTO public.discovery_write_guard (pid) VALUES (pg_backend_pid());
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('guard_table_forge', v_detail);

  BEGIN
    PERFORM public.set_managed_publishing_city(
      '44444444-4444-4444-4444-444444444444',
      344979
    );
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('author_managed_city', v_detail);
END $$;

DO $$
DECLARE
  v_detail text;
  v_place integer;
  v_author uuid;
  v_moved integer;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SELECT publishing_place_id INTO v_place
  FROM public.set_managed_publishing_city(
    '44444444-4444-4444-4444-444444444444',
    344979
  );
  SELECT author_id INTO v_author
  FROM public.posts
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  SELECT count(*) INTO v_moved
  FROM public.posts
  WHERE author_id = '44444444-4444-4444-4444-444444444444'
    AND discovery_place_id IS DISTINCT FROM 5506956
    AND id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  INSERT INTO lab_results VALUES (
    'reviewer_managed_city',
    'place=' || v_place::text || ' author=' || v_author::text || ' draft_place_unchanged=' || (v_moved = 0)::text
  );

  PERFORM public.set_post_discovery_place(
    'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7',
    5506956,
    '[{"year":2026,"month":12,"day":10,"hours":19,"minutes":0}]'::jsonb,
    NULL
  );
  SELECT status, author_id, discovery_country_code INTO v_detail, v_author, v_detail
  FROM public.posts
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7';
  INSERT INTO lab_results
  SELECT 'reviewer_assigns_event_draft',
         status || ' ' || discovery_country_code || ' ' || discovery_timezone || ' author=' || author_id::text
  FROM public.posts
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7';
END $$;

DO $$
DECLARE
  v_detail text;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.set_post_discovery_place(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8',
      344979,
      NULL,
      NULL
    );
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('stranger_place_rpc', v_detail);
  INSERT INTO lab_results
  SELECT 'stranger_sees_draft', count(*)::text
  FROM public.posts
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  INSERT INTO lab_results
  SELECT 'stranger_sees_published', count(*)::text
  FROM public.posts
  WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
END $$;

DO $$
DECLARE
  v_detail text;
BEGIN
  EXECUTE 'SET LOCAL ROLE anon';
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  INSERT INTO lab_results
  SELECT 'anon_sees_published', count(*)::text
  FROM public.posts
  WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
  INSERT INTO lab_results
  SELECT 'anon_sees_draft', count(*)::text
  FROM public.posts
  WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8';
  BEGIN
    INSERT INTO public.posts (author_id, type, caption)
    VALUES ('55555555-5555-5555-5555-555555555555', 'experience', 'anon insert');
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('anon_insert', v_detail);
END $$;

DO $$
DECLARE
  v_own jsonb;
  v_other jsonb;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  v_own := public.set_my_discovery_preference(
    'manual', 'ET', 344979, 38.7578, 9.0301, 50000, 'Africa/Addis_Ababa', 25, 344979
  );
  INSERT INTO lab_results VALUES ('viewer_preference', coalesce(v_own->>'place_id', v_own->>'country_code', 'stored'));
END $$;

DO $$
DECLARE
  v_other jsonb;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  v_other := public.get_my_discovery_preference();
  INSERT INTO lab_results VALUES ('stranger_preference', coalesce(v_other::text, 'empty'));
END $$;

DO $$
DECLARE
  v_feed jsonb;
  v_events jsonb;
  v_detail text;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  v_feed := public.get_feed_with_related_data(
    NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
    NULL, NULL, false, NULL, NULL, NULL, NULL, true, 'legacy', NULL, NULL, NULL, NULL
  );
  v_events := public.get_feed_with_related_data(
    'hangout', NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
    NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true, 'legacy', NULL, NULL, NULL, NULL
  );
  INSERT INTO lab_results VALUES (
    'legacy_feed',
    'count=' || (v_feed->>'count')
    || ' followed=' || (SELECT count(*) FROM jsonb_array_elements(v_feed->'posts') p WHERE p->>'id' = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3')
    || ' unfollowed=' || (SELECT count(*) FROM jsonb_array_elements(v_feed->'posts') p WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee2')
    || ' blocked=' || (SELECT count(*) FROM jsonb_array_elements(v_feed->'posts') p WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee3')
    || ' private=' || (SELECT count(*) FROM jsonb_array_elements(v_feed->'posts') p WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee5')
    || ' draft=' || (SELECT count(*) FROM jsonb_array_elements(v_feed->'posts') p WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee8')
    || ' addis_event=' || (SELECT count(*) FROM jsonb_array_elements(v_events->'posts') p WHERE p->>'id' = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1')
  );
  BEGIN
    PERFORM public.get_feed_with_related_data(
      NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
      NULL, NULL, false, NULL, NULL, NULL, NULL, true, 'international', 'US', -115.1398, 36.1699, 50000
    );
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  INSERT INTO lab_results VALUES ('international_feed_closed', v_detail);
END $$;

SELECT step, detail FROM lab_results ORDER BY step;
