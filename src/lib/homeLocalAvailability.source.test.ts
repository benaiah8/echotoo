import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("home local availability migration", () => {
  const migration = readFileSync(
    "supabase/migrations/20270121125000_home_local_availability.sql",
    "utf8"
  );
  const feed = readFileSync(
    "supabase/migrations/20270112140000_home_feed_discovery_geography.sql",
    "utf8"
  );

  it("patches the installed feed body without a second candidate scan or a gate change", () => {
    expect(feed).toContain("geo_candidates AS (");
    expect(feed).toContain("FROM public.discovery_candidate_post_ids(");
    expect(migration).toContain("local_candidates AS MATERIALIZED");
    expect(migration).toContain("SELECT local_candidates.id");
    expect(migration).toContain("INNER JOIN local_candidates lc ON lc.id = eb.id");
    expect(migration).toContain("local_post_count");
    expect(migration).toContain("local_upcoming_event_count");
    expect(migration).not.toContain("discovery_international_release_enabled");
    expect(migration).not.toContain("'discovery_point',");
    expect(migration).toContain("v_default_all AND v_excluded IS NULL AND v_include_untagged");
    expect(migration).toContain("replace(pg_get_functiondef(fn), E'\\r\\n', E'\\n')");
    expect(migration).toContain("geographic candidate anchor matched");
    expect(migration).toContain("declare anchor matched");
    const normalizedMigration = migration.replace(/\r\n/g, "\n");
    const normalizedFeed = feed.replace(/\r\n/g, "\n");
    const start = normalizedMigration.indexOf("$geo_old$\n") + "$geo_old$\n".length;
    const end = normalizedMigration.indexOf("\n$geo_old$;");
    const anchor = normalizedMigration.slice(start, end);
    expect(normalizedFeed).toContain(anchor);
    expect(anchor).toContain("discovery_candidate_post_ids");
  });
});
