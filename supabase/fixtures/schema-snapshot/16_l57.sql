-- Las Vegas pilot checks on the schema-only lab. Synthetic rows only.
INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, admin1_code, point, timezone, source_revision
) VALUES (
  4005539, 'Guadalajara', 'Guadalajara', 'MX', 'JAL',
  ST_SetSRID(ST_MakePoint(-103.34, 20.67), 4326)::geography,
  'America/Mexico_City', 'lab'
);

INSERT INTO public.profiles (id, user_id, username, display_name, is_private) VALUES
  ('55555555-5555-5555-5555-555555555551', '55555555-5555-5555-5555-555555555555', 'stranger', 'Stranger', false),
  ('66666666-6666-6666-6666-666666666661', '66666666-6666-6666-6666-666666666666', 'blocked', 'Blocked', false);

INSERT INTO public.discovery_write_guard (pid) VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();

INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, discovery_pool, tags
) VALUES
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee1', '44444444-4444-4444-4444-444444444444', 'experience', 'Followed Addis note', 'published', 'public', 'et_legacy', ARRAY['injera']),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee2', '55555555-5555-5555-5555-555555555555', 'experience', 'Unfollowed Addis note', 'published', 'public', 'et_legacy', ARRAY['injera']),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee3', '66666666-6666-6666-6666-666666666666', 'experience', 'Blocked Addis note', 'published', 'public', 'et_legacy', ARRAY['injera']);

DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

INSERT INTO public.follows (follower_id, following_id, status) VALUES
  ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333', 'approved'),
  ('22222222-2222-2222-2222-222222222222', '66666666-6666-6666-6666-666666666661', 'approved');

INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id) VALUES
  ('11111111-1111-1111-1111-111111111111', '66666666-6666-6666-6666-666666666666');

INSERT INTO public.saved_posts (user_id, post_id) VALUES
  ('11111111-1111-1111-1111-111111111111', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee1');

INSERT INTO public.conversation_members (conversation_id, user_id) VALUES
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', '11111111-1111-1111-1111-111111111111');

INSERT INTO public.messages (conversation_id, sender_user_id, body, client_message_id) VALUES
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', '44444444-4444-4444-4444-444444444444', 'Still here', 'dddddddd-dddd-dddd-dddd-dddddddddddd');

INSERT INTO public.geo_tag_scopes (tag, scope_kind, scope_code) VALUES
  ('strip', 'place', '5506956'),
  ('meskel', 'place', '344979');

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT '11111111-1111-1111-1111-111111111111'::uuid $$;

SELECT 'saved' AS name, count(*)::text AS detail FROM public.saved_posts
WHERE user_id = '11111111-1111-1111-1111-111111111111'
UNION ALL
SELECT 'group', count(*)::text FROM public.conversation_members
WHERE user_id = '11111111-1111-1111-1111-111111111111' AND left_at IS NULL
UNION ALL
SELECT 'message', count(*)::text FROM public.messages
WHERE conversation_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1';

BEGIN;
ALTER TABLE public.posts DISABLE TRIGGER posts_guard_discovery_write;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, selected_dates,
  discovery_pool, discovery_country_code, discovery_timezone, discovery_point, tags
) VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4',
  '44444444-4444-4444-4444-444444444444',
  'experience', 'Local Vegas note', 'published', 'public', NULL,
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
  ARRAY['vegasnight']
);

INSERT INTO public.profiles (id, user_id, username, display_name, is_private) VALUES
  ('77777777-7777-7777-7777-777777777771', '77777777-7777-7777-7777-777777777777', 'private', 'Private', true);
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility,
  discovery_pool, discovery_country_code, discovery_timezone, discovery_point
) VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee5',
  '77777777-7777-7777-7777-777777777777',
  'experience', 'Private Vegas note', 'published', 'public',
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography
);

INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, selected_dates, is_recurring,
  recurrence_days, recurrence_ends_on, discovery_pool, discovery_country_code,
  discovery_timezone, discovery_point, tags
)
SELECT
  ('abababab-abab-abab-abab-' || lpad(g::text, 12, '0'))::uuid,
  '44444444-4444-4444-4444-444444444444',
  'experience', 'density vegas', 'published', 'public', NULL, false,
  NULL, NULL, 'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
  ARRAY['vegasnight']
FROM generate_series(1, 300) AS g;

SELECT 'lv_ids' AS name, string_agg(item->>'id', ',' ORDER BY item->>'id') AS detail
FROM public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload,
LATERAL jsonb_array_elements(payload->'posts') item
WHERE item->>'id' LIKE 'eeeeeeee%';

SELECT 'events' AS name, coalesce(string_agg(item->>'id', ','), '') AS detail
FROM public.get_feed_with_related_data(
  'hangout'::public.post_type, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload,
LATERAL jsonb_array_elements(payload->'posts') item;

SELECT 'posts_filter' AS name, coalesce(string_agg(item->>'id', ',' ORDER BY item->>'id'), '') AS detail
FROM public.get_feed_with_related_data(
  'experience'::public.post_type, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload,
LATERAL jsonb_array_elements(payload->'posts') item
WHERE item->>'id' LIKE 'eeeeeeee%';

SELECT 'calendar' AS name, coalesce(sum(event_count), 0)::text AS detail
FROM public.get_home_hangout_occurrence_day_counts(
  DATE '2026-12-01', '11111111-1111-1111-1111-111111111111'::uuid, false,
  'America/Los_Angeles', 'international', 'US', -115.14, 36.17, 50000);

SELECT 'tag_injera' AS name, coalesce(max(use_count), 0)::text
FROM public.get_bounded_tag_catalog('injera', 10, 'international', 'US', -115.14, 36.17, 50000)
UNION ALL
SELECT 'tag_vegasnight', coalesce(max(use_count), 0)::text
FROM public.get_bounded_tag_catalog('vegasnight', 10, 'international', 'US', -115.14, 36.17, 50000)
UNION ALL
SELECT 'tag_strip', coalesce(max(use_count), 0)::text
FROM public.get_bounded_tag_catalog('strip', 10, 'international', 'US', -115.14, 36.17, 50000)
UNION ALL
SELECT 'tag_meskel', coalesce(max(use_count), 0)::text
FROM public.get_bounded_tag_catalog('meskel', 10, 'international', 'US', -115.14, 36.17, 50000)
UNION ALL
SELECT 'tag_coffee', coalesce(max(use_count), 0)::text
FROM public.get_bounded_tag_catalog('coffee', 10, 'international', 'US', -115.14, 36.17, 50000);

SELECT 'legacy_hides_vegas' AS name, (payload::text LIKE '%eeeeeeeeeee4%')::text
FROM public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL) payload;

EXPLAIN (ANALYZE)
SELECT payload->>'count'
FROM public.get_feed_with_related_data(
  'experience'::public.post_type, NULL, NULL, 12, 0,
  '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload;

EXPLAIN (ANALYZE)
SELECT count(*) FROM (
  SELECT id FROM public.discovery_candidate_post_ids(
    'international', 'US',
    ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
    50000
  )
) geo;

ROLLBACK;

SELECT public.discovery_international_release_enabled() AS release_gate;
