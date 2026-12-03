/**
 * Static contract for Interest Discovery Phase 2 Home Feed RPC.
 * Does not apply or execute SQL.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const BASE =
  "supabase/migrations/20261126120000_home_feed_inline_eligibility_predicates.sql";
const NEXT =
  "supabase/migrations/20261202120000_home_feed_interest_preferences.sql";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function feedBody(sql: string): string {
  const start = sql.indexOf(
    "CREATE OR REPLACE FUNCTION public.get_feed_with_related_data"
  );
  const end = sql.indexOf("$function$;", start);
  if (start < 0 || end < 0) throw new Error("feed function missing");
  return sql.slice(start, end + "$function$;".length);
}

describe("home feed interest preferences migration", () => {
  const base = read(BASE);
  const next = read(NEXT);
  const body = feedBody(next);
  const client = read("src/api/queries/getPublicFeed.ts");

  it("drops the 11-arg overload then recreates with interest params", () => {
    expect(next).toContain("DROP FUNCTION IF EXISTS public.get_feed_with_related_data(");
    expect(next).toContain("p_interested_tags text[] DEFAULT NULL::text[]");
    expect(next).toContain("p_exclude_tags text[] DEFAULT NULL::text[]");
    expect(next).toContain("p_include_untagged boolean DEFAULT true");
    expect(next).toContain(
      "Based on 20261126120000_home_feed_inline_eligibility_predicates.sql"
    );
  });

  it("applies exclusions and untagged before pagination", () => {
    const eligible = body.slice(
      body.indexOf("eligible_base AS ("),
      body.indexOf("true_total_cte AS (")
    );
    expect(eligible).toContain("NOT (p.tags && v_excluded)");
    expect(eligible).toContain("v_include_untagged");
    expect(eligible).toContain("COALESCE(cardinality(p.tags), 0) > 0");
    expect(eligible).toContain("p.tags && p_tags");
    expect(body).toContain("LIMIT p_limit");
    expect(body).toContain("OFFSET p_offset");
    const page = body.slice(
      body.indexOf("page_ids AS ("),
      body.indexOf("viewer_pair_own AS (")
    );
    expect(page).toContain(
      "ORDER BY interest_bucket DESC, created_at DESC, id DESC"
    );
  });

  it("interest boost is soft; friends ignore boost", () => {
    expect(body).toContain("WHEN COALESCE(p_friends_only, false) THEN 0");
    expect(body).toContain("WHEN v_interested IS NULL THEN 0");
    expect(body).toContain("WHEN p.tags IS NOT NULL AND p.tags && v_interested THEN 1");
    expect(body).toContain(
      "ORDER BY page_ids.interest_bucket DESC, page_ids.created_at DESC, page_ids.id DESC"
    );
  });

  it("preserves visibility, blocks, status, recurrence, and payload keys", () => {
    for (const needle of [
      "author_profile.is_private = false",
      "p.visibility = 'friends'",
      "COALESCE(p.status, 'published') = 'published'",
      "user_blocks ub",
      "video_status IN ('pending', 'uploading', 'processing')",
      "p_friends_only",
      "p_occurs_on",
      "p_occurs_from",
      "post_recurrence_covers_addis_day",
      "Africa/Addis_Ababa",
      "'latest_comment_preview'",
      "'discoverable_pair_count'",
      "'slot0_key_info'",
      "'post_media'",
    ]) {
      expect(body).toContain(needle);
      expect(base).toContain(
        needle === "user_blocks ub" ? "user_blocks ub" : needle
      );
    }
  });

  it("empty interested/excluded arrays keep current behavior path", () => {
    expect(body).toContain("COALESCE(cardinality(p_interested_tags), 0) > 0");
    expect(body).toContain("COALESCE(cardinality(p_exclude_tags), 0) > 0");
    expect(body).toContain("v_interested text[] := NULL");
    expect(body).toContain("Empty arrays behave like NULL");
  });

  it("client RPC passes new params only when prefs active; REST fails closed", () => {
    expect(client).toContain("p_interested_tags: interestRpc.interestedTags");
    expect(client).toContain("p_exclude_tags: interestRpc.excludeTags");
    expect(client).toContain("p_include_untagged: interestRpc.includeUntagged");
    expect(client).toContain("hasActiveHomeFeedInterestPrefs");
    expect(client).toContain("Omit interest params when inactive");
    expect(client).toContain("HomeFeedInterestRestUnsupportedError");
    expect(client).toContain("restFeedSupportsInterestSemantics");
    expect(client).toContain("interestedTags?: string[] | null");
  });

  it("does not touch People / Duo / Group / Create / UI surfaces", () => {
    expect(next).not.toContain("list_discover_pair_up_candidates");
    expect(next).not.toContain("list_pair_up_candidates");
    expect(next).not.toContain("list_group_up_candidates");
    expect(next).not.toContain("HomePage");
    expect(next).not.toContain("CreateFinalize");
    // Slot-0 payload may still reference existing V4KeyInfo title filter from base RPC.
  });

  it("Phase 3E: authoritative viewer is auth.uid(); client p_viewer_user_id ignored in body", () => {
    const innerStart = body.indexOf("AS $function$");
    const inner = body.slice(innerStart);
    expect(inner).toContain("v_viewer_user_id := auth.uid()");
    const executable = inner
      .split("\n")
      .filter((line) => !/^\s*--/.test(line))
      .join("\n");
    expect(executable).not.toContain("p_viewer_user_id");
    expect(body).toContain("p_viewer_user_id uuid DEFAULT NULL::uuid");
  });
});
