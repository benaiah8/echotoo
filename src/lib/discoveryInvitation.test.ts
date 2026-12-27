import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "./supabaseClient";
import { legacyDiscoveryIdentity } from "./discoveryIdentity";
import { planDiscoveryRpc, resetDiscoveryIdentityForTests } from "./discoveryRequest";
import {
  getDiscoveryLocationState,
  markDiscoveryUnresolved,
  notePermission,
  resetDiscoveryLocationForTests,
  setDiscoveryAccount,
  useManualDiscovery,
} from "./discoveryLocation";
import { unresolvedDiscoveryInvitation } from "./discoveryEmpty";
import {
  previewCurrentLocation,
  requestForegroundDiscovery,
  resetForegroundDiscoveryForTests,
} from "./discoveryLocationSelector";

beforeEach(() => {
  resetDiscoveryLocationForTests();
  resetDiscoveryIdentityForTests();
  resetForegroundDiscoveryForTests();
  vi.restoreAllMocks();
});

function placeRow(countryCode: string, name: string, placeId: number) {
  return {
    country_code: countryCode,
    country_confidence: "polygon",
    timezone: countryCode === "ET" ? "Africa/Addis_Ababa" : "Europe/Paris",
    geoname_id: placeId,
    name,
  };
}

function mockResolve(countryCode: string, name: string, placeId: number) {
  vi.spyOn(supabase, "rpc").mockImplementation(((fn: string) => {
    if (fn === "resolve_discovery_location") {
      return Promise.resolve({ data: [placeRow(countryCode, name, placeId)], error: null });
    }
    return Promise.resolve({ data: null, error: null });
  }) as unknown as typeof supabase.rpc);
}

function installGeolocation(
  getCurrentPosition: (success: (position: unknown) => void, error: (failure: { code: number; PERMISSION_DENIED?: number; TIMEOUT?: number }) => void) => void
) {
  const previous = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { geolocation: { getCurrentPosition } },
  });
  return () => {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: previous });
  };
}

function position(latitude: number, longitude: number) {
  return { coords: { latitude, longitude, accuracy: 25 } };
}

