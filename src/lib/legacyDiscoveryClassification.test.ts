/**
 * L5.2 legacy classification contract. Reads the SQL file only.
 * Production application is a separate owner step.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const applyScript = readFileSync(
  resolve(process.cwd(), "scripts/apply-legacy-ethiopian-discovery.ps1"),
  "utf8"
);

const sql = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270111120000_legacy_ethiopian_discovery_pool.sql"
  ),
  "utf8"
);

const feedFunctions = [
  "get_feed_with_related_data",
  "list_combined_discover_candidates",
  "list_discover_pair_up_candidates",
  "list_open_plan_candidates",
  "list_group_up_candidates",
  "get_bounded_tag_catalog",
  "get_home_hangout_occurrence_day_counts",
  "get_people_opportunity_day_counts",
];

describe("legacy Ethiopian discovery classification", () => {
  it("sets only the legacy pool on rows with no geographic fields", () => {
    expect(sql).toContain("SET discovery_pool = 'et_legacy'");
    expect(sql).toContain("WHERE discovery_pool IS NULL");
    expect(sql).toContain("AND discovery_place_id IS NULL");
    expect(sql).toContain("AND discovery_country_code IS NULL");
    expect(sql).toContain("AND discovery_point IS NULL");
    expect(sql).toContain("AND discovery_label IS NULL");
    expect(sql).toContain("AND discovery_timezone IS NULL");
    expect(sql).not.toMatch(/SET\s+discovery_place_id/i);
    expect(sql).not.toMatch(/SET\s+discovery_country_code/i);
    expect(sql).not.toMatch(/SET\s+discovery_point/i);
    expect(sql).not.toMatch(/SET\s+discovery_label/i);
    expect(sql).not.toMatch(/SET\s+discovery_timezone/i);
    expect(sql).not.toMatch(/SET\s+author_id/i);
    expect(sql).not.toMatch(/SET\s+status/i);
    expect(sql).not.toMatch(/SET\s+updated_at/i);
  });

  it("keeps the timestamp trigger off only for the classification statement", () => {
    expect(sql).toContain("DISABLE TRIGGER trg_posts_updated_at");
    expect(sql).toContain("tgenabled");
    expect(sql).toContain("ENABLE TRIGGER trg_posts_updated_at");
    expect(sql).toContain("ENABLE REPLICA TRIGGER trg_posts_updated_at");
    expect(sql).toContain("ENABLE ALWAYS TRIGGER trg_posts_updated_at");
    expect(sql).toContain("lock_timeout");
    expect(sql).toContain("statement_timeout");
    expect(sql).toContain("legacy classification wrote a geographic value");
    expect(sql).not.toContain("CREATE TRIGGER");
    expect(sql).not.toContain("DISABLE TRIGGER USER");
    expect(sql).not.toContain("CREATE POLICY");
    expect(sql).not.toContain("supabase db push");
    for (const name of feedFunctions) {
      expect(sql).not.toContain(name);
    }
  });

  it("registers only this classification in the same transaction as the trigger restoration", () => {
    expect(sql).not.toMatch(/^\s*BEGIN\s*;/m);
    expect(sql).not.toMatch(/^\s*COMMIT\s*;/m);
    expect(applyScript).toContain("20270111120000_legacy_ethiopian_discovery_pool.sql");
    expect(applyScript).toContain("BEGIN;");
    expect(applyScript).toContain("COMMIT;");
    expect(applyScript).toContain("SET LOCAL lock_timeout = '$LockTimeout'");
    expect(applyScript).toContain("INSERT INTO supabase_migrations.schema_migrations (version, name)");
    expect(applyScript).toContain('$Version = "20270111120000"');
    expect(applyScript).toContain('$MigrationName = "legacy_ethiopian_discovery_pool"');
    expect(applyScript).toContain("VALUES ('$Version', '$MigrationName')");
    expect(applyScript).toContain("ON_ERROR_STOP=1");
    expect(applyScript).toContain("PGSSLROOTCERT");
    expect(applyScript).toContain("sslmode=verify-full");
    expect(applyScript).toContain("Plan only. Re-run with -ConfirmApply to connect. No connection was opened.");
    expect(applyScript).not.toContain('psql "$DATABASE_URL"');
    expect(applyScript).not.toContain("supabase db push");
    expect(applyScript).not.toContain("20270110120000");
    expect(applyScript).not.toContain("20270109120000");
  });
});
