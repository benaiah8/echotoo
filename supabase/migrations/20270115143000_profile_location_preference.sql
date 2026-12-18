-- Unapplied. Private profile-location choice.
-- show_on_profile defaults off, so existing accounts stay private until they opt in.
-- The public profile stores only a city and country, and only while show is on.
-- Turning show off deletes that public city. No coordinates are stored here.
-- This table is not the browsing preference.

CREATE TABLE public.profile_location_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  show_on_profile boolean NOT NULL DEFAULT false,
  mode text NOT NULL DEFAULT 'manual',
  place_id integer REFERENCES public.geo_places (geoname_id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_location_preferences_mode_ck CHECK (mode IN ('automatic', 'manual'))
);

COMMENT ON TABLE public.profile_location_preferences IS
  'Private choice for a public profile city. Not a browsing location and not a GPS reading.';

ALTER TABLE public.profile_location_preferences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.profile_location_preferences FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_profile_location()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'show_on_profile', COALESCE(pref.show_on_profile, false),
      'mode', COALESCE(pref.mode, 'manual'),
      'place_id', pref.place_id,
      'city', place.name,
      'country_code', place.country_code
    )
    FROM (SELECT v_uid AS user_id) caller
    LEFT JOIN public.profile_location_preferences pref ON pref.user_id = caller.user_id
    LEFT JOIN public.geo_places place ON place.geoname_id = pref.place_id
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.set_my_profile_location(
  p_show boolean,
  p_mode text,
  p_place_id integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_name text;
  v_country text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_mode IS DISTINCT FROM 'automatic' AND p_mode IS DISTINCT FROM 'manual' THEN
    RAISE EXCEPTION 'profile location mode is invalid' USING ERRCODE = '22023';
  END IF;
  IF p_show AND p_place_id IS NULL THEN
    RAISE EXCEPTION 'profile city is required' USING ERRCODE = '22023';
  END IF;
  IF p_place_id IS NOT NULL THEN
    SELECT g.name, g.country_code
      INTO v_name, v_country
    FROM public.geo_places g
    WHERE g.geoname_id = p_place_id;
    IF v_name IS NULL OR v_country IS NULL THEN
      RAISE EXCEPTION 'profile city is invalid' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.profile_location_preferences AS pref (
    user_id, show_on_profile, mode, place_id, updated_at
  )
  VALUES (v_uid, p_show, p_mode, p_place_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET show_on_profile = EXCLUDED.show_on_profile,
        mode = EXCLUDED.mode,
        place_id = EXCLUDED.place_id,
        updated_at = now();

  PERFORM set_config('echotoo.profile_city_write', '1', true);
  IF p_show THEN
    UPDATE public.profiles
    SET profile_place_id = p_place_id,
        profile_city = v_name,
        profile_country_code = v_country
    WHERE user_id = v_uid;
  ELSE
    UPDATE public.profiles
    SET profile_place_id = NULL,
        profile_city = NULL,
        profile_country_code = NULL
    WHERE user_id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'show_on_profile', p_show,
    'mode', p_mode,
    'place_id', p_place_id,
    'city', CASE WHEN p_show THEN v_name ELSE NULL END,
    'country_code', CASE WHEN p_show THEN v_country ELSE NULL END
  );
END
$function$;

REVOKE ALL ON FUNCTION public.get_my_profile_location() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_profile_location(boolean, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile_location() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_profile_location(boolean, text, integer) TO authenticated;
