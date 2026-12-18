-- Disposable lab only. Runs after the cohort migration is applied a second time.

DO $$
DECLARE
  gap_rows integer;
  cutoff_count integer;
  release_gate boolean;
  publish_gate boolean;
BEGIN
  SELECT count(*) INTO gap_rows
  FROM public.user_discovery_preferences
  WHERE user_id = 'c1000000-0000-4000-8000-000000000005';

  SELECT count(*) INTO cutoff_count FROM public.discovery_legacy_cohort;

  release_gate := public.discovery_international_release_enabled();
  publish_gate := public.discovery_international_publishing_enabled();

  IF gap_rows <> 0 THEN
    RAISE EXCEPTION 'account created after the cutoff was classified';
  END IF;
  IF cutoff_count <> 1 THEN
    RAISE EXCEPTION 'cohort cutoff moved on rerun';
  END IF;
  IF release_gate OR publish_gate THEN
    RAISE EXCEPTION 'an international gate is open';
  END IF;
  IF (SELECT count(*) FROM public.user_discovery_preferences) <> 3 THEN
    RAISE EXCEPTION 'rerun changed the preference population';
  END IF;
END
$$;
