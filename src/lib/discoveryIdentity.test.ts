import { describe, expect, it } from "vitest";
import {
  discoveryCacheKey,
  discoveryRpcArguments,
  legacyDiscoveryIdentity,
  normalizeDiscoveryIdentity,
} from "./discoveryIdentity";

describe("discovery identity", () => {
  it("keeps a stable legacy key and one center for the cache and the request", () => {
    expect(discoveryCacheKey(legacyDiscoveryIdentity)).toBe(
      "1|legacy||||||Africa/Addis_Ababa"
    );
    const moved = normalizeDiscoveryIdentity({
      ...legacyDiscoveryIdentity,
      mode: "ethiopia",
      countryCode: "ET",
      center: { latitude: 9.031, longitude: 38.744 },
      radiusMeters: 50000,
      timeZone: "Africa/Addis_Ababa",
    });
    const nearby = normalizeDiscoveryIdentity({
      ...legacyDiscoveryIdentity,
      mode: "ethiopia",
      countryCode: "ET",
      center: { latitude: 9.034, longitude: 38.741 },
      radiusMeters: 50000,
      timeZone: "Africa/Addis_Ababa",
    });
    expect(discoveryCacheKey(moved)).toBe(discoveryCacheKey(nearby));
    expect(moved.center).toEqual({ latitude: 9.03, longitude: 38.74 });
    expect(discoveryRpcArguments(moved).p_discovery_latitude).toBe(9.03);
    expect(discoveryRpcArguments(moved).p_discovery_longitude).toBe(38.74);
    expect(discoveryCacheKey(moved)).toContain("|9.03|38.74|");
    expect(discoveryCacheKey(moved)).not.toBe(
      discoveryCacheKey(legacyDiscoveryIdentity)
    );
  });
});
