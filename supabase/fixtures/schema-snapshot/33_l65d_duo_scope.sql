-- Disposable lab only. Synthetic ids. Both gates end false.

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, point, timezone, source_revision
) VALUES
  (344979, 'Addis Ababa', 'Addis Ababa', 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Africa/Addis_Ababa', 'lab'),
  (5506956, 'Las Vegas', 'Las Vegas', 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'America/Los_Angeles', 'lab'),
  (5128581, 'New York', 'New York', 'US', ST_SetSRID(ST_MakePoint(-74.01, 40.71), 4326)::geography, 'America/New_York', 'lab'),
  (2988507, 'Paris', 'Paris', 'FR', ST_SetSRID(ST_MakePoint(2.35, 48.85), 4326)::geography, 'Europe/Paris', 'lab'),
  (2643743, 'London', 'London', 'GB', ST_SetSRID(ST_MakePoint(-0.13, 51.51), 4326)::geography, 'Europe/London', 'lab')
ON CONFLICT (geoname_id) DO NOTHING;

INSERT INTO auth.users (id) VALUES
  ('a1111111-1111-1111-1111-111111111111'),
  ('a4444444-4444-4444-4444-444444444444')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, user_id, username, display_name, p2p_discover_enabled)
VALUES
  ('a2222222-2222-2222-2222-222222222222', 'a1111111-1111-1111-1111-111111111111', 'labviewer', 'Lab Viewer', true),
  ('a3333333-3333-3333-3333-333333333333', 'a4444444-4444-4444-4444-444444444444', 'labhost', 'Lab Host', true)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

INSERT INTO public.discovery_write_guard (pid)
VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();

