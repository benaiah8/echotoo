INSERT INTO auth.users (id) VALUES
  ('11111111-1111-4111-8111-111111111101'),
  ('11111111-1111-4111-8111-111111111102'),
  ('11111111-1111-4111-8111-111111111103'),
  ('11111111-1111-4111-8111-111111111104');

INSERT INTO public.profiles (user_id, username, display_name, created_at) VALUES
  ('11111111-1111-4111-8111-111111111101', 'lab_established', 'Established', now() - interval '2 days'),
  ('11111111-1111-4111-8111-111111111102', 'lab_chosen', 'Chosen', now() - interval '2 days'),
  ('11111111-1111-4111-8111-111111111103', 'lab_deleted', 'Deleted', now() - interval '2 days');

UPDATE public.profiles
SET deleted_at = now()
WHERE username = 'lab_deleted';

INSERT INTO public.user_discovery_preferences (
  user_id, origin, mode, country_code, radius_m, center, timezone
)
SELECT p.user_id, 'chosen', 'manual', 'US', 50000,
       ST_SetSRID(ST_MakePoint(-115.1398, 36.1699), 4326)::geography,
       'America/Los_Angeles'
FROM public.profiles p
WHERE p.username = 'lab_chosen';
