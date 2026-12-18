INSERT INTO public.profiles (user_id, username, display_name, created_at)
SELECT '11111111-1111-4111-8111-111111111104', 'lab_gap', 'Gap', cohort.closed_at + interval '1 second'
FROM public.discovery_legacy_cohort cohort;
