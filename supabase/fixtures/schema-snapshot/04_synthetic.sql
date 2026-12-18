-- Synthetic rows only. No production records.
-- is_report_reviewer is not part of the schema snapshot because its production
-- body depends on an extension function the lab image does not load. A normal
-- author is not a reviewer.
CREATE OR REPLACE FUNCTION public.is_report_reviewer(uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT '11111111-1111-1111-1111-111111111111'::uuid $$;

INSERT INTO public.geo_places (
  geoname_id, name, ascii_name, country_code, point, timezone, source_revision
) VALUES
  (344979, 'Addis Ababa', 'Addis Ababa', 'ET', ST_SetSRID(ST_MakePoint(38.74, 9.03), 4326)::geography, 'Africa/Addis_Ababa', 'lab'),
  (5506956, 'Las Vegas', 'Las Vegas', 'US', ST_SetSRID(ST_MakePoint(-115.14, 36.17), 4326)::geography, 'America/Los_Angeles', 'lab'),
  (1283240, 'Kathmandu', 'Kathmandu', 'NP', ST_SetSRID(ST_MakePoint(85.32, 27.70), 4326)::geography, 'Asia/Kathmandu', 'lab');

INSERT INTO public.profiles (id, user_id, username, display_name)
VALUES
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'viewer', 'Viewer'),
  ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'host', 'Host');

INSERT INTO public.discovery_write_guard (pid)
VALUES (pg_backend_pid())
ON CONFLICT (pid) DO UPDATE SET armed_at = now();

INSERT INTO public.posts (
  id, author_id, type, caption, status, visibility, selected_dates, is_recurring,
  recurrence_days, recurrence_ends_on, discovery_pool, discovery_country_code,
  discovery_timezone, discovery_point, tags
) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '44444444-4444-4444-4444-444444444444', 'hangout', 'Addis weekly',
   'published', 'public', '["2026-12-09T16:00:00Z"]'::jsonb, true, ARRAY['WE'], DATE '2026-12-20',
   'et_legacy', NULL, NULL, NULL, ARRAY['coffee']),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', '44444444-4444-4444-4444-444444444444', 'experience', 'Addis evening',
   'published', 'public', '["2026-12-09T16:00:00Z"]'::jsonb, false, NULL, NULL,
   'et_legacy', NULL, NULL, NULL, ARRAY['coffee']);

INSERT INTO public.activities (post_id, order_idx, title, additional_info)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 0, 'Walk', '{}'::jsonb);

INSERT INTO public.social_opportunities (
  id, kind, source_post_id, creator_id, status, discoverable_until, occurs_at, description
) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'pair_up', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
   '44444444-4444-4444-4444-444444444444', 'active', now() + interval '10 days', NULL, 'duo'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'open_plan', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3',
   '44444444-4444-4444-4444-444444444444', 'active', now() + interval '10 days', '2026-12-09T16:00:00Z', 'plan');

INSERT INTO public.conversations (id, kind, title, created_by)
VALUES ('cccccccc-cccc-cccc-cccc-ccccccccccc1', 'group', 'Lab group', '44444444-4444-4444-4444-444444444444');

INSERT INTO public.social_opportunities (
  id, kind, source_post_id, creator_id, status, discoverable_until, conversation_id, description
) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3', 'group_up', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
   '44444444-4444-4444-4444-444444444444', 'active', now() + interval '10 days',
   'cccccccc-cccc-cccc-cccc-ccccccccccc1', 'group');

DELETE FROM public.discovery_write_guard WHERE pid = pg_backend_pid();
