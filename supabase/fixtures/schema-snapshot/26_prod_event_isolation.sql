BEGIN;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
INSERT INTO public.posts (id, author_id, type, caption, visibility, status, tags)
VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4',
  '44444444-4444-4444-4444-444444444444',
  'hangout', 'vegas event', 'public', 'draft', ARRAY['vegasnight']
);
SELECT discovery_country_code FROM public.set_post_discovery_place(
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4', 5506956,
  '[{"year":2026,"month":12,"day":10,"hours":19,"minutes":0}]'::jsonb, NULL
);
UPDATE public.posts SET status = 'published'
WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4';
RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
DO $$
DECLARE
  v_legacy integer;
  v_addis integer;
  v_international text;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SELECT count(*) INTO v_legacy
  FROM jsonb_array_elements(public.get_feed_with_related_data(
    'hangout', NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
    NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
    'legacy', NULL, NULL, NULL, NULL
  )->'posts') p
  WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4';
  SELECT count(*) INTO v_addis
  FROM jsonb_array_elements(public.get_feed_with_related_data(
    'hangout', NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
    NULL, 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
    'ethiopia', 'ET', 38.7578, 9.0301, 50000
  )->'posts') p
  WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee4';
  BEGIN
    PERFORM public.get_feed_with_related_data(
      'hangout', NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
      NULL, 'America/Los_Angeles', false, NULL, NULL, NULL, NULL, true,
      'international', 'US', -115.1398, 36.1699, 50000
    );
    v_international := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_international := SQLERRM;
  END;
  RAISE NOTICE 'vegas_event_legacy=% vegas_event_addis=% vegas_event_international=%',
    v_legacy, v_addis, v_international;
END $$;
ROLLBACK;
SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
