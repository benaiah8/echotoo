/**
 * Static contract for Interest Discovery Phase 1 preference storage.
 * Does not apply or execute SQL against any database.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("interest discovery preferences migration contract", () => {
  const migration = read(
    "../supabase/migrations/20261201120000_interest_discovery_preferences.sql"
  );
  const service = read("api/services/interestPreferences.ts");
  const lib = read("lib/interestPreferences.ts");

  it("stores prefs in a dedicated private table (not profiles columns)", () => {
    expect(migration).toContain(
      "CREATE TABLE IF NOT EXISTS public.interest_preferences"
    );
    expect(migration).toContain(
      "home_interested_tags text[] NOT NULL DEFAULT '{}'::text[]"
    );
    expect(migration).toContain(
      "home_excluded_tags text[] NOT NULL DEFAULT '{}'::text[]"
    );
    expect(migration).toContain(
      "home_include_untagged boolean NOT NULL DEFAULT true"
    );
    expect(migration).toContain(
      "apply_interests_to_people boolean NOT NULL DEFAULT false"
    );
    expect(migration).toContain(
      "interest_onboarding_completed boolean NOT NULL DEFAULT false"
    );
    expect(migration).not.toContain("ALTER TABLE public.profiles");
    expect(migration).toContain(
      "REVOKE ALL ON TABLE public.interest_preferences FROM PUBLIC, anon, authenticated"
    );
    expect(migration).toContain("ENABLE ROW LEVEL SECURITY");
  });

  it("documents why profiles columns were rejected (table-level grant override)", () => {
    expect(migration).toContain("column-level REVOKE has no effect");
    expect(migration).toContain("table-level grant");
  });

  it("owner-only RPCs: auth required, anon revoked, authenticated granted", () => {
    expect(migration).toContain(
      "CREATE OR REPLACE FUNCTION public.get_my_interest_preferences()"
    );
    expect(migration).toContain(
      "CREATE OR REPLACE FUNCTION public.set_my_interest_preferences("
    );
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("SET search_path TO public, pg_temp");
    expect(migration).toContain("IF v_me IS NULL THEN");
    expect(migration).toContain("RAISE EXCEPTION 'Not authenticated'");
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.get_my_interest_preferences()"
    );
    expect(migration).toContain("FROM PUBLIC, anon");
    expect(migration).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_my_interest_preferences()"
    );
    expect(migration).toContain("TO authenticated");
    expect(migration).toContain(
      "GRANT EXECUTE ON FUNCTION public.set_my_interest_preferences("
    );
  });

  it("getter/setter use interest_preferences and return defaults without a row", () => {
    expect(migration).toContain("FROM public.interest_preferences ip");
    expect(migration).toContain("Missing row → safe defaults");
    expect(migration).toContain("ON CONFLICT (user_id) DO UPDATE");
    expect(migration).toContain("WHERE pr.user_id = v_me");
    expect(migration).toContain("pr.deleted_at IS NULL");
  });

  it("normalizes tags, bounds arrays, exclusions win", () => {
    expect(migration).toContain("normalize_interest_tag_token");
    expect(migration).toContain("normalize_interest_tag_array");
    expect(migration).toContain("char_length(v) > 24");
    expect(migration).toContain("cardinality(v_out) >= 48");
    expect(migration).toContain("Too many interest tags (max 200 raw inputs)");
    expect(migration).toContain("Exclusions always win");
    expect(migration).toContain("v_token = ANY (v_excluded)");
  });

  it("partial updates do not clobber unrelated profile data", () => {
    expect(migration).toContain("p_interested_tags text[] DEFAULT NULL");
    expect(migration).toContain(
      "-- Load current values (or defaults) so partial updates"
    );
    expect(migration).toContain(
      "home_interested_tags = EXCLUDED.home_interested_tags"
    );
    expect(migration).not.toContain("SET display_name");
    expect(migration).not.toContain("SET username");
    expect(migration).not.toContain("p2p_discover_enabled");
  });

  it("does not modify feed / people / duo / group discovery RPCs", () => {
    expect(migration).not.toContain("get_feed_with_related_data");
    expect(migration).not.toContain("list_discover_pair_up_candidates");
    expect(migration).not.toContain("list_pair_up_candidates");
    expect(migration).not.toContain("list_open_plan_candidates");
    expect(migration).not.toContain("list_group_up_candidates");
    expect(migration).not.toContain("V4KeyInfo");
  });

  it("client service uses owner RPCs only (no profiles or prefs table patch)", () => {
    expect(service).toContain('rpc("get_my_interest_preferences")');
    expect(service).toContain('"set_my_interest_preferences"');
    expect(service).toContain("clearMyInterestedTags");
    expect(service).toContain("clearMyExcludedTags");
    expect(service).toContain("setMyIncludeUntagged");
    expect(service).toContain("setMyApplyInterestsToPeople");
    expect(service).toContain("markInterestOnboardingComplete");
    expect(service).not.toContain('.from("profiles")');
    expect(service).not.toContain('.from("interest_preferences")');
  });

  it("typed defaults match SQL defaults", () => {
    expect(lib).toContain("home_interested_tags: []");
    expect(lib).toContain("home_excluded_tags: []");
    expect(lib).toContain("home_include_untagged: true");
    expect(lib).toContain("apply_interests_to_people: false");
    expect(lib).toContain("interest_onboarding_completed: false");
  });
});
