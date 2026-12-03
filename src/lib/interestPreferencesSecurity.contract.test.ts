/**
 * Phase 3H — security contract for private interest_preferences storage.
 * Source/static only. Does not prove live JWT/RLS authorization.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_INTEREST_PREFERENCES,
  applyExclusionPrecedence,
  normalizeInterestTagArray,
} from "./interestPreferences";

function migration(): string {
  return readFileSync(
    join(
      process.cwd(),
      "supabase/migrations/20261201120000_interest_discovery_preferences.sql"
    ),
    "utf8"
  );
}

describe("interest preferences security contract (Phase 3H)", () => {
  const sql = migration();

  it("denies client table privileges; RPC-only path", () => {
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.interest_preferences FROM PUBLIC, anon, authenticated"
    );
    expect(sql).not.toMatch(
      /GRANT\s+(SELECT|INSERT|UPDATE|ALL)\b[\s\S]{0,80}interest_preferences[\s\S]{0,40}TO\s+authenticated/i
    );
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_my_interest_preferences()"
    );
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.get_my_interest_preferences\(\)\s+FROM PUBLIC, anon/
    );
  });

  it("binds owner identity to auth.uid() only in getter/setter", () => {
    expect(sql).toContain("v_me uuid := auth.uid()");
    expect(sql).toContain("WHERE ip.user_id = v_me");
    expect(sql).toMatch(/VALUES\s*\(\s*v_me,/);
    expect(sql).not.toContain("p_user_id");
  });

  it("mirrors normalization + exclusion precedence used by setter", () => {
    const interested = normalizeInterestTagArray(["#Coffee", "coffee", "Music"]);
    const excluded = normalizeInterestTagArray(["music", "loud"]);
    expect(interested).toEqual(["coffee", "music"]);
    expect(applyExclusionPrecedence(interested, excluded)).toEqual(["coffee"]);
    expect(DEFAULT_INTEREST_PREFERENCES.home_include_untagged).toBe(true);
  });

  it("does not place private prefs on profiles", () => {
    expect(sql).not.toContain("profiles.home_interested_tags");
    expect(sql).not.toContain("ALTER TABLE public.profiles");
  });
});
