-- LOCAL ONLY. Do not apply until a production preflight.
-- Optional People search and Addis date filters. Missing arguments keep the
-- previous unfiltered eligibility, order, and response shape.
-- Drops the previous list signatures so PostgREST cannot keep an unfiltered overload.

DROP FUNCTION IF EXISTS public.list_pair_up_candidates(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.list_discover_pair_up_candidates(integer, text);
DROP FUNCTION IF EXISTS public.list_group_up_candidates(integer, text);
DROP FUNCTION IF EXISTS public.list_open_plan_candidates(integer, text);

CREATE OR REPLACE FUNCTION public.people_profile_name_matches(
  p_display_name text,
  p_username text,
  p_query text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO public, pg_temp
AS $function$
  SELECT p_query IS NULL
    OR btrim(p_query) = ''
    OR strpos(lower(coalesce(p_display_name, '')), lower(btrim(p_query))) > 0
    OR strpos(
      lower(ltrim(coalesce(p_username, ''), '@')),
      lower(ltrim(btrim(p_query), '@'))
    ) > 0;
$function$;

-- Invoker helper. List and count functions are SECURITY DEFINER and call it as
-- the owner. Default privileges would still grant anon and authenticated.
REVOKE ALL ON FUNCTION public.people_profile_name_matches(text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.people_post_occurs_in_addis_range(
  p_post_id uuid,
  p_from date,
  p_to date
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO public, pg_temp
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
                AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                    >= COALESCE(p_from, '-infinity'::date)
                AND ((btrim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                    <= COALESCE(p_to, 'infinity'::date)
            )
          )
          OR (
            COALESCE(p.is_recurring, false) = true
            AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
            AND EXISTS (
              SELECT 1
              FROM generate_series(
                COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date),
                LEAST(
                  COALESCE(p_to, COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date) + 370),
                  COALESCE(p_from, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date) + 370
                ),
                interval '1 day'
              ) AS gs(day)
              WHERE (
                CASE EXTRACT(ISODOW FROM gs.day)::integer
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
                FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
              )
            )
          )
        )
    );
$function$;

