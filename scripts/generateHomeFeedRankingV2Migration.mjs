/**
 * Generates LOCAL-ONLY / DO NOT APPLY migration:
 *   supabase/migrations/20261223120000_home_feed_ranking_v2_for_you_score.sql
 *
 * Grafts unified for_you_score onto the Interest Discovery 14-arg feed body.
 * Baseline file: 20261202120000_home_feed_interest_preferences.sql
 *
 * DEPRECATED for rebase: prefer scripts/rebaseHomeFeedRankingV2.mjs
 * Live gate (read-only recheck): prosrc_md5 c860a7bae03a1f94e40f27003be0e198
 * Pre-apply: re-verify hash; do not apply if drifted.
 *
 * Does not enable client interest gate. Does not change filtered-mode order.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const BASE = path.join(
  ROOT,
  "supabase/migrations/20261202120000_home_feed_interest_preferences.sql"
);
const OUT = path.join(
  ROOT,
  "supabase/migrations/20261223120000_home_feed_ranking_v2_for_you_score.sql"
);
const CAPTURE_OUT = path.join(
  ROOT,
  "review-artifacts/home_feed_ranking_v2/BASELINE_LOCAL_20261202_feed_fn.sql"
);

const LIVE_MD5 = "c860a7bae03a1f94e40f27003be0e198";

const base = fs.readFileSync(BASE, "utf8");
const fnStart = base.indexOf(
  "CREATE OR REPLACE FUNCTION public.get_feed_with_related_data("
);
if (fnStart < 0) {
  console.error("baseline feed function missing");
  process.exit(1);
}
const fnMatch = base
  .slice(fnStart)
  .match(
    /CREATE OR REPLACE FUNCTION public\.get_feed_with_related_data\([\s\S]*?\$function\$([\s\S]*?)\$function\$/
  );
if (!fnMatch) {
  console.error("Could not parse function body");
  process.exit(1);
}

const header = `-- LOCAL ONLY — DO NOT APPLY TO PRODUCTION WITHOUT SEPARATE APPROVAL.
-- Home Feed Ranking V2: unified for_you_score for true Default-All.
--
-- Live verification target (otfbgcvxevwtybfltvuf), read-only:
--   signature: 14-arg get_feed_with_related_data
--   prosrc_md5: ${LIVE_MD5}
--   Live order today: interest_bucket DESC, created_at DESC, id DESC
--   Client interest gate: OFF in production builds
--
-- Preserves:
--   - All 14 params + defaults
--   - auth.uid() viewer authorization
--   - Privacy / blocks / moderation / media readiness
--   - Recurring hangout eligibility
--   - Not Interested hard-exclude before pagination
--   - include_untagged default true
--   - Temporary Category via p_tags (filtered modes unscored)
--   - Exact count + stable LIMIT/OFFSET
--   - Full JSON payload including social_discovery_boosted_at (payload only)
--
-- Default-All ranking (when no type/friends/search/p_tags/occurs filters):
--   for_you_score =
--     announce_pts + urgency_pts + freshness_pts
--     + interest_pts + social_pts + engagement_pts
--   ORDER BY for_you_score DESC NULLS LAST, created_at DESC, id DESC
--   (interest_bucket is NOT the leading key)
--
-- Filtered modes keep: interest_bucket DESC, created_at DESC, id DESC
-- Admin social-discovery boost is NOT added to vertical score.
-- Seen/unseen remains client-side (homeFeedCycle); not in SQL.
--
-- Rollback: restore prior live body (md5 ${LIVE_MD5}) / re-apply 20261202 logical body.

`;

const sigAndStart = base.slice(
  fnStart,
  base.indexOf("AS $function$", fnStart) + "AS $function$".length
);

let body = fnMatch[1];

const pageIdsOld = `  page_ids AS (
    SELECT id, created_at, interest_bucket
    FROM eligible_base
    ORDER BY interest_bucket DESC, created_at DESC, id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),`;

const pageIdsNew = `  -- Ranking V2: score keys for true Default-All only (before LIMIT/OFFSET).
  eligible_ranked AS (
    SELECT
      eb.id,
      eb.created_at,
      eb.interest_bucket,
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
        WHEN (
          p_type IS NULL
          AND NOT COALESCE(p_friends_only, false)
          AND p_search IS NULL
          AND p_tags IS NULL
          AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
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
        WHEN er.post_type = 'hangout' AND er.created_at >= (now() - interval '1 day') THEN 5
        WHEN er.post_type = 'hangout' AND er.created_at >= (now() - interval '2 days') THEN 3
        WHEN er.post_type = 'hangout' AND er.created_at >= (now() - interval '4 days') THEN 1
        ELSE 0
      END AS announce_pts,
      CASE
        WHEN er.post_type = 'hangout'
          AND er.next_relevant_day IS NOT NULL
          AND er.next_relevant_day >= (timezone('Africa/Addis_Ababa', now()))::date
          AND er.next_relevant_day < ((timezone('Africa/Addis_Ababa', now()))::date + 7)
        THEN CASE
          WHEN er.next_relevant_day <= (timezone('Africa/Addis_Ababa', now()))::date THEN 8
          WHEN er.next_relevant_day = ((timezone('Africa/Addis_Ababa', now()))::date + 1) THEN 7
          WHEN er.next_relevant_day <= ((timezone('Africa/Addis_Ababa', now()))::date + 3) THEN 5
          ELSE 3
        END
        ELSE 0
      END AS urgency_pts,
      CASE
        WHEN er.created_at >= (now() - interval '1 day') THEN 6
        WHEN er.created_at >= (now() - interval '3 days') THEN 5
        WHEN er.created_at >= (now() - interval '7 days') THEN 3
        WHEN er.created_at >= (now() - interval '14 days') THEN 1
        ELSE 0
      END AS freshness_pts,
      CASE
        WHEN v_interested IS NOT NULL
          AND er.tags IS NOT NULL
          AND er.tags && v_interested
        THEN 5
        ELSE 0
      END AS interest_pts,
      CASE er.rel_rank
        WHEN 1 THEN 3
        WHEN 2 THEN 2
        ELSE 0
      END AS social_pts,
      LEAST(
        3,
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
        rk.announce_pts
        + rk.urgency_pts
        + rk.freshness_pts
        + rk.interest_pts
        + rk.social_pts
        + rk.engagement_pts
      ) AS for_you_score
    FROM ranked_keys rk
  ),
  page_ids AS (
    SELECT
      id,
      created_at,
      interest_bucket,
      CASE
        WHEN p_type IS NULL
          AND NOT COALESCE(p_friends_only, false)
          AND p_search IS NULL
          AND p_tags IS NULL
          AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
        THEN for_you_score
        ELSE NULL
      END AS for_you_score
    FROM scored
    ORDER BY
      CASE
        WHEN p_type IS NULL
          AND NOT COALESCE(p_friends_only, false)
          AND p_search IS NULL
          AND p_tags IS NULL
          AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
        THEN for_you_score
        ELSE NULL
      END DESC NULLS LAST,
      CASE
        WHEN p_type IS NULL
          AND NOT COALESCE(p_friends_only, false)
          AND p_search IS NULL
          AND p_tags IS NULL
          AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
          AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL)
        THEN NULL
        ELSE interest_bucket
      END DESC NULLS LAST,
      created_at DESC,
      id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),`;

if (!body.includes(pageIdsOld)) {
  console.error("page_ids CTE anchor not found — refuse to generate");
  process.exit(1);
}
body = body.replace(pageIdsOld, pageIdsNew);

body = body.replace(
  "ORDER BY page_ids.interest_bucket DESC, page_ids.created_at DESC, page_ids.id DESC\n  )",
  `ORDER BY
      CASE WHEN page_ids.for_you_score IS NOT NULL THEN page_ids.for_you_score ELSE NULL END DESC NULLS LAST,
      page_ids.interest_bucket DESC,
      page_ids.created_at DESC,
      page_ids.id DESC
  )`
);

body = body.replace(
  ") ORDER BY fp.interest_bucket DESC, fp.created_at DESC, fp.id DESC\n    ) FROM filtered_posts fp)",
  `) ORDER BY
        CASE WHEN fp.for_you_score IS NOT NULL THEN fp.for_you_score ELSE NULL END DESC NULLS LAST,
        fp.interest_bucket DESC,
        fp.created_at DESC,
        fp.id DESC
    ) FROM filtered_posts fp)`
);

if (!body.includes("page_ids.interest_bucket AS interest_bucket")) {
  console.error("filtered_posts interest_bucket projection missing");
  process.exit(1);
}
body = body.replace(
  "page_ids.interest_bucket AS interest_bucket,",
  `page_ids.interest_bucket AS interest_bucket,
      page_ids.for_you_score AS for_you_score,`
);

const outSql = `${header}${sigAndStart}${body}$function$;\n`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, outSql, "utf8");
fs.mkdirSync(path.dirname(CAPTURE_OUT), { recursive: true });
fs.writeFileSync(CAPTURE_OUT, base.slice(fnStart), "utf8");

console.log(
  JSON.stringify(
    {
      out: path.relative(ROOT, OUT).replace(/\\/g, "/"),
      live_md5_gate: LIVE_MD5,
      has_for_you_score: outSql.includes("AS for_you_score"),
      has_announce: outSql.includes("AS announce_pts"),
      preserves_14_arg: outSql.includes("p_include_untagged boolean"),
      no_admin_in_score: !/for_you_score[\\s\\S]*social_discovery_boosted_at/.test(
        outSql.slice(outSql.indexOf("AS for_you_score") - 400)
      ),
      out_md5: crypto.createHash("md5").update(outSql).digest("hex"),
      out_len: outSql.length,
    },
    null,
    2
  )
);
