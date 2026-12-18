-- Disposable lab assertions. Restores both international gates to false.

CREATE OR REPLACE FUNCTION public.l65d_day_count(p_surface text, p_day date, p_mode text, p_country text, p_lon double precision, p_lat double precision)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT opportunity_count INTO v_count
  FROM public.get_people_opportunity_day_counts(
    DATE '2027-07-01', p_surface, NULL, NULL,
    p_mode, p_country, p_lon, p_lat, 50000, 'Africa/Addis_Ababa'
  )
  WHERE day = p_day;
  RETURN COALESCE(v_count, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.l65d_feed_has(p_mode text, p_country text, p_lon double precision, p_lat double precision, p_tz text, p_post uuid)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  v_feed jsonb;
BEGIN
  v_feed := public.get_feed_with_related_data(
    NULL, NULL, NULL, 20, 0, 'a1111111-1111-1111-1111-111111111111',
    NULL, p_tz, false, NULL, NULL, NULL, NULL, true,
    p_mode, p_country, p_lon, p_lat, 50000
  );
  RETURN position(p_post::text IN COALESCE(v_feed::text, '')) > 0;
END;
$$;

DO $body$
DECLARE
  v_closed_duo integer;
  v_open_duo_vegas integer;
  v_open_duo_addis integer;
  v_blocked integer;
  v_draft integer;
  v_unrelated integer;
  v_friends integer;
  v_deck text;
  v_discover text;
  v_raised boolean := false;
  v_groups text;
  v_messages text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', true);

  v_closed_duo := public.l65d_day_count('duo', DATE '2027-07-15', 'international', 'US', -115.14::float8, 36.17::float8);
  IF v_closed_duo IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'closed-gate duo July 15 count %', v_closed_duo;
  END IF;
  v_deck := public.list_pair_up_candidates(NULL, 20, 0, NULL, NULL, NULL)::text;
  IF position('duo addis' IN v_deck) = 0
     OR position('duo vegas' IN v_deck) > 0
     OR position('duo new york' IN v_deck) > 0
     OR position('unrelated paris' IN v_deck) > 0
     OR position('blocked london' IN v_deck) > 0
     OR position('draft interest' IN v_deck) > 0
     OR position('friends only' IN v_deck) > 0 THEN
    RAISE EXCEPTION 'closed-gate duo deck leak %', left(v_deck, 500);
  END IF;

  BEGIN
    PERFORM public.l65d_feed_has('international', 'US', -115.14::float8, 36.17::float8, 'America/Los_Angeles', 'c1111111-1111-1111-1111-111111111102');
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_raised := true;
  END;
  IF NOT v_raised THEN
    RAISE EXCEPTION 'closed international discovery did not raise';
  END IF;
END;
$body$;

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;

DO $body$
DECLARE
  v_open_duo_vegas integer;
  v_open_duo_addis integer;
  v_blocked integer;
  v_draft integer;
  v_unrelated integer;
  v_friends integer;
  v_deck text;
  v_vegas text;
  v_addis text;
  v_groups text;
  v_messages text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', 'a1111111-1111-1111-1111-111111111111', true);

  v_open_duo_vegas := public.l65d_day_count('duo', DATE '2027-07-15', 'international', 'US', -115.14::float8, 36.17::float8);
  v_open_duo_addis := public.l65d_day_count('duo', DATE '2027-07-15', 'international', 'ET', 38.74::float8, 9.03::float8);
  v_blocked := public.l65d_day_count('duo', DATE '2027-07-20', 'international', 'US', -115.14::float8, 36.17::float8);
  v_draft := public.l65d_day_count('duo', DATE '2027-07-21', 'international', 'US', -115.14::float8, 36.17::float8);
  v_unrelated := public.l65d_day_count('duo', DATE '2027-07-22', 'international', 'US', -115.14::float8, 36.17::float8);
  v_friends := public.l65d_day_count('duo', DATE '2027-07-19', 'international', 'US', -115.14::float8, 36.17::float8);
  IF v_open_duo_vegas IS DISTINCT FROM 3 OR v_open_duo_addis IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 'open-gate duo counts vegas % addis %', v_open_duo_vegas, v_open_duo_addis;
  END IF;
  IF v_blocked <> 0 OR v_draft <> 0 OR v_unrelated <> 0 OR v_friends <> 0 THEN
    RAISE EXCEPTION 'duo exclusions blocked % draft % unrelated % friends %', v_blocked, v_draft, v_unrelated, v_friends;
  END IF;

  v_deck := public.list_pair_up_candidates(NULL, 20, 0, NULL, NULL, NULL)::text;
  IF position('duo addis' IN v_deck) = 0
     OR position('duo vegas' IN v_deck) = 0
     OR position('duo new york' IN v_deck) = 0
     OR position('unrelated paris' IN v_deck) > 0
     OR position('blocked london' IN v_deck) > 0
     OR position('draft interest' IN v_deck) > 0
     OR position('friends only' IN v_deck) > 0 THEN
    RAISE EXCEPTION 'open-gate duo deck mismatch %', left(v_deck, 800);
  END IF;

  v_vegas := public.list_discover_pair_up_candidates(
    20, NULL, NULL, NULL, NULL, NULL, 'international', 'US', -115.14::float8, 36.17::float8, 50000, 'America/Los_Angeles'
  )::text;
  v_addis := public.list_discover_pair_up_candidates(
    20, NULL, NULL, NULL, NULL, NULL, 'ethiopia', 'ET', 38.74::float8, 9.03::float8, 50000, 'Africa/Addis_Ababa'
  )::text;
  IF position('c1111111-1111-1111-1111-111111111102' IN v_vegas) = 0
     OR position('c1111111-1111-1111-1111-111111111101' IN v_vegas) > 0
     OR position('c1111111-1111-1111-1111-111111111103' IN v_vegas) > 0 THEN
    RAISE EXCEPTION 'vegas discover mismatch %', left(v_vegas, 500);
  END IF;
  IF position('c1111111-1111-1111-1111-111111111101' IN v_addis) = 0
     OR position('c1111111-1111-1111-1111-111111111102' IN v_addis) > 0
     OR position('c1111111-1111-1111-1111-111111111103' IN v_addis) > 0 THEN
    RAISE EXCEPTION 'addis discover mismatch %', left(v_addis, 500);
  END IF;

  IF NOT public.l65d_feed_has('international', 'US', -115.14::float8, 36.17::float8, 'America/Los_Angeles', 'c1111111-1111-1111-1111-111111111102')
     OR public.l65d_feed_has('international', 'US', -115.14::float8, 36.17::float8, 'America/Los_Angeles', 'c1111111-1111-1111-1111-111111111101') THEN
    RAISE EXCEPTION 'home feed did not follow Las Vegas';
  END IF;
  IF NOT public.l65d_feed_has('ethiopia', 'ET', 38.74::float8, 9.03::float8, 'Africa/Addis_Ababa', 'c1111111-1111-1111-1111-111111111101')
     OR public.l65d_feed_has('ethiopia', 'ET', 38.74::float8, 9.03::float8, 'Africa/Addis_Ababa', 'c1111111-1111-1111-1111-111111111102') THEN
    RAISE EXCEPTION 'home feed did not follow Addis Ababa';
  END IF;

  v_groups := public.list_my_group_up_memberships(20, NULL)::text;
  v_messages := public.list_messages('e1111111-1111-1111-1111-111111111101', 20, NULL, NULL)::text;
  IF position('e1111111-1111-1111-1111-111111111101' IN v_groups) = 0 THEN
    RAISE EXCEPTION 'joined group missing %', left(v_groups, 400);
  END IF;
  IF position('still here' IN v_messages) = 0 THEN
    RAISE EXCEPTION 'message missing %', left(v_messages, 400);
  END IF;
END;
$body$;

CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;

SELECT public.discovery_international_release_enabled() AS release_gate,
       public.discovery_international_publishing_enabled() AS publish_gate;
