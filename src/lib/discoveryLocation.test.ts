import { beforeEach, describe, expect, it } from "vitest";
import {
  GEOGRAPHIC_DISCOVERY_RPC_ENABLED,
  cursorForActiveDiscovery,
  discoveryRequestScope,
  planDiscoveryRpc,
  publishDiscoveryIdentity,
  rememberDiscoveryCursor,
  resetDiscoveryIdentityForTests,
  subscribeDiscoveryIdentity,
} from "./discoveryRequest";
import { legacyDiscoveryIdentity } from "./discoveryIdentity";
import { dataCache } from "./dataCache";
import { refreshForegroundDiscovery } from "./discoveryLocationSelector";
import {
  applyDeviceFix,
  attachDiscoveryLifecycle,
  attemptIsDue,
  beginAutomaticDiscovery,
  getDiscoveryLocationState,
  haversineMeters,
  decideInitialDiscovery,
  markDiscoveryUnresolved,
  noteOffline,
  notePermission,
  readDevicePermission,
  requestDeviceFix,
  setStartupLocationFixForTests,
  settleUnresolvedDiscovery,
  resetDiscoveryLocationForTests,
  setDiscoveryAccount,
  setDiscoveryStorageForTests,
  shouldAcceptResolvedFix,
  useManualDiscovery,
  LOCATION_ATTEMPT_INTERVAL_MS,
  MEANINGFUL_MOVEMENT_METERS,
  type DeviceFix,
} from "./discoveryLocation";

const addis = {
  latitude: 9.03,
  longitude: 38.74,
  accuracyMeters: 40,
  capturedAt: 1_000,
} satisfies DeviceFix;

function unitedStates(latitude: number): DeviceFix {
  return {
    latitude,
    longitude: -115.14,
    accuracyMeters: 30,
    capturedAt: 2_000,
  };
}

beforeEach(() => {
  setDiscoveryStorageForTests(null);
  resetDiscoveryLocationForTests();
  resetDiscoveryIdentityForTests();
});

