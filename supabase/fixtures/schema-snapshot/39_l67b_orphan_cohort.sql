-- Disposable lab only. Synthetic ids. Reproduces the production foreign-key
-- failure, then the corrected cohort is applied by the caller.

INSERT INTO auth.users (id) VALUES
  ('c1000000-0000-4000-8000-000000000001'),
  ('c1000000-0000-4000-8000-000000000003'),
  ('c1000000-0000-4000-8000-000000000004')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (user_id, username, display_name, created_at, deleted_at)
VALUES
  ('c1000000-0000-4000-8000-000000000001', 'l67b_established', 'Established', now() - interval '30 days', NULL),
  ('c1000000-0000-4000-8000-000000000002', 'l67b_orphan', 'Orphan', now() - interval '30 days', NULL),
  ('c1000000-0000-4000-8000-000000000003', 'l67b_deleted', 'Deleted', now() - interval '30 days', now()),
  ('c1000000-0000-4000-8000-000000000004', 'l67b_chosen', 'Chosen', now() - interval '30 days', NULL)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.user_discovery_preferences (
  user_id, origin, mode, radius_m, updated_at
) VALUES (
  'c1000000-0000-4000-8000-000000000004',
  'chosen',
  'manual',
  25000,
  '2026-01-01 00:00:00+00'
)
ON CONFLICT (user_id) DO NOTHING;

DO $$
BEGIN
  INSERT INTO public.user_discovery_preferences (user_id, origin, mode, radius_m)
  SELECT p.user_id, 'legacy_addis', 'auto', 50000
  FROM public.profiles p
  WHERE p.username = 'l67b_orphan';
  RAISE EXCEPTION 'unfiltered orphan insert was accepted';
EXCEPTION
  WHEN foreign_key_violation THEN
    RAISE NOTICE 'reproduced user_discovery_preferences_user_id_fkey';
END
$$;
