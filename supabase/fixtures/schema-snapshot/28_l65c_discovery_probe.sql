INSERT INTO public.discovery_write_guard (pid)
VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();

UPDATE public.posts
SET selected_dates = '["2027-07-16T02:00:00+00"]'::jsonb
WHERE id = 'a5555555-5555-5555-5555-555555555555';

DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);

SELECT
  (
    SELECT count(*)
    FROM jsonb_array_elements(public.get_feed_with_related_data(
      NULL, NULL, NULL, 20, 0, 'a1111111-1111-1111-1111-111111111111',
      NULL, 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
      'international', 'US', -115.14, 36.17, 50000
    )->'posts') p
    WHERE p->>'id' = 'a5555555-5555-5555-5555-555555555555'
  ) AS vegas_international,
  (
    SELECT count(*)
    FROM jsonb_array_elements(public.get_feed_with_related_data(
      NULL, NULL, NULL, 20, 0, 'a1111111-1111-1111-1111-111111111111',
      NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
      'legacy', NULL, NULL, NULL, NULL
    )->'posts') p
    WHERE p->>'id' = 'a5555555-5555-5555-5555-555555555555'
  ) AS vegas_legacy,
  (
    SELECT count(*)
    FROM jsonb_array_elements(public.get_feed_with_related_data(
      NULL, NULL, NULL, 20, 0, 'a1111111-1111-1111-1111-111111111111',
      NULL, 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
      'international', 'US', -115.14, 36.17, 50000
    )->'posts') p
    WHERE p->>'id' = 'a5555555-5555-5555-5555-555555555556'
  ) AS draft_international,
  (
    SELECT count(*)
    FROM jsonb_array_elements(public.get_feed_with_related_data(
      NULL, NULL, NULL, 20, 0, 'a1111111-1111-1111-1111-111111111111',
      NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
      'legacy', NULL, NULL, NULL, NULL
    )->'posts') p
    WHERE p->>'id' = 'a6666666-6666-6666-6666-666666666662'
  ) AS addis_legacy;

RESET ROLE;

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
