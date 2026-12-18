BEGIN;
ALTER TABLE public.posts DISABLE TRIGGER posts_guard_discovery_write;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

INSERT INTO public.profiles (id, user_id, username, display_name, is_private) VALUES
  ('77777777-7777-7777-7777-777777777771', '77777777-7777-7777-7777-777777777777', 'private', 'Private', true);

INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility,
  discovery_pool, discovery_country_code, discovery_timezone, discovery_point, tags
) VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4',
  '44444444-4444-4444-4444-444444444444',
  'experience', 'Local Vegas note', 'published', 'public',
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
  ARRAY['vegasnight']
), (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee5',
  '77777777-7777-7777-7777-777777777777',
  'experience', 'Private Vegas note', 'published', 'public',
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
  NULL
);

INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility,
  discovery_pool, discovery_country_code, discovery_timezone, discovery_point, tags
)
SELECT
  ('abababab-abab-abab-abab-' || lpad(g::text, 12, '0'))::uuid,
  '44444444-4444-4444-4444-444444444444',
  'experience', 'density vegas', 'published', 'public',
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
  ARRAY['vegasnight']
FROM generate_series(1, 300) AS g;

SELECT 'candidate_followed' AS name,
  EXISTS (
    SELECT 1
    FROM public.follows f
    INNER JOIN public.profiles author_profile ON author_profile.id = f.following_id
    INNER JOIN public.posts p ON p.author_id = author_profile.user_id
    WHERE f.follower_id = '22222222-2222-2222-2222-222222222222'
      AND f.status = 'approved'
      AND p.id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee1'
      AND public.post_matches_legacy_discovery(p.discovery_pool, p.discovery_country_code)
  )::text AS detail;

SELECT kind AS name, (payload::text LIKE '%' || needle || '%')::text AS detail
FROM (VALUES
  ('feed_followed', 'Followed Addis', 'eeeeeeeeeee1'),
  ('feed_unfollowed', 'Unfollowed Addis', 'eeeeeeeeeee2'),
  ('feed_blocked', 'Blocked Addis', 'eeeeeeeeeee3'),
  ('feed_local', 'Local Vegas', 'eeeeeeeeeee4'),
  ('feed_private', 'Private Vegas', 'eeeeeeeeeee5'),
  ('feed_event', 'Addis weekly', 'aaaaaaaaaaa1')
) AS checks(kind, caption, needle)
CROSS JOIN LATERAL public.get_feed_with_related_data(
  CASE WHEN kind = 'feed_event' THEN 'hangout'::public.post_type ELSE 'experience'::public.post_type END,
  NULL, caption, 12, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload;

SELECT 'local_once' AS name, count(*)::text AS detail
FROM public.get_feed_with_related_data(
  'experience'::public.post_type, NULL, 'Local Vegas', 12, 0,
  '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload,
LATERAL jsonb_array_elements(payload->'posts') item
WHERE item->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4';

SELECT 'calendar' AS name, coalesce(sum(event_count), 0)::text AS detail
FROM public.get_home_hangout_occurrence_day_counts(
  DATE '2026-12-01', '11111111-1111-1111-1111-111111111111'::uuid, false,
  'America/Los_Angeles', 'international', 'US', -115.14, 36.17, 50000);

SELECT label AS name, coalesce(max(use_count), 0)::text AS detail
FROM (VALUES ('injera'), ('vegasnight'), ('strip'), ('meskel'), ('coffee')) AS wanted(label)
CROSS JOIN LATERAL public.get_bounded_tag_catalog(
  label, 10, 'international', 'US', -115.14, 36.17, 50000) catalog
WHERE catalog.tag = wanted.label
GROUP BY label;

SELECT 'legacy_hides_vegas' AS name, (payload::text LIKE '%eeeeeeeeeee4%')::text AS detail
FROM public.get_feed_with_related_data(
  NULL, NULL, 'Local Vegas', 12, 0, '11111111-1111-1111-1111-111111111111'::uuid,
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
SELECT count(*) FROM public.discovery_candidate_post_ids(
  'international', 'US',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography,
  50000
);

ROLLBACK;
SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
