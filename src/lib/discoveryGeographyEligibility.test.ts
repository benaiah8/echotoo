/**
 * L5.3 shared discovery eligibility contract. Reads the SQL file only.
 * The disposable database proof is separate and is not a production connection.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270112120000_discovery_geography_eligibility.sql"
  ),
  "utf8"
);

const replacedFunctions = [
  "get_feed_with_related_data",
  "list_combined_discover_candidates",
  "list_discover_pair_up_candidates",
  "list_open_plan_candidates",
  "list_group_up_candidates",
  "get_bounded_tag_catalog",
  "get_home_hangout_occurrence_day_counts",
  "get_people_opportunity_day_counts",
];

describe("discovery geography eligibility", () => {
  it("keeps each discovery mode as its own inlinable predicate", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.resolve_discovery_viewer(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.post_matches_legacy_discovery(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.post_matches_ethiopian_pool(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.post_matches_ethiopia_verified(");
    expect(sql).not.toContain("post_matches_ethiopia_discovery");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.post_matches_international_discovery(");
    expect(sql).toContain("ST_DWithin(p_point, p_center, p_radius_m)");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.discovery_candidate_post_ids(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled(");
    expect(sql).toContain("SELECT false;");
    expect(sql).not.toContain("current_setting(");
    expect(sql).toContain("v_radius < 5000 OR v_radius > 100000");
    expect(sql).not.toContain("CREATE OR REPLACE FUNCTION public.get_feed_with_related_data");
    for (const name of replacedFunctions) {
      expect(sql).not.toContain(`FUNCTION public.${name}`);
    }
  });

  it("does not expose the predicates or read private location tables", () => {
    expect(sql).toContain("FROM PUBLIC, anon, authenticated");
    expect(sql).not.toContain("user_discovery_preferences");
    expect(sql).not.toContain("auth.uid()");
    expect(sql).not.toContain("CREATE POLICY");
    expect(sql).not.toContain("SECURITY DEFINER");
  });
});
