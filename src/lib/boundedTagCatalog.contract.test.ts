/**
 * Phase 4D.2 — source/contract tests for get_bounded_tag_catalog.
 * Static only. Live database verification remains pending (migration not applied).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_INTEREST_STATIC_TAG_VOCABULARY } from "./homeInterestTagCatalog";
import { normalizeHashtagToken } from "./createFlowLimits";

const MIGRATION_REL =
  "supabase/migrations/20261203120000_bounded_tag_catalog.sql";

function migration(): string {
  return readFileSync(join(process.cwd(), MIGRATION_REL), "utf8");
}

function fnBody(sql: string): string {
  const start = sql.indexOf(
    "CREATE OR REPLACE FUNCTION public.get_bounded_tag_catalog("
  );
  expect(start).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf(
    "COMMENT ON FUNCTION public.get_bounded_tag_catalog",
    start
  );
  expect(end).toBeGreaterThan(start);
  return sql.slice(start, end);
}

describe("bounded tag catalog migration contract (Phase 4D.2)", () => {
  const sql = migration();
  const body = fnBody(sql);

  it("defines get_bounded_tag_catalog with stable return columns", () => {
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.get_bounded_tag_catalog("
    );
    expect(sql).toContain("p_query text DEFAULT NULL");
    expect(sql).toContain("p_limit integer DEFAULT 48");
    expect(sql).toMatch(/RETURNS TABLE\s*\(\s*tag text,\s*use_count integer\s*\)/s);
  });

  it("uses SECURITY DEFINER with fixed search_path", () => {
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toContain("SET search_path TO public, pg_temp");
    expect(body).toContain("STABLE");
  });

  it("clamps limit between 1 and 64", () => {
    expect(body).toContain(
      "v_limit := LEAST(GREATEST(COALESCE(p_limit, 48), 1), 64)"
    );
    expect(body).toContain("LIMIT v_limit");
  });

  it("orders by use_count DESC, tag ASC (deterministic)", () => {
    expect(body).toContain("ORDER BY f.use_count DESC, f.tag ASC");
  });

  it("counts eligible public published non-anonymous posts from active non-private authors", () => {
    expect(body).toContain("COALESCE(p.status, 'published') = 'published'");
    expect(body).toContain("COALESCE(p.is_anonymous, false) = false");
    expect(body).toContain(
      "(p.visibility IS NULL OR p.visibility = 'public')"
    );
    expect(body).toContain("COALESCE(pr.is_private, false) = false");
    expect(body).toContain("pr.deleted_at IS NULL");
    expect(body).toContain("INNER JOIN public.profiles pr");
    expect(body).toContain("pr.user_id = p.author_id");
  });

  it("excludes friends-only, private-author, anonymous, unpublished, deleted authors", () => {
    // Friends-only: only public (or null) visibility counted
    expect(body).toMatch(/p\.visibility\s*=\s*'public'/);
    expect(body).not.toMatch(/p\.visibility\s*=\s*'friends'/);
    // Private author excluded via is_private = false
    expect(body).toContain("COALESCE(pr.is_private, false) = false");
    // Anonymous excluded
    expect(body).toContain("COALESCE(p.is_anonymous, false) = false");
    // Unpublished excluded
    expect(body).toContain("COALESCE(p.status, 'published') = 'published'");
    // Deleted author excluded
    expect(body).toContain("pr.deleted_at IS NULL");
  });

  it("counts each normalized tag once per post (DISTINCT post id + tag)", () => {
    expect(body).toContain("SELECT DISTINCT");
    expect(body).toContain("e.id");
    expect(body).toContain(
      "public.normalize_interest_tag_token(raw_tag) AS tag"
    );
    expect(body).toContain("CROSS JOIN LATERAL unnest(e.tags) AS raw_tag");
    expect(body).toContain("GROUP BY x.tag");
    expect(body).toContain("count(*)::integer AS use_count");
  });

  it("uses existing normalize_interest_tag_token (Unicode/Amharic-safe path)", () => {
    expect(body).toContain("public.normalize_interest_tag_token");
    // Client mirror still lowercases / strips # for Amharic-compatible tokens
    expect(normalizeHashtagToken("  #ቡና  ")).toBe("ቡና");
    expect(normalizeHashtagToken("##Food")).toBe("food");
  });

  it("merges the exact 24 Home/Create starter tags with verified counts including 0", () => {
    expect(HOME_INTEREST_STATIC_TAG_VOCABULARY).toHaveLength(24);
    for (const tag of HOME_INTEREST_STATIC_TAG_VOCABULARY) {
      expect(body).toContain(`'${tag}'`);
    }
    expect(body).toContain("FULL OUTER JOIN counted c ON c.tag = s.tag");
    expect(body).toContain("COALESCE(c.use_count, 0)::integer AS use_count");
    expect(body).toContain(
      "Keep in sync with HOME_INTEREST_STATIC_TAG_VOCABULARY"
    );
  });

  it("searches server-side before LIMIT; bounds query length; no dynamic SQL", () => {
    expect(body).toContain("char_length(v_query_raw) > 64");
    expect(body).toContain("Tag catalog query too long");
    expect(body).toContain("position(v_query IN m.tag) > 0");
    // filtered CTE then ORDER/LIMIT — search precedes limit
    const filteredIdx = body.indexOf("filtered AS");
    const orderIdx = body.indexOf("ORDER BY f.use_count DESC, f.tag ASC");
    const limitIdx = body.indexOf("LIMIT v_limit");
    expect(filteredIdx).toBeGreaterThan(0);
    expect(orderIdx).toBeGreaterThan(filteredIdx);
    expect(limitIdx).toBeGreaterThan(orderIdx);
    expect(body).not.toMatch(/EXECUTE\s+/i);
    expect(body).not.toMatch(/format\s*\(/i);
  });

  it("grants anonymous + authenticated EXECUTE; revokes PUBLIC; no prefs access", () => {
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.get_bounded_tag_catalog(text, integer)"
    );
    expect(sql).toContain("FROM PUBLIC");
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_bounded_tag_catalog(text, integer)"
    );
    expect(sql).toContain("TO anon, authenticated");
    expect(body).not.toContain("interest_preferences");
    expect(body).not.toContain("p_viewer");
    expect(body).not.toContain("p_user_id");
    expect(body).not.toContain("auth.uid()");
  });

  it("returns only tag + use_count (no post/author identifiers)", () => {
    expect(sql).toMatch(/RETURNS TABLE\s*\(\s*tag text,\s*use_count integer\s*\)/s);
    expect(body).toMatch(/SELECT\s+f\.tag,\s+f\.use_count\s+FROM filtered f/s);
    // Output projection must not expose post/author identifiers
    const returnMatch = body.match(
      /SELECT\s+f\.tag,\s+f\.use_count\s+FROM filtered f[\s\S]*LIMIT v_limit/s
    );
    expect(returnMatch).not.toBeNull();
    const returnSelect = returnMatch![0];
    expect(returnSelect).not.toMatch(/\bauthor_id\b/);
    expect(returnSelect).not.toMatch(/\buser_id\b/);
    expect(returnSelect).not.toMatch(/\bp\.id\b/);
    expect(returnSelect).not.toMatch(/\be\.id\b/);
  });

  it("does not modify Feed/Create RPCs or write-path objects", () => {
    expect(sql).not.toContain("get_feed_with_related_data");
    expect(sql).not.toContain("CREATE TRIGGER");
    expect(sql).not.toContain("CREATE MATERIALIZED VIEW");
    expect(sql).not.toContain("ALTER TABLE public.posts");
    expect(sql).not.toContain("CREATE TABLE");
  });

  it("documents public-only counting privacy semantics", () => {
    expect(sql).toContain("Privacy:");
    expect(sql).toContain("friends-only/private-author/anonymous tags never appear");
    expect(sql).toContain("accepted because the underlying posts are already public");
  });
});
