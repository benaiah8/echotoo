import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { discoveryCacheKey } from "./discoveryIdentity";
import { classifyDiscoveryEmpty } from "./discoveryEmpty";
import {
  getDiscoveryLocationState,
  resetDiscoveryLocationForTests,
} from "./discoveryLocation";
import { commitDiscoverySelection, type DiscoverySelectionDraft } from "./discoveryLocationSelector";
import {
  getActiveDiscoveryIdentity,
  getDiscoveryGeneration,
  resetDiscoveryIdentityForTests,
} from "./discoveryRequest";

const paris = {
  geonameId: 2988507,
  name: "Paris",
  countryCode: "FR",
  countryName: "France",
  admin1Name: "Ile-de-France",
  latitude: 48.85,
  longitude: 2.35,
  timeZone: "Europe/Paris",
  matchedName: null,
};

const madrid = {
  ...paris,
  geonameId: 3117735,
  name: "Madrid",
  countryCode: "ES",
  countryName: "Spain",
  admin1Name: "Madrid",
  latitude: 40.42,
  longitude: -3.7,
  timeZone: "Europe/Madrid",
};

function draft(city: typeof paris | null, radius = 50_000): DiscoverySelectionDraft {
  return {
    mode: city ? "manual" : "legacy",
    city,
    radiusMeters: radius,
    deviceFix: null,
    resolved: null,
  };
}

describe("discovery selection", () => {
  beforeEach(() => {
    resetDiscoveryLocationForTests();
    resetDiscoveryIdentityForTests();
  });

  it("applies a city once and ignores the same city again", async () => {
    const generation = getDiscoveryGeneration();
    await commitDiscoverySelection(draft(paris));
    expect(getDiscoveryGeneration()).toBe(generation + 1);
    expect(getDiscoveryLocationState().label).toContain("Paris");
    expect(discoveryCacheKey(getActiveDiscoveryIdentity())).toContain("FR");
    await commitDiscoverySelection(draft(paris));
    expect(getDiscoveryGeneration()).toBe(generation + 1);
  });

  it("applies a second city as one further identity update", async () => {
    await commitDiscoverySelection(draft(paris));
    const parisKey = discoveryCacheKey(getActiveDiscoveryIdentity());
    const generation = getDiscoveryGeneration();
    await commitDiscoverySelection(draft(madrid));
    expect(discoveryCacheKey(getActiveDiscoveryIdentity())).not.toBe(parisKey);
    expect(getDiscoveryGeneration()).toBe(generation + 1);
    expect(getDiscoveryLocationState().source).toBe("manual");
  });

  it("applies a settled radius once and leaves a repeated radius alone", async () => {
    await commitDiscoverySelection(draft(paris, 50_000));
    const generation = getDiscoveryGeneration();
    const radius = {
      mode: "manual" as const,
      city: null,
      radiusMeters: 20_000,
      deviceFix: null,
      resolved: null,
    };
    await commitDiscoverySelection(radius);
    expect(getDiscoveryLocationState().identity.radiusMeters).toBe(20_000);
    expect(getDiscoveryGeneration()).toBe(generation + 1);
    await commitDiscoverySelection(radius);
    expect(getDiscoveryGeneration()).toBe(generation + 1);
  });

  it("classifies a closed gate, a device city, and a browsed city separately", () => {
    expect(
      classifyDiscoveryEmpty({
        geographicUi: true,
        filtersActive: false,
        requestFailed: false,
        mode: "international",
        basis: "chosen",
        internationalClosed: true,
        activeKey: "paris",
        confirmedDeviceKey: "device",
        displayedOrigin: "manual",
      })
    ).toBe("gated");
    expect(
      classifyDiscoveryEmpty({
        geographicUi: true,
        filtersActive: true,
        requestFailed: true,
        mode: "international",
        basis: "chosen",
        internationalClosed: false,
        activeKey: "paris",
        confirmedDeviceKey: null,
        displayedOrigin: "manual",
      })
    ).toBe("failure");
    expect(
      classifyDiscoveryEmpty({
        geographicUi: true,
        filtersActive: true,
        requestFailed: false,
        mode: "ethiopia",
        basis: "chosen",
        internationalClosed: false,
        activeKey: "addis",
        confirmedDeviceKey: "addis",
        displayedOrigin: "device",
      })
    ).toBe("filtered");
    expect(
      classifyDiscoveryEmpty({
        geographicUi: true,
        filtersActive: false,
        requestFailed: false,
        mode: "ethiopia",
        basis: "chosen",
        internationalClosed: false,
        activeKey: "addis",
        confirmedDeviceKey: "addis",
        displayedOrigin: "device",
      })
    ).toBe("device");
    expect(
      classifyDiscoveryEmpty({
        geographicUi: true,
        filtersActive: false,
        requestFailed: false,
        mode: "international",
        basis: "chosen",
        internationalClosed: false,
        activeKey: "paris",
        confirmedDeviceKey: "addis",
        displayedOrigin: "manual",
      })
    ).toBe("browsing");
    expect(
      classifyDiscoveryEmpty({
        geographicUi: true,
        filtersActive: false,
        requestFailed: false,
        mode: "legacy",
        basis: "inherited",
        internationalClosed: false,
        activeKey: "legacy",
        confirmedDeviceKey: null,
        displayedOrigin: "inherited",
      })
    ).toBe("ordinary");
  });

  it("selects a city immediately and settles radius without fetching during the drag", () => {
    const arc = readFileSync("src/components/discovery/DiscoveryRadiusArc.tsx", "utf8");
    const sheet = readFileSync("src/components/discovery/DiscoveryLocationSheet.tsx", "utf8");
    const empty = readFileSync("src/components/discovery/DiscoveryBrowseEmpty.tsx", "utf8");
    const move = arc.slice(arc.indexOf("const move"), arc.indexOf("const onKeyDown"));
    expect(move).not.toContain("onSettle");
    expect(arc).toContain("onSettle?.(latestRef.current)");
    expect(sheet).not.toContain("Select location");
    expect(sheet).not.toContain("previewDiscoveryDraft");
    expect(sheet).toContain("void applyCity(city)");
    expect(sheet).toContain("void applyRadius(meters)");
    expect(sheet).toContain("motion-safe:animate-pulse");
    expect(sheet).toContain('data-discovery-location-close="true"');
    const cityApply = sheet.slice(sheet.indexOf("async function applyCity"), sheet.indexOf("async function applyRadius"));
    const currentApply = sheet.slice(
      sheet.indexOf("async function useCurrentLocation"),
      sheet.indexOf("async function applyCity")
    );
    expect(cityApply).not.toContain("dismiss()");
    expect(currentApply).not.toContain("dismiss()");
    const search = sheet.slice(sheet.indexOf("useEffect(() => {"), sheet.indexOf("const dismiss"));
    expect(search).not.toContain("commitDiscoverySelection");
    expect(empty).toContain("Be the first in");
    expect(empty).toContain("It's quiet in");
    expect(empty).toContain("Create a post");
    expect(empty).toContain("Change location");
    expect(empty).not.toContain("Back to your location");
    const gated = empty.slice(empty.indexOf('emptyKind === "gated"'), empty.indexOf('emptyKind === "unresolved"'));
    expect(gated).toContain("Coming to");
    expect(gated).toContain("invite: true");
    expect(gated).toContain("changeLocation");
    expect(gated).not.toContain("Create a post");
    expect(gated).not.toContain("Ethiopia");
  });
});
