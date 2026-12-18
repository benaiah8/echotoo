-- Local only. Not applied to production.
-- Remaining discovery consumers use discovery_candidate_post_ids.
-- list_pair_up_candidates stays a known-source participation read.
-- International mode is rejected by resolve_active_discovery until
-- discovery_international_release_enabled() is replaced. A session setting
-- cannot enable it.
-- Occurrence timezones are unchanged. Addis recurrence behavior stays.

DROP FUNCTION IF EXISTS public.get_home_hangout_occurrence_day_counts(date, uuid, boolean, text);
CREATE OR REPLACE FUNCTION public.get_home_hangout_occurrence_day_counts(p_month_start date, p_viewer_user_id uuid DEFAULT NULL::uuid, p_friends_only boolean DEFAULT false, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer)
 RETURNS TABLE(day date, event_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_viewer_user_id uuid;
  v_viewer_profile_id uuid;
  v_month_start date;
  v_month_end date;
  v_tz text;
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  -- Viewer identity from JWT only (NULL for anonymous). p_viewer_user_id is non-authoritative.
  v_viewer_user_id := auth.uid();

  IF p_month_start IS NULL THEN
    RAISE EXCEPTION 'p_month_start is required'
      USING ERRCODE = '22023';
  END IF;

  v_month_start := date_trunc('month', p_month_start)::date;
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  v_tz := NULLIF(btrim(p_occurs_tz), '');
  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'p_occurs_tz is required'
      USING ERRCODE = '22023';
  END IF;

  IF v_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = v_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  RETURN QUERY
  WITH
  month_days AS (
    SELECT gs.d::date AS day
    FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
  ),
  eligible_posts AS (
    SELECT
      p.id,
      p.selected_dates,
      p.is_recurring,
      p.recurrence_days,
      p.recurrence_ends_on,
      p.created_at,
      p.discovery_timezone
    FROM posts p

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    WHERE
      p.type = 'hangout'::post_type
      AND (
        author_profile.is_private = false
        OR v_viewer_profile_id = author_profile.id
        OR (
          author_profile.is_private = true
          AND mutual_follow.status = 'approved'
        )
      )
      AND (
        p.visibility IS NULL
        OR p.visibility = 'public'
        OR p.visibility = 'anonymous'
        OR v_viewer_profile_id = author_profile.id
        OR (
          p.visibility = 'friends'
          AND mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved'
        )
      )
      AND COALESCE(p.status, 'published') = 'published'
      AND (
        (
          COALESCE(p.is_recurring, false) = true
          AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
            WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
          )
        )
        OR (
          COALESCE(p.is_recurring, false) = false
          AND COALESCE(jsonb_array_length(p.selected_dates), 0) = 0
        )
        OR (
          COALESCE(p.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(trim(elem), '') IS NOT NULL
              AND ((trim(elem))::timestamptz AT TIME ZONE public.event_zone(v_tz))::date
                >= (timezone('Africa/Addis_Ababa', now()))::date
          )
        )
      )
      AND (
        v_viewer_user_id IS NULL
        OR NOT public.users_are_blocked_pair(v_viewer_user_id, p.author_id)
      )
      AND NOT public.post_has_nonready_attached_video(p.id)
      AND (
        NOT COALESCE(p_friends_only, false)
        OR (
          mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved'
        )
      )
      -- Calendar counts require a schedulable occurrence (exclude unscheduled hangouts).
      AND (
        COALESCE(p.is_recurring, false) = true
        OR COALESCE(jsonb_array_length(p.selected_dates), 0) > 0
      )
  ),
  post_day AS (
    SELECT DISTINCT ep.id AS post_id, md.day
    FROM eligible_posts ep
    CROSS JOIN month_days md
    WHERE (
      (
        COALESCE(ep.is_recurring, false) = false
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(COALESCE(ep.selected_dates, '[]'::jsonb)) AS sched
          WHERE NULLIF(trim(sched), '') IS NOT NULL
            AND (((trim(sched))::timestamptz AT TIME ZONE public.event_zone(v_tz))::date = md.day)
        )
      )
      OR CASE
        WHEN public.event_zone(ep.discovery_timezone) = 'Africa/Addis_Ababa'
         AND public.event_zone(v_tz) = 'Africa/Addis_Ababa'
        THEN public.post_recurrence_covers_addis_day(
          ep.selected_dates,
          ep.created_at,
          ep.is_recurring,
          ep.recurrence_days,
          ep.recurrence_ends_on,
          md.day
        )
        WHEN public.event_zone(ep.discovery_timezone) = public.event_zone(v_tz)
        THEN public.recurrence_covers_local_day(
          ep.is_recurring,
          ep.recurrence_days,
          ep.recurrence_ends_on,
          md.day
        )
        ELSE public.recurrence_hits_discovery_day(
          ep.selected_dates,
          ep.created_at,
          ep.is_recurring,
          ep.recurrence_days,
          ep.recurrence_ends_on,
          md.day,
          ep.discovery_timezone,
          v_tz
        )
      END
    )
  ),
  counts AS (
    SELECT pd.day, count(*)::integer AS event_count
    FROM post_day pd
    GROUP BY pd.day
  )
  SELECT
    md.day,
    COALESCE(c.event_count, 0)::integer AS event_count
  FROM month_days md
  LEFT JOIN counts c ON c.day = md.day
  ORDER BY md.day;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_home_hangout_occurrence_day_counts(date, uuid, boolean, text, text, text, double precision, double precision, integer) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.get_people_opportunity_day_counts(date, text, text, text);