describe("discovery location lifecycle", () => {
  it("shares one device read across concurrent callers", async () => {
    beginAutomaticDiscovery();
    let reads = 0;
    const read = () => {
      reads += 1;
      return Promise.resolve(addis);
    };
    const [first, second] = await Promise.all([
      requestDeviceFix(read, 10_000),
      requestDeviceFix(read, 10_000),
    ]);
    expect(first).toEqual(addis);
    expect(second).toEqual(addis);
    expect(reads).toBe(1);
  });

  it("does not read GPS for a tab change or while legacy discovery is active", () => {
    let reads = 0;
    const stop = attachDiscoveryLifecycle({
      readFix: async () => {
        reads += 1;
        return addis;
      },
      subscribeResume: () => () => undefined,
    });
    expect(reads).toBe(0);
    stop();
  });

  it("applies a foreground resume through one callback and skips a denied automatic read", () => {
    let resumes = 0;
    let reads = 0;
    let resume: () => void = () => undefined;
    const stop = attachDiscoveryLifecycle({
      readFix: async () => {
        reads += 1;
        return addis;
      },
      onForeground: () => {
        resumes += 1;
      },
      subscribeResume: (onResume) => {
        resume = onResume;
        return () => undefined;
      },
    });
    resume();
    expect(resumes).toBe(1);
    expect(reads).toBe(0);
    stop();

    beginAutomaticDiscovery();
    notePermission("denied");
    let deniedReads = 0;
    return requestDeviceFix(async () => {
      deniedReads += 1;
      return addis;
    }, Date.now()).then((fix) => {
      expect(fix).toBeNull();
      expect(deniedReads).toBe(0);
    });
  });

  it("does not start another foreground read for a manual city, a denial, or a recent fix", async () => {
    let reads = 0;
    const previous = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        geolocation: {
          getCurrentPosition: (_success: unknown, error: (failure: { code: number }) => void) => {
            reads += 1;
            error({ code: 2 });
          },
        },
      },
    });
    try {
    const manual = useManualDiscovery({
      countryCode: "US",
      latitude: 36.17,
      longitude: -115.14,
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
      label: "Las Vegas",
    });
    await refreshForegroundDiscovery();
    expect(getDiscoveryLocationState().identity).toEqual(manual.identity);

    resetDiscoveryLocationForTests();
    beginAutomaticDiscovery();
    notePermission("denied");
    await refreshForegroundDiscovery();
    expect(getDiscoveryLocationState().permission).toBe("denied");
    expect(getDiscoveryLocationState().identity.mode).toBe("legacy");

    resetDiscoveryLocationForTests();
    beginAutomaticDiscovery();
    const saved = applyDeviceFix(
      { ...addis, capturedAt: Date.now() },
      { countryCode: "ET", confidence: "polygon", timeZone: "Africa/Addis_Ababa", placeId: 344979, label: "Addis Ababa" }
    );
    await refreshForegroundDiscovery();
    expect(getDiscoveryLocationState().identity).toEqual(saved.identity);
    expect(getDiscoveryLocationState().lastAttemptAt).toBe(saved.lastAttemptAt);
    expect(reads).toBe(0);
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: previous });
    }
  });

  it("keeps Ethiopian discovery when permission is denied", () => {
    beginAutomaticDiscovery();
    notePermission("denied");
    const plan = planDiscoveryRpc({ p_limit: 20 });
    expect(plan.action).toBe("call");
    if (plan.action === "call") expect(plan.args).toEqual({ p_limit: 20 });
  });

  it("ignores a stale inaccurate reading and accepts a real move", () => {
    beginAutomaticDiscovery();
    applyDeviceFix(addis, {
      countryCode: "ET",
      confidence: "polygon",
      timeZone: "Africa/Addis_Ababa",
      placeId: 344979,
      label: "Addis Ababa",
    });
    const stale = applyDeviceFix(
      { ...unitedStates(36.17), accuracyMeters: 5_000 },
      { countryCode: "US", confidence: "polygon", timeZone: "America/Los_Angeles", placeId: 1, label: "Las Vegas" }
    );
    expect(stale.identity.mode).toBe("ethiopia");
    const traveled = applyDeviceFix(unitedStates(36.17), {
      countryCode: "US",
      confidence: "polygon",
      timeZone: "America/Los_Angeles",
      placeId: 5506956,
      label: "Las Vegas",
    });
    expect(traveled.identity.mode).toBe("international");
    expect(traveled.identity.countryCode).toBe("US");
    expect(
      haversineMeters(addis, unitedStates(36.17))
    ).toBeGreaterThan(MEANINGFUL_MOVEMENT_METERS);
  });

  it("lets a manual city override later device movement", () => {
    beginAutomaticDiscovery();
    applyDeviceFix(addis, {
      countryCode: "ET",
      confidence: "polygon",
      timeZone: "Africa/Addis_Ababa",
      placeId: 344979,
      label: "Addis Ababa",
    });
    const manual = useManualDiscovery({
      countryCode: "US",
      latitude: 36.171,
      longitude: -115.139,
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
      label: "Las Vegas",
    });
    const after = applyDeviceFix(
      { ...addis, capturedAt: 9_000 },
      { countryCode: "ET", confidence: "polygon", timeZone: "Africa/Addis_Ababa", placeId: 344979, label: "Addis Ababa" }
    );
    expect(after.identity).toEqual(manual.identity);
    expect(after.source).toBe("manual");
  });

  it("does not request a fix while offline and resumes when due", async () => {
    beginAutomaticDiscovery();
    noteOffline(true);
    let reads = 0;
    await requestDeviceFix(async () => {
      reads += 1;
      return addis;
    }, 1_000);
    expect(reads).toBe(0);
    noteOffline(false);
    expect(attemptIsDue(1_000 + LOCATION_ATTEMPT_INTERVAL_MS, 1_000)).toBe(true);
  });

  it("drops a cursor after the identity changes and keeps legacy RPC arguments empty", () => {
    expect(GEOGRAPHIC_DISCOVERY_RPC_ENABLED).toBe(false);
    rememberDiscoveryCursor("group_up");
    expect(cursorForActiveDiscovery("group_up", "page-1")).toBe("page-1");
    publishDiscoveryIdentity({
      ...legacyDiscoveryIdentity,
      mode: "international",
      countryCode: "US",
      center: { latitude: 36.17, longitude: -115.14 },
      radiusMeters: 50000,
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
    });
    expect(cursorForActiveDiscovery("group_up", "page-1")).toBeNull();
    expect(planDiscoveryRpc({ p_limit: 20 }).action).toBe("empty");
    const ethiopia = discoveryRequestScope();
    publishDiscoveryIdentity({
      ...legacyDiscoveryIdentity,
      mode: "ethiopia",
      countryCode: "ET",
      center: { latitude: 9.03, longitude: 38.74 },
      radiusMeters: 50000,
      placeId: 344979,
      timeZone: "Africa/Addis_Ababa",
    });
    expect(discoveryRequestScope()).not.toBe(ethiopia);
    expect(dataCache.generateFeedKey({ type: "all" })).not.toContain(
      "1|legacy|"
    );
    resetDiscoveryIdentityForTests();
    expect(dataCache.generateFeedKey({ type: "all" })).not.toContain("|ethiopia|");
    expect(planDiscoveryRpc({ p_search: "coffee" })).toEqual({
      action: "call",
      args: { p_search: "coffee" },
    });
  });

  it("keeps a chosen city when GPS permission is denied", () => {
    const manual = useManualDiscovery({
      countryCode: "US",
      latitude: 36.17,
      longitude: -115.14,
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
      label: "Las Vegas",
    });
    notePermission("denied");
    expect(getDiscoveryLocationState().identity).toEqual(manual.identity);
    expect(getDiscoveryLocationState().source).toBe("manual");
    expect(getDiscoveryLocationState().basis).toBe("chosen");
  });

  it("requests the first automatic fix without waiting for resume", async () => {
    beginAutomaticDiscovery();
    let reads = 0;
    await requestDeviceFix(async () => {
      reads += 1;
      return addis;
    }, 5_000);
    await requestDeviceFix(
      async () => {
        reads += 1;
        return addis;
      },
      5_000,
      { force: true }
    );
    expect(reads).toBe(2);
  });

  it("does not change country on a coastal reading, and does accept a short confident crossing", () => {
    beginAutomaticDiscovery();
    applyDeviceFix(addis, {
      countryCode: "ET",
      confidence: "polygon",
      timeZone: "Africa/Addis_Ababa",
      placeId: 344979,
      label: "Addis Ababa",
    });
    const coastal = applyDeviceFix(
      { latitude: 9.05, longitude: 38.76, accuracyMeters: 40, capturedAt: 3_000 },
      { countryCode: "DJ", confidence: "coast", timeZone: "Africa/Djibouti", placeId: 2, label: "Djibouti" }
    );
    expect(coastal.identity.countryCode).toBe("ET");
    const current = getDiscoveryLocationState().identity;
    expect(
      shouldAcceptResolvedFix(
        current,
        addis,
        { latitude: 9.04, longitude: 38.75, accuracyMeters: 30, capturedAt: 4_000 },
        { countryCode: "DJ", confidence: "polygon", timeZone: "Africa/Djibouti", placeId: 2, label: "Djibouti" }
      )
    ).toBe("apply");
  });

  it("restores a confirmed city before resolving, and resolves only a granted device", () => {
    expect(decideInitialDiscovery({ confirmed: true, permission: "granted" })).toBe("restore");
    expect(decideInitialDiscovery({ confirmed: false, permission: "granted" })).toBe("resolve");
    expect(decideInitialDiscovery({ confirmed: false, permission: "unknown" })).toBe("resolve");
    expect(decideInitialDiscovery({ confirmed: false, permission: "prompt" })).toBe("resolve");
    expect(decideInitialDiscovery({ confirmed: false, permission: "denied" })).toBe("fallback");
  });

  it("adopts a granted device country and leaves denial or failure unresolved", async () => {
    let reads = 0;
    setStartupLocationFixForTests(async () => {
      reads += 1;
      return {
        ok: true,
        fix: unitedStates(36.17),
        resolved: {
          countryCode: "US",
          confidence: "polygon",
          timeZone: "America/Los_Angeles",
          placeId: 5506956,
          label: "Las Vegas",
        },
      };
    });
    notePermission("granted");
    await settleUnresolvedDiscovery(0);
    expect(reads).toBe(1);
    expect(getDiscoveryLocationState().identity.countryCode).toBe("US");
    expect(getDiscoveryLocationState().identity.mode).toBe("international");

    resetDiscoveryLocationForTests();
    setStartupLocationFixForTests(async () => {
      reads += 1;
      return { ok: false, reason: "timeout" };
    });
    notePermission("granted");
    await settleUnresolvedDiscovery(0);
    expect(getDiscoveryLocationState().identity.mode).toBe("legacy");
    expect(planDiscoveryRpc({ p_limit: 12 }).action).not.toBe("empty");

    resetDiscoveryLocationForTests();
    notePermission("denied");
    await settleUnresolvedDiscovery(0);
    expect(reads).toBe(2);
    expect(getDiscoveryLocationState().permission).toBe("denied");
    expect(getDiscoveryLocationState().identity.mode).toBe("legacy");
  });

  it("does not replace a manual city or prompt again after the system denies location", async () => {
    const manual = useManualDiscovery({
      countryCode: "US",
      latitude: 36.17,
      longitude: -115.14,
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
      label: "Las Vegas",
    });
    notePermission("granted");
    let reads = 0;
    setStartupLocationFixForTests(async () => {
      reads += 1;
      return { ok: false, reason: "timeout" };
    });
    await settleUnresolvedDiscovery(0);
    expect(reads).toBe(0);
    expect(getDiscoveryLocationState().identity).toEqual(manual.identity);

    resetDiscoveryLocationForTests();
    const previous = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        permissions: {
          query: async () => ({ state: "denied" }),
        },
        geolocation: {
          getCurrentPosition: () => {
            reads += 1;
          },
        },
      },
    });
    try {
      expect(await readDevicePermission()).toBe("denied");
      await settleUnresolvedDiscovery(0);
      expect(reads).toBe(0);
      expect(getDiscoveryLocationState().permission).toBe("denied");
      expect(getDiscoveryLocationState().identity.mode).toBe("legacy");
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: previous });
    }
  });

  it("asks the OS on first launch when permission is still unknown", async () => {
    let reads = 0;
    setStartupLocationFixForTests(async () => {
      reads += 1;
      return {
        ok: true,
        fix: unitedStates(36.17),
        resolved: {
          countryCode: "US",
          confidence: "polygon",
          timeZone: "America/Los_Angeles",
          placeId: 5506956,
          label: "Las Vegas",
        },
      };
    });
    await settleUnresolvedDiscovery(0);
    expect(reads).toBe(1);
    expect(getDiscoveryLocationState().identity.countryCode).toBe("US");
  });

  it("keeps a denied first reading from blocking the feed", async () => {
    notePermission("denied");
    await settleUnresolvedDiscovery(0);
    expect(getDiscoveryLocationState().permission).toBe("denied");
    expect(getDiscoveryLocationState().identity.mode).toBe("legacy");
    expect(planDiscoveryRpc({ p_limit: 12 }).action).toBe("call");
  });

  it("keeps a granted location permission after login and does not treat iOS prompt as a new ask", async () => {
    const memory = new Map<string, string>();
    setDiscoveryStorageForTests({
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => {
        memory.set(key, value);
      },
      removeItem: (key) => {
        memory.delete(key);
      },
    });
    const previous = globalThis.navigator;
    try {
      setDiscoveryAccount(null);
      notePermission("granted");
      expect(getDiscoveryLocationState().permission).toBe("granted");

      setDiscoveryAccount("account-after-login");
      expect(getDiscoveryLocationState().permission).toBe("granted");
      expect(decideInitialDiscovery({
        confirmed: false,
        permission: getDiscoveryLocationState().permission,
      })).toBe("resolve");

      // iOS WKWebView: Permissions API missing or stuck on "prompt".
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          permissions: {
            query: async () => ({ state: "prompt" }),
          },
        },
      });
      expect(await readDevicePermission()).toBe("granted");

      // Android WebView: Permissions API reports the existing grant.
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          permissions: {
            query: async () => ({ state: "granted" }),
          },
        },
      });
      expect(await readDevicePermission()).toBe("granted");
      expect(getDiscoveryLocationState().permission).toBe("granted");
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: previous,
      });
      setDiscoveryStorageForTests(null);
    }
  });

  it("stores each account separately and restores the last confirmed place", () => {
    const memory = new Map<string, string>();
    setDiscoveryStorageForTests({
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => {
        memory.set(key, value);
      },
      removeItem: (key) => {
        memory.delete(key);
      },
    });
    setDiscoveryAccount("account-a");
    useManualDiscovery({
      countryCode: "US",
      latitude: 40.71,
      longitude: -74.01,
      placeId: 5128581,
      timeZone: "America/New_York",
      label: "New York",
    });
    setDiscoveryAccount("account-b");
    expect(getDiscoveryLocationState().identity.mode).toBe("legacy");
    setDiscoveryAccount(null);
    expect(getDiscoveryLocationState().identity.mode).toBe("legacy");
    setDiscoveryAccount("account-a");
    expect(getDiscoveryLocationState().label).toBe("New York");
    setDiscoveryStorageForTests(null);
  });

  it("publishes one identity change for one applied place", () => {
    let events = 0;
    const stop = subscribeDiscoveryIdentity(() => {
      events += 1;
    });
    useManualDiscovery({
      countryCode: "US",
      latitude: 40.712,
      longitude: -74.006,
      placeId: 5128581,
      timeZone: "America/New_York",
      label: "New York",
      radiusMeters: 25000,
    });
    useManualDiscovery({
      countryCode: "US",
      latitude: 40.713,
      longitude: -74.007,
      placeId: 5128581,
      timeZone: "America/New_York",
      label: "New York",
      radiusMeters: 25000,
    });
    expect(events).toBe(1);
    expect(getDiscoveryLocationState().identity.center).toEqual({
      latitude: 40.71,
      longitude: -74.01,
    });
    stop();
  });
});
