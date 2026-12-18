/**
 * Contract tests for C6A eligibility migration (SQL source only).
 * Does not execute SQL against production.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION = join(
  process.cwd(),
  "supabase/migrations/20270117120000_profile_photo_participation_eligibility.sql",
);

function functionBody(sql: string, signatureStart: string): string {
  const needle = `CREATE OR REPLACE FUNCTION public.${signatureStart}`;
  const start = sql.indexOf(needle);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = sql.indexOf(
    "CREATE OR REPLACE FUNCTION public.",
    start + needle.length,
  );
  return next === -1 ? sql.slice(start) : sql.slice(start, next);
}

describe("C6A profile photo participation eligibility SQL", () => {
  const sql = readFileSync(MIGRATION, "utf8").replace(/\r\n/g, "\n");
  const pathFn = functionBody(sql, "is_canonical_own_avatar_object_path");
  const eligibility = functionBody(
    sql,
    "viewer_has_qualifying_uploaded_profile_photo",
  );
  const requireFn = functionBody(
    sql,
    "require_viewer_qualifying_uploaded_profile_photo",
  );

  it("is marked local-only and does not touch RPCs/RLS/policies", () => {
    expect(sql).toContain("Local only. Do not apply without explicit approval.");
    expect(sql).toContain("Does NOT wire social participation RPCs");
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.(join_|request_|create_)/);
    expect(sql).not.toMatch(/ALTER TABLE public\.profiles/);
    expect(sql).not.toMatch(/CREATE POLICY/);
    expect(sql).not.toMatch(/storage\.buckets/);
  });

  it("defines path + eligibility + caller-bound assert helpers", () => {
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.is_canonical_own_avatar_object_path(",
    );
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.viewer_has_qualifying_uploaded_profile_photo(",
    );
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.require_viewer_qualifying_uploaded_profile_photo()",
    );
  });

  it("eligibility is SECURITY DEFINER with safe search_path", () => {
    expect(eligibility).toContain("SECURITY DEFINER");
    expect(eligibility).toMatch(/SET search_path TO public,\s*pg_temp/);
    expect(eligibility).toContain("FROM public.profiles");
    expect(eligibility).toContain("WHERE p.user_id = p_user_id");
    expect(eligibility).toContain("FROM storage.objects o");
    expect(eligibility).toContain("o.bucket_id = 'media'");
  });

  it("path rules reject presets, URLs, traversal, and nested paths", () => {
    expect(pathFn).toContain("preset:%");
    expect(pathFn).toContain("^[a-z][a-z0-9+.-]*:");
    expect(pathFn).toContain("/avatar/");
    expect(pathFn).toContain("position('..' IN v_path)");
    expect(pathFn).toContain("position('/' IN v_rest)");
  });

  it("revoke public/anon/authenticated execute; grant postgres/service_role", () => {
    for (const name of [
      "is_canonical_own_avatar_object_path(uuid, text)",
      "viewer_has_qualifying_uploaded_profile_photo(uuid)",
      "require_viewer_qualifying_uploaded_profile_photo()",
    ]) {
      expect(sql).toContain(
        `REVOKE ALL ON FUNCTION public.${name}\n  FROM PUBLIC, anon, authenticated;`,
      );
      expect(sql).toContain(
        `GRANT EXECUTE ON FUNCTION public.${name}\n  TO postgres, service_role;`,
      );
    }
  });

  it("15. require helper raises exact profile_photo_required contract", () => {
    expect(requireFn).toContain("auth.uid()");
    expect(requireFn).toContain("RAISE EXCEPTION 'profile_photo_required'");
    expect(requireFn).toContain("ERRCODE = 'P0001'");
    expect(requireFn).toContain("DETAIL = 'profile_photo_required'");
    expect(requireFn).toContain("HINT = 'profile_photo_required'");
    expect(requireFn).toContain("authentication required");
    expect(requireFn).toContain("ERRCODE = '42501'");
    // No user-id parameter — cannot authorize as another viewer
    expect(requireFn).not.toMatch(/p_user_id/);
  });

  it("16. helpers are read-only (no mutation of profiles or storage)", () => {
    expect(eligibility).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(requireFn).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(pathFn).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });
});
