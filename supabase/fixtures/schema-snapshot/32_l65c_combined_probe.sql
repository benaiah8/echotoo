CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a4444444-4444-4444-4444-444444444444', false);
SELECT position(
  'a5555555-5555-5555-5555-555555555555'
  IN public.list_combined_discover_candidates(
    20, NULL, NULL, DATE '2027-07-01', DATE '2027-07-31', 30,
    'international', 'US', -115.14, 36.17, 50000, 'America/Los_Angeles'
  )::text
) > 0 AS vegas_in_combined,
left(public.list_combined_discover_candidates(
  20, NULL, NULL, DATE '2027-07-01', DATE '2027-07-31', 30,
  'international', 'US', -115.14, 36.17, 50000, 'America/Los_Angeles'
)::text, 240) AS sample;
RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
