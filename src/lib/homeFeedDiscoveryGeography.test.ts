/**
 * Home feed geographic integration. Reads the local migration only.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270112140000_home_feed_discovery_geography.sql"
  ),
  "utf8"
);

describe("home feed discovery geography", () => {
  it("replaces the deployed signature with one defaulted function", () => {
    expect(sql).toContain(
      "DROP FUNCTION IF EXISTS public.get_feed_with_related_data(post_type, text[], text, integer, integer, uuid, date, text, boolean, date, date, text[], text[], boolean);"
    );
    expect(sql).toContain("p_discovery_mode text DEFAULT 'legacy'::text");
    expect(sql).toContain("p_discovery_radius_m integer DEFAULT NULL::integer");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path TO 'public', 'pg_temp'");
    expect(sql).toContain("RETURNS jsonb");
    expect(sql.match(/CREATE OR REPLACE FUNCTION public\.get_feed_with_related_data/g)).toHaveLength(1);
  });

  it("filters before ranking and keeps the deployed score", () => {
    const geo = sql.indexOf("geo_candidates AS");
    const scored = sql.indexOf("scored AS");
    const page = sql.indexOf("LIMIT p_limit");
    expect(geo).toBeGreaterThan(0);
    expect(geo).toBeLessThan(scored);
    expect(scored).toBeLessThan(page);
    expect(sql).toContain("INNER JOIN geo_candidates gc ON gc.id = p.id");
    expect(sql).toContain("discovery_candidate_post_ids");
    expect(sql).toContain("v_follow_posts");
    expect(sql).toContain("p.type IS DISTINCT FROM 'hangout'");
    expect(sql).toContain("post_matches_legacy_discovery");
    expect(sql).toContain("resolve_active_discovery");
    expect(sql).toContain("WHEN eb.post_type = 'hangout' AND eb.created_at >= (now() - interval '1 day') THEN 5");
    expect(sql).not.toContain("current_setting(");
  });

  it("does not grant discovery helpers or change policies", () => {
    expect(sql).not.toContain("CREATE POLICY");
    expect(sql).not.toContain("GRANT EXECUTE ON FUNCTION public.resolve_discovery_viewer");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });
});