describe("first-launch location invitation", () => {
  it("does not show an in-app allow prompt while the OS location dialog is pending", () => {
    markDiscoveryUnresolved();
    const invitation = unresolvedDiscoveryInvitation();
    expect(invitation.title).toBe("Finding your location");
    expect(invitation.primary).toBeUndefined();
    expect(invitation.body).not.toContain("Allow location access");
    expect(planDiscoveryRpc({ p_limit: 12 }).action).toBe("empty");
    expect(legacyDiscoveryIdentity.center).toBeNull();
  });

  it("uses the same invitation for People", () => {
    const people = readFileSync("src/lib/discoveryEmpty.ts", "utf8");
    const unresolved = people.slice(people.indexOf('kind === "unresolved"'), people.indexOf('kind === "browsing"'));
    expect(unresolved).toContain("unresolvedDiscoveryInvitation()");
    expect(unresolved).toContain("invitation.primary");
    expect(unresolved).toContain("invitation.secondary");
    const card = readFileSync("src/components/people/PeopleDeckEmptyCard.tsx", "utf8");
    expect(card).toContain("presentPeopleDiscoveryEmpty");
    expect(card).toContain("subscribeForegroundDiscovery");
  });

  it("starts one foreground read from the allow action and applies that identity", async () => {
    markDiscoveryUnresolved();
    mockResolve("ET", "Addis Ababa", 344979);
    let reads = 0;
    const restore = installGeolocation((success) => {
      reads += 1;
      success(position(9.03, 38.74));
    });
    try {
      const first = requestForegroundDiscovery();
      const second = requestForegroundDiscovery();
      const [applied] = await Promise.all([first, second]);
      expect(reads).toBe(1);
      expect(applied.status).toBe("applied");
      expect(getDiscoveryLocationState().identity.mode).toBe("ethiopia");
      expect(getDiscoveryLocationState().identity.countryCode).toBe("ET");
      expect(getDiscoveryLocationState().source).toBe("automatic");
    } finally {
      restore();
    }
  });

  it("keeps a denied or restricted permission on the city invitation", async () => {
    markDiscoveryUnresolved();
    notePermission("denied");
    let reads = 0;
    const restore = installGeolocation(() => {
      reads += 1;
    });
    try {
      const result = await requestForegroundDiscovery();
      expect(result).toEqual({ status: "failed", reason: "denied" });
      expect(reads).toBe(0);
      const invitation = unresolvedDiscoveryInvitation();
      expect(invitation.body).toBe(
        "Location access is off. Choose a city to discover posts, events and experiences."
      );
      expect(invitation.primary?.label).toBe("Explore another location");
      expect(invitation.secondary).toBeUndefined();
    } finally {
      restore();
    }
  });

  it("remembers a denial from the device and does not ask again", async () => {
    markDiscoveryUnresolved();
    let reads = 0;
    const restore = installGeolocation((_success, error) => {
      reads += 1;
      error({ code: 1, PERMISSION_DENIED: 1 });
    });
    try {
      const denied = await requestForegroundDiscovery();
      expect(denied).toEqual({ status: "failed", reason: "denied" });
      await requestForegroundDiscovery();
      expect(reads).toBe(1);
      expect(getDiscoveryLocationState().permission).toBe("denied");
      expect(unresolvedDiscoveryInvitation().primary?.label).toBe("Explore another location");
      expect(planDiscoveryRpc({ p_limit: 12 }).action).toBe("empty");
    } finally {
      restore();
    }
  });

  it("offers a retry when the device reading times out", async () => {
    markDiscoveryUnresolved();
    let reads = 0;
    const restore = installGeolocation((_success, error) => {
      reads += 1;
      error({ code: 3, TIMEOUT: 3 });
    });
    try {
      await requestForegroundDiscovery();
      const invitation = unresolvedDiscoveryInvitation();
      expect(invitation.body).toContain("too long");
      expect(invitation.primary?.label).toBe("Try again");
      expect(invitation.secondary?.label).toBe("Explore another location");
      await requestForegroundDiscovery();
      expect(reads).toBe(2);
      expect(getDiscoveryLocationState().permission).not.toBe("denied");
    } finally {
      restore();
    }
  });

  it("does not let a late device result replace a newer city", async () => {
    markDiscoveryUnresolved();
    mockResolve("ET", "Addis Ababa", 344979);
    let finish: (position: unknown) => void = () => undefined;
    const restore = installGeolocation((success) => {
      finish = success;
    });
    try {
      const pending = requestForegroundDiscovery();
      useManualDiscovery({
        countryCode: "US",
        latitude: 36.17,
        longitude: -115.14,
        placeId: 5506956,
        timeZone: "America/Los_Angeles",
        label: "Las Vegas",
      });
      finish(position(9.03, 38.74));
      const result = await pending;
      expect(result.status).toBe("superseded");
      expect(getDiscoveryLocationState().source).toBe("manual");
      expect(getDiscoveryLocationState().label).toBe("Las Vegas");
    } finally {
      restore();
    }
  });

  it("does not apply a guest read after the account has changed", async () => {
    markDiscoveryUnresolved();
    mockResolve("FR", "Paris", 2988507);
    let reads = 0;
    let finish: () => void = () => undefined;
    const restore = installGeolocation((success, error) => {
      reads += 1;
      if (reads === 1) {
        finish = () => {
          setDiscoveryAccount("account-b");
          success(position(48.86, 2.35));
        };
        return;
      }
      error({ code: 3, TIMEOUT: 3 });
    });
    try {
      const pending = requestForegroundDiscovery();
      finish();
      const result = await pending;
      expect(result.status).toBe("superseded");
      expect(getDiscoveryLocationState().label).not.toBe("Paris");
      expect(getDiscoveryLocationState().identity.mode).not.toBe("international");
    } finally {
      restore();
    }
  });

  it("applies a confirmed fix outside Ethiopia as that country", async () => {
    markDiscoveryUnresolved();
    mockResolve("FR", "Paris", 2988507);
    const restore = installGeolocation((success) => {
      success(position(48.86, 2.35));
    });
    try {
      const result = await requestForegroundDiscovery();
      expect(result.status).toBe("applied");
      expect(getDiscoveryLocationState().identity.mode).toBe("international");
      expect(getDiscoveryLocationState().identity.countryCode).toBe("FR");
      expect(getDiscoveryLocationState().identity.mode).not.toBe("legacy");
    } finally {
      restore();
    }
  });

  it("does not let a user tap join a hung background location read", async () => {
    markDiscoveryUnresolved();
    mockResolve("ET", "Addis Ababa", 344979);
    let reads = 0;
    const restore = installGeolocation((success) => {
      reads += 1;
      if (reads === 1) return;
      success(position(9.03, 38.74));
    });
    try {
      const hung = previewCurrentLocation();
      const result = await requestForegroundDiscovery();
      expect(reads).toBe(2);
      expect(result.status).toBe("applied");
      void hung;
    } finally {
      restore();
    }
  });

  it("times out a granted location read that never returns", async () => {
    vi.useFakeTimers();
    markDiscoveryUnresolved();
    notePermission("granted");
    const restore = installGeolocation(() => undefined);
    try {
      const pending = requestForegroundDiscovery();
      await vi.advanceTimersByTimeAsync(10_000);
      const result = await pending;
      expect(result).toEqual({ status: "failed", reason: "timeout" });
    } finally {
      restore();
      vi.useRealTimers();
    }
  });

  it("does not time out while location permission is still undecided", async () => {
    vi.useFakeTimers();
    markDiscoveryUnresolved();
    let finish: ((position: unknown) => void) | undefined;
    mockResolve("ET", "Addis Ababa", 344979);
    const restore = installGeolocation((success) => {
      finish = success;
    });
    try {
      const pending = requestForegroundDiscovery();
      await vi.advanceTimersByTimeAsync(10_000);
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);
      finish?.(position(9.03, 38.74));
      await expect(pending).resolves.toMatchObject({ status: "applied" });
    } finally {
      restore();
      vi.useRealTimers();
    }
  });

  it("settles a hung city lookup instead of leaving Current Location pending", async () => {
    vi.useFakeTimers();
    markDiscoveryUnresolved();
    vi.spyOn(supabase, "rpc").mockImplementation((() => new Promise(() => undefined)) as unknown as typeof supabase.rpc);
    const restore = installGeolocation((success) => {
      success(position(9.03, 38.74));
    });
    try {
      const pending = requestForegroundDiscovery();
      await vi.advanceTimersByTimeAsync(10_000);
      const result = await pending;
      expect(result).toEqual({ status: "failed", reason: "network" });
    } finally {
      restore();
      vi.useRealTimers();
    }
  });

  it("keeps the location editor off the first invitation", () => {
    const initial = readFileSync("src/lib/discoveryInitialLocation.ts", "utf8");
    const empty = readFileSync("src/components/discovery/DiscoveryBrowseEmpty.tsx", "utf8");
    expect(initial).not.toContain("openDiscoveryLocationSheet");
    expect(empty).toContain("unresolvedDiscoveryInvitation");
    expect(empty).not.toContain("Use current location");
    expect(empty).not.toContain("Choose a location");
  });
});
