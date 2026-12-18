DO $$
DECLARE
  v_established text;
  v_center_null boolean;
  v_chosen text;
  v_country text;
  v_deleted text;
  v_gap integer;
  v_rows integer;
  v_owner jsonb;
  v_other jsonb;
  v_missing jsonb;
  v_saved jsonb;
  v_cleared jsonb;
  v_city text;
  v_code text;
  v_place integer;
BEGIN
  SELECT count(*) INTO v_rows FROM public.discovery_legacy_cohort;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'cohort must stay one row';
  END IF;

  SELECT pref.origin, pref.center IS NULL
    INTO v_established, v_center_null
  FROM public.user_discovery_preferences pref
  JOIN public.profiles p ON p.user_id = pref.user_id
  WHERE p.username = 'lab_established';
  IF v_established IS DISTINCT FROM 'legacy_addis' OR v_center_null IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'established account was not kept on inherited discovery';
  END IF;

  SELECT pref.origin, pref.country_code
    INTO v_chosen, v_country
  FROM public.user_discovery_preferences pref
  JOIN public.profiles p ON p.user_id = pref.user_id
  WHERE p.username = 'lab_chosen';
  IF v_chosen IS DISTINCT FROM 'chosen' OR v_country IS DISTINCT FROM 'US' THEN
    RAISE EXCEPTION 'saved preference was overwritten';
  END IF;

  SELECT pref.origin INTO v_deleted
  FROM public.user_discovery_preferences pref
  JOIN public.profiles p ON p.user_id = pref.user_id
  WHERE p.username = 'lab_deleted';
  IF v_deleted IS DISTINCT FROM 'legacy_addis' THEN
    RAISE EXCEPTION 'soft-deleted established account was skipped';
  END IF;

  SELECT count(*) INTO v_gap
  FROM public.user_discovery_preferences pref
  JOIN public.profiles p ON p.user_id = pref.user_id
  WHERE p.username = 'lab_gap';
  IF v_gap <> 0 THEN
    RAISE EXCEPTION 'account created after the cutoff was classified';
  END IF;

  IF has_function_privilege('anon', 'public.get_my_discovery_preference()', 'EXECUTE')
     OR has_function_privilege('public', 'public.get_my_discovery_preference()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.set_my_profile_city(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous execution was not removed';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_my_discovery_preference()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.set_my_profile_city(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated execution was removed';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111102', false);
  v_owner := public.get_my_discovery_preference();
  IF v_owner->>'origin' IS DISTINCT FROM 'chosen'
     OR v_owner->>'updated_at' IS NULL
     OR v_owner->>'latitude' IS NULL THEN
    RAISE EXCEPTION 'owner preference did not return its revision';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111101', false);
  v_other := public.get_my_discovery_preference();
  IF v_other->>'origin' IS DISTINCT FROM 'legacy_addis' OR v_other->>'latitude' IS NOT NULL THEN
    RAISE EXCEPTION 'another account saw a private center';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111104', false);
  v_missing := public.get_my_discovery_preference();
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'a new account received a preference';
  END IF;

  BEGIN
    PERFORM set_config('request.jwt.claim.sub', '', false);
    PERFORM public.get_my_discovery_preference();
    RAISE EXCEPTION 'unauthenticated preference read succeeded';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  INSERT INTO public.geo_places (
    geoname_id, name, ascii_name, country_code, point, timezone, source_revision
  ) VALUES (
    5506956, 'Las Vegas', 'Las Vegas', 'US',
    ST_SetSRID(ST_MakePoint(-115.1398, 36.1699), 4326)::geography,
    'America/Los_Angeles', 'lab'
  ) ON CONFLICT (geoname_id) DO NOTHING;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111104', false);
  v_saved := public.set_my_profile_city(5506956);
  IF v_saved::text LIKE '%latitude%' OR v_saved::text LIKE '%longitude%'
     OR v_saved->>'city' IS DISTINCT FROM 'Las Vegas'
     OR v_saved->>'country_code' IS DISTINCT FROM 'US' THEN
    RAISE EXCEPTION 'profile city was not taken from geo_places';
  END IF;

  SELECT profile_city, profile_country_code, profile_place_id
    INTO v_city, v_code, v_place
  FROM public.profiles WHERE username = 'lab_gap';
  IF v_city IS DISTINCT FROM 'Las Vegas' OR v_code IS DISTINCT FROM 'US' OR v_place IS DISTINCT FROM 5506956 THEN
    RAISE EXCEPTION 'profile city columns were not stored';
  END IF;

  PERFORM set_config('echotoo.profile_city_write', '', true);
  BEGIN
    UPDATE public.profiles
    SET profile_city = 'Atlantis', profile_country_code = 'ZZ', profile_place_id = 5506956
    WHERE username = 'lab_gap';
    RAISE EXCEPTION 'forged profile city was accepted';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  v_cleared := public.set_my_profile_city(NULL);
  SELECT profile_city INTO v_city FROM public.profiles WHERE username = 'lab_gap';
  IF v_city IS NOT NULL OR v_cleared->>'city' IS NOT NULL THEN
    RAISE EXCEPTION 'profile city was not removable';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111101', false);
  PERFORM public.set_my_profile_city(5506956);
  SELECT profile_city INTO v_city FROM public.profiles WHERE username = 'lab_gap';
  IF v_city IS NOT NULL THEN
    RAISE EXCEPTION 'another account wrote this profile city';
  END IF;
END $$;

SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
