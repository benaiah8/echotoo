-- Disposable lab only. Runs after the corrected cohort migration.

DO $$
DECLARE
  established_origin text;
  established_center boolean;
  deleted_origin text;
  chosen_origin text;
  chosen_radius integer;
  chosen_updated timestamptz;
  orphan_rows integer;
  preference_rows integer;
BEGIN
  SELECT origin, center IS NULL
    INTO established_origin, established_center
  FROM public.user_discovery_preferences
  WHERE user_id = 'c1000000-0000-4000-8000-000000000001';

  SELECT origin INTO deleted_origin
  FROM public.user_discovery_preferences
  WHERE user_id = 'c1000000-0000-4000-8000-000000000003';

  SELECT origin, radius_m, updated_at
    INTO chosen_origin, chosen_radius, chosen_updated
  FROM public.user_discovery_preferences
  WHERE user_id = 'c1000000-0000-4000-8000-000000000004';

  SELECT count(*) INTO orphan_rows
  FROM public.user_discovery_preferences
  WHERE user_id = 'c1000000-0000-4000-8000-000000000002';

  SELECT count(*) INTO preference_rows FROM public.user_discovery_preferences;

  IF established_origin IS DISTINCT FROM 'legacy_addis' OR established_center IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'established account did not keep a coordinate-free legacy preference';
  END IF;
  IF deleted_origin IS DISTINCT FROM 'legacy_addis' THEN
    RAISE EXCEPTION 'soft-deleted account was not included';
  END IF;
  IF chosen_origin IS DISTINCT FROM 'chosen'
     OR chosen_radius IS DISTINCT FROM 25000
     OR chosen_updated IS DISTINCT FROM '2026-01-01 00:00:00+00' THEN
    RAISE EXCEPTION 'existing chosen preference was changed';
  END IF;
  IF orphan_rows <> 0 THEN
    RAISE EXCEPTION 'orphaned profile received a preference';
  END IF;
  IF preference_rows <> 3 THEN
    RAISE EXCEPTION 'unexpected preference count %', preference_rows;
  END IF;
  IF (SELECT count(*) FROM public.discovery_legacy_cohort) <> 1 THEN
    RAISE EXCEPTION 'cohort cutoff was not recorded once';
  END IF;
END
$$;
