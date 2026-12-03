/**
 * Rebuild local Home Feed Ranking V2 migration from a live capture file.
 * LOCAL ONLY — does not apply SQL.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const livePath = path.join(
  root,
  "review-artifacts/home_feed_ranking_v2/LIVE_CAPTURE_c860a7ba_get_feed_with_related_data.sql"
);
const outMig = path.join(
  root,
  "supabase/migrations/20261223120000_home_feed_ranking_v2_for_you_score.sql"
);
const outFrag = path.join(
  root,
  "review-artifacts/home_feed_ranking_v2/SCORE_FRAGMENT.sql"
);
const outReadme = path.join(
  root,
  "review-artifacts/home_feed_ranking_v2/README.md"
);

const live = fs.readFileSync(livePath, "utf8");
const bodyMatch = live.match(/AS \$function\$([\s\S]*)\$function\$/);
if (!bodyMatch) {
  console.error("Live capture missing $function$ body");
  process.exit(1);
}
const prosrc = bodyMatch[1];
const md5 = crypto.createHash("md5").update(prosrc, "utf8").digest("hex");
if (md5 !== "c860a7bae03a1f94e40f27003be0e198") {
  console.error("Live capture md5 mismatch:", md5);
  process.exit(1);
}

const scoringCte = `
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
  ),`;

const eligibleSelectOld = `  eligible_base AS (
    SELECT DISTINCT
      p.id,
      p.created_at,
      CASE
        WHEN COALESCE(p_friends_only, false) THEN 0
        WHEN v_interested IS NULL THEN 0
        WHEN p.tags IS NOT NULL AND p.tags && v_interested THEN 1
        ELSE 0
      END AS interest_bucket
    FROM posts p`;

const eligibleSelectNew = `  eligible_base AS (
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
    FROM posts p`;

const pageIdsLive = `  page_ids AS (
    SELECT id, created_at, interest_bucket
    FROM eligible_base
    ORDER BY interest_bucket DESC, created_at DESC, id DESC
    LIMIT p_limit
    OFFSET p_offset
  ),`;

let fn = live;
if (!fn.includes(eligibleSelectOld)) {
  console.error("eligible_base select pattern not found in live capture");
  process.exit(1);
}
fn = fn.replace(eligibleSelectOld, eligibleSelectNew);
if (!fn.includes(pageIdsLive)) {
  console.error("page_ids pattern not found");
  process.exit(1);
}
fn = fn.replace(pageIdsLive, scoringCte);

// filtered_posts: add for_you_score passthrough + order
fn = fn.replace(
  `      page_ids.interest_bucket AS interest_bucket,\n      p.selected_dates,`,
  `      page_ids.interest_bucket AS interest_bucket,\n      page_ids.for_you_score AS for_you_score,\n      p.selected_dates,`
);
fn = fn.replace(
  `    ORDER BY page_ids.interest_bucket DESC, page_ids.created_at DESC, page_ids.id DESC\n  )`,
  `    ORDER BY
      CASE WHEN page_ids.for_you_score IS NOT NULL THEN page_ids.for_you_score ELSE NULL END DESC NULLS LAST,
      page_ids.interest_bucket DESC,
      page_ids.created_at DESC,
      page_ids.id DESC
  )`
);
fn = fn.replace(
  `      ) ORDER BY fp.interest_bucket DESC, fp.created_at DESC, fp.id DESC\n    ) FROM filtered_posts fp)`,
  `      ) ORDER BY
        CASE WHEN fp.for_you_score IS NOT NULL THEN fp.for_you_score ELSE NULL END DESC NULLS LAST,
        fp.interest_bucket DESC,
        fp.created_at DESC,
        fp.id DESC
    ) FROM filtered_posts fp)`
);

// DECLARE + vars after existing declares
const declareOld = `DECLARE
  v_viewer_user_id UUID;
  v_viewer_profile_id UUID;
  v_result JSONB;
  v_posts JSONB;
  v_true_total INTEGER;
  v_interested text[] := NULL;
  v_excluded text[] := NULL;
  v_include_untagged boolean := COALESCE(p_include_untagged, true);
BEGIN`;

const declareNew = `DECLARE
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
BEGIN`;

if (!fn.includes(declareOld)) {
  console.error("DECLARE block not found");
  process.exit(1);
}
fn = fn.replace(declareOld, declareNew);

const afterExclude = `  IF p_exclude_tags IS NOT NULL AND COALESCE(cardinality(p_exclude_tags), 0) > 0 THEN
    v_excluded := p_exclude_tags;
  END IF;

  WITH`;

const afterExcludeNew = `  IF p_exclude_tags IS NOT NULL AND COALESCE(cardinality(p_exclude_tags), 0) > 0 THEN
    v_excluded := p_exclude_tags;
  END IF;

  v_addis_today := (timezone('Africa/Addis_Ababa', now()))::date;
  v_default_all :=
    p_type IS NULL
    AND NOT COALESCE(p_friends_only, false)
    AND p_search IS NULL
    AND p_tags IS NULL
    AND (p_occurs_from IS NULL OR p_occurs_to IS NULL OR p_occurs_tz IS NULL)
    AND (p_occurs_on IS NULL OR p_occurs_tz IS NULL);

  WITH`;

if (!fn.includes(afterExclude)) {
  console.error("exclude/WITH anchor not found");
  process.exit(1);
}
fn = fn.replace(afterExclude, afterExcludeNew);

const header = `-- LOCAL ONLY — DO NOT APPLY TO PRODUCTION WITHOUT SEPARATE APPROVAL.
-- Home Feed Ranking V2: unified for_you_score for true Default-All.
-- Rebased onto live Interest V1 feed body + SQL cost optimizations.
--
-- Live baseline (otfbgcvxevwtybfltvuf), read-only capture:
--   signature: 14-arg get_feed_with_related_data
--   prosrc_md5: c860a7bae03a1f94e40f27003be0e198
--   prosrc_len: 23888
--   Live order: interest_bucket DESC, created_at DESC, id DESC
--   Client interest gate: OFF in production builds
--   Prior documented tip f4368c39… (len 24601) is NOT current; no exact body on disk.
--
-- Preserves (from live c860a7ba…):
--   - All 14 params + defaults
--   - auth.uid() viewer authorization
--   - Privacy / blocks / moderation / media readiness
--   - Recurring hangout eligibility + occurrence filters
--   - Not Interested hard-exclude before pagination
--   - include_untagged default true
--   - Exact count + stable LIMIT/OFFSET
--   - Full JSON payload including social_discovery_boosted_at (payload only)
--
-- Default-All ranking:
--   for_you_score =
--     announce_pts + urgency_pts + freshness_pts
--     + interest_pts + social_pts + engagement_pts
--   ORDER BY for_you_score DESC NULLS LAST, created_at DESC, id DESC
--
-- Filtered modes keep: interest_bucket DESC, created_at DESC, id DESC
--   (for_you_score forced NULL; next_relevant_day not computed)
-- Admin social-discovery boost is NOT added to vertical score.
-- Seen/unseen remains client-side (homeFeedCycle); not in SQL.
--
-- Cost optimizations vs prior local V2 draft:
--   1) No second posts/profiles/follows join for scoring (fields carried in eligible_base)
--   2) v_default_all gates score + next_relevant_day
--   3) Recurring urgency uses 7-day series + ISODOW = ANY(day nums), not series×unnest cross join
--
-- Rollback: restore exact live body md5 c860a7bae03a1f94e40f27003be0e198
--   (review-artifacts/home_feed_ranking_v2/LIVE_CAPTURE_c860a7ba_get_feed_with_related_data.sql)

`;

// Ensure migration ends with semicolon after $function$
if (!fn.trimEnd().endsWith(";")) {
  fn = fn.trimEnd() + ";\n";
}

fs.writeFileSync(outMig, header + fn, "utf8");
fs.writeFileSync(
  outFrag,
  `-- Illustrative for_you_score fragment (see generated migration for full body).
-- LOCAL ONLY — DO NOT APPLY.
-- Baseline live md5: c860a7bae03a1f94e40f27003be0e198
--
-- for_you_score =
--   announce_pts + urgency_pts + freshness_pts
--   + interest_pts + social_pts + engagement_pts
--
-- Default-All ORDER BY for_you_score DESC NULLS LAST, created_at DESC, id DESC
-- Filtered modes: interest_bucket DESC, created_at DESC, id DESC (for_you_score NULL)
-- Not Interested: hard-exclude in eligible_base (unchanged)
-- Admin boost: payload only — not scored
-- Seen: client homeFeedCycle only
--
-- Optimizations:
-- - Score only when v_default_all
-- - Carry scoring inputs from eligible_base (no re-join)
-- - Recurring next day: generate_series(7) + ISODOW ANY(array)
`,
  "utf8"
);

fs.writeFileSync(
  outReadme,
  `# Home Feed Ranking V2 (LOCAL — UNAPPLIED)

## Live baseline (read-only recheck)

| Field | Value |
|-------|--------|
| Project | \`otfbgcvxevwtybfltvuf\` |
| Function | \`public.get_feed_with_related_data\` |
| Signature | 14-arg |
| **Current \`prosrc_md5\`** | \`c860a7bae03a1f94e40f27003be0e198\` |
| **Current \`prosrc_len\`** | \`23888\` |
| Prior tip (stale) | \`f4368c39cebff43896c60b10f6b40020\` (len 24601) — **not live; no exact body captured** |
| Live order | \`interest_bucket DESC, created_at DESC, id DESC\` |
| Interest SQL | Deployed (\`20261201120000\`, \`20261202120000\`) |
| Ranking V2 | **Not applied** |
| Client interest gate | OFF |

## Capture

\`LIVE_CAPTURE_c860a7ba_get_feed_with_related_data.sql\` — exact \`pg_get_functiondef\` at rebase time.

## Migration

\`supabase/migrations/20261223120000_home_feed_ranking_v2_for_you_score.sql\` — rebased + cost-optimized. **DO NOT APPLY** without approval.

## Rollback

Re-apply \`LIVE_CAPTURE_c860a7ba_get_feed_with_related_data.sql\` (append \`;\` if needed). Target md5 \`c860a7bae03a1f94e40f27003be0e198\`.
`,
  "utf8"
);

// Patch TS baseline comment
const tsPath = path.join(root, "src/lib/homeFeedRankingV2.ts");
let ts = fs.readFileSync(tsPath, "utf8");
ts = ts.replace(
  /prosrc_md5 (?:f4368c39cebff43896c60b10f6b40020|c860a7bae03a1f94e40f27003be0e198)/,
  "prosrc_md5 c860a7bae03a1f94e40f27003be0e198"
);
fs.writeFileSync(tsPath, ts, "utf8");

console.log("Wrote", outMig);
console.log("Live md5 verified", md5, "len", prosrc.length);
console.log("Migration bytes", fs.statSync(outMig).size);
