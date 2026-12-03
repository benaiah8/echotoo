-- LOCAL ONLY. Apply after 20261128120000_people_list_search_and_date_filters.sql.
-- Monthly People calendar counts. One row per Addis day, distinct opportunities.
-- Does not change Home calendar counts or the People list RPCs.
-- Discover rotation is not required. Counts ignore page size and cursor order.

DO $$
BEGIN
  IF to_regprocedure('public.people_profile_name_matches(text,text,text)') IS NULL THEN
    RAISE EXCEPTION
      'Apply 20261128120000_people_list_search_and_date_filters.sql before people opportunity day counts';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.get_people_opportunity_day_counts(
  p_month_start date,
  p_surface text,
  p_query text DEFAULT NULL,
  p_source_kind text DEFAULT NULL
)
RETURNS TABLE (
  day date,
  opportunity_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_surface text := lower(btrim(COALESCE(p_surface, '')));
  v_query text := NULLIF(lower(btrim(p_query)), '');
  v_kind text := NULLIF(lower(btrim(p_source_kind)), '');
  v_month_start date;
  v_month_end date;
  v_discover boolean;
  v_source_count integer;
BEGIN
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

  -- Plans stay anonymous: a name must not change the count.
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
    -- surface:discover_events
    SELECT
      o.id AS opportunity_id,
      'schedule'::text AS date_mode,
      NULL::timestamptz AS occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
     AND pr.p2p_discover_enabled = true
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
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

    -- surface:discover_plans
    SELECT
      o.id AS opportunity_id,
      'occurs_at'::text AS date_mode,
      o.occurs_at,
      NULL::boolean AS is_recurring,
      NULL::jsonb AS selected_dates,
      NULL::text[] AS recurrence_days,
      NULL::date AS recurrence_ends_on
    FROM public.social_opportunities o
    INNER JOIN public.profiles pr
      ON pr.user_id = o.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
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

    -- surface:duo
    SELECT
      o.id AS opportunity_id,
      'schedule'::text AS date_mode,
      NULL::timestamptz AS occurs_at,
      p.is_recurring,
      p.selected_dates,
      p.recurrence_days,
      p.recurrence_ends_on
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

    -- surface:group_new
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
      p.recurrence_ends_on
    FROM public.social_opportunities o
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts p
      ON p.id = o.source_post_id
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
          AND (e.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date = md.day
        )
        OR (
          e.date_mode = 'schedule'
          AND COALESCE(e.is_recurring, false) = false
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(e.selected_dates, '[]'::jsonb)) AS elem
            WHERE NULLIF(btrim(elem), '') IS NOT NULL
              AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date = md.day
          )
        )
        OR (
          e.date_mode = 'schedule'
          AND COALESCE(e.is_recurring, false) = true
          AND public.post_recurrence_series_is_open(e.recurrence_ends_on)
          AND (
            CASE EXTRACT(ISODOW FROM md.day)::integer
              WHEN 1 THEN 'MO'
              WHEN 2 THEN 'TU'
              WHEN 3 THEN 'WE'
              WHEN 4 THEN 'TH'
              WHEN 5 THEN 'FR'
              WHEN 6 THEN 'SA'
              ELSE 'SU'
            END
          ) = ANY (
            SELECT upper(btrim(code))
            FROM unnest(COALESCE(e.recurrence_days, ARRAY[]::text[])) AS rec(code)
          )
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

REVOKE ALL ON FUNCTION public.get_people_opportunity_day_counts(date, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_people_opportunity_day_counts(date, text, text, text)
  TO authenticated;

COMMENT ON FUNCTION public.get_people_opportunity_day_counts(date, text, text, text) IS
  'People calendar: distinct eligible opportunities per Addis day for discover_events, discover_plans, duo, or group_new. Zeros included. Plans ignore p_query. Group Yours is not a surface. Does not return profiles or candidate JSON.';
