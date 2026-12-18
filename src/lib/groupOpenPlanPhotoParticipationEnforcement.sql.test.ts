/**
 * Contract tests for C6C Group Up / Open Plan photo enforcement (SQL source).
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
const C6C = join(
  process.cwd(),
  "supabase/migrations/20270117140000_group_open_plan_profile_photo_participation_enforcement.sql",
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

describe("C6C Group Up / Open Plan photo participation enforcement SQL", () => {
  const sql = readFileSync(C6C, "utf8").replace(/\r\n/g, "\n");
  const c6a = readFileSync(C6A, "utf8");
  const c6b = readFileSync(C6B, "utf8");

  const createGu = functionBody(sql, "create_group_up");
  const requestGu = functionBody(sql, "request_group_up");
  const createOp = functionBody(sql, "create_open_plan");
  const requestOp = functionBody(sql, "request_open_plan");

  it("is local-only, after C6B, and reuses C6A assert only", () => {
    expect(sql).toContain("Local only. Do not apply without explicit approval.");
    expect(c6a).toContain("require_viewer_qualifying_uploaded_profile_photo");
    expect(c6b).toContain("join_pair_up");
    expect(sql).toContain(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    expect(sql).not.toContain("viewer_has_qualifying_uploaded_profile_photo");
    expect(sql).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.require_viewer_qualifying/,
    );
  });

  it("does not redefine Duo, accept/decline/withdraw/leave/cancel", () => {
    expect(sql).not.toMatch(/join_pair_up|express_pair_up_interest|connect_/);
    expect(sql).not.toMatch(
      /accept_group_up|decline_group_up|withdraw_group_up|cancel_open_plan|leave_/,
    );
  });

  it("create_group_up requires photo after idempotent live return, before insert", () => {
    const idempotent = createGu.indexOf("IF v_dissolved_at IS NULL THEN");
    const photo = createGu.indexOf(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    const insert = createGu.indexOf("INSERT INTO public.social_opportunities");
    expect(idempotent).toBeGreaterThanOrEqual(0);
    expect(photo).toBeGreaterThan(idempotent);
    expect(insert).toBeGreaterThan(photo);
  });

  it("request_group_up requires photo after pending/accepted return, before insert/push", () => {
    const pending = requestGu.indexOf(
      "IF v_req.status = 'pending' OR v_req.status = 'accepted' THEN",
    );
    const photo = requestGu.indexOf(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    const insert = requestGu.indexOf("INSERT INTO public.group_up_requests");
    const enqueue = requestGu.indexOf("enqueue_group_up_push");
    expect(pending).toBeGreaterThanOrEqual(0);
    expect(photo).toBeGreaterThan(pending);
    expect(insert).toBeGreaterThan(photo);
    expect(enqueue).toBeGreaterThan(photo);
  });

  it("create_open_plan and request_open_plan place photo before new writes", () => {
    const opFound = createOp.indexOf("IF FOUND THEN");
    const opPhoto = createOp.indexOf(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    const opInsert = createOp.indexOf("INSERT INTO public.social_opportunities");
    expect(opPhoto).toBeGreaterThan(opFound);
    expect(opInsert).toBeGreaterThan(opPhoto);

    const reqFound = requestOp.indexOf("IF FOUND THEN");
    const reqPhoto = requestOp.indexOf(
      "PERFORM public.require_viewer_qualifying_uploaded_profile_photo()",
    );
    const reqInsert = requestOp.indexOf("INSERT INTO public.open_plan_requests");
    const reqEnqueue = requestOp.indexOf("enqueue_open_plan_request_push");
    expect(reqPhoto).toBeGreaterThan(reqFound);
    expect(reqInsert).toBeGreaterThan(reqPhoto);
    expect(reqEnqueue).toBeGreaterThan(reqPhoto);
  });

  it("preserves SECURITY DEFINER, search_path, and authenticated grants", () => {
    for (const body of [createGu, requestGu, createOp, requestOp]) {
      expect(body).toContain("SECURITY DEFINER");
      expect(body).toMatch(/SET search_path TO public,\s*pg_temp/);
    }
    expect(sql).toContain(
      "GRANT ALL ON FUNCTION public.create_group_up(uuid, text, text, timestamptz, boolean) TO authenticated, service_role",
    );
    expect(sql).toContain(
      "GRANT ALL ON FUNCTION public.request_open_plan(uuid, boolean, text) TO authenticated, service_role",
    );
  });
});
