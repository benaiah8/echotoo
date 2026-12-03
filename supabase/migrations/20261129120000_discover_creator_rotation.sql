-- LOCAL ONLY. Apply after 20261128120000_people_list_search_and_date_filters.sql.
-- Discover creator rotation. Replaces the Phase 1 Discover body in place.
-- Does not drop the 2-arg signature; Phase 1 already did that.
-- Unfiltered eligibility, blocks, privacy, and JSON fields stay the same.
-- Ranking is a window over the already-eligible set, not a second table scan.
-- Aborts if Phase 1 has not created the 5-arg function, so this file cannot
-- add a second overload beside the shipped 2-arg signature.

DO $$
BEGIN
  IF to_regprocedure(
    'public.list_discover_pair_up_candidates(integer,text,text,date,date)'
  ) IS NULL THEN
    RAISE EXCEPTION
      'Apply 20261128120000_people_list_search_and_date_filters.sql before Discover creator rotation';
  END IF;
END
$$;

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
  v_cursor_r integer;
  v_cursor_v integer;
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

  -- Never advertise another page unless a usable next_cursor was produced.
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
END;
$function$;

REVOKE ALL ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date)
  TO authenticated;

COMMENT ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date) IS
  'Global event-P2P Discover page (hangout sources only). Requires people_source_is_eligible so passed one-time or expired recurring sources never appear. Requires discoverable_until > now(); historical one-way interest cannot keep past-window rows in Discover. Viewer Discover OFF returns empty. Keeps duo_commented_by_me and viewer_has_active_pair_up. Cursor v=2 keyset is (v,b,r,t,i) plus optional filter fingerprint f. Within each interest bucket, creator_rn round-robins creators newest-first. Cursors without v=2 are rejected.';

