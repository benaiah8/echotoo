/**
 * Contract tests for C6B Duo photo enforcement migration (SQL source only).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const C6A = join(
  process.cwd(),
  "supabase/migrations/20270117120000_profile_photo_participation_eligibility.sql",
);
const C6B = join(
  process.cwd(),
  "supabase/migrations/20270117130000_duo_profile_photo_participation_enforcement.sql",
);

function functionBody(sql: string, name: string): string {
  const needle = `CREATE OR REPLACE FUNCTION public.${name}`;
  const start = sql.indexOf(needle);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = sql.indexOf(
    "CREATE OR REPLACE FUNCTION public.",
    start + needle.length,
  );
  return next === -1 ? sql.slice(start) : sql.slice(start, next);
}

describe("C6B Duo profile-photo participation enforcement SQL", () => {
  const sql = readFileSync(C6B, "utf8").replace(/\r\n/g, "\n");
  const c6a = readFileSync(C6A, "utf8").replace(/\r\n/g, "\n");
  const joinBody = functionBody(sql, "join_pair_up");
  const expressBody = functionBody(sql, "express_pair_up_interest");

  it("is local-only and depends on C6A assert helper", () => {
    expect(sql).toContain("Local only. Do not apply without explicit approval.");
    expect(c6a).toContain("require_viewer_qualifying_uploaded_profile_photo");
    expect(sql).toContain(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    expect(sql).not.toContain("viewer_has_qualifying_uploaded_profile_photo");
  });

  it("does not redefine Connect wrappers or leave/withdraw RPCs", () => {
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.connect_/);
    expect(sql).not.toMatch(/leave_pair_up|withdraw_duo|complete_pair_up/);
  });

  it("join requires photo only after active idempotent early return", () => {
    const earlyReturn = joinBody.indexOf("IF FOUND THEN");
    const photo = joinBody.indexOf(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    const insert = joinBody.indexOf("INSERT INTO public.social_opportunities");
    expect(earlyReturn).toBeGreaterThanOrEqual(0);
    expect(photo).toBeGreaterThan(earlyReturn);
    expect(insert).toBeGreaterThan(photo);
  });

  it("express requires photo only for new interest, after existing-interest return", () => {
    const existing = expressBody.indexOf(
      "IF EXISTS (\n    SELECT 1\n    FROM public.social_opportunity_interests i\n    WHERE i.from_opportunity_id = v_from_id",
    );
    const photo = expressBody.indexOf(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    const insert = expressBody.indexOf(
      "INSERT INTO public.social_opportunity_interests",
    );
    expect(existing).toBeGreaterThanOrEqual(0);
    expect(photo).toBeGreaterThan(existing);
    expect(insert).toBeGreaterThan(photo);
  });

  it("preserves SECURITY DEFINER, search_path, and authenticated grants", () => {
    expect(joinBody).toContain("SECURITY DEFINER");
    expect(joinBody).toMatch(/SET search_path TO public,\s*pg_temp/);
    expect(expressBody).toContain("SECURITY DEFINER");
    expect(sql).toContain(
      "GRANT ALL ON FUNCTION public.join_pair_up(uuid, text) TO authenticated, service_role",
    );
    expect(sql).toContain(
      "GRANT ALL ON FUNCTION public.express_pair_up_interest(uuid) TO authenticated, service_role",
    );
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.join_pair_up(uuid, text) FROM PUBLIC, anon",
    );
  });
});
