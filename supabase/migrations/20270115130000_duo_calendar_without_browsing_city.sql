-- Unapplied. Duo calendar counts follow the viewer's existing interests,
-- not the current browsing city. Discover, Open Plans, and new groups
-- keep discovery_candidate_post_ids. A non-Ethiopian Duo source still
-- requires the international release gate. Drafts stay out.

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

  IF v_surface = 'duo' THEN
    v_discovery_mode := 'legacy';
    v_discovery_country := NULL;
    v_discovery_center := NULL;
    v_discovery_radius := NULL;
  ELSE
  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;
  END IF;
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

    WHERE v_surface = 'duo'
      AND coalesce(p.status, 'published') = 'published'
      AND (
        p.discovery_country_code IS NULL
        OR p.discovery_country_code = 'ET'
        OR public.discovery_international_release_enabled()
      )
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

GRANT EXECUTE ON FUNCTION public.get_people_opportunity_day_counts(date, text, text, text, text, text, double precision, double precision, integer, text) TO anon, authenticated, service_role;


-- Duo deck: interested opportunities stay across cities, and a closed
-- international release still excludes non-Ethiopian sources.
CREATE OR REPLACE FUNCTION public.list_pair_up_candidates(p_source_post_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_query text DEFAULT NULL::text, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_me uuid := auth.uid();
  v_query text := NULL;
  c_max_caller_sources integer := 500;
  v_limit integer;
  v_offset integer;
  v_per_source integer;
  v_source_count integer;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_query := NULLIF(lower(btrim(p_query)), '');
  IF p_occurs_from IS NOT NULL AND p_occurs_to IS NOT NULL AND p_occurs_from > p_occurs_to THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  IF COALESCE(p_offset, 0) > 200 THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  v_offset := GREATEST(COALESCE(p_offset, 0), 0);
  v_per_source := v_offset + v_limit + 1;

  SELECT COUNT(*)::integer
  INTO v_source_count
  FROM (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    WHERE o.creator_id = v_me
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND (p_source_post_id IS NULL OR o.source_post_id = p_source_post_id)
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

  IF v_source_count > c_max_caller_sources THEN
    RAISE EXCEPTION 'Too many active Pair Ups';
  END IF;

  IF v_source_count = 0 THEN
    RETURN jsonb_build_object('candidates', '[]'::jsonb, 'has_more', false);
  END IF;

  WITH my_opps AS (
    SELECT
      o.id,
      o.source_post_id,
      (
        o.discoverable_until > now()
        AND public.people_source_is_eligible(o.source_post_id)
      ) AS in_window
    FROM public.social_opportunities o
    WHERE o.creator_id = v_me
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND (p_source_post_id IS NULL OR o.source_post_id = p_source_post_id)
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
  ),
  my_sources AS (
    SELECT
      source_post_id,
      bool_or(in_window) AS in_window
    FROM my_opps
    GROUP BY source_post_id
  ),
  sourced AS (
    SELECT c.id, c.source_post_id, c.creator_id, c.description,
           c.discoverable_until, c.created_at
    FROM my_sources s
    CROSS JOIN LATERAL (
      SELECT o.id, o.source_post_id, o.creator_id, o.description,
             o.discoverable_until, o.created_at
      FROM public.social_opportunities o
      INNER JOIN public.profiles pr
        ON pr.user_id = o.creator_id
       AND pr.deleted_at IS NULL
      WHERE o.source_post_id = s.source_post_id
        AND o.kind = 'pair_up'
        AND o.status = 'active'
        AND o.creator_id <> v_me
        AND NOT public.users_are_blocked_pair(v_me, o.creator_id)
        AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
        AND public.people_post_occurs_in_addis_range(o.source_post_id, p_occurs_from, p_occurs_to)
        AND (
          (
            s.in_window
            AND o.discoverable_until > now()
          )
          OR EXISTS (
            SELECT 1
            FROM my_opps mo
            INNER JOIN public.social_opportunity_interests i
              ON i.from_opportunity_id = mo.id
             AND i.to_opportunity_id = o.id
            WHERE mo.source_post_id = s.source_post_id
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
                    AND rev.to_opportunity_id = mo.id
                )
              )
          )
        )
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT v_per_source
    ) c
  ),
  ranked AS (
    SELECT
      s.*,
      ROW_NUMBER() OVER (
        PARTITION BY s.source_post_id
        ORDER BY s.created_at DESC, s.id DESC
      ) AS src_rn
    FROM sourced s
  ),
  mixed AS (
    SELECT *
    FROM ranked
    ORDER BY src_rn ASC, created_at DESC, id DESC
    OFFSET v_offset
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(row_to_json(t)::jsonb ORDER BY t.src_rn ASC, t.created_at DESC, t.opportunity_id DESC),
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
      p.type AS source_type,
      p.created_at AS source_created_at,
      p.selected_dates AS source_selected_dates,
      p.is_recurring AS source_is_recurring,
      p.recurrence_days AS source_recurrence_days,
      EXISTS (
        SELECT 1
        FROM public.social_opportunity_interests i
        INNER JOIN my_opps mo
          ON mo.id = i.from_opportunity_id
         AND mo.source_post_id = m.source_post_id
        WHERE i.to_opportunity_id = m.id
      ) AS expressed_by_me,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.conversations c
          INNER JOIN public.messages msg
            ON msg.conversation_id = c.id
           AND msg.message_kind = 'match_context'
           AND msg.reference_type = 'pair_up_match'
           AND msg.reference_id = m.source_post_id
          WHERE c.kind = 'direct'
            AND c.direct_user_low = CASE WHEN v_me < m.creator_id THEN v_me ELSE m.creator_id END
            AND c.direct_user_high = CASE WHEN v_me < m.creator_id THEN m.creator_id ELSE v_me END
        ) THEN 'completed'
        WHEN EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN my_opps mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
          WHERE i.to_opportunity_id = m.id
        )
        AND EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN my_opps mo
            ON mo.id = i.to_opportunity_id
           AND mo.source_post_id = m.source_post_id
          WHERE i.from_opportunity_id = m.id
        ) THEN 'mutual_pending'
        WHEN EXISTS (
          SELECT 1
          FROM public.social_opportunity_interests i
          INNER JOIN my_opps mo
            ON mo.id = i.from_opportunity_id
           AND mo.source_post_id = m.source_post_id
          WHERE i.to_opportunity_id = m.id
        ) THEN 'outgoing'
        ELSE 'none'
      END AS duo_match_state,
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
      m.src_rn
    FROM mixed m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id
     AND coalesce(p.status, 'published') = 'published'
     AND (
       p.discovery_country_code IS NULL
       OR p.discovery_country_code = 'ET'
       OR public.discovery_international_release_enabled()
     )
  ) t;

  IF jsonb_array_length(v_rows) > v_limit THEN
    v_has_more := true;
    SELECT jsonb_agg(elem ORDER BY ordinality)
    INTO v_rows
    FROM jsonb_array_elements(v_rows) WITH ORDINALITY AS x(elem, ordinality)
    WHERE ordinality <= v_limit;
  END IF;

  SELECT COALESCE(
    jsonb_agg(elem - 'src_rn' ORDER BY ordinality),
    '[]'::jsonb
  )
  INTO v_rows
  FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb))
    WITH ORDINALITY AS x(elem, ordinality);

  RETURN jsonb_build_object(
    'candidates', COALESCE(v_rows, '[]'::jsonb),
    'has_more', v_has_more
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_pair_up_candidates(uuid, integer, integer, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_pair_up_candidates(uuid, integer, integer, text, date, date) TO authenticated, service_role;
