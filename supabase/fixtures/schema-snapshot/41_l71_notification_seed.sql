-- Disposable lab only. Synthetic ids. Gates stay false until a test opens them.

DELETE FROM public.notifications
WHERE entity_id = 'c2000000-0000-0000-0000-000000000010';
DELETE FROM public.activities
WHERE post_id = 'c2000000-0000-0000-0000-000000000010';
DELETE FROM public.posts
WHERE id = 'c2000000-0000-0000-0000-000000000010';
DELETE FROM public.notification_settings
WHERE target_user_id = 'a2222222-2222-2222-2222-222222222222'
   OR user_id IN (
     'a3333333-3333-3333-3333-333333333333',
     'a4444444-4444-4444-4444-444444444444',
     'a5555555-5555-5555-5555-555555555550',
     'a5555555-5555-5555-5555-555555555555'
   );
DELETE FROM public.follows
WHERE following_id = 'a2222222-2222-2222-2222-222222222222';
DELETE FROM public.profile_location_preferences
WHERE user_id IN (
  'a1111111-1111-1111-1111-111111111111',
  'a4444444-4444-4444-4444-444444444444',
  'a5555555-5555-5555-5555-555555555555',
  'a6666666-6666-6666-6666-666666666666'
);
DELETE FROM public.profiles
WHERE id IN (
  'a2222222-2222-2222-2222-222222222222',
  'a3333333-3333-3333-3333-333333333333',
  'a5555555-5555-5555-5555-555555555550',
  'a6666666-6666-6666-6666-666666666660'
);
DELETE FROM auth.users
WHERE id IN (
  'a1111111-1111-1111-1111-111111111111',
  'a4444444-4444-4444-4444-444444444444',
  'a5555555-5555-5555-5555-555555555555',
  'a6666666-6666-6666-6666-666666666666'
);

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, point, timezone, source_revision
) VALUES
  (344979, 'Addis Ababa', 'Addis Ababa', 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Africa/Addis_Ababa', 'lab'),
  (5506956, 'Las Vegas', 'Las Vegas', 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'America/Los_Angeles', 'lab')
ON CONFLICT (geoname_id) DO NOTHING;

INSERT INTO auth.users (id) VALUES
  ('a1111111-1111-1111-1111-111111111111'),
  ('a4444444-4444-4444-4444-444444444444'),
  ('a5555555-5555-5555-5555-555555555555'),
  ('a6666666-6666-6666-6666-666666666666');

INSERT INTO public.profiles (id, user_id, username, display_name) VALUES
  ('a2222222-2222-2222-2222-222222222222', 'a1111111-1111-1111-1111-111111111111', 'addisauthor', 'Addis Author'),
  ('a3333333-3333-3333-3333-333333333333', 'a4444444-4444-4444-4444-444444444444', 'vegasfollower', 'Vegas Follower'),
  ('a5555555-5555-5555-5555-555555555550', 'a5555555-5555-5555-5555-555555555555', 'mutedfollower', 'Muted Follower'),
  ('a6666666-6666-6666-6666-666666666660', 'a6666666-6666-6666-6666-666666666666', 'unsetfollower', 'Unset Follower');

INSERT INTO public.follows (follower_id, following_id, status) VALUES
  ('a3333333-3333-3333-3333-333333333333', 'a2222222-2222-2222-2222-222222222222', 'approved'),
  ('a5555555-5555-5555-5555-555555555550', 'a2222222-2222-2222-2222-222222222222', 'approved'),
  ('a6666666-6666-6666-6666-666666666660', 'a2222222-2222-2222-2222-222222222222', 'approved');

-- The client stores profile ids, matching notification_settings' foreign keys.
INSERT INTO public.notification_settings (user_id, target_user_id, enabled) VALUES
  ('a3333333-3333-3333-3333-333333333333', 'a2222222-2222-2222-2222-222222222222', true),
  ('a5555555-5555-5555-5555-555555555550', 'a2222222-2222-2222-2222-222222222222', false);

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
