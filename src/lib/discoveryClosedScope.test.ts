import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
} from "./sessionOwnership";

vi.mock("./featureFlags", async () => {
  const actual = await vi.importActual<typeof import("./featureFlags")>(
    "./featureFlags"
  );
  return {
    ...actual,
    GEOGRAPHIC_PRIVATE_CLIENT_ENABLED: true,
  };
});

import { finishDiscoveryBootstrap } from "./discoveryBootstrap";
import {
  DISCOVERY_CONTRACT_VERSION,
  legacyDiscoveryIdentity,
  type DiscoveryIdentity,
} from "./discoveryIdentity";
import {
  getDiscoveryGeneration,
  getInternationalReleaseEpoch,
  internationalDiscoveryClosed,
  INTERNATIONAL_RELEASE_REVALIDATE_MS,
  isInternationalDiscoveryGated,
  planDiscoveryRpc,
  publishDiscoveryIdentity,
  resetDiscoveryIdentityForTests,
} from "./discoveryRequest";

const addis: DiscoveryIdentity = {
  version: DISCOVERY_CONTRACT_VERSION,
  mode: "ethiopia",
  countryCode: "ET",
  center: { latitude: 9.03, longitude: 38.74 },
  radiusMeters: 50000,
  placeId: 344979,
  timeZone: "Africa/Addis_Ababa",
};

const paris: DiscoveryIdentity = {
  version: DISCOVERY_CONTRACT_VERSION,
  mode: "international",
  countryCode: "FR",
  center: { latitude: 48.86, longitude: 2.35 },
  radiusMeters: 50000,
  placeId: 2988507,
  timeZone: "Europe/Paris",
};

const lasVegas: DiscoveryIdentity = {
  version: DISCOVERY_CONTRACT_VERSION,
  mode: "international",
  countryCode: "US",
  center: { latitude: 36.17, longitude: -115.14 },
  radiusMeters: 50000,
  placeId: 5506956,
  timeZone: "America/Los_Angeles",
};

const gate = { message: "international discovery is not active" };

