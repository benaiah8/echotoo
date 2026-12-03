-- Discover v4: expose the page-0 seen snapshot as candidate is_seen.
-- Local only — do not apply until explicitly approved.
--
-- Replaces only list_discover_pair_up_candidates(integer, text, text, date, date, integer).
-- v2 (p_window NULL) is unchanged. v4 ranking, cursor, and eligibility are unchanged.
-- is_seen is sv = 1 from the existing ao snapshot. sv and other ranking keys stay stripped.

-- LOCAL ONLY. Do not apply without an explicit deploy step.
-- Discover v3 unseen-first ranking. Replaces the v3 branch only.
-- p_window NULL keeps the v2 body, order, and cursor v=2.
-- p_window 0..7 freezes Discover seen state at page 0 and uses cursor v=4.
-- Does not change Open Plans, Duo, Group New, or Home feed functions.

CREATE OR REPLACE FUNCTION public.list_discover_pair_up_candidates(
  p_limit integer DEFAULT 20,
  p_cursor text DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_occurs_from date DEFAULT NULL,
  p_occurs_to date DEFAULT NULL,
  p_window integer DEFAULT NULL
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
      AND public.people_post_occurs_in_addis_range(p.id, p_occurs_from, p_occurs_to)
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

DROP FUNCTION IF EXISTS public.list_discover_pair_up_candidates(integer, text, text, date, date);

REVOKE ALL ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date, integer)
  TO authenticated;

COMMENT ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date, integer) IS
  'Discover Events page. p_window NULL keeps cursor v=2 and the creator_rn order. p_window 0..7 uses cursor v=4. Seen state is frozen at page 0 (ao). Unseen rows sort first. v4 candidates include is_seen (sv = 1 from that snapshot). Any other window returns an empty page. v2 and v4 cursors are not interchangeable. Interest tags apply only when apply_interests_to_people is true and are not returned. Internal ranking keys are not returned.';
