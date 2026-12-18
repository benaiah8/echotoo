/**
 * Arch-5B.2a — SQL source contract for get_rsvp_list_with_profiles echo_preset.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const RSVP_ECHO = join(
  MIGRATIONS,
  "20270119120000_rsvp_list_echo_preset.sql",
);
const PRIOR = join(
  MIGRATIONS,
  "20260816235025_activities_rsvp_can_view_post.sql",
);

function functionBody(sql: string, name: string): string {
  const needle = `CREATE OR REPLACE FUNCTION public.${name}`;
  const start = sql.indexOf(needle);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = sql.indexOf("CREATE OR REPLACE FUNCTION public.", start + needle.length);
  return next === -1 ? sql.slice(start) : sql.slice(start, next);
}

describe("Arch-5B.2a RSVP list echo_preset SQL", () => {
  const sql = readFileSync(RSVP_ECHO, "utf8").replace(/\r\n/g, "\n");
  const prior = readFileSync(PRIOR, "utf8").replace(/\r\n/g, "\n");
  const body = functionBody(sql, "get_rsvp_list_with_profiles");

  it("is local-only and ordered after geographic WIP timestamps", () => {
    expect(sql).toContain("Local only. Do not apply without explicit approval.");
    expect(sql).toContain("Arch-5B.2a");
    const names = readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql"));
    expect(names.some((n) => n.startsWith("20270118131000"))).toBe(true);
    expect(names).toContain("20270119120000_rsvp_list_echo_preset.sql");
    expect(
      names.filter((n) => n.includes("rsvp_list") || n.includes("get_rsvp")),
    ).toEqual(
      expect.arrayContaining(["20270119120000_rsvp_list_echo_preset.sql"]),
    );
  });

  it("adds echo_preset beside avatar_url from existing profiles join", () => {
    expect(body).toContain("'avatar_url', p.avatar_url");
    expect(body).toContain("'echo_preset', p.echo_preset");
    expect(body).toContain(
      "INNER JOIN profiles p ON p.user_id = r.user_id AND p.deleted_at IS NULL",
    );
    expect(body).not.toMatch(/FROM profiles[\s\S]*FROM profiles/);
  });

  it("preserves can_view_post gate, ordering, signature, and security", () => {
    expect(body).toContain("can_view_post(p_post_id)");
    expect(body).toContain("ORDER BY r.created_at DESC");
    expect(body).toContain("p_post_id uuid");
    expect(body).toContain("p_viewer_user_id uuid DEFAULT NULL::uuid");
    expect(body).toContain("RETURNS jsonb");
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toMatch(/SET search_path TO 'public',\s*'pg_temp'/);
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_rsvp_list_with_profiles(uuid, uuid)",
    );
  });

  it("does not rewrite Geographic or Liked/Saved RPCs", () => {
    expect(sql).not.toContain("get_user_posts_liked_with_related_data");
    expect(sql).not.toContain("get_user_posts_saved_with_related_data");
    expect(sql).not.toContain("list_profile_social_opportunities");
    expect(sql).not.toContain("content_geographic");
  });

  it("prior definition lacked echo_preset (delta is additive)", () => {
    const priorBody = functionBody(prior, "get_rsvp_list_with_profiles");
    expect(priorBody).toContain("'avatar_url', p.avatar_url");
    expect(priorBody).not.toContain("'echo_preset', p.echo_preset");
  });
});