describe("closed international discovery planning", () => {
  afterEach(() => {
    resetDiscoveryIdentityForTests();
    finishDiscoveryBootstrap("ready");
    __resetSessionOwnershipForTests();
    vi.useRealTimers();
  });

  it("sends occurrence timezone only to consumers that accept it", () => {
    finishDiscoveryBootstrap("ready");
    resetDiscoveryIdentityForTests();
    publishDiscoveryIdentity(lasVegas);
    const scheduled = planDiscoveryRpc({ p_limit: 15 });
    expect(scheduled.action).toBe("call");
    if (scheduled.action !== "call") return;
    expect(scheduled.args.p_discovery_mode).toBe("international");
    expect(scheduled.args.p_occurs_tz).toBe("America/Los_Angeles");

    const catalog = planDiscoveryRpc(
      { p_query: null, p_limit: 48, p_occurs_tz: "Africa/Addis_Ababa" },
      lasVegas,
      { occursTimezone: false }
    );
    expect(catalog.action).toBe("call");
    if (catalog.action !== "call") return;
    expect(catalog.args.p_discovery_country_code).toBe("US");
    expect(catalog.args.p_discovery_radius_m).toBe(50000);
    expect(catalog.args.p_occurs_tz).toBeUndefined();

    publishDiscoveryIdentity(legacyDiscoveryIdentity);
    const legacy = planDiscoveryRpc({ p_limit: 15 }, legacyDiscoveryIdentity, {
      occursTimezone: false,
    });
    expect(legacy).toEqual({ action: "call", args: { p_limit: 15 } });
  });

  it("keeps Ethiopian and legacy discovery callable when the international gate is closed", () => {
    finishDiscoveryBootstrap("ready");
    resetDiscoveryIdentityForTests();
    publishDiscoveryIdentity(legacyDiscoveryIdentity);
    const legacy = planDiscoveryRpc({ p_limit: 15 });
    expect(legacy.action).toBe("call");
    if (legacy.action !== "call") return;
    expect(legacy.args.p_discovery_mode).toBeUndefined();

    publishDiscoveryIdentity(addis);
    const ethiopia = planDiscoveryRpc({ p_limit: 15 });
    expect(ethiopia.action).toBe("call");
    if (ethiopia.action !== "call") return;
    expect(ethiopia.args.p_discovery_mode).toBe("ethiopia");
    expect(ethiopia.args.p_discovery_country_code).toBe("ET");
  });

  it("stops further Las Vegas discovery after the release gate rejects the current identity", () => {
    finishDiscoveryBootstrap("ready");
    resetDiscoveryIdentityForTests();
    publishDiscoveryIdentity(lasVegas);
    const open = planDiscoveryRpc({ p_limit: 15 });
    expect(open.action).toBe("call");
    if (open.action !== "call") return;
    expect(open.args.p_discovery_mode).toBe("international");

    expect(isInternationalDiscoveryGated(gate, getDiscoveryGeneration())).toBe(
      true
    );
    expect(internationalDiscoveryClosed()).toBe(true);
    expect(planDiscoveryRpc({ p_limit: 15 }).action).toBe("closed");
    expect(
      isInternationalDiscoveryGated(
        { message: "permission denied for function" },
        getDiscoveryGeneration()
      )
    ).toBe(false);
  });

  it("does not let a stale Las Vegas rejection close Addis", () => {
    finishDiscoveryBootstrap("ready");
    resetDiscoveryIdentityForTests();
    publishDiscoveryIdentity(lasVegas);
    const vegasGeneration = getDiscoveryGeneration();
    publishDiscoveryIdentity(addis);
    expect(isInternationalDiscoveryGated(gate, vegasGeneration)).toBe(false);
    expect(internationalDiscoveryClosed()).toBe(false);
    const ethiopia = planDiscoveryRpc({ p_limit: 15 });
    expect(ethiopia.action).toBe("call");
    if (ethiopia.action !== "call") return;
    expect(ethiopia.args.p_discovery_mode).toBe("ethiopia");
  });

  it("does not repeat a rejected international request for another city until revalidation", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    finishDiscoveryBootstrap("ready");
    resetDiscoveryIdentityForTests();
    publishDiscoveryIdentity(lasVegas);
    expect(isInternationalDiscoveryGated(gate, getDiscoveryGeneration())).toBe(true);
    publishDiscoveryIdentity(paris);
    expect(internationalDiscoveryClosed()).toBe(true);
    expect(planDiscoveryRpc({ p_limit: 15 }).action).toBe("closed");
    vi.advanceTimersByTime(INTERNATIONAL_RELEASE_REVALIDATE_MS);
    expect(getInternationalReleaseEpoch()).toBe(1);
    expect(internationalDiscoveryClosed()).toBe(false);
    expect(planDiscoveryRpc({ p_limit: 15 }).action).toBe("call");
    vi.useRealTimers();
  });

  it("keeps the closed release for the same user and drops it for another account", () => {
    __resetSessionOwnershipForTests();
    finishDiscoveryBootstrap("ready");
    resetDiscoveryIdentityForTests();
    applyBootstrapSession("user-a");
    publishDiscoveryIdentity(lasVegas);
    expect(isInternationalDiscoveryGated(gate, getDiscoveryGeneration())).toBe(true);
    applySessionAuthEvent("TOKEN_REFRESHED", "user-a");
    publishDiscoveryIdentity(paris);
    expect(internationalDiscoveryClosed()).toBe(true);
    expect(planDiscoveryRpc({ p_limit: 15 }).action).toBe("closed");
    applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(internationalDiscoveryClosed()).toBe(false);
    expect(planDiscoveryRpc({ p_limit: 15 }).action).toBe("call");
    __resetSessionOwnershipForTests();
  });
});