-- Invoker helper, same owner-only execution as people_profile_name_matches.
REVOKE ALL ON FUNCTION public.people_post_occurs_in_addis_range(uuid, date, date)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_pair_up_candidates(
  p_source_post_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0,
  p_query text DEFAULT NULL,
  p_occurs_from date DEFAULT NULL,
  p_occurs_to date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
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
$function$;

REVOKE ALL ON FUNCTION public.list_pair_up_candidates(uuid, integer, integer, text, date, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_pair_up_candidates(uuid, integer, integer, text, date, date)
  TO authenticated;

COMMENT ON FUNCTION public.list_pair_up_candidates(uuid, integer, integer, text, date, date) IS
  'Mixed Pair Up deck across the caller''s eligible in-window sources, plus unmatched interests after discoverable_until only when the source remains eligible, and mutual-pending pairs after source end for completion recovery. Adds duo_match_state (none|outgoing|mutual_pending|completed), duo_commented_by_me, and viewer_has_active_pair_up. Optional p_source_post_id scopes to one source. c_max_caller_sources=500 is a DoS guardrail.';

CREATE OR REPLACE FUNCTION public.list_discover_pair_up_candidates(
  p_limit integer DEFAULT 20,
  p_cursor text DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_occurs_from date DEFAULT NULL,
  p_occurs_to date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_query text := NULL;
  v_filter_fp text := NULL;
  v_discover boolean;
  v_limit integer;
  v_has_cursor boolean := false;
  v_cursor_b integer;
  v_cursor_t timestamptz;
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
      v_cursor_b := (v_cursor_json ->> 'b')::integer;
      v_cursor_t := (v_cursor_json ->> 't')::timestamptz;
      v_cursor_id := (v_cursor_json ->> 'i')::uuid;
      IF v_cursor_b IS NULL OR v_cursor_b NOT IN (0, 1)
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
      AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
      AND public.people_source_is_eligible(o.source_post_id)
  ),
  paged AS (
    SELECT u.*
    FROM (
      (
        SELECT
          e.id,
          e.source_post_id,
          e.creator_id,
          e.description,
          e.discoverable_until,
          e.created_at,
          e.interested
        FROM eligible e
        WHERE e.interested = 1
          AND (NOT v_has_cursor OR v_cursor_b = 1)
          AND (
            NOT v_has_cursor
            OR v_cursor_b <> 1
            OR e.created_at < v_cursor_t
            OR (e.created_at = v_cursor_t AND e.id < v_cursor_id)
          )
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT (v_limit + 1)
      )
      UNION ALL
      (
        SELECT
          e.id,
          e.source_post_id,
          e.creator_id,
          e.description,
          e.discoverable_until,
          e.created_at,
          e.interested
        FROM eligible e
        WHERE e.interested = 0
          AND (
            NOT v_has_cursor
            OR v_cursor_b = 1
            OR (
              v_cursor_b = 0
              AND (
                e.created_at < v_cursor_t
                OR (e.created_at = v_cursor_t AND e.id < v_cursor_id)
              )
            )
          )
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT (v_limit + 1)
      )
    ) u
    ORDER BY u.interested DESC, u.created_at DESC, u.id DESC
    LIMIT (v_limit + 1)
  )
  SELECT COALESCE(
    jsonb_agg(
      row_to_json(t)::jsonb
      ORDER BY t.interested DESC, t.created_at DESC, t.opportunity_id DESC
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
      m.interested
    FROM paged m
    INNER JOIN public.profiles pr
      ON pr.user_id = m.creator_id
     AND pr.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.id = m.source_post_id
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
                  'b', (v_last ->> 'interested')::integer,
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

  -- Never advertise another page unless a usable next_cursor was produced.
  IF v_has_more AND (v_next_cursor IS NULL OR btrim(v_next_cursor) = '') THEN
    v_has_more := false;
    v_next_cursor := NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(elem - 'interested' ORDER BY ordinality),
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

REVOKE ALL ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date)
  TO authenticated;

COMMENT ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date) IS
  'Global event-P2P Discover page (hangout sources only). Requires people_source_is_eligible so passed one-time or expired recurring sources never appear. Requires discoverable_until > now(); historical one-way interest cannot keep past-window rows in Discover. Viewer Discover OFF returns empty. Keeps duo_commented_by_me and viewer_has_active_pair_up. Opaque next_cursor is keyset (b,t,i) base64url without whitespace.';

CREATE OR REPLACE FUNCTION public.list_group_up_candidates(
  p_limit integer DEFAULT 20,
  p_cursor text DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_occurs_from date DEFAULT NULL,
  p_occurs_to date DEFAULT NULL,
  p_source_kind text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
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
      -- encode(..., 'base64') wraps at 76 chars. Strip that whitespace before
      -- padding, or decode throws and a valid filtered page 2 comes back empty.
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
      o.id,
      o.conversation_id,
      o.source_post_id,
      c.title AS group_title,
      c.description AS group_description,
      o.occurs_at,
      o.occurs_time_explicit,
      o.discoverable_until,
      o.created_at,
      p.caption AS source_caption,
      p.type AS source_type,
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
          SELECT 1
          FROM public.group_up_requests pend
          WHERE pend.opportunity_id = o.id
            AND pend.requester_id = v_me
            AND pend.status = 'pending'
        ) THEN 'pending'
        ELSE 'none'
      END AS viewer_state,
      (
        SELECT pend.id
        FROM public.group_up_requests pend
        WHERE pend.opportunity_id = o.id
          AND pend.requester_id = v_me
          AND pend.status = 'pending'
        LIMIT 1
      ) AS request_id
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
    WHERE o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_profile_name_matches(pr.display_name, pr.username, v_query)
      AND (v_source_kind IS NULL OR p.type = v_source_kind)
      AND (
        (p_occurs_from IS NULL AND p_occurs_to IS NULL)
        OR (
          p.type = 'hangout'
          AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
        )
        OR (
          p.type = 'experience'
          AND o.occurs_at IS NOT NULL
          AND (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date >= COALESCE(p_occurs_from, '-infinity'::date)
          AND (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date <= COALESCE(p_occurs_to, 'infinity'::date)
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
  paged AS (
    SELECT e.*
    FROM eligible e
    WHERE (
      NOT v_has_cursor
      OR (
        NOT v_cursor_o_is_null
        AND (
          e.occurs_at > v_cursor_o
          OR (
            e.occurs_at = v_cursor_o
            AND e.created_at < v_cursor_c
          )
          OR (
            e.occurs_at = v_cursor_o
            AND e.created_at = v_cursor_c
            AND e.id < v_cursor_id
          )
          OR e.occurs_at IS NULL
        )
      )
      OR (
        v_cursor_o_is_null
        AND e.occurs_at IS NULL
        AND (
          e.created_at < v_cursor_c
          OR (
            e.created_at = v_cursor_c
            AND e.id < v_cursor_id
          )
        )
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
    v_next_cursor := replace(
      replace(
        rtrim(
          regexp_replace(
            encode(
              convert_to(
                (CASE
                  WHEN v_filter_fp IS NULL THEN jsonb_build_object(
                    'o', v_last -> 'occurs_at',
                    'c', v_last ->> 'created_at',
                    'i', v_last ->> 'opportunity_id'
                  )
                  ELSE jsonb_build_object(
                    'o', v_last -> 'occurs_at',
                    'c', v_last ->> 'created_at',
                    'i', v_last ->> 'opportunity_id',
                    'f', v_filter_fp
                  )
                END)::text,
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

REVOKE ALL ON FUNCTION public.list_group_up_candidates(integer, text, text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_group_up_candidates(integer, text, text, date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_open_plan_candidates(
  p_limit integer DEFAULT 20,
  p_cursor text DEFAULT NULL,
  p_occurs_from date DEFAULT NULL,
  p_occurs_to date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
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
      -- Same 76-character Base64 wrap fix as Discover and Group.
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
      p.caption AS source_caption,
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
    WHERE o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND o.occurs_at > now()
      AND (p_occurs_from IS NULL OR (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date >= p_occurs_from)
      AND (p_occurs_to IS NULL OR (o.occurs_at AT TIME ZONE 'Africa/Addis_Ababa')::date <= p_occurs_to)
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
        'source_caption', t.source_caption,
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

REVOKE ALL ON FUNCTION public.list_open_plan_candidates(integer, text, date, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_open_plan_candidates(integer, text, date, date)
  TO authenticated;

COMMENT ON FUNCTION public.list_open_plan_candidates(integer, text, date, date) IS
  'Open Plans discovery. Active in-window opportunities on open_plan_source_is_eligible experiences. Keyset on occurs_at/created_at/id.';
