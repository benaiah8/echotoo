-- Disposable lab only. The gap account is created after the cutoff.

INSERT INTO auth.users (id)
VALUES ('c1000000-0000-4000-8000-000000000005')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (user_id, username, display_name, created_at)
SELECT
  'c1000000-0000-4000-8000-000000000005',
  'l67b_gap',
  'Gap',
  cohort.closed_at + interval '1 second'
FROM public.discovery_legacy_cohort cohort
ON CONFLICT (user_id) DO NOTHING;
