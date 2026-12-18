import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { legacyDiscoveryIdentity } from "./discoveryIdentity";
import {
  DISCOVERY_RADIUS_PRESETS_METERS,
  clampDiscoveryRadius,
  countryAliasCities,
  discoveryDraftIsIdle,
  discoverySourceDescription,
  draftFromDiscoveryState,
  formatDiscoveryDistance,
  rankDiscoveryCities,
} from "./discoveryLocationSelector";
import {
  explicitDeviceSelectionDecision,
  type DiscoveryLocationState,
} from "./discoveryLocation";

function state(partial: Partial<DiscoveryLocationState>): DiscoveryLocationState {
  return {
    source: "legacy",
    basis: "inherited",
    permission: "unknown",
    identity: legacyDiscoveryIdentity,
    label: null,
    offline: false,
    lastAttemptAt: null,
    lastFix: null,
    ...partial,
  };
}

describe("discovery location sheet copy", () => {
  it("does not describe the inherited Addis default as this device", () => {
    const copy = discoverySourceDescription(state({}));
    expect(copy.title).toBe("Addis Ababa");
    expect(copy.detail).toContain("not this device");
  });

  it("names a chosen city and a confirmed device city differently", () => {
    expect(
      discoverySourceDescription(
        state({ source: "manual", basis: "chosen", label: "Hawassa, Sidama, Ethiopia" })
      ).detail
    ).toBe("You chose this city.");
    expect(
      discoverySourceDescription(
        state({
          source: "automatic",
          basis: "chosen",
          label: "Addis Ababa",
          lastFix: {
            latitude: 9.03,
            longitude: 38.74,
            accuracyMeters: 20,
            capturedAt: 1_700_000_000_000,
          },
        })
      ).detail
    ).toBe("From this device.");
    expect(
      discoverySourceDescription(
        state({ source: "automatic", basis: "chosen", label: "Paris, France" })
      ).detail
    ).toBe("Saved for this account. This device has not confirmed it.");
    expect(discoverySourceDescription(state({ basis: "unresolved" })).title).toBe("No city yet");
    expect(
      discoverySourceDescription(
        state({
          source: "manual",
          basis: "chosen",
          label: "Las Vegas (Vegas), Nevada, United States",
        })
      ).title
    ).toBe("Las Vegas");
  });

  it("keeps an unchanged draft from applying again", () => {
    const current = state({});
    expect(discoveryDraftIsIdle(draftFromDiscoveryState(current), current)).toBe(true);
    const changed = draftFromDiscoveryState(current);
    changed.city = {
      geonameId: 344979,
      name: "Addis Ababa",
      admin1Name: null,
      countryCode: "ET",
      countryName: "Ethiopia",
      timeZone: "Africa/Addis_Ababa",
      latitude: 9,
      longitude: 38,
      matchedName: null,
    };
    expect(discoveryDraftIsIdle(changed, current)).toBe(false);
  });

  it("offers the 5 to 100 km presets and keeps a custom step", () => {
    expect(DISCOVERY_RADIUS_PRESETS_METERS).toEqual([5000, 10000, 25000, 50000, 75000, 100000]);
  });

  it("shows miles for the United States and kilometers for Ethiopia", () => {
    expect(formatDiscoveryDistance(50_000, "US")).toBe("31.1 mi");
    expect(formatDiscoveryDistance(50_000, "ET")).toBe("50 km");
    expect(formatDiscoveryDistance(50_000, "MX")).toBe("50 km");
    expect(formatDiscoveryDistance(50_000, null)).toBe("50 km");
  });

  it("snaps a radius to the nearest kilometer inside 5 to 100 km", () => {
    expect(clampDiscoveryRadius(50_100)).toBe(50_000);
    expect(clampDiscoveryRadius(50_600)).toBe(51_000);
    expect(clampDiscoveryRadius(1_000)).toBe(5_000);
  });

  it("ranks a word prefix ahead of a name that only contains the letters", () => {
    const ranked = rankDiscoveryCities("vegas", [
      { geonameId: 1, name: "Boa Vista", admin1Name: null, countryCode: "HN", countryName: null, timeZone: "America/Tegucigalpa", latitude: 0, longitude: 0, matchedName: "somethingvegas" },
      { geonameId: 2, name: "Las Vegas", admin1Name: "Nevada", countryCode: "US", countryName: null, timeZone: "America/Los_Angeles", latitude: 0, longitude: 0, matchedName: null },
    ]);
    expect(ranked[0]?.geonameId).toBe(2);
  });

  it("ranks an exact city name ahead of a longer place that merely contains it", () => {
    const ranked = rankDiscoveryCities("Las Vegas", [
      { geonameId: 1, name: "North Las Vegas", admin1Name: "Nevada", countryCode: "US", countryName: null, timeZone: "America/Los_Angeles", latitude: 0, longitude: 0, matchedName: null },
      { geonameId: 2, name: "Las Vegas", admin1Name: "Nevada", countryCode: "US", countryName: null, timeZone: "America/Los_Angeles", latitude: 0, longitude: 0, matchedName: "Las Vegas" },
    ]);
    expect(ranked[0]?.geonameId).toBe(2);
  });

  it("treats USA as major United States cities, not a name prefix", () => {
    const alias = countryAliasCities("usa");
    expect(alias?.code).toBe("US");
    expect(alias?.cities).toContain("Las Vegas");
    expect(alias?.cities.join(" ").toLowerCase()).not.toContain("usarin");
    expect(countryAliasCities("Hawassa")).toBeNull();
  });

  it("keeps a precise confirmed fix when a coarser reading arrives", () => {
    const confirmed = state({
      source: "automatic",
      basis: "chosen",
      lastFix: { latitude: 9, longitude: 38, accuracyMeters: 40, capturedAt: 1 },
    });
    const coarse = { latitude: 36, longitude: -115, accuracyMeters: 5_000, capturedAt: 2 };
    expect(
      explicitDeviceSelectionDecision(confirmed, coarse, {
        countryCode: "US",
        confidence: "polygon",
        timeZone: "America/Los_Angeles",
        placeId: 1,
        label: "Las Vegas",
      })
    ).toBe("keep-confirmed");
    expect(
      explicitDeviceSelectionDecision(state({}), coarse, {
        countryCode: "US",
        confidence: "polygon",
        timeZone: "America/Los_Angeles",
        placeId: 1,
        label: "Las Vegas",
      })
    ).toBe("apply");
  });

  it("skips preference and publishing writes on the private development server", () => {
    const sync = readFileSync("src/lib/discoveryPreferenceSync.ts", "utf8");
    const content = readFileSync("src/lib/contentLocation.ts", "utf8");
    expect(sync).toContain("!developmentGeographicWriteBlocked()");
    expect(content).toContain('if (developmentGeographicWriteBlocked()) return { sent: false, reason: "disabled" }');
    expect(content).toContain('if (developmentGeographicWriteBlocked()) return { saved: false, reason: "disabled" }');
  });
});
