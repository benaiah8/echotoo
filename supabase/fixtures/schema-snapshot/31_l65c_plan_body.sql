CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a4444444-4444-4444-4444-444444444444', false);
SELECT length(body) AS body_len, left(body, 500) AS body
FROM (
  SELECT public.list_open_plan_candidates(
    20, NULL, DATE '2027-07-01', DATE '2027-07-31',
    'international', 'US', -115.14, 36.17, 50000
  )::text AS body
) s;
RESET ROLE;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
