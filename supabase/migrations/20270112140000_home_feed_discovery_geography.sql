-- Local only. Not applied to production.
-- Home feed geographic eligibility, based on the deployed
-- get_feed_with_related_data definition md5 28e3055005b49a9eb582b20f8c2a9e5c.
-- Depends on 20270112120000_discovery_geography_eligibility.sql.
--
-- Old callers omit the five discovery arguments and stay on legacy Ethiopian
-- discovery. There is one function after the drop, so PostgREST has no overload.
-- International mode raises until a database session sets
-- echotoo.international_discovery to on. Do not set that in production until
-- publishing, timezone, and the remaining discovery lists are verified.
--
-- Measured on 50,000 synthetic rows with sequential scans left enabled:
-- legacy filter 7.544 ms versus 6.819 ms with no geographic filter;
-- Ethiopian OR 126.853 ms sequential scan; Ethiopian UNION ALL 11.052 ms
-- using posts_discovery_point_gix and posts_discovery_country_idx, same
-- 44,133 rows; international radius 1.921 ms bitmap index scan.
-- The two Ethiopian arms are mutually exclusive: null/et_legacy versus verified.
--
-- Rollback before any verified international post exists: restore the deployed
-- function body md5 28e3055005b49a9eb582b20f8c2a9e5c. After international posts
-- exist, do not restore that body. Keep the legacy and Ethiopian fence.

DROP FUNCTION IF EXISTS public.get_feed_with_related_data(post_type, text[], text, integer, integer, uuid, date, text, boolean, date, date, text[], text[], boolean);

