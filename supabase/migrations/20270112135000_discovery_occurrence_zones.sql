-- Local only. Not applied to production.
-- Shared occurrence rules. SQL and immutable where the planner can inline them.
-- Unclassified rows use Africa/Addis_Ababa. A verified row uses its discovery_timezone.
-- Recurrence in that legacy pair delegates to post_recurrence_covers_addis_day.

CREATE OR REPLACE FUNCTION public.event_zone(p_zone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT CASE
    WHEN p_zone IS NULL OR btrim(p_zone) = '' THEN 'Africa/Addis_Ababa'
    ELSE btrim(p_zone)
  END
$function$;

REVOKE ALL ON FUNCTION public.event_zone(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.instant_on_discovery_day(
  p_at timestamptz,
  p_day date,
  p_discovery_tz text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT p_at IS NOT NULL
    AND p_day IS NOT NULL
    AND p_at >= (p_day::timestamp AT TIME ZONE public.event_zone(p_discovery_tz))
    AND p_at < ((p_day + 1)::timestamp AT TIME ZONE public.event_zone(p_discovery_tz))
$function$;

REVOKE ALL ON FUNCTION public.instant_on_discovery_day(timestamptz, date, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.instant_on_or_after_discovery_today(
  p_at timestamptz,
  p_discovery_tz text
)
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $function$
  SELECT p_at IS NOT NULL
    AND (p_at AT TIME ZONE public.event_zone(p_discovery_tz))::date
        >= (timezone(public.event_zone(p_discovery_tz), now()))::date
$function$;

REVOKE ALL ON FUNCTION public.instant_on_or_after_discovery_today(timestamptz, text)
  FROM PUBLIC, anon, authenticated;

-- Wall clock to UTC. A missing local minute moves forward. A repeated minute keeps the earlier instant.
CREATE OR REPLACE FUNCTION public.zoned_wall_to_utc(
  p_year integer,
  p_month integer,
  p_day integer,
  p_hour integer,
  p_minute integer,
  p_zone text
)
RETURNS timestamptz
LANGUAGE plpgsql
VOLATILE
AS $function$
DECLARE
  v_zone text := public.event_zone(p_zone);
  v_local timestamp := make_timestamp(p_year, p_month, p_day, p_hour, p_minute, 0);
  v_utc timestamptz;
  v_step integer;
BEGIN
  v_utc := v_local AT TIME ZONE 'UTC';
  FOR v_step IN 1..4 LOOP
    v_utc := v_utc + ((v_local AT TIME ZONE 'UTC') - ((v_utc AT TIME ZONE v_zone) AT TIME ZONE 'UTC'));
  END LOOP;
  IF (v_utc AT TIME ZONE v_zone) = v_local
     AND ((v_utc - interval '1 hour') AT TIME ZONE v_zone) = v_local THEN
    RETURN v_utc - interval '1 hour';
  END IF;
  IF (v_utc AT TIME ZONE v_zone) = v_local THEN
    RETURN v_utc;
  END IF;
  FOR v_step IN 1..180 LOOP
    IF ((v_utc + (v_step || ' minutes')::interval) AT TIME ZONE v_zone) = v_local THEN
      RETURN v_utc + (v_step || ' minutes')::interval;
    END IF;
  END LOOP;
  RETURN v_utc + interval '1 hour';
END;
$function$;

REVOKE ALL ON FUNCTION public.zoned_wall_to_utc(integer, integer, integer, integer, integer, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.recurrence_covers_local_day(
  p_is_recurring boolean,
  p_recurrence_days text[],
  p_recurrence_ends_on date,
  p_day date
)
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $function$
  SELECT COALESCE(p_is_recurring, false)
    AND p_day IS NOT NULL
    AND p_recurrence_ends_on IS NOT NULL
    AND p_day BETWEEN (p_recurrence_ends_on - 29) AND p_recurrence_ends_on
    AND (
      CASE EXTRACT(ISODOW FROM p_day)::int
        WHEN 1 THEN 'MO' WHEN 2 THEN 'TU' WHEN 3 THEN 'WE' WHEN 4 THEN 'TH'
        WHEN 5 THEN 'FR' WHEN 6 THEN 'SA' ELSE 'SU'
      END
    ) = ANY (COALESCE(p_recurrence_days, ARRAY[]::text[]))
$function$;

REVOKE ALL ON FUNCTION public.recurrence_covers_local_day(boolean, text[], date, date)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.recurrence_hits_discovery_day(
  p_selected_dates jsonb,
  p_created_at timestamptz,
  p_is_recurring boolean,
  p_recurrence_days text[],
  p_recurrence_ends_on date,
  p_day date,
  p_event_tz text,
  p_discovery_tz text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
PARALLEL SAFE
AS $function$
DECLARE
  v_event text := public.event_zone(p_event_tz);
  v_discovery text := public.event_zone(p_discovery_tz);
  v_hours integer;
  v_minutes integer;
  v_start timestamptz;
  v_end timestamptz;
  v_event_day date;
  v_seen date;
  v_utc timestamptz;
BEGIN
  IF v_event = 'Africa/Addis_Ababa' AND v_discovery = 'Africa/Addis_Ababa' THEN
    RETURN public.post_recurrence_covers_addis_day(
      p_selected_dates,
      p_created_at,
      p_is_recurring,
      p_recurrence_days,
      p_recurrence_ends_on,
      p_day
    );
  END IF;
  IF v_event = v_discovery THEN
    RETURN public.recurrence_covers_local_day(
      p_is_recurring,
      p_recurrence_days,
      p_recurrence_ends_on,
      p_day
    );
  END IF;
  IF NOT COALESCE(p_is_recurring, false)
     OR p_recurrence_ends_on IS NULL
     OR p_day IS NULL THEN
    RETURN false;
  END IF;

  SELECT
    EXTRACT(hour FROM ((NULLIF(btrim(elem), ''))::timestamptz AT TIME ZONE v_event))::int,
    EXTRACT(minute FROM ((NULLIF(btrim(elem), ''))::timestamptz AT TIME ZONE v_event))::int
  INTO v_hours, v_minutes
  FROM jsonb_array_elements_text(COALESCE(p_selected_dates, '[]'::jsonb)) AS elem
  WHERE NULLIF(btrim(elem), '') IS NOT NULL
  LIMIT 1;
  IF v_hours IS NULL THEN
    RETURN false;
  END IF;

  -- One discovery day overlaps at most two event-local dates. Convert only a
  -- date whose weekday can occur, then test that instant against the day.
  v_start := p_day::timestamp AT TIME ZONE v_discovery;
  v_end := (p_day + 1)::timestamp AT TIME ZONE v_discovery;
  v_seen := NULL;
  FOREACH v_event_day IN ARRAY ARRAY[
    (v_start AT TIME ZONE v_event)::date,
    ((v_end - interval '1 microsecond') AT TIME ZONE v_event)::date
  ]
  LOOP
    IF v_event_day IS NOT DISTINCT FROM v_seen THEN
      CONTINUE;
    END IF;
    v_seen := v_event_day;
    IF v_event_day BETWEEN (p_recurrence_ends_on - 29) AND p_recurrence_ends_on
       AND (
         CASE EXTRACT(ISODOW FROM v_event_day)::int
           WHEN 1 THEN 'MO' WHEN 2 THEN 'TU' WHEN 3 THEN 'WE' WHEN 4 THEN 'TH'
           WHEN 5 THEN 'FR' WHEN 6 THEN 'SA' ELSE 'SU'
         END
       ) = ANY (
         SELECT upper(btrim(code))
         FROM unnest(COALESCE(p_recurrence_days, ARRAY[]::text[])) AS rec(code)
       )
    THEN
      v_utc := public.zoned_wall_to_utc(
        EXTRACT(year FROM v_event_day)::int,
        EXTRACT(month FROM v_event_day)::int,
        EXTRACT(day FROM v_event_day)::int,
        v_hours,
        v_minutes,
        v_event
      );
      IF v_utc >= v_start AND v_utc < v_end THEN
        RETURN true;
      END IF;
    END IF;
  END LOOP;
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.recurrence_hits_discovery_day(
  jsonb, timestamptz, boolean, text[], date, date, text, text
) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.schedule_event_in_place(
  p_place_id integer,
  p_year integer,
  p_month integer,
  p_day integer,
  p_hour integer,
  p_minute integer
)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_zone text;
BEGIN
  SELECT g.timezone INTO v_zone
  FROM public.geo_places g
  WHERE g.geoname_id = p_place_id;
  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'Unknown place' USING ERRCODE = '22023';
  END IF;
  RETURN public.zoned_wall_to_utc(p_year, p_month, p_day, p_hour, p_minute, v_zone);
END;
$function$;

REVOKE ALL ON FUNCTION public.schedule_event_in_place(integer, integer, integer, integer, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_event_in_place(integer, integer, integer, integer, integer, integer)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_inconsistent_event_instant(
  p_place_id integer,
  p_year integer,
  p_month integer,
  p_day integer,
  p_hour integer,
  p_minute integer,
  p_client_instant timestamptz
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_server timestamptz;
BEGIN
  v_server := public.schedule_event_in_place(
    p_place_id, p_year, p_month, p_day, p_hour, p_minute
  );
  IF p_client_instant IS DISTINCT FROM v_server THEN
    RAISE EXCEPTION 'event time does not match the place timezone'
      USING ERRCODE = '22023';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.reject_inconsistent_event_instant(
  integer, integer, integer, integer, integer, integer, timestamptz
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_inconsistent_event_instant(
  integer, integer, integer, integer, integer, integer, timestamptz
) TO authenticated;

-- Non-Addis date windows. Addis callers keep people_post_occurs_in_addis_range.
CREATE OR REPLACE FUNCTION public.post_occurs_in_discovery_range(
  p_post_id uuid,
  p_from date,
  p_to date,
  p_discovery_tz text
)
RETURNS boolean
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $function$
  SELECT
    (p_from IS NULL AND p_to IS NULL)
    OR EXISTS (
      SELECT 1
      FROM public.posts p
      WHERE p.id = p_post_id
        AND (
          (
            COALESCE(p.is_recurring, false) = false
            AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
              WHERE NULLIF(btrim(elem), '') IS NOT NULL
                AND ((btrim(elem))::timestamptz AT TIME ZONE public.event_zone(p_discovery_tz))::date
                    >= COALESCE(p_from, '-infinity'::date)
                AND ((btrim(elem))::timestamptz AT TIME ZONE public.event_zone(p_discovery_tz))::date
                    <= COALESCE(p_to, 'infinity'::date)
            )
          )
          OR (
            COALESCE(p.is_recurring, false) = true
            AND p.recurrence_ends_on IS NOT NULL
            AND (timezone(public.event_zone(p_discovery_tz), now()))::date
                BETWEEN (p.recurrence_ends_on - 29) AND p.recurrence_ends_on
            AND EXISTS (
              SELECT 1
              FROM generate_series(
                COALESCE(p_from, (timezone(public.event_zone(p_discovery_tz), now()))::date),
                LEAST(
                  COALESCE(p_to, COALESCE(p_from, (timezone(public.event_zone(p_discovery_tz), now()))::date) + 370),
                  COALESCE(p_from, (timezone(public.event_zone(p_discovery_tz), now()))::date) + 370
                ),
                interval '1 day'
              ) AS gs(day)
              WHERE CASE
                WHEN public.event_zone(p.discovery_timezone) = public.event_zone(p_discovery_tz)
                THEN public.recurrence_covers_local_day(
                  p.is_recurring, p.recurrence_days, p.recurrence_ends_on, gs.day::date
                )
                ELSE public.recurrence_hits_discovery_day(
                  p.selected_dates, p.created_at, p.is_recurring, p.recurrence_days,
                  p.recurrence_ends_on, gs.day::date, p.discovery_timezone, p_discovery_tz
                )
              END
            )
          )
        )
    )
$function$;

REVOKE ALL ON FUNCTION public.post_occurs_in_discovery_range(uuid, date, date, text)
  FROM PUBLIC, anon, authenticated;