DROP FUNCTION IF EXISTS public.get_people_opportunity_day_counts(date, text, text, text, text, text, double precision, double precision, integer);
CREATE OR REPLACE FUNCTION public.get_people_opportunity_day_counts(p_month_start date, p_surface text, p_query text DEFAULT NULL::text, p_source_kind text DEFAULT NULL::text, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text)
 RETURNS TABLE(day date, opportunity_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_me uuid := auth.uid();
  v_surface text := lower(btrim(COALESCE(p_surface, '')));
  v_query text := NULLIF(lower(btrim(p_query)), '');
  v_kind text := NULLIF(lower(btrim(p_source_kind)), '');
  v_month_start date;
  v_month_end date;
  v_discover boolean;
  v_source_count integer;
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  IF p_month_start IS NULL THEN
    RAISE EXCEPTION 'p_month_start is required'
      USING ERRCODE = '22023';
  END IF;

  IF v_me IS NULL OR v_surface NOT IN (
    'discover_events', 'discover_plans', 'duo', 'group_new'
  ) THEN
    RETURN;
  END IF;

  v_month_start := date_trunc('month', p_month_start)::date;
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  IF v_surface = 'discover_plans' THEN
    v_query := NULL;
  END IF;

  IF v_surface <> 'group_new' THEN
    v_kind := NULL;
  ELSIF v_kind IS NULL OR v_kind = 'all' THEN
    v_kind := NULL;
  ELSIF v_kind NOT IN ('hangout', 'experience') THEN
    RETURN QUERY
    SELECT gs.d::date, 0::integer
    FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
    ORDER BY 1;
    RETURN;
  END IF;

  IF v_surface = 'discover_events' THEN
    SELECT pr.p2p_discover_enabled
    INTO v_discover
    FROM public.profiles pr
    WHERE pr.user_id = v_me
      AND pr.deleted_at IS NULL;
    IF NOT FOUND OR v_discover IS NOT TRUE THEN
      RETURN QUERY
      SELECT gs.d::date, 0::integer
      FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
      ORDER BY 1;
      RETURN;
    END IF;
  END IF;

  IF v_surface = 'duo' THEN
    SELECT COUNT(*)::integer
    INTO v_source_count
    FROM (
      SELECT DISTINCT o.source_post_id
      FROM public.social_opportunities o
      WHERE o.creator_id = v_me
        AND o.kind = 'pair_up'
        AND o.status = 'active'
        AND (
          (
            o.discoverable_until > now()
            AND public.people_source_is_eligible(o.source_post_id)
          )
          OR EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests i
            INNER JOIN public.social_opportunities other
              ON other.id = i.to_opportunity_id
             AND other.kind = 'pair_up'
             AND other.status = 'active'
             AND other.source_post_id = o.source_post_id
             AND other.creator_id <> v_me
            WHERE i.from_opportunity_id = o.id
              AND NOT EXISTS (
                SELECT 1
                FROM public.conversations c
                INNER JOIN public.messages msg
                  ON msg.conversation_id = c.id
                 AND msg.message_kind = 'match_context'
                 AND msg.reference_type = 'pair_up_match'
                 AND msg.reference_id = o.source_post_id
                WHERE c.kind = 'direct'
                  AND c.direct_user_low = LEAST(v_me, other.creator_id)
                  AND c.direct_user_high = GREATEST(v_me, other.creator_id)
              )
              AND (
                public.people_source_is_eligible(o.source_post_id)
                OR EXISTS (
                  SELECT 1
                  FROM public.social_opportunity_interests rev
                  WHERE rev.from_opportunity_id = other.id
                    AND rev.to_opportunity_id = o.id
                )
              )
          )
        )
    ) s;
    IF v_source_count > 500 THEN
      RAISE EXCEPTION 'Too many active Pair Ups';
    END IF;
    IF v_source_count = 0 THEN
      RETURN QUERY
      SELECT gs.d::date, 0::integer
      FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
      ORDER BY 1;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  WITH month_days AS (
    SELECT gs.d::date AS day
    FROM generate_series(v_month_start, v_month_end, interval '1 day') AS gs(d)
  ),
  eligible AS (
    SELECT
      o.id AS opportunity_id,
      'schedule'::text AS date_mode,
      NULL::timestamptz AS occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on,
      p.created_at,
      p.discovery_timezone
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE v_surface = 'discover_events'
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id <> v_me
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = o.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
        )
        OR (
          EXISTS (
            SELECT 1
            FROM public.discover_pair_up_candidate_pins pin
            WHERE pin.viewer_id = v_me
              AND pin.to_opportunity_id = o.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            INNER JOIN public.social_opportunity_interests rev
              ON rev.to_opportunity_id = mine.id
             AND rev.from_opportunity_id = o.id
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
        )
      )
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND public.people_source_is_eligible(o.source_post_id)

    UNION ALL

    SELECT
      o.id AS opportunity_id,
      'occurs_at'::text AS date_mode,
      o.occurs_at,
      NULL::boolean AS is_recurring,
      NULL::jsonb AS selected_dates,
      NULL::text[] AS recurrence_days,
      NULL::date AS recurrence_ends_on,
      NULL::timestamptz AS created_at,
      p.discovery_timezone
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    WHERE v_surface = 'discover_plans'
      AND o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND NOT EXISTS (
        SELECT 1
        FROM public.open_plan_requests acc
        WHERE acc.opportunity_id = o.id
          AND acc.requester_id = v_me
          AND acc.status = 'accepted'
      )

    UNION ALL

    SELECT
      o.id AS opportunity_id,
      'schedule'::text AS date_mode,
      NULL::timestamptz AS occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on,
      p.created_at,
      p.discovery_timezone
    FROM (
      SELECT
        mo.source_post_id,
        bool_or(
          mo.discoverable_until > now()
          AND public.people_source_is_eligible(mo.source_post_id)
        ) AS in_window
      FROM public.social_opportunities mo
      WHERE mo.creator_id = v_me
        AND mo.kind = 'pair_up'
        AND mo.status = 'active'
        AND (
          (
            mo.discoverable_until > now()
            AND public.people_source_is_eligible(mo.source_post_id)
          )
          OR EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests i
            INNER JOIN public.social_opportunities other
              ON other.id = i.to_opportunity_id
             AND other.kind = 'pair_up'
             AND other.status = 'active'
             AND other.source_post_id = mo.source_post_id
             AND other.creator_id <> v_me
            WHERE i.from_opportunity_id = mo.id
              AND NOT EXISTS (
                SELECT 1
                FROM public.conversations c
                INNER JOIN public.messages msg
                  ON msg.conversation_id = c.id
                 AND msg.message_kind = 'match_context'
                 AND msg.reference_type = 'pair_up_match'
                 AND msg.reference_id = mo.source_post_id
                WHERE c.kind = 'direct'
                  AND c.direct_user_low = LEAST(v_me, other.creator_id)
                  AND c.direct_user_high = GREATEST(v_me, other.creator_id)
              )
              AND (
                public.people_source_is_eligible(mo.source_post_id)
                OR EXISTS (
                  SELECT 1
                  FROM public.social_opportunity_interests rev
                  WHERE rev.from_opportunity_id = other.id
                    AND rev.to_opportunity_id = mo.id
                )
              )
          )
        )
      GROUP BY mo.source_post_id
    ) s
    INNER JOIN public.social_opportunities o
      ON o.source_post_id = s.source_post_id
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    WHERE v_surface = 'duo'
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (
        (
          s.in_window
          AND o.discoverable_until > now()
        )
        OR EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          INNER JOIN public.social_opportunity_interests i
            ON i.from_opportunity_id = mine.id
           AND i.to_opportunity_id = o.id
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = s.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
            AND NOT EXISTS (
              SELECT 1
              FROM public.conversations c
              INNER JOIN public.messages msg
                ON msg.conversation_id = c.id
               AND msg.message_kind = 'match_context'
               AND msg.reference_type = 'pair_up_match'
               AND msg.reference_id = s.source_post_id
              WHERE c.kind = 'direct'
                AND c.direct_user_low = LEAST(v_me, o.creator_id)
                AND c.direct_user_high = GREATEST(v_me, o.creator_id)
            )
            AND (
              public.people_source_is_eligible(s.source_post_id)
              OR EXISTS (
                SELECT 1
                FROM public.social_opportunity_interests rev
                WHERE rev.from_opportunity_id = o.id
                  AND rev.to_opportunity_id = mine.id
              )
            )
        )
      )

    UNION ALL

    SELECT
      o.id AS opportunity_id,
      CASE
        WHEN p.type = 'experience' THEN 'occurs_at'
        ELSE 'schedule'
      END AS date_mode,
      o.occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on,
      p.created_at,
      p.discovery_timezone
    FROM public.social_opportunities o
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    WHERE v_surface = 'group_new'
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (v_kind IS NULL OR p.type::text = v_kind)
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND p.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND (
        o.creator_id = v_me
        OR (
          NOT EXISTS (
            SELECT 1
            FROM public.conversation_members cm
            WHERE cm.conversation_id = o.conversation_id
              AND cm.user_id = v_me
              AND cm.left_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id
              AND acc.requester_id = v_me
              AND acc.status = 'accepted'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id
              AND dec.requester_id = v_me
              AND dec.status = 'declined'
          )
        )
      )
  ),
  opportunity_day AS (
    SELECT DISTINCT e.opportunity_id, md.day
    FROM eligible e
    INNER JOIN month_days md
      ON (
        (
          e.date_mode = 'occurs_at'
          AND e.occurs_at IS NOT NULL
          AND (e.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date = md.day
        )
        OR (
          e.date_mode = 'schedule'
          AND COALESCE(e.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(e.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(btrim(elem), '') IS NOT NULL
              AND ((btrim(elem))::timestamptz AT TIME ZONE public.event_zone(p_occurs_tz))::date = md.day
          )
        )
        OR (
          e.date_mode = 'schedule'
          AND COALESCE(e.is_recurring, false) = true
          AND CASE
            WHEN public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
             AND public.event_zone(e.discovery_timezone) = 'Africa/Addis_Ababa'
            THEN public.post_recurrence_series_is_open(e.recurrence_ends_on)
              AND (
                CASE EXTRACT(ISODOW FROM md.day)::integer
                  WHEN 1 THEN 'MO' WHEN 2 THEN 'TU' WHEN 3 THEN 'WE' WHEN 4 THEN 'TH'
                  WHEN 5 THEN 'FR' WHEN 6 THEN 'SA' ELSE 'SU'
                END
              ) = ANY (
                SELECT upper(btrim(code))
                FROM unnest(COALESCE(e.recurrence_days, ARRAY[]::text[])) AS rec(code)
              )
            WHEN public.event_zone(e.discovery_timezone) = public.event_zone(p_occurs_tz)
            THEN e.recurrence_ends_on IS NOT NULL
              AND (timezone(public.event_zone(p_occurs_tz), now()))::date
                  BETWEEN (e.recurrence_ends_on - 29) AND e.recurrence_ends_on
              AND public.recurrence_covers_local_day(
                e.is_recurring, e.recurrence_days, e.recurrence_ends_on, md.day
              )
            ELSE public.recurrence_hits_discovery_day(
              e.selected_dates, e.created_at, e.is_recurring, e.recurrence_days,
              e.recurrence_ends_on, md.day, e.discovery_timezone, p_occurs_tz
            )
          END
        )
      )
  ),
  counts AS (
    SELECT od.day, COUNT(*)::integer AS opportunity_count
    FROM opportunity_day od
    GROUP BY od.day
  )
  SELECT
    md.day,
    COALESCE(c.opportunity_count, 0)::integer AS opportunity_count
  FROM month_days md
  LEFT JOIN counts c ON c.day = md.day
  ORDER BY md.day;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_people_opportunity_day_counts(date, text, text, text, text, text, double precision, double precision, integer, text) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.list_combined_discover_candidates(integer, text, text, date, date, integer);
DROP FUNCTION IF EXISTS public.list_combined_discover_candidates(integer, text, text, date, date, integer, text, text, double precision, double precision, integer);
CREATE OR REPLACE FUNCTION public.list_combined_discover_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_window integer DEFAULT 0, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_discover boolean;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_cursor_v integer;
  v_cursor_pv integer;
  v_cursor_w integer;
  v_cursor_ao timestamptz;
  v_cursor_id uuid;
  v_cursor_k text;
  v_cursor_sv integer;
  v_cursor_b integer;
  v_cursor_r integer;
  v_cursor_rel integer;
  v_cursor_tg integer;
  v_cursor_ft integer;
  v_cursor_t timestamptz;
  v_cursor_ko integer;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_viewer_profile_id uuid;
  v_viewer_fp text;
  v_apply boolean := false;
  v_interested text[] := '{}'::text[];
  v_excluded text[] := '{}'::text[];
  v_pref_fp text := 'off';
  v_as_of timestamptz;
  v_empty jsonb;
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  v_empty := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL,
    'error', NULL
  );

  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  SELECT pr.p2p_discover_enabled
  INTO v_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  IF NOT FOUND OR v_discover IS NOT TRUE THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF v_query IS NOT NULL OR p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(
      chr(31),
      coalesce(v_query, ''),
      coalesce(p_occurs_from::text, ''),
      coalesce(p_occurs_to::text, '')
    ));
  END IF;

  IF p_window IS NULL OR p_window < 0 OR p_window > 7 THEN
    RETURN v_empty;
  END IF;

  -- Bound worst-case work for this SECURITY DEFINER read (local to call).
  PERFORM set_config('statement_timeout', '8000', true);

  v_viewer_fp := left(md5(v_me::text), 8);

  SELECT pr.id
  INTO v_viewer_profile_id
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  SELECT
    ip.apply_interests_to_people,
    public.normalize_interest_tag_array(ip.home_interested_tags),
    public.normalize_interest_tag_array(ip.home_excluded_tags)
  INTO v_apply, v_interested, v_excluded
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND OR v_apply IS NOT TRUE THEN
    v_apply := false;
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_pref_fp := 'off';
  ELSE
    v_pref_fp := md5(concat_ws(
      chr(31),
      '1',
      array_to_string(v_interested, ','),
      array_to_string(v_excluded, ',')
    ));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      -- Discover v4 cursor encoding (base64url JSON). encode(..., 'base64')
      -- wraps at 76 chars; padding via length() that still includes whitespace
      -- is restored after strip.
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_v := (v_cursor_json ->> 'v')::integer;
      v_cursor_pv := (v_cursor_json ->> 'pv')::integer;
      v_cursor_w := (v_cursor_json ->> 'w')::integer;
      v_cursor_b := (v_cursor_json ->> 'b')::integer;
      v_cursor_r := (v_cursor_json ->> 'r')::integer;
      v_cursor_rel := (v_cursor_json ->> 'rel')::integer;
      v_cursor_tg := (v_cursor_json ->> 'tg')::integer;
      v_cursor_ft := (v_cursor_json ->> 'ft')::integer;
      v_cursor_sv := (v_cursor_json ->> 'sv')::integer;
      v_cursor_ao := (v_cursor_json ->> 'ao')::timestamptz;
      v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      v_cursor_k := v_cursor_json ->> 'k';
      v_cursor_ko := (v_cursor_json ->> 'ko')::integer;
      IF v_cursor_v IS DISTINCT FROM 4
         OR v_cursor_pv IS DISTINCT FROM 1
         OR v_cursor_w IS DISTINCT FROM p_window
         OR (v_cursor_json ->> 'u') IS DISTINCT FROM v_viewer_fp
         OR (v_cursor_json ->> 'pref') IS DISTINCT FROM v_pref_fp
         OR v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
         OR v_cursor_r IS NULL OR v_cursor_r < 1
         OR v_cursor_rel IS NULL OR v_cursor_rel NOT IN (0, 1, 2)
         OR v_cursor_tg IS NULL OR v_cursor_tg NOT IN (-1, 0, 1)
         OR v_cursor_ft IS NULL OR v_cursor_ft NOT IN (0, 1)
         OR v_cursor_sv IS NULL OR v_cursor_sv NOT IN (0, 1)
         OR v_cursor_ao IS NULL
         OR v_cursor_t IS NULL
         OR v_cursor_id IS NULL
         OR v_cursor_k IS NULL OR v_cursor_k NOT IN ('event', 'plan')
         OR v_cursor_ko IS NULL OR v_cursor_ko NOT IN (0, 1)
         OR (v_cursor_k = 'event' AND v_cursor_ko IS DISTINCT FROM 0)
         OR (v_cursor_k = 'plan' AND v_cursor_ko IS DISTINCT FROM 1) THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
      v_as_of := v_cursor_ao;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  IF NOT v_has_cursor THEN
    v_as_of := now();
  END IF;

  WITH inbound_creators AS (
    SELECT DISTINCT from_opp.creator_id
    FROM public.social_opportunity_interests i
    INNER JOIN public.social_opportunities from_opp
      ON from_opp.id = i.from_opportunity_id
    INNER JOIN public.social_opportunities to_opp
      ON to_opp.id = i.to_opportunity_id
    WHERE to_opp.creator_id = v_me
      AND from_opp.kind = 'pair_up'
      AND from_opp.status = 'active'
      AND from_opp.discoverable_until > now()
      AND to_opp.kind = 'pair_up'
      AND to_opp.status = 'active'
      AND to_opp.discoverable_until > now()
  ),
  viewer_follows AS (
    SELECT f.following_id
    FROM public.follows f
    WHERE v_viewer_profile_id IS NOT NULL
      AND f.follower_id = v_viewer_profile_id
      AND f.status = 'approved'
  ),
  eligible_events AS (
    SELECT
      o.id,
      o.source_post_id,
      o.creator_id,
      o.description,
      o.discoverable_until,
      o.created_at,
      NULL::timestamptz AS occurs_at,
      NULL::boolean AS occurs_time_explicit,
      'event'::text AS candidate_kind,
      0 AS kind_ord,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.people_deck_seen seen_row
          WHERE seen_row.user_id = v_me
            AND seen_row.scope = 'discover'
            AND seen_row.item_id = o.id
            AND seen_row.seen_at <= v_as_of
            AND seen_row.seen_at >= v_as_of - interval '14 days'
        ) THEN 1
        ELSE 0
      END AS sv,
      CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested,
      CASE
        WHEN vf.following_id IS NOT NULL THEN 2
        WHEN (
          EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests di
            INNER JOIN public.social_opportunities mo
              ON mo.id = di.from_opportunity_id
             AND mo.source_post_id = o.source_post_id
             AND mo.creator_id = v_me
             AND mo.kind = 'pair_up'
             AND mo.status = 'active'
            WHERE di.to_opportunity_id = o.id
          )
          OR EXISTS (
            SELECT 1
            FROM public.conversations c
            INNER JOIN public.conversation_members mem
              ON mem.conversation_id = c.id
             AND mem.user_id = v_me
             AND mem.left_at IS NULL
            INNER JOIN public.messages msg
              ON msg.conversation_id = c.id
             AND msg.sender_user_id = v_me
             AND msg.message_kind = 'shared_post'
             AND msg.reference_type = 'post'
             AND msg.reference_id = o.source_post_id
             AND msg.reference_snapshot->>'origin' = 'duo'
            WHERE c.kind = 'direct'
              AND c.direct_user_low = CASE WHEN v_me < o.creator_id THEN v_me ELSE o.creator_id END
              AND c.direct_user_high = CASE WHEN v_me < o.creator_id THEN o.creator_id ELSE v_me END
              AND public.dm_direct_access_mode(v_me, o.creator_id, c.id) IN ('full', 'request')
          )
        ) THEN 1
        ELSE 0
      END AS rel,
      CASE
        WHEN v_apply IS NOT TRUE THEN 0
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_excluded), 0) > 0
         AND p.tags && v_excluded THEN -1
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_interested), 0) > 0
         AND p.tags && v_interested THEN 1
        ELSE 0
      END AS tg,
      CASE
        WHEN get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window THEN 1
        ELSE 0
      END AS ft
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    LEFT JOIN inbound_creators ic
      ON ic.creator_id = o.creator_id
    LEFT JOIN viewer_follows vf
      ON vf.following_id = pr.id
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id <> v_me
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = o.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
        )
        OR (
          EXISTS (
            SELECT 1
            FROM public.discover_pair_up_candidate_pins pin
            WHERE pin.viewer_id = v_me
              AND pin.to_opportunity_id = o.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            INNER JOIN public.social_opportunity_interests rev
              ON rev.to_opportunity_id = mine.id
             AND rev.from_opportunity_id = o.id
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
        )
      )
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND CASE
        WHEN public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
        THEN public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
        ELSE public.post_occurs_in_discovery_range(p.id, p_occurs_from, p_occurs_to, p_occurs_tz)
      END
      AND public.people_source_is_eligible(o.source_post_id)
  ),
  eligible_plans AS (
    SELECT
      o.id,
      o.source_post_id,
      o.creator_id,
      o.description,
      o.discoverable_until,
      o.created_at,
      o.occurs_at,
      o.occurs_time_explicit,
      'plan'::text AS candidate_kind,
      1 AS kind_ord,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.people_deck_seen seen_row
          WHERE seen_row.user_id = v_me
            AND seen_row.scope = 'open_plans'
            AND seen_row.item_id = o.id
            AND seen_row.seen_at <= v_as_of
            AND seen_row.seen_at >= v_as_of - interval '14 days'
        ) THEN 1
        ELSE 0
      END AS sv,
      CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested,
      CASE
        WHEN vf.following_id IS NOT NULL THEN 2
        WHEN (
          EXISTS (
            SELECT 1
            FROM public.conversations c
            INNER JOIN public.conversation_members mem
              ON mem.conversation_id = c.id
             AND mem.user_id = v_me
             AND mem.left_at IS NULL
            INNER JOIN public.messages msg
              ON msg.conversation_id = c.id
             AND msg.sender_user_id = v_me
             AND msg.message_kind = 'shared_post'
             AND msg.reference_type = 'post'
             AND msg.reference_id = o.source_post_id
             AND msg.reference_snapshot->>'origin' = 'duo'
            WHERE c.kind = 'direct'
              AND c.direct_user_low = CASE WHEN v_me < o.creator_id THEN v_me ELSE o.creator_id END
              AND c.direct_user_high = CASE WHEN v_me < o.creator_id THEN o.creator_id ELSE v_me END
              AND public.dm_direct_access_mode(v_me, o.creator_id, c.id) IN ('full', 'request')
          )
        ) THEN 1
        ELSE 0
      END AS rel,
      CASE
        WHEN v_apply IS NOT TRUE THEN 0
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_excluded), 0) > 0
         AND p.tags && v_excluded THEN -1
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_interested), 0) > 0
         AND p.tags && v_interested THEN 1
        ELSE 0
      END AS tg,
      CASE
        WHEN get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window THEN 1
        ELSE 0
      END AS ft
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    LEFT JOIN inbound_creators ic
      ON ic.creator_id = o.creator_id
    LEFT JOIN viewer_follows vf
      ON vf.following_id = pr.id
    WHERE o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND (p_occurs_from IS NULL OR (o.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date >= p_occurs_from)
      AND (p_occurs_to IS NULL OR (o.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date <= p_occurs_to)
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND NOT EXISTS (
        SELECT 1
        FROM public.open_plan_requests acc
        WHERE acc.opportunity_id = o.id
          AND acc.requester_id = v_me
          AND acc.status = 'accepted'
      )
  ),
  eligible AS (
    SELECT * FROM eligible_events
    UNION ALL
    SELECT * FROM eligible_plans
  ),
  ranked AS (
    SELECT
      e.*,
      row_number() OVER (
        PARTITION BY e.sv, e.interested, e.creator_id
        ORDER BY e.created_at DESC, e.kind_ord ASC, e.id DESC
      ) AS creator_rn
    FROM eligible e
  ),
  paged AS (
    SELECT r.*
    FROM ranked r
    WHERE (
      NOT v_has_cursor
      OR r.sv > v_cursor_sv
      OR (
        r.sv = v_cursor_sv
        AND (
          r.interested < v_cursor_b
          OR (
            r.interested = v_cursor_b
            AND (
              r.creator_rn > v_cursor_r
              OR (
                r.creator_rn = v_cursor_r
                AND (
                  r.rel < v_cursor_rel
                  OR (
                    r.rel = v_cursor_rel
                    AND (
                      r.tg < v_cursor_tg
                      OR (
                        r.tg = v_cursor_tg
                        AND (
                          r.ft < v_cursor_ft
                          OR (
                            r.ft = v_cursor_ft
                            AND (
                              r.created_at < v_cursor_t
                              OR (
                                r.created_at = v_cursor_t
                                AND (
                                  r.kind_ord > v_cursor_ko
                                  OR (
                                    r.kind_ord = v_cursor_ko
                                    AND r.id < v_cursor_id
                                  )
                                )
                              )
                            )
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    )
    ORDER BY
      r.sv ASC,
      r.interested DESC,
      r.creator_rn ASC,
      r.rel DESC,
      r.tg DESC,
      r.ft DESC,
      r.created_at DESC,
      r.kind_ord ASC,
      r.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      row_to_json(t)::jsonb
      ORDER BY
        t.sv ASC,
        t.interested DESC,
        t.creator_rn ASC,
        t.rel DESC,
        t.tg DESC,
        t.ft DESC,
        t.created_at DESC,
        t.kind_ord ASC,
        t.opportunity_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.id AS opportunity_id,
      m.source_post_id,
      m.candidate_kind,
      m.kind_ord,
      m.description,
      m.discoverable_until,
      m.created_at,
      m.occurs_at,
      m.occurs_time_explicit,
      CASE
        WHEN m.candidate_kind = 'event' THEN m.creator_id
        ELSE NULL
      END AS creator_id,
      CASE
        WHEN m.candidate_kind = 'event' THEN pr.id
        ELSE NULL
      END AS profile_id,
      pr.display_name,
      CASE
        WHEN m.candidate_kind = 'event' THEN pr.username
        ELSE NULL
      END AS username,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      p.caption AS source_caption,
      p.discovery_timezone AS source_timezone,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.type
        ELSE 'experience'
      END AS source_type,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.created_at
        ELSE NULL
      END AS source_created_at,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.selected_dates
        ELSE NULL
      END AS source_selected_dates,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.is_recurring
        ELSE NULL
      END AS source_is_recurring,
      CASE
        WHEN m.candidate_kind = 'event' THEN p.recurrence_days
        ELSE NULL
      END AS source_recurrence_days,
      CASE
        WHEN m.candidate_kind = 'event' THEN EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN public.social_opportunities mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
           AND mo.creator_id = v_me
           AND mo.kind = 'pair_up'
           AND mo.status = 'active'
          WHERE i.to_opportunity_id = m.id
        )
        ELSE NULL
      END AS expressed_by_me,
      CASE
        WHEN m.candidate_kind = 'event' THEN EXISTS (
          SELECT 1
          FROM public.conversations c
          INNER JOIN public.conversation_members mem
            ON mem.conversation_id = c.id
           AND mem.user_id = v_me
           AND mem.left_at IS NULL
          INNER JOIN public.messages msg
            ON msg.conversation_id = c.id
           AND msg.sender_user_id = v_me
           AND msg.message_kind = 'shared_post'
           AND msg.reference_type = 'post'
           AND msg.reference_id = m.source_post_id
           AND msg.reference_snapshot->>'origin' = 'duo'
          WHERE c.kind = 'direct'
            AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
            AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
            AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
        )
        ELSE NULL
      END AS duo_commented_by_me,
      CASE
        WHEN m.candidate_kind = 'event' THEN EXISTS (
          SELECT 1
          FROM public.social_opportunities mine_pool
          WHERE mine_pool.creator_id = v_me
            AND mine_pool.source_post_id = m.source_post_id
            AND mine_pool.kind = 'pair_up'
            AND mine_pool.status = 'active'
            AND mine_pool.discoverable_until > now()
        )
        ELSE NULL
      END AS viewer_has_active_pair_up,
      CASE
        WHEN m.candidate_kind = 'plan' THEN
          CASE
            WHEN EXISTS (
              SELECT 1
              FROM public.open_plan_requests pend
              WHERE pend.opportunity_id = m.id
                AND pend.requester_id = v_me
                AND pend.status = 'pending'
            ) THEN 'pending'
            ELSE NULL
          END
        ELSE NULL
      END AS my_request_status,
      m.creator_rn,
      m.interested,
      m.rel,
      m.tg,
      m.ft,
      m.sv
    FROM paged m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
  ) t;


  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    -- Discover v4 keyset encoding + Combined kind discriminant (k, ko).
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                jsonb_strip_nulls(jsonb_build_object(
                  'v', 4,
                  'pv', 1,
                  'w', p_window,
                  'ao', v_as_of,
                  'u', v_viewer_fp,
                  'f', v_filter_fp,
                  'pref', v_pref_fp,
                  'b', (v_last ->> 'interested')::integer,
                  'r', (v_last ->> 'creator_rn')::integer,
                  'rel', (v_last ->> 'rel')::integer,
                  'tg', (v_last ->> 'tg')::integer,
                  'ft', (v_last ->> 'ft')::integer,
                  'sv', (v_last ->> 'sv')::integer,
                  't', v_last ->> 'created_at',
                  'i', v_last ->> 'opportunity_id',
                  'k', v_last ->> 'candidate_kind',
                  'ko', (v_last ->> 'kind_ord')::integer
                ))::text,
                'UTF8'
              ),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        (elem
          - 'interested'
          - 'creator_rn'
          - 'rel'
          - 'tg'
          - 'ft'
          - 'sv'
          - 'kind_ord')
        || jsonb_build_object(
          'is_seen', COALESCE((elem ->> 'sv')::integer, 0) = 1
        )
      )
      ORDER BY ordinality
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
    WITH ORDINALITY AS x(elem, ordinality);

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor,
    'error', NULL
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.list_combined_discover_candidates(integer, text, text, date, date, integer, text, text, double precision, double precision, integer, text) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.list_discover_pair_up_candidates(integer, text, text, date, date, integer);
DROP FUNCTION IF EXISTS public.list_discover_pair_up_candidates(integer, text, text, date, date, integer, text, text, double precision, double precision, integer);
CREATE OR REPLACE FUNCTION public.list_discover_pair_up_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_window integer DEFAULT NULL::integer, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_discover boolean;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_b integer;
  v_cursor_t timestamptz;
  v_cursor_id uuid;
  v_cursor_r integer;
  v_cursor_v integer;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_viewer_profile_id uuid;
  v_viewer_fp text;
  v_apply boolean := false;
  v_interested text[] := '{}'::text[];
  v_excluded text[] := '{}'::text[];
  v_pref_fp text := 'off';
  v_cursor_pv integer;
  v_cursor_w integer;
  v_cursor_rel integer;
  v_cursor_tg integer;
  v_cursor_ft integer;
  v_cursor_sv integer;
  v_cursor_ao timestamptz;
  v_as_of timestamptz;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  SELECT pr.p2p_discover_enabled
  INTO v_discover
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  IF NOT FOUND OR v_discover IS NOT TRUE THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF v_query IS NOT NULL OR p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(chr(31), coalesce(v_query, ''), coalesce(p_occurs_from::text, ''), coalesce(p_occurs_to::text, '')));
  END IF;

  IF p_window IS NOT NULL AND (p_window < 0 OR p_window > 7) THEN
    RETURN v_empty;
  END IF;

  -- Legacy clients omit p_window. This branch is the v2 function body.
  IF p_window IS NULL THEN
    IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
      BEGIN
        -- encode(..., 'base64') wraps at 76 chars. Padding via length() that still
        -- counts those newlines yields invalid '=' padding; decode then throws and
        -- the EXCEPTION handler returns an empty page while has_more was true.
        v_cursor_raw := regexp_replace(
          replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
          E'\\s+',
          '',
          'g'
        );
        WHILE length(v_cursor_raw) % 4 <> 0 LOOP
          v_cursor_raw := v_cursor_raw || '=';
        END LOOP;
        v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
        v_cursor_v := (v_cursor_json ->> 'v')::integer;
        v_cursor_b := (v_cursor_json ->> 'b')::integer;
        v_cursor_r := (v_cursor_json ->> 'r')::integer;
        v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
        v_cursor_id := (v_cursor_json ->> 'i')::uuid;
        IF v_cursor_v IS DISTINCT FROM 2
           OR v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
           OR v_cursor_r IS NULL OR v_cursor_r < 1
           OR v_cursor_t IS NULL
           OR v_cursor_id IS NULL THEN
          RETURN v_empty;
        END IF;
        IF v_filter_fp IS NULL THEN
          IF (v_cursor_json ->> 'f') IS NOT NULL THEN
            RETURN v_empty;
          END IF;
        ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
          RETURN v_empty;
        END IF;
        v_has_cursor := true;
      EXCEPTION
        WHEN OTHERS THEN
          RETURN v_empty;
      END;
    END IF;

    WITH inbound_creators AS (
      SELECT DISTINCT from_opp.creator_id
      FROM public.social_opportunity_interests i
      INNER JOIN public.social_opportunities from_opp
        ON from_opp.id = i.from_opportunity_id
      INNER JOIN public.social_opportunities to_opp
        ON to_opp.id = i.to_opportunity_id
      WHERE to_opp.creator_id = v_me
        AND from_opp.kind = 'pair_up'
        AND from_opp.status = 'active'
        AND from_opp.discoverable_until > now()
        AND to_opp.kind = 'pair_up'
        AND to_opp.status = 'active'
        AND to_opp.discoverable_until > now()
    ),
    eligible AS (
      SELECT
        o.id,
        o.source_post_id,
        o.creator_id,
        o.description,
        o.discoverable_until,
        o.created_at,
        CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested
      FROM public.social_opportunities o
      INNER JOIN public.profiles pr
        ON pr.user_id = o.creator_id
       AND pr.deleted_at IS NULL
       AND pr.p2p_discover_enabled = true
      INNER JOIN public.posts p
        ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
      INNER JOIN public.profiles author_profile
        ON author_profile.user_id = p.author_id
       AND author_profile.deleted_at IS NULL
      LEFT JOIN inbound_creators ic
        ON ic.creator_id = o.creator_id
      WHERE o.kind = 'pair_up'
        AND o.status = 'active'
        AND o.discoverable_until > now()
        AND o.creator_id <> v_me
        AND (
          NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
          OR (
            EXISTS (
              SELECT 1
              FROM public.discover_pair_up_candidate_pins pin
              WHERE pin.viewer_id = v_me
                AND pin.to_opportunity_id = o.id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM public.social_opportunities mine
              INNER JOIN public.social_opportunity_interests rev
                ON rev.to_opportunity_id = mine.id
               AND rev.from_opportunity_id = o.id
              WHERE mine.creator_id = v_me
                AND mine.source_post_id = o.source_post_id
                AND mine.kind = 'pair_up'
                AND mine.status = 'active'
            )
          )
        )
        AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
        AND p.type = 'hangout'
        AND COALESCE(p.status, 'published') = 'published'
        AND p.visibility = 'public'
        AND COALESCE(author_profile.is_private, false) = false
        AND public.can_view_post(p.id)
        AND NOT public.users_are_blocked_pair(v_me, p.author_id)
        AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
        AND CASE
        WHEN public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
        THEN public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
        ELSE public.post_occurs_in_discovery_range(p.id, p_occurs_from, p_occurs_to, p_occurs_tz)
      END
        AND public.people_source_is_eligible(o.source_post_id)
    ),
    ranked AS (
      SELECT
        e.*,
        row_number() OVER (
          PARTITION BY e.interested, e.creator_id
          ORDER BY e.created_at DESC, e.id DESC
        ) AS creator_rn
      FROM eligible e
    ),
    paged AS (
      SELECT r.*
      FROM ranked r
      WHERE (
        NOT v_has_cursor
        OR r.interested < v_cursor_b
        OR (
          r.interested = v_cursor_b
          AND (
            r.creator_rn > v_cursor_r
            OR (r.creator_rn = v_cursor_r AND r.created_at < v_cursor_t)
            OR (
              r.creator_rn = v_cursor_r
              AND r.created_at = v_cursor_t
              AND r.id < v_cursor_id
            )
          )
        )
      )
      ORDER BY r.interested DESC, r.creator_rn ASC, r.created_at DESC, r.id DESC
      LIMIT (v_limit + 1)
    )
    SELECT COALESCE(
      jsonb_agg(
        row_to_json(t)::jsonb
        ORDER BY t.interested DESC, t.creator_rn ASC, t.created_at DESC, t.opportunity_id DESC
      ),
      '[]'::jsonb
    )
    INTO v_rows
    FROM (
      SELECT
        m.id AS opportunity_id,
        m.source_post_id,
        m.creator_id,
        m.description,
        m.discoverable_until,
        m.created_at,
        pr.id AS profile_id,
        pr.display_name,
        pr.username,
        pr.avatar_url,
        pr.profile_photos,
        pr.echo_preset,
        pr.bio,
        p.caption AS source_caption,
      p.discovery_timezone AS source_timezone,
        p.type AS source_type,
        p.created_at AS source_created_at,
        p.selected_dates AS source_selected_dates,
        p.is_recurring AS source_is_recurring,
        p.recurrence_days AS source_recurrence_days,
        EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN public.social_opportunities mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
           AND mo.creator_id = v_me
           AND mo.kind = 'pair_up'
           AND mo.status = 'active'
          WHERE i.to_opportunity_id = m.id
        ) AS expressed_by_me,
        EXISTS (
          SELECT 1
          FROM public.conversations c
          INNER JOIN public.conversation_members mem
            ON mem.conversation_id = c.id
           AND mem.user_id = v_me
           AND mem.left_at IS NULL
          INNER JOIN public.messages msg
            ON msg.conversation_id = c.id
           AND msg.sender_user_id = v_me
           AND msg.message_kind = 'shared_post'
           AND msg.reference_type = 'post'
           AND msg.reference_id = m.source_post_id
           AND msg.reference_snapshot->>'origin' = 'duo'
          WHERE c.kind = 'direct'
            AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
            AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
            AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
        ) AS duo_commented_by_me,
        EXISTS (
          SELECT 1
          FROM public.social_opportunities mine_pool
          WHERE mine_pool.creator_id = v_me
            AND mine_pool.source_post_id = m.source_post_id
            AND mine_pool.kind = 'pair_up'
            AND mine_pool.status = 'active'
            AND mine_pool.discoverable_until > now()
        ) AS viewer_has_active_pair_up,
        m.creator_rn,
        m.interested
      FROM paged m
      INNER JOIN public.profiles pr
        ON pr.user_id = m.creator_id
       AND pr.deleted_at IS NULL
      INNER JOIN public.posts p
        ON p.id = m.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    ) t;

    IF jsonb_array_length(v_rows) > v_limit THEN
      v_has_more := true;
      SELECT jsonb_agg(elem ORDER BY ordinality)
      INTO v_rows
      FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
      WHERE ordinality <= v_limit;
    END IF;

    IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
      v_last := v_rows -> -1;
      v_next_cursor := replace(
        replace(
          rtrim(
            regexp_replace(
              encode(
                convert_to(
                  jsonb_strip_nulls(jsonb_build_object(
                    'v', 2,
                    'b', (v_last ->> 'interested')::integer,
                    'r', (v_last ->> 'creator_rn')::integer,
                    't', v_last ->> 'created_at',
                    'i', v_last ->> 'opportunity_id',
                    'f', v_filter_fp
                  ))::text,
                  'UTF8'
                ),
                'base64'
              ),
              E'\\s+',
              '',
              'g'
            ),
            '='
          ),
          '+',
          '-'
        ),
        '/',
        '_'
      );
    END IF;

    IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
      v_has_more := false;
      v_next_cursor := NULL;
    END IF;

    SELECT COALESCE(
      jsonb_agg(elem - 'interested' - 'creator_rn' ORDER BY ordinality),
      '[]'::jsonb
    )
    INTO v_rows
    FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
      WITH ORDINALITY AS x(elem, ordinality);

    RETURN jsonb_build_object(
      'candidates', COALESCE(v_rows, '[]'::jsonb),
      'has_more', v_has_more,
      'next_cursor', v_next_cursor
    );
  END IF;

  -- Explicit window 0..7. Cursor v=4. Seen state is frozen at page 0.
  v_has_cursor := false;
  v_rows := '[]'::jsonb;
  v_has_more := false;
  v_next_cursor := NULL;
  v_viewer_fp := left(md5(v_me::text), 8);

  SELECT pr.id
  INTO v_viewer_profile_id
  FROM public.profiles pr
  WHERE pr.user_id = v_me
    AND pr.deleted_at IS NULL;

  SELECT
    ip.apply_interests_to_people,
    public.normalize_interest_tag_array(ip.home_interested_tags),
    public.normalize_interest_tag_array(ip.home_excluded_tags)
  INTO v_apply, v_interested, v_excluded
  FROM public.interest_preferences ip
  WHERE ip.user_id = v_me;

  IF NOT FOUND OR v_apply IS NOT TRUE THEN
    v_apply := false;
    v_interested := '{}'::text[];
    v_excluded := '{}'::text[];
    v_pref_fp := 'off';
  ELSE
    v_pref_fp := md5(concat_ws(
      chr(31),
      '1',
      array_to_string(v_interested, ','),
      array_to_string(v_excluded, ',')
    ));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_v := (v_cursor_json ->> 'v')::integer;
      v_cursor_pv := (v_cursor_json ->> 'pv')::integer;
      v_cursor_w := (v_cursor_json ->> 'w')::integer;
      v_cursor_b := (v_cursor_json ->> 'b')::integer;
      v_cursor_r := (v_cursor_json ->> 'r')::integer;
      v_cursor_rel := (v_cursor_json ->> 'rel')::integer;
      v_cursor_tg := (v_cursor_json ->> 'tg')::integer;
      v_cursor_ft := (v_cursor_json ->> 'ft')::integer;
      v_cursor_sv := (v_cursor_json ->> 'sv')::integer;
      v_cursor_ao := (v_cursor_json ->> 'ao')::timestamptz;
      v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_v IS DISTINCT FROM 4
         OR v_cursor_pv IS DISTINCT FROM 1
         OR v_cursor_w IS DISTINCT FROM p_window
         OR (v_cursor_json ->> 'u') IS DISTINCT FROM v_viewer_fp
         OR (v_cursor_json ->> 'pref') IS DISTINCT FROM v_pref_fp
         OR v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
         OR v_cursor_r IS NULL OR v_cursor_r < 1
         OR v_cursor_rel IS NULL OR v_cursor_rel NOT IN (0, 1, 2)
         OR v_cursor_tg IS NULL OR v_cursor_tg NOT IN (-1, 0, 1)
         OR v_cursor_ft IS NULL OR v_cursor_ft NOT IN (0, 1)
         OR v_cursor_sv IS NULL OR v_cursor_sv NOT IN (0, 1)
         OR v_cursor_ao IS NULL
         OR v_cursor_t IS NULL
         OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
      v_as_of := v_cursor_ao;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  IF NOT v_has_cursor THEN
    v_as_of := now();
  END IF;

  WITH inbound_creators AS (
    SELECT DISTINCT from_opp.creator_id
    FROM public.social_opportunity_interests i
    INNER JOIN public.social_opportunities from_opp
      ON from_opp.id = i.from_opportunity_id
    INNER JOIN public.social_opportunities to_opp
      ON to_opp.id = i.to_opportunity_id
    WHERE to_opp.creator_id = v_me
      AND from_opp.kind = 'pair_up'
      AND from_opp.status = 'active'
      AND from_opp.discoverable_until > now()
      AND to_opp.kind = 'pair_up'
      AND to_opp.status = 'active'
      AND to_opp.discoverable_until > now()
  ),
  viewer_follows AS (
    SELECT f.following_id
    FROM public.follows f
    WHERE v_viewer_profile_id IS NOT NULL
      AND f.follower_id = v_viewer_profile_id
      AND f.status = 'approved'
  ),
  eligible AS (
    SELECT
      o.id,
      o.source_post_id,
      o.creator_id,
      o.description,
      o.discoverable_until,
      o.created_at,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.people_deck_seen seen_row
          WHERE seen_row.user_id = v_me
            AND seen_row.scope = 'discover'
            AND seen_row.item_id = o.id
            AND seen_row.seen_at <= v_as_of
            AND seen_row.seen_at >= v_as_of - interval '14 days'
        ) THEN 1
        ELSE 0
      END AS sv,
      CASE WHEN ic.creator_id IS NOT NULL THEN 1 ELSE 0 END AS interested,
      CASE
        WHEN vf.following_id IS NOT NULL THEN 2
        WHEN (
          EXISTS (
            SELECT 1
            FROM public.social_opportunity_interests di
            INNER JOIN public.social_opportunities mo
              ON mo.id = di.from_opportunity_id
             AND mo.source_post_id = o.source_post_id
             AND mo.creator_id = v_me
             AND mo.kind = 'pair_up'
             AND mo.status = 'active'
            WHERE di.to_opportunity_id = o.id
          )
          OR EXISTS (
            SELECT 1
            FROM public.conversations c
            INNER JOIN public.conversation_members mem
              ON mem.conversation_id = c.id
             AND mem.user_id = v_me
             AND mem.left_at IS NULL
            INNER JOIN public.messages msg
              ON msg.conversation_id = c.id
             AND msg.sender_user_id = v_me
             AND msg.message_kind = 'shared_post'
             AND msg.reference_type = 'post'
             AND msg.reference_id = o.source_post_id
             AND msg.reference_snapshot->>'origin' = 'duo'
            WHERE c.kind = 'direct'
              AND c.direct_user_low = CASE WHEN v_me < o.creator_id THEN v_me ELSE o.creator_id END
              AND c.direct_user_high = CASE WHEN v_me < o.creator_id THEN o.creator_id ELSE v_me END
              AND public.dm_direct_access_mode(v_me, o.creator_id, c.id) IN ('full', 'request')
          )
        ) THEN 1
        ELSE 0
      END AS rel,
      CASE
        WHEN v_apply IS NOT TRUE THEN 0
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_excluded), 0) > 0
         AND p.tags && v_excluded THEN -1
        WHEN p.tags IS NOT NULL
         AND COALESCE(cardinality(v_interested), 0) > 0
         AND p.tags && v_interested THEN 1
        ELSE 0
      END AS tg,
      CASE
        WHEN get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window THEN 1
        ELSE 0
      END AS ft
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN public.profiles author_profile
      ON author_profile.user_id = p.author_id
     AND author_profile.deleted_at IS NULL
    LEFT JOIN inbound_creators ic
      ON ic.creator_id = o.creator_id
    LEFT JOIN viewer_follows vf
      ON vf.following_id = pr.id
    WHERE o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.creator_id <> v_me
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.social_opportunities mine
          WHERE mine.creator_id = v_me
            AND mine.source_post_id = o.source_post_id
            AND mine.kind = 'pair_up'
            AND mine.status = 'active'
        )
        OR (
          EXISTS (
            SELECT 1
            FROM public.discover_pair_up_candidate_pins pin
            WHERE pin.viewer_id = v_me
              AND pin.to_opportunity_id = o.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.social_opportunities mine
            INNER JOIN public.social_opportunity_interests rev
              ON rev.to_opportunity_id = mine.id
             AND rev.from_opportunity_id = o.id
            WHERE mine.creator_id = v_me
              AND mine.source_post_id = o.source_post_id
              AND mine.kind = 'pair_up'
              AND mine.status = 'active'
          )
        )
      )
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND p.type = 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND public.can_view_post(p.id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND CASE
        WHEN public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
        THEN public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
        ELSE public.post_occurs_in_discovery_range(p.id, p_occurs_from, p_occurs_to, p_occurs_tz)
      END
      AND public.people_source_is_eligible(o.source_post_id)
  ),
  ranked AS (
    SELECT
      e.*,
      row_number() OVER (
        PARTITION BY e.sv, e.interested, e.creator_id
        ORDER BY e.created_at DESC, e.id DESC
      ) AS creator_rn
    FROM eligible e
  ),
  paged AS (
    SELECT r.*
    FROM ranked r
    WHERE (
      NOT v_has_cursor
      OR r.sv > v_cursor_sv
      OR (
        r.sv = v_cursor_sv
        AND (
      r.interested < v_cursor_b
      OR (
        r.interested = v_cursor_b
        AND (
          r.creator_rn > v_cursor_r
          OR (
            r.creator_rn = v_cursor_r
            AND (
              r.rel < v_cursor_rel
              OR (
                r.rel = v_cursor_rel
                AND (
                  r.tg < v_cursor_tg
                  OR (
                    r.tg = v_cursor_tg
                    AND (
                      r.ft < v_cursor_ft
                      OR (
                        r.ft = v_cursor_ft
                        AND (
                          r.created_at < v_cursor_t
                          OR (
                            r.created_at = v_cursor_t
                            AND r.id < v_cursor_id
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
        )
      )
    )
    ORDER BY
      r.sv ASC,
      r.interested DESC,
      r.creator_rn ASC,
      r.rel DESC,
      r.tg DESC,
      r.ft DESC,
      r.created_at DESC,
      r.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      row_to_json(t)::jsonb
      ORDER BY
        t.sv ASC,
        t.interested DESC,
        t.creator_rn ASC,
        t.rel DESC,
        t.tg DESC,
        t.ft DESC,
        t.created_at DESC,
        t.opportunity_id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      m.id AS opportunity_id,
      m.source_post_id,
      m.creator_id,
      m.description,
      m.discoverable_until,
      m.created_at,
      pr.id AS profile_id,
      pr.display_name,
      pr.username,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      p.caption AS source_caption,
      p.discovery_timezone AS source_timezone,
      p.type AS source_type,
      p.created_at AS source_created_at,
      p.selected_dates AS source_selected_dates,
      p.is_recurring AS source_is_recurring,
      p.recurrence_days AS source_recurrence_days,
      EXISTS (
        SELECT 1
        FROM public.social_opportunity_interests i
        INNER JOIN public.social_opportunities mo
          ON mo.id = i.from_opportunity_id
         AND mo.source_post_id = m.source_post_id
         AND mo.creator_id = v_me
         AND mo.kind = 'pair_up'
         AND mo.status = 'active'
        WHERE i.to_opportunity_id = m.id
      ) AS expressed_by_me,
      EXISTS (
        SELECT 1
        FROM public.conversations c
        INNER JOIN public.conversation_members mem
          ON mem.conversation_id = c.id
         AND mem.user_id = v_me
         AND mem.left_at IS NULL
        INNER JOIN public.messages msg
          ON msg.conversation_id = c.id
         AND msg.sender_user_id = v_me
         AND msg.message_kind = 'shared_post'
         AND msg.reference_type = 'post'
         AND msg.reference_id = m.source_post_id
         AND msg.reference_snapshot->>'origin' = 'duo'
        WHERE c.kind = 'direct'
          AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
          AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
          AND public.dm_direct_access_mode(v_me, m.creator_id, c.id) IN ('full', 'request')
      ) AS duo_commented_by_me,
      EXISTS (
        SELECT 1
        FROM public.social_opportunities mine_pool
        WHERE mine_pool.creator_id = v_me
          AND mine_pool.source_post_id = m.source_post_id
          AND mine_pool.kind = 'pair_up'
          AND mine_pool.status = 'active'
          AND mine_pool.discoverable_until > now()
      ) AS viewer_has_active_pair_up,
      m.creator_rn,
      m.interested,
      m.rel,
      m.tg,
      m.ft,
      m.sv
    FROM paged m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
  ) t;

  IF jsonb_array_length(v_rows) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                jsonb_strip_nulls(jsonb_build_object(
                  'v', 4,
                  'pv', 1,
                  'w', p_window,
                  'ao', v_as_of,
                  'u', v_viewer_fp,
                  'f', v_filter_fp,
                  'pref', v_pref_fp,
                  'b', (v_last ->> 'interested')::integer,
                  'r', (v_last ->> 'creator_rn')::integer,
                  'rel', (v_last ->> 'rel')::integer,
                  'tg', (v_last ->> 'tg')::integer,
                  'ft', (v_last ->> 'ft')::integer,
                  'sv', (v_last ->> 'sv')::integer,
                  't', v_last ->> 'created_at',
                  'i', v_last ->> 'opportunity_id'
                ))::text,
                'UTF8'
              ),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      (
        (elem - 'interested' - 'creator_rn' - 'rel' - 'tg' - 'ft' - 'sv')
        || jsonb_build_object(
          'is_seen', COALESCE((elem ->> 'sv')::integer, 0) = 1
        )
      )
      ORDER BY ordinality
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
    WITH ORDINALITY AS x(elem, ordinality);

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date, integer, text, text, double precision, double precision, integer, text) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.list_open_plan_candidates(integer, text, date, date);
DROP FUNCTION IF EXISTS public.list_open_plan_candidates(integer, text, date, date, text, text, double precision, double precision, integer);
CREATE OR REPLACE FUNCTION public.list_open_plan_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_me uuid := auth.uid();
  v_filter_fp text := NULL;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_o timestamptz;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(chr(31), coalesce(p_occurs_from::text, ''), coalesce(p_occurs_to::text, '')));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        E'\\s+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_o := (v_cursor_json ->> 'o')::timestamptz;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_o IS NULL OR v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      o.id,
      o.source_post_id,
      o.description,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until,
      o.created_at,
      pr.avatar_url,
      pr.profile_photos,
      pr.echo_preset,
      pr.bio,
      pr.display_name,
      p.caption AS source_caption,
      p.discovery_timezone AS source_timezone,
      p.type AS source_type,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.open_plan_requests pend
          WHERE pend.opportunity_id = o.id
            AND pend.requester_id = v_me
            AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE NULL
      END AS my_request_status
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    WHERE o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND (p_occurs_from IS NULL OR (o.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date >= p_occurs_from)
      AND (p_occurs_to IS NULL OR (o.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date <= p_occurs_to)
      AND o.creator_id <> v_me
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND public.open_plan_source_is_eligible(o.source_post_id)
      AND NOT EXISTS (
        SELECT 1
        FROM public.open_plan_requests acc
        WHERE acc.opportunity_id = o.id
          AND acc.requester_id = v_me
          AND acc.status = 'accepted'
      )
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR e.occurs_at > v_cursor_o
      OR (
        e.occurs_at = v_cursor_o
        AND e.created_at < v_cursor_c
      )
      OR (
        e.occurs_at = v_cursor_o
        AND e.created_at = v_cursor_c
        AND e.id < v_cursor_id
      )
    )
    ORDER BY e.occurs_at ASC, e.created_at DESC, e.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.id,
        'source_post_id', t.source_post_id,
        'description', t.description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'created_at', t.created_at,
        'avatar_url', t.avatar_url,
        'profile_photos', t.profile_photos,
        'echo_preset', t.echo_preset,
        'bio', t.bio,
        'display_name', t.display_name,
        'source_caption', t.source_caption,
        'source_timezone', t.source_timezone,
        'source_type', t.source_type,
        'my_request_status', t.my_request_status
      )
      ORDER BY t.occurs_at ASC, t.created_at DESC, t.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                jsonb_strip_nulls(jsonb_build_object(
                  'o', v_last ->> 'occurs_at',
                  'c', v_last ->> 'created_at',
                  'i', v_last ->> 'opportunity_id',
                  'f', v_filter_fp
                ))::text,
                'UTF8'
              ),
              'base64'
            ),
            E'\\s+',
            '',
            'g'
          ),
          '='
        ),
        '+',
        '-'
      ),
      '/',
      '_'
    );
  END IF;

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more,
    'next_cursor', v_next_cursor
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.list_open_plan_candidates(integer, text, date, date, text, text, double precision, double precision, integer, text) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.list_group_up_candidates(integer, text, text, date, date, text);
DROP FUNCTION IF EXISTS public.list_group_up_candidates(integer, text, text, date, date, text, text, text, double precision, double precision, integer);
CREATE OR REPLACE FUNCTION public.list_group_up_candidates(p_limit integer DEFAULT 20, p_cursor text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_source_kind text DEFAULT NULL::text, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer, p_occurs_tz text DEFAULT 'Africa/Addis_Ababa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_source_kind text := NULL;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_o timestamptz;
  v_cursor_o_is_null boolean := false;
  v_cursor_c timestamptz;
  v_cursor_id uuid;
  v_cursor_raw text;
  v_cursor_json jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_next_cursor text := NULL;
  v_last jsonb;
  v_empty jsonb := jsonb_build_object(
    'candidates', '[]'::jsonb,
    'has_more', false,
    'next_cursor', NULL
  );
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  IF v_me IS NULL THEN
    RETURN v_empty;
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  v_source_kind := NULLIF(lower(btrim(p_source_kind)), '');
  IF v_source_kind IS NOT NULL AND v_source_kind NOT IN ('hangout', 'experience', 'all') THEN
    RETURN v_empty;
  END IF;
  IF v_source_kind = 'all' THEN
    v_source_kind := NULL;
  END IF;
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN v_empty;
  END IF;
  IF v_query IS NOT NULL OR p_occurs_from IS NOT NULL OR p_occurs_to IS NOT NULL OR v_source_kind IS NOT NULL THEN
    v_filter_fp := md5(concat_ws(chr(31), coalesce(v_query, ''), coalesce(p_occurs_from::text, ''), coalesce(p_occurs_to::text, ''), coalesce(v_source_kind, '')));
  END IF;

  IF p_cursor IS NOT NULL AND btrim(p_cursor) <> '' THEN
    BEGIN
      v_cursor_raw := regexp_replace(
        replace(replace(btrim(p_cursor), '-', '+'), '_', '/'),
        chr(92) || 's+',
        '',
        'g'
      );
      WHILE length(v_cursor_raw) % 4 <> 0 LOOP
        v_cursor_raw := v_cursor_raw || '=';
      END LOOP;
      v_cursor_json := convert_from(decode(v_cursor_raw, 'base64'), 'UTF8')::jsonb;
      v_cursor_c := (v_cursor_json ->> 'c')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_json ? 'o' AND v_cursor_json -> 'o' IS NULL THEN
        v_cursor_o_is_null := true;
        v_cursor_o := NULL;
      ELSIF v_cursor_json ->> 'o' IS NOT NULL THEN
        v_cursor_o_is_null := false;
        v_cursor_o := (v_cursor_json ->> 'o')::timestamptz;
      ELSE
        RETURN v_empty;
      END IF;
      IF v_cursor_c IS NULL OR v_cursor_id IS NULL THEN
        RETURN v_empty;
      END IF;
      IF v_filter_fp IS NULL THEN
        IF (v_cursor_json ->> 'f') IS NOT NULL THEN
          RETURN v_empty;
        END IF;
      ELSIF (v_cursor_json ->> 'f') IS DISTINCT FROM v_filter_fp THEN
        RETURN v_empty;
      END IF;
      v_has_cursor := true;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN v_empty;
    END;
  END IF;

  WITH eligible AS (
    SELECT
      o.id, o.conversation_id, o.source_post_id,
      c.title AS group_title, c.description AS group_description,
      o.occurs_at, o.occurs_time_explicit, o.discoverable_until, o.created_at,
      p.caption AS source_caption,
      p.discovery_timezone AS source_timezone, p.type AS source_type,
      p.selected_dates AS source_selected_dates,
      p.recurrence_days AS source_recurrence_days,
      p.is_recurring AS source_is_recurring,
      o.creator_id AS organizer_user_id,
      pr.display_name AS organizer_display_name,
      pr.username AS organizer_username,
      pr.avatar_url AS organizer_avatar_url,
      pr.echo_preset AS organizer_echo_preset,
      public._count_active_members(o.conversation_id) AS member_count,
      CASE
        WHEN o.creator_id = v_me THEN 'owner'
        WHEN EXISTS (
          SELECT 1 FROM public.group_up_requests pend
          WHERE pend.opportunity_id = o.id AND pend.requester_id = v_me AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE 'none'
      END AS viewer_state,
      (
        SELECT pend.id FROM public.group_up_requests pend
        WHERE pend.opportunity_id = o.id AND pend.requester_id = v_me AND pend.status = 'pending'
        LIMIT 1
      ) AS request_id
    FROM public.social_opportunities o
    INNER JOIN public.conversations c ON c.id = o.conversation_id
    INNER JOIN public.posts p ON p.id = o.source_post_id

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN public.profiles pr ON pr.user_id = o.creator_id AND pr.deleted_at IS NULL
    INNER JOIN public.profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    WHERE o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (v_source_kind IS NULL OR p.type::text = v_source_kind)
      AND (
        (p_occurs_from IS NULL AND p_occurs_to IS NULL)
        OR (p.type = 'hangout' AND CASE
        WHEN public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
        THEN public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
        ELSE public.post_occurs_in_discovery_range(p.id, p_occurs_from, p_occurs_to, p_occurs_tz)
      END)
        OR (
          p.type = 'experience'
          AND o.occurs_at IS NOT NULL
          AND (o.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date >= COALESCE(p_occurs_from, '-infinity'::date)
          AND (o.occurs_at AT TIME ZONE public.event_zone(p_occurs_tz))::date <= COALESCE(p_occurs_to, 'infinity'::date)
        )
      )
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(p.id)
      AND COALESCE(p.status, 'published') = 'published'
      AND p.visibility = 'public'
      AND COALESCE(author_profile.is_private, false) = false
      AND p.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_me, p.author_id)
      AND (
        o.creator_id = v_me
        OR (
          NOT EXISTS (
            SELECT 1 FROM public.conversation_members cm
            WHERE cm.conversation_id = o.conversation_id AND cm.user_id = v_me AND cm.left_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id AND acc.requester_id = v_me AND acc.status = 'accepted'
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id AND dec.requester_id = v_me AND dec.status = 'declined'
          )
        )
      )
  ),
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR (
        NOT v_cursor_o_is_null
        AND (
          e.occurs_at > v_cursor_o
          OR (e.occurs_at = v_cursor_o AND e.created_at < v_cursor_c)
          OR (e.occurs_at = v_cursor_o AND e.created_at = v_cursor_c AND e.id < v_cursor_id)
          OR e.occurs_at IS NULL
        )
      )
      OR (
        v_cursor_o_is_null
        AND e.occurs_at IS NULL
        AND (e.created_at < v_cursor_c OR (e.created_at = v_cursor_c AND e.id < v_cursor_id))
      )
    )
    ORDER BY e.occurs_at ASC NULLS LAST, e.created_at DESC, e.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'opportunity_id', t.id,
        'conversation_id', t.conversation_id,
        'source_post_id', t.source_post_id,
        'group_title', t.group_title,
        'group_description', t.group_description,
        'occurs_at', t.occurs_at,
        'occurs_time_explicit', t.occurs_time_explicit,
        'discoverable_until', t.discoverable_until,
        'created_at', t.created_at,
        'source_type', t.source_type,
        'source_caption', t.source_caption,
        'source_timezone', t.source_timezone,
        'source_selected_dates', t.source_selected_dates,
        'source_recurrence_days', t.source_recurrence_days,
        'source_is_recurring', t.source_is_recurring,
        'organizer_user_id', t.organizer_user_id,
        'organizer_display_name', t.organizer_display_name,
        'organizer_username', t.organizer_username,
        'organizer_avatar_url', t.organizer_avatar_url,
        'organizer_echo_preset', t.organizer_echo_preset,
        'member_count', t.member_count,
        'viewer_state', t.viewer_state,
        'request_id', t.request_id
      )
      ORDER BY t.occurs_at ASC NULLS LAST, t.created_at DESC, t.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM paged t;

  IF jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  IF v_has_more AND jsonb_array_length(COALESCE(v_rows, '[]'::jsonb)) > 0 THEN
    v_last := v_rows -> -1;
    v_next_cursor := replace(replace(rtrim(regexp_replace(encode(convert_to((CASE WHEN v_filter_fp IS NULL THEN jsonb_build_object('o', v_last -> 'occurs_at', 'c', v_last ->> 'created_at', 'i', v_last ->> 'opportunity_id') ELSE jsonb_build_object('o', v_last -> 'occurs_at', 'c', v_last ->> 'created_at', 'i', v_last ->> 'opportunity_id', 'f', v_filter_fp) END)::text, 'UTF8'), 'base64'), chr(92) || 's+', '', 'g'), '='), '+', '-'), '/', '_');
  END IF;

  RETURN jsonb_build_object('candidates', COALESCE(v_rows, '[]'::jsonb), 'has_more', v_has_more, 'next_cursor', v_next_cursor);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.list_group_up_candidates(integer, text, text, date, date, text, text, text, double precision, double precision, integer, text) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.get_bounded_tag_catalog(text, integer);
CREATE OR REPLACE FUNCTION public.get_bounded_tag_catalog(p_query text DEFAULT NULL::text, p_limit integer DEFAULT 48, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer)
 RETURNS TABLE(tag text, use_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_limit integer;
  v_query_raw text;
  v_query text;
  -- Keep in sync with HOME_INTEREST_STATIC_TAG_VOCABULARY (homeInterestTagCatalog.ts).
  v_starters text[] := ARRAY[
    'food',
    'drinks',
    'coffee',
    'date',
    'friends',
    'family',
    'outdoors',
    'nightlife',
    'museum',
    'games',
    'walk',
    'weekend',
    'summer',
    'music',
    'art',
    'sports',
    'fitness',
    'travel',
    'beach',
    'park',
    'market',
    'brunch',
    'dinner',
    'party'
  ];
BEGIN

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 48), 1), 64);

  v_query_raw := btrim(COALESCE(p_query, ''));
  IF char_length(v_query_raw) > 64 THEN
    RAISE EXCEPTION 'Tag catalog query too long (max 64 characters)';
  END IF;

  -- Empty / whitespace-only → no filter (popular tags).
  -- Non-empty input that normalizes to NULL (e.g. "#") → empty result set.
  IF v_query_raw = '' THEN
    v_query := NULL;
  ELSE
    v_query := public.normalize_interest_tag_token(v_query_raw);
    IF v_query IS NULL THEN
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  WITH
  starters AS (
    SELECT DISTINCT public.normalize_interest_tag_token(s) AS tag
    FROM unnest(v_starters) AS s
    WHERE public.normalize_interest_tag_token(s) IS NOT NULL
  ),
  scoped AS (
    SELECT DISTINCT public.normalize_interest_tag_token(s.tag) AS tag
    FROM public.geo_tag_scopes s
    WHERE public.normalize_interest_tag_token(s.tag) IS NOT NULL
      AND (
        s.scope_kind = 'global'
        OR (
          v_discovery_country IS NOT NULL
          AND s.scope_kind = 'country'
          AND s.scope_code = v_discovery_country
        )
        OR (
          v_discovery_center IS NOT NULL
          AND v_discovery_radius IS NOT NULL
          AND s.scope_kind = 'place'
          AND EXISTS (
            SELECT 1
            FROM public.geo_places g
            WHERE g.geoname_id::text = s.scope_code
              AND ST_DWithin(g.point, v_discovery_center, v_discovery_radius)
          )
        )
        OR (
          v_discovery_country IS NOT NULL
          AND v_discovery_center IS NOT NULL
          AND v_discovery_radius IS NOT NULL
          AND s.scope_kind = 'admin1'
          AND EXISTS (
            SELECT 1
            FROM public.geo_places g
            WHERE g.country_code = v_discovery_country
              AND g.admin1_code = s.scope_code
              AND ST_DWithin(g.point, v_discovery_center, v_discovery_radius)
          )
        )
      )
  ),
  eligible AS (
    SELECT p.id, p.tags
    FROM public.posts p

    INNER JOIN public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) discovery_geo ON discovery_geo.id = p.id
    INNER JOIN public.profiles pr
      ON pr.user_id = p.author_id
     AND pr.deleted_at IS NULL
    WHERE COALESCE(p.status, 'published') = 'published'
      AND COALESCE(p.is_anonymous, false) = false
      AND (p.visibility IS NULL OR p.visibility = 'public')
      AND COALESCE(pr.is_private, false) = false
      AND p.tags IS NOT NULL
      AND cardinality(p.tags) > 0
  ),
  expanded AS (
    SELECT DISTINCT
      e.id,
      public.normalize_interest_tag_token(raw_tag) AS tag
    FROM eligible e
    CROSS JOIN LATERAL unnest(e.tags) AS raw_tag
  ),
  counted AS (
    SELECT
      x.tag,
      count(*)::integer AS use_count
    FROM expanded x
    WHERE x.tag IS NOT NULL
    GROUP BY x.tag
  ),
  merged AS (
    SELECT
      COALESCE(c.tag, a.tag) AS tag,
      COALESCE(c.use_count, 0)::integer AS use_count
    FROM (
      SELECT starters.tag FROM starters
      UNION
      SELECT scoped.tag FROM scoped
    ) a
    FULL OUTER JOIN counted c ON c.tag = a.tag
  ),
  filtered AS (
    SELECT
      m.tag,
      m.use_count
    FROM merged m
    WHERE m.tag IS NOT NULL
      AND (
        v_query IS NULL
        OR position(v_query IN m.tag) > 0
      )
  )
  SELECT
    f.tag,
    f.use_count
  FROM filtered f
  ORDER BY f.use_count DESC, f.tag ASC
  LIMIT v_limit;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_bounded_tag_catalog(text, integer, text, text, double precision, double precision, integer) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