INSERT INTO public.posts (
  id, author_id, type, caption, visibility, status, selected_dates, is_recurring,
  discovery_place_id, discovery_country_code, discovery_point, discovery_label,
  discovery_timezone, discovery_pool
) VALUES
  ('c1111111-1111-1111-1111-111111111101', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'discover addis', 'public', 'published', '["2027-07-15T12:00:00+00"]'::jsonb, false, 344979, 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Addis Ababa', 'Africa/Addis_Ababa', 'verified'),
  ('c1111111-1111-1111-1111-111111111102', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'discover vegas', 'public', 'published', '["2027-07-15T12:00:00+00"]'::jsonb, false, 5506956, 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'Las Vegas', 'America/Los_Angeles', 'verified'),
  ('c1111111-1111-1111-1111-111111111103', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'discover new york', 'public', 'published', '["2027-07-15T12:00:00+00"]'::jsonb, false, 5128581, 'US', ST_SetSRID(ST_MakePoint(-74.01, 40.71), 4326)::geography, 'New York', 'America/New_York', 'verified'),
  ('c2222222-2222-2222-2222-222222222201', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'duo addis', 'public', 'published', '["2027-07-15T12:00:00+00"]'::jsonb, false, 344979, 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Addis Ababa', 'Africa/Addis_Ababa', 'verified'),
  ('c2222222-2222-2222-2222-222222222202', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'duo vegas', 'public', 'published', '["2027-07-15T12:00:00+00"]'::jsonb, false, 5506956, 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'Las Vegas', 'America/Los_Angeles', 'verified'),
  ('c2222222-2222-2222-2222-222222222203', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'duo new york', 'public', 'published', '["2027-07-15T12:00:00+00"]'::jsonb, false, 5128581, 'US', ST_SetSRID(ST_MakePoint(-74.01, 40.71), 4326)::geography, 'New York', 'America/New_York', 'verified'),
  ('c2222222-2222-2222-2222-222222222204', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'unrelated paris', 'public', 'published', '["2027-07-22T12:00:00+00"]'::jsonb, false, 2988507, 'FR', ST_SetSRID(ST_MakePoint(2.35, 48.85), 4326)::geography, 'Paris', 'Europe/Paris', 'verified'),
  ('c2222222-2222-2222-2222-222222222205', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'blocked london', 'public', 'published', '["2027-07-20T12:00:00+00"]'::jsonb, false, 2643743, 'GB', ST_SetSRID(ST_MakePoint(-0.13, 51.51), 4326)::geography, 'London', 'Europe/London', 'verified'),
  ('c2222222-2222-2222-2222-222222222206', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'draft interest', 'public', 'draft', '["2027-07-21T12:00:00+00"]'::jsonb, false, 344979, 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Addis Ababa', 'Africa/Addis_Ababa', 'verified'),
  ('c2222222-2222-2222-2222-222222222207', 'a4444444-4444-4444-4444-444444444444', 'hangout', 'friends only', 'friends', 'published', '["2027-07-19T12:00:00+00"]'::jsonb, false, 344979, 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Addis Ababa', 'Africa/Addis_Ababa', 'verified');

DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();

CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

INSERT INTO public.social_opportunities (
  id, kind, source_post_id, creator_id, status, discoverable_until
) VALUES
  ('d1111111-1111-1111-1111-111111111101', 'pair_up', 'c1111111-1111-1111-1111-111111111101', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d1111111-1111-1111-1111-111111111102', 'pair_up', 'c1111111-1111-1111-1111-111111111102', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d1111111-1111-1111-1111-111111111103', 'pair_up', 'c1111111-1111-1111-1111-111111111103', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222201', 'pair_up', 'c2222222-2222-2222-2222-222222222201', 'a1111111-1111-1111-1111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222211', 'pair_up', 'c2222222-2222-2222-2222-222222222201', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222202', 'pair_up', 'c2222222-2222-2222-2222-222222222202', 'a1111111-1111-1111-1111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222212', 'pair_up', 'c2222222-2222-2222-2222-222222222202', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222203', 'pair_up', 'c2222222-2222-2222-2222-222222222203', 'a1111111-1111-1111-1111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222213', 'pair_up', 'c2222222-2222-2222-2222-222222222203', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222204', 'pair_up', 'c2222222-2222-2222-2222-222222222204', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222205', 'pair_up', 'c2222222-2222-2222-2222-222222222205', 'a1111111-1111-1111-1111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222215', 'pair_up', 'c2222222-2222-2222-2222-222222222205', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222206', 'pair_up', 'c2222222-2222-2222-2222-222222222206', 'a1111111-1111-1111-1111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222216', 'pair_up', 'c2222222-2222-2222-2222-222222222206', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222207', 'pair_up', 'c2222222-2222-2222-2222-222222222207', 'a1111111-1111-1111-1111-111111111111', 'active', '2027-08-01T00:00:00Z'),
  ('d2222222-2222-2222-2222-222222222217', 'pair_up', 'c2222222-2222-2222-2222-222222222207', 'a4444444-4444-4444-4444-444444444444', 'active', '2027-08-01T00:00:00Z');

INSERT INTO public.social_opportunity_interests (from_opportunity_id, to_opportunity_id)
VALUES
  ('d2222222-2222-2222-2222-222222222201', 'd2222222-2222-2222-2222-222222222211'),
  ('d2222222-2222-2222-2222-222222222202', 'd2222222-2222-2222-2222-222222222212'),
  ('d2222222-2222-2222-2222-222222222203', 'd2222222-2222-2222-2222-222222222213'),
  ('d2222222-2222-2222-2222-222222222205', 'd2222222-2222-2222-2222-222222222215'),
  ('d2222222-2222-2222-2222-222222222215', 'd2222222-2222-2222-2222-222222222205'),
  ('d2222222-2222-2222-2222-222222222206', 'd2222222-2222-2222-2222-222222222216'),
  ('d2222222-2222-2222-2222-222222222216', 'd2222222-2222-2222-2222-222222222206'),
  ('d2222222-2222-2222-2222-222222222207', 'd2222222-2222-2222-2222-222222222217');

INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('a1111111-1111-1111-1111-111111111111', 'a4444444-4444-4444-4444-444444444444');

-- The block above would also hide the legitimate host. Use a third account for the block.
DELETE FROM public.user_blocks
WHERE blocker_user_id = 'a1111111-1111-1111-1111-111111111111'
  AND blocked_user_id = 'a4444444-4444-4444-4444-444444444444';

INSERT INTO auth.users (id) VALUES ('a5555555-5555-5555-5555-555555555505')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (id, user_id, username, display_name, p2p_discover_enabled)
VALUES ('a6666666-6666-6666-6666-666666666605', 'a5555555-5555-5555-5555-555555555505', 'labblocked', 'Lab Blocked', true)
ON CONFLICT (id) DO NOTHING;

UPDATE public.social_opportunities
SET creator_id = 'a5555555-5555-5555-5555-555555555505'
WHERE id = 'd2222222-2222-2222-2222-222222222215';

INSERT INTO public.user_blocks (blocker_user_id, blocked_user_id)
VALUES ('a1111111-1111-1111-1111-111111111111', 'a5555555-5555-5555-5555-555555555505');

INSERT INTO public.conversations (id, kind, title, created_by)
VALUES ('e1111111-1111-1111-1111-111111111101', 'group', 'Lab group', 'a4444444-4444-4444-4444-444444444444');
INSERT INTO public.conversation_members (conversation_id, user_id, role)
VALUES
  ('e1111111-1111-1111-1111-111111111101', 'a1111111-1111-1111-1111-111111111111', 'member'),
  ('e1111111-1111-1111-1111-111111111101', 'a4444444-4444-4444-4444-444444444444', 'member');
INSERT INTO public.messages (id, conversation_id, sender_user_id, body, client_message_id)
VALUES (
  'e2222222-2222-2222-2222-222222222201',
  'e1111111-1111-1111-1111-111111111101',
  'a4444444-4444-4444-4444-444444444444',
  'still here',
  'e3333333-3333-3333-3333-333333333301'
);

CREATE OR REPLACE FUNCTION public.l65d_positive_days(p_surface text, p_mode text, p_country text, p_lon double precision, p_lat double precision)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_sum integer;
BEGIN
  SELECT COALESCE(SUM(opportunity_count), 0)
    INTO v_sum
  FROM public.get_people_opportunity_day_counts(
    DATE '2027-07-01', p_surface, NULL, NULL,
    p_mode, p_country, p_lon, p_lat, 50000, 'Africa/Addis_Ababa'
  );
  RETURN v_sum;
END;
$$;

CREATE OR REPLACE FUNCTION public.l65d_day_count(p_surface text, p_day date, p_mode text, p_country text, p_lon double precision, p_lat double precision)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT opportunity_count INTO v_count
  FROM public.get_people_opportunity_day_counts(
    DATE '2027-07-01', p_surface, NULL, NULL,
    p_mode, p_country, p_lon, p_lat, 50000, 'Africa/Addis_Ababa'
  )
  WHERE day = p_day;
  RETURN COALESCE(v_count, 0);
END;
$$;
