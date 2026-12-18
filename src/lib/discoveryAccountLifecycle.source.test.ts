import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cohort = readFileSync("supabase/migrations/20270115140000_discovery_legacy_cohort.sql", "utf8");
const grants = readFileSync("supabase/migrations/20270115141000_discovery_preference_grants.sql", "utf8");
const city = readFileSync("supabase/migrations/20270115142000_profile_public_city.sql", "utf8");
const location = readFileSync("src/lib/discoveryLocation.ts", "utf8");
const mount = readFileSync("src/lib/DiscoveryLocationMount.tsx", "utf8");
const selector = readFileSync("src/lib/discoveryLocationSelector.ts", "utf8");
const profile = readFileSync("src/components/profile/ProfilePublicCityField.tsx", "utf8");
const search = readFileSync("src/api/queries/searchProfiles.ts", "utf8");

describe("account location migrations", () => {
  it("backfills only the closed cohort and does not invent a center", () => {
    expect(cohort).toContain("WHERE NOT EXISTS (SELECT 1 FROM public.discovery_legacy_cohort)");
    expect(cohort).toContain("p.created_at <= cohort.closed_at");
    expect(cohort).toContain("JOIN auth.users account ON account.id = p.user_id");
    expect(cohort).toContain("NOT EXISTS");
    expect(cohort).toContain("'legacy_addis'");
    expect(cohort).not.toContain("ST_MakePoint");
    expect(cohort).not.toContain("UPDATE public.user_discovery_preferences");
  });

  it("removes anonymous preference execution and returns the revision", () => {
    expect(grants).toContain("REVOKE ALL ON FUNCTION public.get_my_discovery_preference() FROM PUBLIC, anon");
    expect(grants).toContain("REVOKE ALL ON FUNCTION public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer) FROM PUBLIC, anon");
    expect(grants).toContain("GRANT EXECUTE ON FUNCTION public.get_my_discovery_preference() TO authenticated");
    expect(grants).toContain("GRANT EXECUTE ON FUNCTION public.set_my_discovery_preference(text, text, integer, double precision, double precision, integer, text, integer, integer) TO authenticated");
    expect(grants).toContain("'updated_at', pref.updated_at");
    expect(grants).toContain("auth.uid()");
  });

  it("stores a public city only from geo_places and returns no coordinates", () => {
    expect(city).toContain("profile_place_id");
    expect(city).toContain("FROM public.geo_places g");
    expect(city).toContain("profile city is server-managed");
    expect(city).toContain("REVOKE ALL ON FUNCTION public.set_my_profile_city(integer) FROM PUBLIC, anon");
    expect(city).not.toContain("latitude");
    expect(city).not.toContain("longitude");
    expect(city).not.toContain("ST_Y");
  });

  it("keeps profile search and development writes away from the public city", () => {
    expect(search).not.toContain("profile_city");
    expect(profile).toContain("saveProfileLocation");
    expect(profile).not.toContain("openDiscoveryLocationSheet");
    expect(profile).not.toContain("chooseComposerCity");
    expect(location).toContain("if (accountBound && next === accountId) return state");
    expect(location).toContain("epoch !== classifyEpoch");
    expect(location).toContain("await settleUnresolvedDiscovery(epoch)");
    expect(location).toContain("previewCurrentLocation");
    expect(location).not.toContain("saveProfileLocation");
    expect(mount).toContain("reconcileDiscoveryPreferenceOnResume");
    expect(mount).toContain("await refreshForegroundDiscovery()");
    expect(mount).toContain("consumed === entry");
    expect(selector).toContain("current.permission === \"denied\"");
    expect(selector).toContain("applyDeviceFix(preview.fix, preview.resolved)");
  });
});
