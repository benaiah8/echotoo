/**
 * Generates an UNAPPLIED LOCAL-ONLY migration that grafts Phase 2B.1 all_score
 * onto the current live 14-arg get_feed_with_related_data body
 * (baseline md5 c860a7bae03a1f94e40f27003be0e198).
 *
 * Does not apply SQL. Review output before any staging proposal.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BASE = path.join(
  ROOT,
  "supabase/migrations/20261202120000_home_feed_interest_preferences.sql"
);
const OUT = path.join(
  ROOT,
  "supabase/migrations/20261222120000_home_feed_restore_default_all_score.sql"
);

const base = fs.readFileSync(BASE, "utf8");
const fnMatch = base.match(
  /CREATE OR REPLACE FUNCTION public\.get_feed_with_related_data\([\s\S]*?\$function\$([\s\S]*?)\$function\$/
);
if (!fnMatch) {
  console.error("Could not locate function body in baseline migration");
  process.exit(1);
}

const header = `-- LOCAL ONLY — DO NOT APPLY TO PRODUCTION.
-- Home Feed: restore Phase 2B.1 Default-All all_score ranking on the LIVE 14-arg body.
--
-- Live verification (otfbgcvxevwtybfltvuf), read-only:
--   signature: get_feed_with_related_data(post_type, text[], text, int, int, uuid, date, text, boolean, date, date, text[], text[], boolean)
--   prosrc_md5: c860a7bae03a1f94e40f27003be0e198
--   prosrc_len: 23888
--   Local baseline 20261202120000 body md5 matches live.
--
-- Interest prefs SQL is already deployed; client gate remains OFF.
-- This file preserves the 14-arg signature (does NOT drop back to 11-arg).
--
-- True Default-All all_score requires:
--   p_type IS NULL
--   AND NOT COALESCE(p_friends_only, false)
--   AND p_search IS NULL
--   AND p_tags IS NULL
--   AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
--   AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
--   AND v_interested IS NULL   -- soft interest inactive
--
-- Formula (internal, not in JSON):
--   all_score = freshness_pts + rel_pts + urgency_pts + engagement_pts
--   urgency_pts = 3 when hangout next_relevant_day in Addis [today, today+7)
--   ORDER BY interest_bucket DESC, all_score DESC NULLS LAST, created_at DESC, id DESC
--   (when not true Default-All, all_score is NULL and tie-break is created_at)
--
-- Ranking CTEs run before LIMIT/OFFSET. Rollback: re-apply 20261202120000 body
-- (same md5 as live baseline captured above).

`;

const sigAndStart = base.slice(
  base.indexOf("CREATE OR REPLACE FUNCTION public.get_feed_with_related_data("),
  base.indexOf("AS $function$") + "AS $function$".length
);

let body = fnMatch[1];

const pageIdsOld = `  page_ids AS (
    SELECT id, created_at, interest_bucket
    FROM eligible_base
    ORDER BY interest_bucket DESC, created_at DESC, id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),`;

const pageIdsNew = `  -- Phase 2B.1-style scoring keys for true Default-All only (before LIMIT/OFFSET).
  eligible_ranked AS (
    SELECT
      eb.id,
      eb.created_at,
      eb.interest_bucket,
      p.type AS post_type,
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
        WHEN (
          p_type IS NULL
          AND NOT COALESCE(p_friends_only, false)
          AND p_search IS NULL
          AND p_tags IS NULL
          AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
          AND v_interested IS NULL
        )
        THEN (
          SELECT MIN(cands.d)
          FROM (
            SELECT ((trim(sched))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date AS d
            FROM jsonb_array_elements_text(COALESCE(p.selected_dates, '[]'::jsonb)) AS sched
            WHERE NULLIF(trim(sched), '') IS NOT NULL
              AND ((trim(sched))::timestamptz AT TIME ZONE 'Africa/Addis_Ababa')::date
                >= (timezone('Africa/Addis_Ababa', now()))::date
            UNION ALL
            SELECT gs.d::date AS d
            FROM generate_series(
              (timezone('Africa/Addis_Ababa', now()))::date::timestamp,
              ((timezone('Africa/Addis_Ababa', now()))::date + 6)::timestamp,
              interval '1 day'
            ) AS gs(d)
            CROSS JOIN unnest(COALESCE(p.recurrence_days, ARRAY[]::text[])) AS rec(code)
            WHERE p.type = 'hangout'
              AND COALESCE(p.is_recurring, false) = true
              AND public.post_recurrence_series_is_open(p.recurrence_ends_on)
              AND upper(btrim(rec.code)) = CASE EXTRACT(ISODOW FROM gs.d::date)::int
                WHEN 1 THEN 'MO'
                WHEN 2 THEN 'TU'
                WHEN 3 THEN 'WE'
                WHEN 4 THEN 'TH'
                WHEN 5 THEN 'FR'
                WHEN 6 THEN 'SA'
                WHEN 7 THEN 'SU'
              END
          ) cands
        )
        ELSE NULL
      END AS next_relevant_day
    FROM eligible_base eb
    INNER JOIN posts p ON p.id = eb.id
    INNER JOIN profiles author_profile
      ON author_profile.user_id = p.author_id AND author_profile.deleted_at IS NULL
    LEFT JOIN follows mutual_follow ON
      mutual_follow.follower_id = v_viewer_profile_id
      AND mutual_follow.following_id = author_profile.id
    LEFT JOIN follows reverse_follow ON
      reverse_follow.follower_id = author_profile.id
      AND reverse_follow.following_id = v_viewer_profile_id
  ),
  ranked_keys AS (
    SELECT
      er.*,
      CASE
        WHEN er.created_at >= (now() - interval '1 day') THEN 4
        WHEN er.created_at >= (now() - interval '3 days') THEN 3
        WHEN er.created_at >= (now() - interval '7 days') THEN 2
        WHEN er.created_at >= (now() - interval '30 days') THEN 1
        ELSE 0
      END AS freshness_pts,
      CASE er.rel_rank
        WHEN 1 THEN 4
        WHEN 2 THEN 3
        WHEN 0 THEN 1
        ELSE 0
      END AS rel_pts,
      CASE
        WHEN er.post_type = 'hangout'
          AND er.next_relevant_day IS NOT NULL
          AND er.next_relevant_day >= (timezone('Africa/Addis_Ababa', now()))::date
          AND er.next_relevant_day < ((timezone('Africa/Addis_Ababa', now()))::date + 7)
        THEN 3
        ELSE 0
      END AS urgency_pts,
      LEAST(
        2,
        FLOOR((
          ln(1::numeric + COALESCE(er.like_count, 0)::numeric)
          + ln(1::numeric + COALESCE(er.save_count, 0)::numeric)
          + ln(1::numeric + COALESCE(er.comment_count, 0)::numeric)
          + CASE
              WHEN er.post_type = 'experience'
              THEN 0.25 * ln(1::numeric + COALESCE(er.rating_count, 0)::numeric)
              ELSE 0::numeric
            END
        ) / 2)::integer
      ) AS engagement_pts
    FROM eligible_ranked er
  ),
  scored AS (
    SELECT
      rk.*,
      (
        rk.freshness_pts
        + rk.rel_pts
        + rk.urgency_pts
        + rk.engagement_pts
      ) AS all_score
    FROM ranked_keys rk
  ),
  page_ids AS (
    SELECT id, created_at, interest_bucket, all_score
    FROM scored
    ORDER BY
      interest_bucket DESC,
      CASE
        WHEN p_type IS NULL
          AND NOT COALESCE(p_friends_only, false)
          AND p_search IS NULL
          AND p_tags IS NULL
          AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
          AND v_interested IS NULL
        THEN all_score
        ELSE NULL
      END DESC NULLS LAST,
      created_at DESC,
      id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),`;

if (!body.includes(pageIdsOld)) {
  console.error("page_ids CTE not found exactly — aborting generator");
  process.exit(1);
}
body = body.replace(pageIdsOld, pageIdsNew);

// filtered_posts / aggregate ORDER BY: keep interest then created_at, but prefer
// page_ids order via joining page_ids — live already orders by interest_bucket.
// Add all_score tie-break when present on page_ids for stable page assembly.
body = body.replace(
  /ORDER BY page_ids\.interest_bucket DESC, page_ids\.created_at DESC, page_ids\.id DESC\n  \)/,
  `ORDER BY page_ids.interest_bucket DESC, page_ids.all_score DESC NULLS LAST, page_ids.created_at DESC, page_ids.id DESC
  )`
);
body = body.replace(
  /\) ORDER BY fp\.interest_bucket DESC, fp\.created_at DESC, fp\.id DESC\n    \) FROM filtered_posts fp\)/,
  `) ORDER BY fp.interest_bucket DESC, fp.all_score DESC NULLS LAST, fp.created_at DESC, fp.id DESC
    ) FROM filtered_posts fp)`
);

// filtered_posts selects interest_bucket from page_ids — also project all_score for ORDER BY
if (!body.includes("page_ids.interest_bucket AS interest_bucket")) {
  console.error("filtered_posts interest_bucket projection missing");
  process.exit(1);
}
body = body.replace(
  "page_ids.interest_bucket AS interest_bucket,",
  "page_ids.interest_bucket AS interest_bucket,\n      page_ids.all_score AS all_score,"
);

const out =
  header +
  sigAndStart +
  body +
  "$function$;\n";

fs.writeFileSync(OUT, out, "utf8");
console.log(
  JSON.stringify(
    {
      wrote: OUT,
      bytes: out.length,
      has_all_score: out.includes("AS all_score"),
      has_urgency_pts: out.includes("AS urgency_pts"),
      preserves_14_arg: out.includes("p_include_untagged boolean"),
      local_only: out.includes("DO NOT APPLY TO PRODUCTION"),
    },
    null,
    2
  )
);
