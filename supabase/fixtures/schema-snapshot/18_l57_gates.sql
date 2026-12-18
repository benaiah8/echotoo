BEGIN;
ALTER TABLE public.posts DISABLE TRIGGER posts_guard_discovery_write;
INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility,
  discovery_pool, discovery_country_code, discovery_timezone, discovery_point
) VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6',
  '44444444-4444-4444-4444-444444444444',
  'experience', 'Closed Vegas note', 'published', 'public',
  'verified', 'US', 'America/Los_Angeles',
  ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography
);
SELECT 'gate_false_legacy' AS name, (payload::text LIKE '%eeeeeeeeeee6%')::text AS detail
FROM public.get_feed_with_related_data(
  'experience'::public.post_type, NULL, 'Closed Vegas', 12, 0,
  '11111111-1111-1111-1111-111111111111'::uuid,
  NULL, NULL, false, NULL, NULL, NULL, NULL, true,
  'legacy', NULL, NULL, NULL, NULL) payload;
SELECT 'gate_false_international' AS name, 'raised' AS detail
WHERE false;
DO $raise$
BEGIN
  PERFORM public.get_feed_with_related_data(
    NULL, NULL, NULL, 12, 0, '11111111-1111-1111-1111-111111111111'::uuid,
    NULL, NULL, false, NULL, NULL, NULL, NULL, true,
    'international', 'US', -115.14, 36.17, 50000);
  RAISE NOTICE 'international_while_closed allowed';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'international_while_closed %', SQLERRM;
END
$raise$;
ROLLBACK;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT '44444444-4444-4444-4444-444444444444'::uuid $$;

INSERT INTO public.discovery_write_guard (pid) VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();
INSERT INTO public.posts (id, author_id, type, caption, status, visibility, discovery_pool)
VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7',
  '44444444-4444-4444-4444-444444444444',
  'hangout', 'Guadalajara author Vegas event', 'draft', 'public', 'verified'
);
DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

SELECT discovery_timezone, discovery_country_code
FROM public.set_post_discovery_place(
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7',
  5506956,
  '[{"year":2026,"month":12,"day":9,"hours":19,"minutes":0}]'::jsonb,
  NULL
);
SELECT selected_dates->>0 AS instant FROM public.posts
WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee7';

DO $rev$
BEGIN
  PERFORM public.set_managed_publishing_city('44444444-4444-4444-4444-444444444444', 5506956);
  RAISE NOTICE 'managed_city allowed';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'managed_city %', SQLERRM;
END
$rev$;
