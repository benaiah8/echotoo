-- Assert the unapplied profile-location preference against synthetic accounts.
INSERT INTO auth.users (id) VALUES
  ('11111111-1111-4111-8111-111111111201'),
  ('11111111-1111-4111-8111-111111111202');

INSERT INTO public.geo_places (geoname_id, name, country_code)
VALUES (344979, 'Addis Ababa', 'ET');

INSERT INTO public.profiles (user_id, username) VALUES
  ('11111111-1111-4111-8111-111111111201', 'lab_profile_owner'),
  ('11111111-1111-4111-8111-111111111202', 'lab_profile_other');

DO $$
DECLARE
  v_saved jsonb;
  v_hidden jsonb;
  v_read jsonb;
  v_other_city text;
  v_public_city text;
  v_public_code text;
  v_mode text;
  v_show boolean;
  v_place_kept boolean;
BEGIN
  IF has_function_privilege('anon', 'public.set_my_profile_location(boolean, text, integer)', 'EXECUTE')
     OR has_function_privilege('public', 'public.set_my_profile_location(boolean, text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous profile location execution was granted';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.set_my_profile_location(boolean, text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated profile location execution is missing';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111201', false);

  BEGIN
    PERFORM public.set_my_profile_location(true, 'manual', NULL);
    RAISE EXCEPTION 'show without a city was accepted';
  EXCEPTION
    WHEN SQLSTATE '22023' THEN
      NULL;
  END;

  v_saved := public.set_my_profile_location(true, 'automatic', 344979);
  SELECT profile_city, profile_country_code
    INTO v_public_city, v_public_code
  FROM public.profiles
  WHERE username = 'lab_profile_owner';
  IF v_saved->>'city' IS DISTINCT FROM 'Addis Ababa'
     OR v_saved->>'country_code' IS DISTINCT FROM 'ET'
     OR v_saved->>'show_on_profile' IS DISTINCT FROM 'true'
     OR v_public_city IS DISTINCT FROM 'Addis Ababa'
     OR v_public_code IS DISTINCT FROM 'ET' THEN
    RAISE EXCEPTION 'shown city was not published';
  END IF;

  v_hidden := public.set_my_profile_location(false, 'automatic', 344979);
  SELECT profile_city INTO v_public_city
  FROM public.profiles
  WHERE username = 'lab_profile_owner';
  SELECT pref.mode, pref.show_on_profile, pref.place_id IS NOT NULL
    INTO v_mode, v_show, v_place_kept
  FROM public.profile_location_preferences pref
  WHERE pref.user_id = '11111111-1111-4111-8111-111111111201';
  IF v_public_city IS NOT NULL
     OR v_hidden->>'city' IS NOT NULL
     OR v_show IS DISTINCT FROM false
     OR v_mode IS DISTINCT FROM 'automatic'
     OR v_place_kept IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'hiding the city left it public';
  END IF;

  v_saved := public.set_my_profile_location(true, 'manual', 344979);
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111202', false);
  PERFORM public.set_my_profile_location(true, 'manual', 344979);
  SELECT profile_city INTO v_other_city
  FROM public.profiles
  WHERE username = 'lab_profile_owner';
  IF v_other_city IS DISTINCT FROM 'Addis Ababa' THEN
    RAISE EXCEPTION 'another account wrote the owner profile city';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111201', false);
  v_read := public.get_my_profile_location();
  IF v_read->>'mode' IS DISTINCT FROM 'manual'
     OR v_read->>'show_on_profile' IS DISTINCT FROM 'true'
     OR v_read->>'city' IS DISTINCT FROM 'Addis Ababa' THEN
    RAISE EXCEPTION 'manual preference was not restored';
  END IF;
END
$$;
