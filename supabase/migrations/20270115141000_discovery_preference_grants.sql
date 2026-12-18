-- Unapplied. Removes anonymous and public execution of the private
-- preference RPCs. Authenticated callers remain, and each function still
-- requires auth.uid() and reads or writes only that caller's row.
-- updated_at is added so a device can tell a newer server preference from
-- a stale local one. Coordinates stay inside this authenticated response.

CREATE OR REPLACE FUNCTION public.get_my_discovery_preference()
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
      'origin', pref.origin,
      'mode', pref.mode,
      'country_code', pref.country_code,
      'place_id', pref.place_id,
      'radius_m', pref.radius_m,
      'home_place_id', pref.home_place_id,
      'timezone', pref.timezone,
      'center_accuracy_m', pref.center_accuracy_m,
      'latitude', ST_Y(pref.center::geometry),
      'longitude', ST_X(pref.center::geometry),
      'place_name', place.name,
      'updated_at', pref.updated_at
    )
    FROM public.user_discovery_preferences pref
    LEFT JOIN public.geo_places place ON place.geoname_id = pref.place_id
    WHERE pref.user_id = v_uid
  );
END
$function$;

REVOKE ALL ON FUNCTION public.get_my_discovery_preference() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_discovery_preference() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer) TO authenticated;
