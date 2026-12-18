CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT '44444444-4444-4444-4444-444444444444'::uuid $$;

DO $neg$
BEGIN
  BEGIN
    UPDATE public.posts
    SET selected_dates = '["2026-12-11T19:00:00Z"]'::jsonb
    WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4';
    RAISE NOTICE 'direct_schedule unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'direct_schedule %', SQLERRM;
  END;
  BEGIN
    PERFORM public.set_post_discovery_place(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', 5506956,
      '[{"year":2026,"month":12,"day":9,"hours":19,"minutes":0}]'::jsonb,
      ARRAY['2026-12-09T19:00:00Z'::timestamptz]
    );
    RAISE NOTICE 'mismatched_instant unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'mismatched_instant %', SQLERRM;
  END;
  BEGIN
    UPDATE public.posts SET status = 'published'
    WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4';
    RAISE NOTICE 'direct_publish unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'direct_publish %', SQLERRM;
  END;
END
$neg$;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT '11111111-1111-1111-1111-111111111111'::uuid $$;

BEGIN;
ALTER TABLE public.posts DISABLE TRIGGER posts_guard_discovery_write;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, selected_dates,
  discovery_pool, discovery_country_code, discovery_timezone, discovery_point
) VALUES (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5',
  '44444444-4444-4444-4444-444444444444',
  'experience', 'Published Vegas', 'published', 'public',
  '["2026-12-10T03:00:00Z"]'::jsonb,
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography
);
SELECT 'legacy_hides_us' AS name, (payload::text LIKE '%aaaaaaaaaaa5%')::text AS detail
FROM public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL) payload;
SELECT 'international_same_city' AS name, (payload::text LIKE '%aaaaaaaaaaa5%')::text AS detail
FROM public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  DATE '2026-12-09', 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -115.14, 36.17, 50000) payload;
SELECT 'international_far' AS name, (payload::text LIKE '%aaaaaaaaaaa5%')::text AS detail
FROM public.get_feed_with_related_data(
  NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111'::uuid,
  DATE '2026-12-09', 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
  'international', 'US', -74.00, 40.71, 5000) payload;
ROLLBACK;

SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;

INSERT INTO public.discovery_write_guard (pid) VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, selected_dates, is_recurring,
  recurrence_days, recurrence_ends_on, discovery_pool, tags
)
SELECT
  ('dddddddd-dddd-dddd-dddd-' || lpad(g::text, 12, '0'))::uuid,
  '44444444-4444-4444-4444-444444444444',
  'hangout', 'density', 'published', 'public',
  '["2026-12-09T16:00:00Z"]'::jsonb, true, ARRAY['WE'], DATE '2026-12-20',
  'et_legacy', ARRAY['coffee']
FROM generate_series(1, 1000) AS g;
DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

EXPLAIN (ANALYZE, BUFFERS)
SELECT payload->>'count'
FROM public.get_feed_with_related_data(
  'hangout'::public.post_type, NULL, 'coffee', 12, 0,
  '11111111-1111-1111-1111-111111111111'::uuid,
  DATE '2026-12-09', 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL) payload;