CREATE OR REPLACE FUNCTION public.get_feed_with_related_data(p_type post_type DEFAULT NULL::post_type, p_tags text[] DEFAULT NULL::text[], p_search text DEFAULT NULL::text, p_limit integer DEFAULT 12, p_offset integer DEFAULT 0, p_viewer_user_id uuid DEFAULT NULL::uuid, p_occurs_on date DEFAULT NULL::date, p_occurs_tz text DEFAULT NULL::text, p_friends_only boolean DEFAULT false, p_occurs_from date DEFAULT NULL::date, p_occurs_to date DEFAULT NULL::date, p_interested_tags text[] DEFAULT NULL::text[], p_exclude_tags text[] DEFAULT NULL::text[], p_include_untagged boolean DEFAULT true, p_discovery_mode text DEFAULT 'legacy'::text, p_discovery_country_code text DEFAULT NULL::text, p_discovery_longitude double precision DEFAULT NULL::double precision, p_discovery_latitude double precision DEFAULT NULL::double precision, p_discovery_radius_m integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewer_user_id UUID;
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_posts JSONB;
  v_true_total INTEGER;
  v_interested text[] := NULL;
  v_excluded text[] := NULL;
  v_include_untagged boolean := COALESCE(p_include_untagged, true);
  v_default_all boolean;
  v_addis_today date;
  v_discovery_mode text;
  v_discovery_country text;
  v_discovery_center geography(Point, 4326);
  v_discovery_radius integer;
  v_follow_posts boolean;
BEGIN
  -- Authoritative viewer identity (JWT subject). Ignore client p_viewer_user_id for authz.
  v_viewer_user_id := auth.uid();

  IF v_viewer_user_id IS NOT NULL THEN
    SELECT id INTO v_viewer_profile_id
    FROM profiles
    WHERE user_id = v_viewer_user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  -- Empty arrays behave like NULL (current feed). Non-empty lists drive prefs.
  IF p_interested_tags IS NOT NULL AND COALESCE(cardinality(p_interested_tags), 0) > 0 THEN
    v_interested := p_interested_tags;
  END IF;
  IF p_exclude_tags IS NOT NULL AND COALESCE(cardinality(p_exclude_tags), 0) > 0 THEN
    v_excluded := p_exclude_tags;
  END IF;

  SELECT r.mode, r.country_code, r.center, r.radius_m
  INTO v_discovery_mode, v_discovery_country, v_discovery_center, v_discovery_radius
  FROM public.resolve_active_discovery(
    COALESCE(p_discovery_mode, 'legacy'),
    p_discovery_country_code,
    p_discovery_longitude,
    p_discovery_latitude,
    p_discovery_radius_m
  ) AS r;

  IF v_discovery_mode = 'unset' THEN
    RETURN jsonb_build_object('posts', '[]'::jsonb, 'count', 0);
  END IF;

  -- Normal posts from approved follows join the same candidate set. Events,
  -- Today, and date ranges stay on the geographic engine alone. UNION removes
  -- a post that is both followed and inside the discovery radius.
  v_follow_posts :=
    v_viewer_profile_id IS NOT NULL
    AND p_type IS DISTINCT FROM 'hangout'::public.post_type
    AND p_occurs_on IS NULL
    AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL);

  v_addis_today := (timezone('Africa/Addis_Ababa', now()))::date;
  v_default_all :=
    p_type IS NULL
    AND NOT COALESCE(p_friends_only, false)
    AND p_search IS NULL
    AND p_tags IS NULL
    AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
    AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL);

  WITH
  geo_candidates AS (
    SELECT discovery_geo.id
    FROM public.discovery_candidate_post_ids(
      v_discovery_mode,
      v_discovery_country,
      v_discovery_center,
      v_discovery_radius
    ) AS discovery_geo
    UNION
    SELECT p.id
    FROM public.follows f
    INNER JOIN public.profiles author_profile
      ON author_profile.id = f.following_id
     AND author_profile.deleted_at IS NULL
    INNER JOIN public.posts p
      ON p.author_id = author_profile.user_id
    WHERE v_follow_posts
      AND f.follower_id = v_viewer_profile_id
      AND f.status = 'approved'
      AND p.type IS DISTINCT FROM 'hangout'
      AND COALESCE(p.status, 'published') = 'published'
      AND (
        public.post_matches_legacy_discovery(p.discovery_pool, p.discovery_country_code)
        OR (
          public.discovery_international_release_enabled()
          AND p.discovery_pool = 'verified'
        )
      )
  ),
  eligible_base AS (
    SELECT DISTINCT
      p.id,
      p.created_at,
      CASE
        WHEN COALESCE(p_friends_only, false) THEN 0
        WHEN v_interested IS NULL THEN 0
        WHEN p.tags IS NOT NULL AND p.tags && v_interested THEN 1
        ELSE 0
      END AS interest_bucket,
      p.type AS post_type,
      p.tags AS tags,
      COALESCE(p.like_count, 0) AS like_count,
      COALESCE(p.save_count, 0) AS save_count,
      COALESCE(p.comment_count, 0) AS comment_count,
      COALESCE(p.rating_count, 0) AS rating_count,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 0
        WHEN v_viewer_profile_id = author_profile.id THEN 0
        WHEN mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved' THEN 1
        WHEN mutual_follow.status = 'approved' THEN 2
        ELSE 0
      END AS rel_rank,
      CASE
        WHEN NOT v_default_all THEN NULL::date
        ELSE (
          SELECT MIN(cands.d)
          FROM (
            SELECT ((trim(sched))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date AS d
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
            WHERE NULLIF(trim(sched), '') IS NOT NULL
              AND ((trim(sched))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                >= v_addis_today
            UNION ALL
            SELECT gs.d::date AS d
            FROM generate_series(
              v_addis_today::timestamp,
              (v_addis_today + 6)::timestamp,
              interval '1 day'
            ) AS gs(d)
            WHERE p.type = 'hangout'
              AND COALESCE(p.is_recurring, false) = true
              AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
              AND EXTRACT(ISODOW FROM gs.d::date)::int = ANY (
                ARRAY(
                  SELECT CASE upper(btrim(rec.code))
                    WHEN 'MO' THEN 1
                    WHEN 'TU' THEN 2
                    WHEN 'WE' THEN 3
                    WHEN 'TH' THEN 4
                    WHEN 'FR' THEN 5
                    WHEN 'SA' THEN 6
                    WHEN 'SU' THEN 7
                    ELSE NULL
                  END
                  FROM unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
                  WHERE upper(btrim(rec.code)) IN ('MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU')
                )
              )
          ) cands
        )
      END AS next_relevant_day
    FROM posts p
    INNER JOIN geo_candidates gc ON gc.id = p.id
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    WHERE
      (p_type IS NULL OR p.type = p_type)
      AND (p_tags IS NULL OR (p.tags IS NOT NULL AND p.tags && p_tags))
      -- Hard exclusions: any overlap with excluded tags removes the post (before pagination).
      AND (
        v_excluded IS NULL
        OR p.tags IS NULL
        OR NOT (p.tags && v_excluded)
      )
      -- Untagged: NULL or empty array. Default include=true preserves prior behavior.
      AND (
        v_include_untagged
        OR (
          p.tags IS NOT NULL
          AND COALESCE(cardinality(p.tags), 0) > 0
        )
      )
      AND (
        p_search IS NULL
        OR EXISTS (
          SELECT 1
          FROM regexp_split_to_table(btrim(p_search), '[[:space:]]+') AS qsplit(raw_tok)
          CROSS JOIN LATERAL (
            SELECT NULLIF(regexp_replace(lower(btrim(qsplit.raw_tok)), '^#+', ''), '') AS nq
          ) n
          WHERE n.nq IS NOT NULL
          AND (
            p.caption ILIKE '%' || n.nq || '%'
            OR EXISTS (
              SELECT 1
              FROM unnest(COALESCE(p.tags, ARRAY[]::text[])) AS tag_arr(t)
              WHERE NULLIF(regexp_replace(lower(btrim(tag_arr.t)), '^#+', ''), '') IS NOT NULL
              AND regexp_replace(lower(btrim(tag_arr.t)), '^#+', '') ILIKE '%' || n.nq || '%'
            )
          )
        )
      )
      AND (
        author_profile.is_private = false
        OR v_viewer_profile_id = author_profile.id
        OR (author_profile.is_private = true AND mutual_follow.status = 'approved')
      )
      AND (
        p.visibility IS NULL
        OR p.visibility = 'public'
        OR p.visibility = 'anonymous'
        OR v_viewer_profile_id = author_profile.id
        OR (p.visibility = 'friends' AND mutual_follow.status = 'approved' AND reverse_follow.status = 'approved')
      )
      AND COALESCE(p.status, 'published') = 'published'
      AND (
        p.type != 'hangout'
        OR (
          p.type = 'hangout'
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
                  AND ((trim(elem))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                    >= (timezone('Africa/Addis_Ababa', now()))::date
              )
            )
          )
        )
      )
      AND (
        v_viewer_user_id IS NULL
        OR p.author_id IS NULL
        OR p.author_id = v_viewer_user_id
        OR NOT EXISTS (
          SELECT 1
          FROM public.user_blocks ub
          WHERE (ub.blocker_user_id = v_viewer_user_id AND ub.blocked_user_id = p.author_id)
             OR (ub.blocker_user_id = p.author_id AND ub.blocked_user_id = v_viewer_user_id)
        )
      )
      -- V1.1: hide non-ready attached video from Home Feed for everyone (including creator).
      -- Same predicate as post_has_nonready_attached_video. The helper stays for other callers.
      AND NOT EXISTS (
        SELECT 1
        FROM public.post_media pm
        WHERE pm.post_id = p.id
          AND pm.video_status IN ('pending', 'uploading', 'processing')
      )
      -- Optional friends-only filter: mutual approved follow in both directions (excludes self posts).
      AND (
        NOT COALESCE(p_friends_only, false)
        OR (
          mutual_follow.status = 'approved'
          AND reverse_follow.status = 'approved'
        )
      )
      -- Optional viewer-local occurrence filter (three modes; all skipped when inactive):
      -- 1) No filter â€” neither range nor single-day params fully set.
      -- 2) Range mode (week filters) â€” p_occurs_from + p_occurs_to + p_occurs_tz all set.
      --    Experiences and non-recurring hangouts qualify via selected_dates (A).
      --    Recurring hangouts qualify only via post_recurrence_covers_addis_day (B).
      -- 3) Single-day mode (Today/Tomorrow spotlight) — p_occurs_on + p_occurs_tz when range inactive.
      AND (
        (
          (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
        )
        OR (
          p_occurs_from IS NOT NULL
          AND p_occurs_to IS NOT NULL
          AND p_occurs_tz IS NOT NULL
          AND (
            (
              (
                p.type <> 'hangout'
                OR COALESCE(p.is_recurring, false) = false
              )
              AND EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
                WHERE NULLIF(trim(sched), '') IS NOT NULL
                  AND (
                    (trim(sched))::timestamptz AT TIME ZONE public.event_zone(p_occurs_tz)
                  )::date BETWEEN p_occurs_from AND p_occurs_to
              )
            )
            OR (
              p.type = 'hangout'
              AND EXISTS (
                SELECT 1
                FROM generate_series(
                  p_occurs_from::timestamp,
                  p_occurs_to::timestamp,
                  interval '1 day'
                ) AS gs(d)
                WHERE CASE
                  WHEN public.event_zone(p.discovery_timezone) = 'Africa/Addis_Ababa'
                   AND public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
                  THEN public.post_recurrence_covers_addis_day(
                    p.selected_dates,
                    p.created_at,
                    p.is_recurring,
                    p.recurrence_days,
                    p.recurrence_ends_on,
                    gs.d::date
                  )
                  WHEN public.event_zone(p.discovery_timezone) = public.event_zone(p_occurs_tz)
                  THEN public.recurrence_covers_local_day(
                    p.is_recurring,
                    p.recurrence_days,
                    p.recurrence_ends_on,
                    gs.d::date
                  )
                  ELSE public.recurrence_hits_discovery_day(
                    p.selected_dates,
                    p.created_at,
                    p.is_recurring,
                    p.recurrence_days,
                    p.recurrence_ends_on,
                    gs.d::date,
                    p.discovery_timezone,
                    p_occurs_tz
                  )
                END
              )
            )
          )
        )
        OR (
          (p_occurs_from IS NULL OR p_occurs_to IS NULL)
          AND p_occurs_on IS NOT NULL
          AND p_occurs_tz IS NOT NULL
          AND (
            (
              (
                p.type <> 'hangout'
                OR COALESCE(p.is_recurring, false) = false
              )
              AND EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
                WHERE NULLIF(trim(sched), '') IS NOT NULL
                  AND public.instant_on_discovery_day(
                    (trim(sched))::timestamptz,
                    p_occurs_on,
                    p_occurs_tz
                  )
              )
            )
            OR (
              p.type = 'hangout'
              AND CASE
                WHEN public.event_zone(p.discovery_timezone) = 'Africa/Addis_Ababa'
                 AND public.event_zone(p_occurs_tz) = 'Africa/Addis_Ababa'
                THEN public.post_recurrence_covers_addis_day(
                  p.selected_dates,
                  p.created_at,
                  p.is_recurring,
                  p.recurrence_days,
                  p.recurrence_ends_on,
                  p_occurs_on
                )
                WHEN public.event_zone(p.discovery_timezone) = public.event_zone(p_occurs_tz)
                THEN public.recurrence_covers_local_day(
                  p.is_recurring,
                  p.recurrence_days,
                  p.recurrence_ends_on,
                  p_occurs_on
                )
                ELSE public.recurrence_hits_discovery_day(
                  p.selected_dates,
                  p.created_at,
                  p.is_recurring,
                  p.recurrence_days,
                  p.recurrence_ends_on,
                  p_occurs_on,
                  p.discovery_timezone,
                  p_occurs_tz
                )
              END
            )
          )
        )
      )
  ),
  true_total_cte AS (
    SELECT COUNT(*)::INTEGER AS cnt FROM eligible_base
  ),

  -- Ranking V2 (optimized): score only true Default-All.
  -- Reuses eligible_base columns (no second posts/profiles/follows join).
  -- Recurrence urgency: 7-day generate_series + ISODOW ANY (no days×codes cross join).
  scored AS (
    SELECT
      eb.id,
      eb.created_at,
      eb.interest_bucket,
      CASE
        WHEN NOT v_default_all THEN NULL::integer
        ELSE (
          CASE
            WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '1 day') THEN 5
            WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '2 days') THEN 3
            WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '4 days') THEN 1
            ELSE 0
          END
          +
          CASE
            WHEN eb.post_type = 'hangout'
              AND eb.next_relevant_day IS NOT NULL
              AND eb.next_relevant_day >= v_addis_today
              AND eb.next_relevant_day < (v_addis_today + 7)
            THEN CASE
              WHEN eb.next_relevant_day <= v_addis_today THEN 8
              WHEN eb.next_relevant_day = (v_addis_today + 1) THEN 7
              WHEN eb.next_relevant_day <= (v_addis_today + 3) THEN 5
              ELSE 3
            END
            ELSE 0
          END
          +
          CASE
            WHEN eb.created_at >= (now() - interval '1 day') THEN 6
            WHEN eb.created_at >= (now() - interval '3 days') THEN 5
            WHEN eb.created_at >= (now() - interval '7 days') THEN 3
            WHEN eb.created_at >= (now() - interval '14 days') THEN 1
            ELSE 0
          END
          +
          CASE
            WHEN v_interested IS NOT NULL
              AND eb.tags IS NOT NULL
              AND eb.tags && v_interested
            THEN 5
            ELSE 0
          END
          +
          CASE eb.rel_rank
            WHEN 1 THEN 3
            WHEN 2 THEN 2
            ELSE 0
          END
          +
          LEAST(
            3,
            FLOOR((
              ln(1::numeric + eb.like_count::numeric)
              + ln(1::numeric + eb.save_count::numeric)
              + ln(1::numeric + eb.comment_count::numeric)
              + CASE
                  WHEN eb.post_type = 'experience'
                  THEN 0.25 * ln(1::numeric + eb.rating_count::numeric)
                  ELSE 0::numeric
                END
            ) / 2)::integer
          )
        )
      END AS for_you_score
    FROM eligible_base eb
  ),
  page_ids AS (
    SELECT
      id,
      created_at,
      interest_bucket,
      for_you_score
    FROM scored
    ORDER BY
      CASE WHEN v_default_all THEN for_you_score ELSE NULL END DESC NULLS LAST,
      CASE WHEN v_default_all THEN NULL ELSE interest_bucket END DESC NULLS LAST,
      created_at DESC,
      id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),
  -- Social snapshot: page_ids only (never eligible_base).
  viewer_pair_own AS (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.creator_id = v_viewer_user_id
  ),
  viewer_open_plan_own AS (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'open_plan'
      AND o.status = 'active'
      AND o.creator_id = v_viewer_user_id
  ),
  viewer_group_own AS (
    SELECT DISTINCT o.source_post_id
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.creator_id = v_viewer_user_id
  ),
  -- Same discoverable filters as get_group_up_counts_for_sources.
  group_discoverable_counts AS (
    SELECT
      o.source_post_id,
      count(*)::integer AS cnt
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    INNER JOIN public.conversations c
      ON c.id = o.conversation_id
    INNER JOIN public.posts sp
      ON sp.id = o.source_post_id
    INNER JOIN public.profiles src_author
      ON src_author.user_id = sp.author_id
     AND src_author.deleted_at IS NULL
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'group_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.group_up_source_is_eligible(o.source_post_id)
      AND public.can_view_post(sp.id)
      AND COALESCE(sp.status, 'published') = 'published'
      AND sp.visibility = 'public'
      AND COALESCE(src_author.is_private, false) = false
      AND sp.type IN ('hangout', 'experience')
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, sp.author_id)
      AND (
        o.creator_id = v_viewer_user_id
        OR EXISTS (
          SELECT 1
          FROM public.conversation_members cm
          WHERE cm.conversation_id = o.conversation_id
            AND cm.user_id = v_viewer_user_id
            AND cm.left_at IS NULL
        )
        OR (
          NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests dec
            WHERE dec.opportunity_id = o.id
              AND dec.requester_id = v_viewer_user_id
              AND dec.status = 'declined'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.group_up_requests acc
            WHERE acc.opportunity_id = o.id
              AND acc.requester_id = v_viewer_user_id
              AND acc.status = 'accepted'
          )
        )
      )
    GROUP BY o.source_post_id
  ),
  -- Active discoverable Pair Ups (Duo) for page_ids only — mirrors Group page-scoped aggregate.
  pair_discoverable_counts AS (
    SELECT
      o.source_post_id,
      count(*)::integer AS cnt
    FROM public.social_opportunities o
    INNER JOIN page_ids pi ON pi.id = o.source_post_id
    INNER JOIN public.posts sp
      ON sp.id = o.source_post_id
    WHERE v_viewer_user_id IS NOT NULL
      AND o.kind = 'pair_up'
      AND o.status = 'active'
      AND o.discoverable_until > now()
      AND public.people_source_is_eligible(o.source_post_id)
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, o.creator_id)
      AND NOT public.users_are_blocked_pair(v_viewer_user_id, sp.author_id)
    GROUP BY o.source_post_id
  ),
  filtered_posts AS (
    SELECT
      p.id,
      p.type,
      p.caption,
      p.is_anonymous,
      p.anonymous_name,
      p.anonymous_avatar,
      p.created_at,
      page_ids.interest_bucket AS interest_bucket,
      page_ids.for_you_score AS for_you_score,
      p.selected_dates,
      p.discovery_timezone,
      p.tags,
      p.author_id,
      jsonb_build_object(
        'id', author_profile.id,
        'username', author_profile.username,
        'display_name', author_profile.display_name,
        'avatar_url', author_profile.avatar_url,
        'echo_preset', author_profile.echo_preset
      ) AS author,
      CASE
        WHEN v_viewer_profile_id IS NULL THEN 'none'
        WHEN v_viewer_profile_id = author_profile.id THEN 'self'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
             AND reverse_follow.follower_id IS NOT NULL AND reverse_follow.status = 'approved'
        THEN 'friends'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'approved'
        THEN 'following'
        WHEN mutual_follow.follower_id IS NOT NULL AND mutual_follow.status = 'pending'
        THEN 'pending'
        ELSE 'none'
      END AS follow_status,
      CASE WHEN v_viewer_user_id IS NOT NULL AND user_like.post_id IS NOT NULL THEN true ELSE false END AS is_liked,
      CASE WHEN v_viewer_user_id IS NOT NULL AND user_save.post_id IS NOT NULL THEN true ELSE false END AS is_saved,
      COALESCE(p.like_count, 0) AS like_count,
      COALESCE(p.save_count, 0) AS save_count,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(p.like_count, 0) + COALESCE(demo.demo_like_count, 0)
        ELSE COALESCE(p.like_count, 0)
      END AS effective_like_count,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(p.save_count, 0) + COALESCE(demo.demo_save_count, 0)
        ELSE COALESCE(p.save_count, 0)
      END AS effective_save_count,
      COALESCE(p.comment_count, 0) AS comment_count,
      (SELECT COUNT(*)::int FROM activities a WHERE a.post_id = p.id) AS activity_count,
      EXISTS(
        SELECT 1 FROM activities a
        WHERE a.post_id = p.id AND a.images IS NOT NULL AND array_length(a.images, 1) > 0
      ) AS has_images,
      (
        SELECT (a.images)[1]::text
        FROM activities a
        WHERE a.post_id = p.id AND a.images IS NOT NULL AND array_length(a.images, 1) > 0
        ORDER BY a.order_idx ASC NULLS LAST
        LIMIT 1
      ) AS first_image_url,
      (
        SELECT COALESCE(SUM(array_length(a.images, 1)), 0)::int
        FROM activities a
        WHERE a.post_id = p.id
      ) AS image_count,
      CASE
        WHEN p.type = 'hangout' THEN
          jsonb_build_object(
            'currentUserStatus', COALESCE(user_rsvp.status, NULL),
            'going_count', COALESCE(rsvp_going_cnt.cnt, 0)
          )
        ELSE NULL
      END AS rsvp_data,
      p.rsvp_capacity AS rsvp_capacity,
      p.rating_enabled,
      p.rating_average,
      p.rating_count,
      CASE
        WHEN p.type = 'experience' THEN
          CASE
            WHEN (COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)) = 0 THEN 0
            ELSE ROUND(
              (
                (COALESCE(demo.demo_rating_average, 0)::numeric * COALESCE(demo.demo_rating_count, 0)::numeric) +
                (COALESCE(p.rating_average, 0)::numeric * COALESCE(p.rating_count, 0)::numeric)
              ) / NULLIF((COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0))::numeric, 0),
              2
            )
          END
        ELSE COALESCE(p.rating_average, 0)
      END AS effective_rating_average,
      CASE
        WHEN p.type = 'experience' THEN COALESCE(demo.demo_rating_count, 0) + COALESCE(p.rating_count, 0)
        ELSE COALESCE(p.rating_count, 0)
      END AS effective_rating_count,
      (
        SELECT pr.stars
        FROM post_ratings pr
        WHERE pr.post_id = p.id
          AND pr.user_id = v_viewer_user_id
        LIMIT 1
      ) AS viewer_rating,
      p.is_recurring AS is_recurring,
      p.recurrence_days AS recurrence_days,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        WHEN p.type = 'hangout' THEN (viewer_pair_own.source_post_id IS NOT NULL)
        WHEN p.type = 'experience' THEN (viewer_open_plan_own.source_post_id IS NOT NULL)
        ELSE false
      END AS duo_own_active,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        ELSE (viewer_group_own.source_post_id IS NOT NULL)
      END AS group_own_active,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        ELSE COALESCE(group_discoverable_counts.cnt, 0)
      END AS discoverable_group_count,
      CASE
        WHEN v_viewer_user_id IS NULL THEN NULL
        ELSE COALESCE(pair_discoverable_counts.cnt, 0)
      END AS discoverable_pair_count,
      p.social_discovery_boosted_at AS social_discovery_boosted_at,
      p.media_order AS media_order,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', pm.id,
              'bunny_video_id', pm.bunny_video_id,
              'video_status', pm.video_status,
              'poster_url', pm.poster_url,
              'duration_sec', pm.duration_sec,
              'width', pm.width,
              'height', pm.height,
              'sort_order', pm.sort_order
            )
            ORDER BY pm.sort_order ASC NULLS LAST, pm.id ASC
          )
          FROM public.post_media pm
          WHERE pm.post_id = p.id
        ),
        '[]'::jsonb
      ) AS post_media,
      slot0.slot0_location_name,
      slot0.slot0_location_url,
      slot0.slot0_key_info,
      latest_comment.latest_comment_preview
    FROM page_ids
    INNER JOIN posts p ON p.id = page_ids.id
    INNER JOIN profiles author_profile ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
    LEFT JOIN post_likes user_like ON
      user_like.post_id = p.id AND user_like.user_id = v_viewer_user_id
    LEFT JOIN saved_posts user_save ON
      user_save.post_id = p.id AND user_save.user_id = v_viewer_user_id
    LEFT JOIN public.post_demo_engagement demo ON
      demo.post_id = p.id
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS cnt
      FROM rsvp_responses r
      WHERE r.post_id = p.id AND r.status = 'going'
    ) rsvp_going_cnt ON true
    LEFT JOIN rsvp_responses user_rsvp ON
      user_rsvp.post_id = p.id AND user_rsvp.user_id = v_viewer_user_id
    LEFT JOIN viewer_pair_own ON viewer_pair_own.source_post_id = p.id
    LEFT JOIN viewer_open_plan_own ON viewer_open_plan_own.source_post_id = p.id
    LEFT JOIN viewer_group_own ON viewer_group_own.source_post_id = p.id
    LEFT JOIN group_discoverable_counts ON group_discoverable_counts.source_post_id = p.id
    LEFT JOIN pair_discoverable_counts ON pair_discoverable_counts.source_post_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        a.location_name AS slot0_location_name,
        a.location_url AS slot0_location_url,
        (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'title', 'V4KeyInfo',
                'value', COALESCE(ki.elem->>'value', '')
              )
              ORDER BY ki.ord
            ),
            '[]'::jsonb
          )
          FROM (
            SELECT x.elem, x.ord
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(a.additional_info) = 'array' THEN a.additional_info
                ELSE '[]'::jsonb
              END
            ) WITH ORDINALITY AS x(elem, ord)
            WHERE btrim(COALESCE(x.elem->>'title', '')) = 'V4KeyInfo'
              AND NULLIF(btrim(COALESCE(x.elem->>'value', '')), '') IS NOT NULL
            ORDER BY x.ord
            LIMIT 4
          ) ki
        ) AS slot0_key_info
      FROM activities a
      WHERE a.post_id = p.id
      ORDER BY a.order_idx ASC NULLS LAST, a.created_at ASC
      LIMIT 1
    ) slot0 ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'id', c.id,
        'author_label', COALESCE(
          NULLIF(btrim(pr.display_name), ''),
          NULLIF(btrim(pr.username), ''),
          'Unknown User'
        ),
        'text', left(btrim(c.content), 160)
      ) AS latest_comment_preview
      FROM public.comments c
      LEFT JOIN public.profiles pr
        ON pr.user_id = c.author_id
       AND pr.deleted_at IS NULL
      WHERE c.post_id = p.id
        AND c.parent_id IS NULL
        AND c.is_deleted = false
        AND btrim(c.content) <> ''
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1
    ) latest_comment ON true
    ORDER BY
      CASE WHEN page_ids.for_you_score IS NOT NULL THEN page_ids.for_you_score ELSE NULL END DESC NULLS LAST,
      page_ids.interest_bucket DESC,
      page_ids.created_at DESC,
      page_ids.id DESC
  )
  SELECT
    (SELECT cnt FROM true_total_cte),
    (SELECT jsonb_agg(
      jsonb_build_object(
        'id', fp.id,
        'caption', fp.caption,
        'author', fp.author,
        'created_at', fp.created_at,
        'type', fp.type,
        'tags', fp.tags,
        'is_liked', fp.is_liked,
        'is_saved', fp.is_saved,
        'like_count', fp.like_count,
        'save_count', fp.save_count,
        'effective_like_count', fp.effective_like_count,
        'effective_save_count', fp.effective_save_count,
        'comment_count', fp.comment_count,
        'follow_status', fp.follow_status,
        'activity_count', fp.activity_count,
        'first_image_url', fp.first_image_url,
        'has_images', fp.has_images,
        'image_count', fp.image_count,
        'is_anonymous', fp.is_anonymous,
        'anonymous_name', fp.anonymous_name,
        'anonymous_avatar', fp.anonymous_avatar,
        'selected_dates', fp.selected_dates,
        'discovery_timezone', fp.discovery_timezone,
        'author_id', fp.author_id,
        'rsvp_data', fp.rsvp_data,
        'rsvp_capacity', fp.rsvp_capacity,
        'rating_enabled', fp.rating_enabled,
        'rating_average', fp.rating_average,
        'rating_count', fp.rating_count,
        'effective_rating_average', fp.effective_rating_average,
        'effective_rating_count', fp.effective_rating_count,
        'viewer_rating', fp.viewer_rating,
        'is_recurring', fp.is_recurring,
        'recurrence_days', fp.recurrence_days,
        'duo_own_active', fp.duo_own_active,
        'group_own_active', fp.group_own_active,
        'discoverable_group_count', fp.discoverable_group_count,
        'discoverable_pair_count', fp.discoverable_pair_count,
        'social_discovery_boosted_at', fp.social_discovery_boosted_at,
        'media_order', fp.media_order,
        'post_media', fp.post_media,
        'slot0_location_name', fp.slot0_location_name,
        'slot0_location_url', fp.slot0_location_url,
        'slot0_key_info', fp.slot0_key_info,
        'latest_comment_preview', fp.latest_comment_preview
      ) ORDER BY
        CASE WHEN fp.for_you_score IS NOT NULL THEN fp.for_you_score ELSE NULL END DESC NULLS LAST,
        fp.interest_bucket DESC,
        fp.created_at DESC,
        fp.id DESC
    ) FROM filtered_posts fp)
  INTO v_true_total, v_posts
  FROM true_total_cte
  LIMIT 1;

  v_result := jsonb_build_object(
    'posts', COALESCE(v_posts, '[]'::jsonb),
    'count', COALESCE(v_true_total, 0)
  );

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_feed_with_related_data(post_type, text[], text, integer, integer, uuid, date, text, boolean, date, date, text[], text[], boolean, text, text, double precision, double precision, integer)
  TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
