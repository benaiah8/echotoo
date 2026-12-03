import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const live = fs.readFileSync(
  path.join(
    root,
    "review-artifacts/home_feed_ranking_v2/LIVE_CAPTURE_c860a7ba_get_feed_with_related_data.sql"
  ),
  "utf8"
);
const mig = fs.readFileSync(
  path.join(
    root,
    "supabase/migrations/20261223120000_home_feed_ranking_v2_for_you_score.sql"
  ),
  "utf8"
);

const liveBody = live.match(/AS \$function\$([\s\S]*)\$function\$/)[1];
const migBody = mig.match(/AS \$function\$([\s\S]*)\$function\$/)[1];
const liveMd5 = crypto.createHash("md5").update(liveBody, "utf8").digest("hex");

const markers = [
  "Hard exclusions",
  "v_include_untagged",
  "user_blocks",
  "video_status",
  "social_discovery_boosted_at",
  "post_recurrence_covers_addis_day",
  "auth.uid()",
  "p_interested_tags",
  "p_exclude_tags",
  "p_include_untagged",
  "LIMIT p_limit",
  "OFFSET p_offset",
  "interest_bucket",
  "friends_only",
  "can_view_post",
];

const report = {
  live_md5: liveMd5,
  live_len: liveBody.length,
  mig_bytes: mig.length,
  markers: Object.fromEntries(
    markers.map((k) => [k, { live: liveBody.includes(k), mig: migBody.includes(k) }])
  ),
  live_page_order: liveBody.includes(
    "ORDER BY interest_bucket DESC, created_at DESC, id DESC"
  ),
  mig_has_v_default_all: migBody.includes("v_default_all"),
  mig_has_for_you_score: migBody.includes("AS for_you_score"),
  mig_has_isodow: migBody.includes("ISODOW"),
  mig_scores_from_eligible_base: migBody.includes("FROM eligible_base eb"),
  mig_gates_next_day: migBody.includes("WHEN NOT v_default_all THEN NULL::date"),
  // Signature line (CREATE) should still be 14-arg from live.
  same_create_prefix: live
    .split("\n")[0]
    .includes("get_feed_with_related_data") &&
    mig.includes(live.match(/^CREATE OR REPLACE FUNCTION[\s\S]*?RETURNS jsonb/m)?.[0] ?? "___"),
};

console.log(JSON.stringify(report, null, 2));
