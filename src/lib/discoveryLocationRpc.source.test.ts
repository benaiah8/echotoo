import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  "supabase/migrations/20270112160000_discovery_location_service.sql",
  "utf8"
);

describe("discovery location RPCs", () => {
  it("searches cities, resolves a country only when unambiguous, and locks preferences to the caller", () => {
    expect(sql).toContain("public.geo_place_lookup_text");
    expect(sql).toContain("alternate_names");
    expect(sql).toContain("char_length(btrim(COALESCE(p_query, ''))) BETWEEN 2 AND 40");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.search_discovery_cities(");
    expect(sql).toContain("LEAST(GREATEST(COALESCE(p_limit, 20), 1), 20)");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_discovery_city(p_geoname_id integer)");
    expect(sql).toContain("v_confidence := 'none'");
    expect(sql).toContain("v_country := NULL");
    expect(sql).toContain("ST_DWithin(b.boundary::geography, v_point, 10000)");
    expect(sql).toContain("v_distance > 100000");
    expect(sql).toContain("auth.uid()");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.get_my_discovery_preference() TO authenticated");
    expect(sql).not.toContain("GRANT EXECUTE ON FUNCTION public.get_my_discovery_preference() TO anon");
    expect(sql).toContain("p_radius_m < 5000 OR p_radius_m > 100000");
    expect(sql).toContain("discovery center is invalid");
    expect(sql).not.toContain("CREATE POLICY");
    expect(sql).not.toContain("SELECT public.discovery_international_release_enabled");
  });

  it("keeps the city-search order correction local and unapplied", () => {
    const pending = readFileSync(
      "supabase/migrations/20270114120000_discovery_city_search_order.sql",
      "utf8"
    );
    expect(pending).toContain("Not applied to production");
    expect(pending).toContain("OR p.name ILIKE '% ' || btrim(p_query) || '%'");
    expect(pending).toContain(
      "ORDER BY matched.prefix_match DESC, matched.population DESC, matched.name ASC, matched.geoname_id ASC"
    );
    expect(pending).not.toContain("INSERT INTO supabase_migrations.schema_migrations");
  });
});
