/**
 * L5.1 migration contract. Reads the SQL file only. Does not apply it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270110120000_geographic_foundation.sql"
  ),
  "utf8"
);

const applyScript = readFileSync(
  resolve(process.cwd(), "scripts/apply-geographic-foundation.ps1"),
  "utf8"
);
const databaseTargetScript = readFileSync(
  resolve(process.cwd(), "scripts/geographic-database-target.ps1"),
  "utf8"
);
const sessionScript = readFileSync(
  resolve(process.cwd(), "scripts/enter-geographic-database-session.ps1"),
  "utf8"
);
const connectionCheckScript = readFileSync(
  resolve(process.cwd(), "scripts/test-geographic-database-session.ps1"),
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

describe("geographic foundation migration", () => {
  it("adds private reference tables and nullable post fields", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.geo_places");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.geo_country_boundaries");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.user_discovery_preferences");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.managed_publishing_cities");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.geo_tag_scopes");
    expect(sql).toContain("geography(Point, 4326)");
    expect(sql).toContain("geometry(MultiPolygon, 4326)");
    expect(sql).toContain("discovery_pool");
    expect(sql).toContain("radius_m BETWEEN 5000 AND 100000");
    expect(sql).toContain("origin IN ('legacy_addis', 'chosen')");
  });

  it("does not expose the new tables or rewrite posts", () => {
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.user_discovery_preferences FROM PUBLIC, anon, authenticated"
    );
    expect(sql).not.toMatch(/\bUPDATE\s+public\.posts\b/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\s+public\.posts\b/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\s+public\.user_discovery_preferences\b/i);
    expect(sql).not.toContain("ALTER TABLE public.locations");
    expect(sql).not.toContain("CREATE EXTENSION");
    for (const name of feedFunctions) {
      expect(sql).not.toContain(name);
    }
  });

  it("keeps an unclassified or legacy row from carrying a partial place", () => {
    expect(sql).toContain("discovery_pool IS NULL");
    expect(sql).toContain("discovery_pool = 'et_legacy'");
    expect(sql).toContain("AND discovery_point IS NULL");
    expect(sql).toContain("AND discovery_label IS NULL");
    expect(sql).toContain("AND discovery_timezone IS NULL");
    expect(sql).toContain("discovery_pool = 'verified'");
    expect(sql).toContain("ST_IsValid(boundary)");
    expect(sql).toContain("%I.gin_trgm_ops");
  });

  it("registers the geographic migration in the same transaction as the schema change", () => {
    expect(sql).not.toMatch(/^\s*BEGIN\s*;/m);
    expect(sql).not.toMatch(/^\s*COMMIT\s*;/m);
    expect(applyScript).toContain("20270110120000_geographic_foundation.sql");
    expect(applyScript).toContain("BEGIN;");
    expect(applyScript).toContain("COMMIT;");
    expect(applyScript).toContain("SET LOCAL lock_timeout = '$LockTimeout'");
    expect(applyScript).toContain("INSERT INTO supabase_migrations.schema_migrations (version, name)");
    expect(applyScript).toContain("ON_ERROR_STOP=1");
    expect(applyScript).toContain("otfbgcvxevwtybfltvuf");
    expect(applyScript).not.toContain('psql "$DATABASE_URL"');
    expect(applyScript).not.toContain("supabase db push");
    expect(applyScript).not.toContain("20270109120000");
    expect(applyScript).not.toContain("20270106120000");
    expect(databaseTargetScript).toContain('db.$ProjectRef.supabase.co');
    expect(databaseTargetScript).toContain("aws-1-eu-central-1.pooler.supabase.com");
    expect(databaseTargetScript).toContain('postgres.$ProjectRef');
    expect(databaseTargetScript).toContain("otfbgcvxevwtybfltvuf");
    expect(databaseTargetScript).toContain("transaction pooler port 6543 is not allowed");
    expect(databaseTargetScript).toContain("sslmode=verify-full");
    expect(databaseTargetScript).toContain("700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7");
    expect(applyScript).toContain("PGSSLROOTCERT");
    expect(sessionScript).toContain("Read-Host -AsSecureString");
    expect(sessionScript).toContain("EscapeDataString");
    expect(sessionScript).toContain("sslmode=verify-full");
    expect(sessionScript).not.toContain("Write-Host $env:DATABASE_URL");
    expect(sessionScript).not.toContain("Write-Host $password");
  });

  it("reports client TLS separately from the pooler-to-Postgres SSL statistic", () => {
    expect(connectionCheckScript).toContain("\\conninfo");
    expect(connectionCheckScript).toContain("SSL connection \\(protocol:");
    expect(connectionCheckScript).toContain("backend_ssl");
    expect(connectionCheckScript).toContain("pooler-to-Postgres");
    expect(connectionCheckScript).toContain("SET default_transaction_read_only = on;");
    expect(connectionCheckScript).toContain("20270110120000");
    expect(connectionCheckScript).toContain("PGSSLROOTCERT");
    expect(connectionCheckScript).toContain("verify-full");
    expect(connectionCheckScript).not.toContain("AS encrypted");
    expect(connectionCheckScript).not.toContain('psql "$DATABASE_URL"');
  });
});
