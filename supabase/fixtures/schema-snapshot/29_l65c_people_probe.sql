-- Closed release gate rejects international People discovery.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', false);
DO $body$
BEGIN
  PERFORM public.list_combined_discover_candidates(
    20, NULL, NULL, NULL, NULL, 30,
    'international', 'US', -115.14, 36.17, 50000, 'America/Los_Angeles'
  );
  RAISE EXCEPTION 'international people discovery should be closed';
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END;
$body$;
RESET ROLE;

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

INSERT INTO public.social_opportunities (
  id, kind, source_post_id, creator_id, status, discoverable_until, occurs_at, description
) VALUES (
  'b5555555-5555-5555-5555-555555555555',
  'open_plan',
  'a5555555-5555-5555-5555-555555555555',
  'a1111111-1111-1111-1111-111111111111',
  'active',
  now() + interval '30 days',
  '2027-07-16T02:00:00Z',
  'vegas plan'
) ON CONFLICT (id) DO NOTHING;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a4444444-4444-4444-4444-444444444444', false);
SELECT position(
  'a5555555-5555-5555-5555-555555555555'
  IN public.list_open_plan_candidates(
    20, NULL, DATE '2027-07-01', DATE '2027-07-31',
    'international', 'US', -115.14, 36.17, 50000
  )::text
) > 0 AS vegas_open_plan_visible;
RESET ROLE;

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
SELECT public.discovery_international_release_enabled() AS release_gate;
