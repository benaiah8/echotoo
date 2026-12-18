-- Existing Ethiopian rows stay visible. International mode stays closed.
SELECT coalesce(sum(event_count), 0) AS addis_december_events
FROM public.get_home_hangout_occurrence_day_counts(
  DATE '2026-12-01',
  '11111111-1111-1111-1111-111111111111',
  false,
  'Africa/Addis_Ababa',
  'legacy',
  NULL, NULL, NULL, NULL
);

SELECT tag, use_count
FROM public.get_bounded_tag_catalog(NULL, 48, 'legacy', NULL, NULL, NULL, NULL)
WHERE tag IN ('injera', 'vegasnight', 'coffee')
ORDER BY tag;

BEGIN;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

INSERT INTO public.posts (id, author_id, type, caption, visibility, status, tags)
VALUES (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6',
  '44444444-4444-4444-4444-444444444444',
  'experience',
  'followed vegas note',
  'public',
  'draft',
  ARRAY['vegasnight']
);

SELECT discovery_country_code, discovery_timezone
FROM public.set_post_discovery_place(
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6',
  5506956,
  NULL,
  NULL
);

UPDATE public.posts
SET status = 'published'
WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6';

RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

DO $$
DECLARE
  v_legacy integer;
  v_international text;
  v_events integer;
  v_tags integer;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SELECT count(*) INTO v_legacy
  FROM jsonb_array_elements(public.get_feed_with_related_data(
    NULL, NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
    NULL, NULL, false, NULL, NULL, NULL, NULL, true, 'legacy', NULL, NULL, NULL, NULL
  )->'posts') p
  WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6';
  BEGIN
    SELECT count(*) INTO v_events
    FROM jsonb_array_elements(public.get_feed_with_related_data(
      'experience', NULL, NULL, 20, 0, '11111111-1111-1111-1111-111111111111',
      NULL, NULL, false, NULL, NULL, NULL, NULL, true,
      'international', 'US', -115.1398, 36.1699, 50000
    )->'posts') p
    WHERE p->>'id' = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6';
    v_international := 'returned ' || v_events::text;
  EXCEPTION WHEN OTHERS THEN
    v_international := SQLERRM;
  END;
  SELECT count(*) INTO v_tags
  FROM public.get_bounded_tag_catalog(NULL, 48, 'legacy', NULL, NULL, NULL, NULL) c
  WHERE c.tag = 'vegasnight' AND c.use_count > 0;
  RAISE NOTICE 'followed_vegas_legacy=% international=% vegasnight_counted=%',
    v_legacy, v_international, v_tags;
END $$;

ROLLBACK;

SELECT public.discovery_international_release_enabled() AS release_gate_after,
       public.discovery_international_publishing_enabled() AS publish_gate_after,
       (SELECT count(*) FROM public.posts WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee6') AS vegas_row_after;

DO $$
DECLARE
  v_detail text;
  v_people integer;
  v_combined integer;
BEGIN
  BEGIN
    SELECT coalesce(sum(opportunity_count), 0) INTO v_people
    FROM public.get_people_opportunity_day_counts(
      DATE '2026-12-01', 'discover', NULL, NULL, 'legacy', NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa'
    );
    v_detail := 'rows_sum=' || v_people::text;
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  RAISE NOTICE 'people_calendar=%', v_detail;
  BEGIN
    SELECT jsonb_array_length(COALESCE(payload->'candidates', '[]'::jsonb)) INTO v_combined
    FROM public.list_combined_discover_candidates(
      5, NULL, NULL, NULL, NULL, 0, 'legacy', NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa'
    ) payload;
    v_detail := 'candidates=' || v_combined::text;
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  RAISE NOTICE 'combined=%', v_detail;
  BEGIN
    PERFORM public.list_combined_discover_candidates(
      5, NULL, NULL, NULL, NULL, 0, 'international', 'US', -115.1398, 36.1699, 50000, 'America/Los_Angeles'
    );
    v_detail := 'unexpectedly allowed';
  EXCEPTION WHEN OTHERS THEN
    v_detail := SQLERRM;
  END;
  RAISE NOTICE 'combined_international=%', v_detail;
END $$;
