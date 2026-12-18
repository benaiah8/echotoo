-- Unapplied. Optional public city. The label and country come from geo_places.
-- The client cannot supply them. No coordinates are stored on the profile.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS profile_place_id integer REFERENCES public.geo_places (geoname_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS profile_city text,
  ADD COLUMN IF NOT EXISTS profile_country_code text;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_public_city_ck;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_public_city_ck CHECK (
    (
      profile_place_id IS NULL
      AND profile_city IS NULL
      AND profile_country_code IS NULL
    )
    OR (
      profile_place_id IS NOT NULL
      AND profile_city IS NOT NULL
      AND profile_country_code ~ '^[A-Z]{2}$'
    )
  );

COMMENT ON COLUMN public.profiles.profile_place_id IS
  'Optional public city. Not a browsing preference and not a GPS reading.';

CREATE OR REPLACE FUNCTION public.profiles_guard_public_city()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.profile_place_id IS NOT DISTINCT FROM OLD.profile_place_id
     AND NEW.profile_city IS NOT DISTINCT FROM OLD.profile_city
     AND NEW.profile_country_code IS NOT DISTINCT FROM OLD.profile_country_code
  THEN
    RETURN NEW;
  END IF;
  IF current_setting('echotoo.profile_city_write', true) = '1' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'profile city is server-managed'
    USING ERRCODE = '42501';
END;
$function$;

DROP TRIGGER IF EXISTS profiles_guard_public_city ON public.profiles;
CREATE TRIGGER profiles_guard_public_city
  BEFORE UPDATE OF profile_place_id, profile_city, profile_country_code
  ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_guard_public_city();

CREATE OR REPLACE FUNCTION public.set_my_profile_city(p_place_id integer)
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
  IF p_place_id IS NULL THEN
    PERFORM set_config('echotoo.profile_city_write', '1', true);
    UPDATE public.profiles
    SET profile_place_id = NULL,
        profile_city = NULL,
        profile_country_code = NULL
    WHERE user_id = v_uid;
    RETURN jsonb_build_object('place_id', NULL, 'city', NULL, 'country_code', NULL);
  END IF;
  SELECT g.name, g.country_code
    INTO v_name, v_country
  FROM public.geo_places g
  WHERE g.geoname_id = p_place_id;
  IF v_name IS NULL OR v_country IS NULL THEN
    RAISE EXCEPTION 'profile city is invalid' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('echotoo.profile_city_write', '1', true);
  UPDATE public.profiles
  SET profile_place_id = p_place_id,
      profile_city = v_name,
      profile_country_code = v_country
  WHERE user_id = v_uid;
  RETURN jsonb_build_object(
    'place_id', p_place_id,
    'city', v_name,
    'country_code', v_country
  );
END
$function$;

REVOKE ALL ON FUNCTION public.profiles_guard_public_city() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_my_profile_city(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_profile_city(integer) TO authenticated;
