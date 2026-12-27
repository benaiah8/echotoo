import { beforeEach, describe, expect, it, vi } from "vitest";
import { discoveryCacheKey } from "./discoveryIdentity";
import {
  applyDeviceFix,
  beginAutomaticDiscovery,
  getDiscoveryLocationState,
  notePermission,
  readDiscoveryPreferenceStamp,
  resetDiscoveryLocationForTests,
  setDiscoveryAccount,
  setDiscoveryStorageForTests,
  useManualDiscovery,
} from "./discoveryLocation";
import {
  commitDiscoverySelection,
  refreshForegroundDiscovery,
  selectDiscoveryCity,
  type DiscoveryCityChoice,
} from "./discoveryLocationSelector";
import {
  pendingDiscoveryPreferenceWrite,
  setDiscoveryPreferenceWritesForTests,
} from "./discoveryPreferenceSync";
import {
  decidePreferenceRecovery,
  classifyPreferenceWriteError,
  storedPreferenceMatchesIntent,
  type PreferenceIntent,
  type PreferenceWriteTicket,
} from "./discoveryPreferenceWrite";
import { getDiscoveryGeneration } from "./discoveryRequest";
import {
  __resetSessionOwnershipForTests,
  applySessionAuthEvent,
} from "./sessionOwnership";

const rpc = vi.fn();

vi.mock("./supabaseClient", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

vi.mock("./featureFlags", async () => {
  const actual = await vi.importActual<typeof import("./featureFlags")>("./featureFlags");
  return {
    ...actual,
    GEOGRAPHIC_PRIVATE_CLIENT_ENABLED: true,
  };
});

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
    removeItem: (key: string) => {
      items.delete(key);
    },
  };
}

const paris: DiscoveryCityChoice = {
  geonameId: 2988507,
  name: "Paris",
  admin1Name: "Ile-de-France",
  countryCode: "FR",
  countryName: "France",
  timeZone: "Europe/Paris",
  latitude: 48.86,
  longitude: 2.35,
  matchedName: null,
};

const lyon: DiscoveryCityChoice = {
  ...paris,
  geonameId: 2996944,
  name: "Lyon",
  latitude: 45.75,
  longitude: 4.85,
};

function storedRow(input: {
  mode: "manual" | "auto";
  placeId: number;
  name: string;
  radius: number;
  updatedAt: string;
  latitude?: number;
  longitude?: number;
  countryCode?: string;
}) {
  return {
    origin: "chosen",
    mode: input.mode,
    country_code: input.countryCode ?? "FR",
    place_id: input.placeId,
    radius_m: input.radius,
    timezone: "Europe/Paris",
    latitude: input.latitude ?? 48.86,
    longitude: input.longitude ?? 2.35,
    updated_at: input.updatedAt,
    place_name: input.name,
  };
}

function sets() {
  return rpc.mock.calls.filter((call) => call[0] === "set_my_discovery_preference");
}

  beforeEach(async () => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  __resetSessionOwnershipForTests();
  setDiscoveryStorageForTests(memoryStorage());
  resetDiscoveryLocationForTests();
  setDiscoveryPreferenceWritesForTests(true);
  applySessionAuthEvent("SIGNED_IN", "account-a");
  setDiscoveryAccount("account-a");
  await vi.waitFor(() =>
    expect(rpc.mock.calls.some((call) => call[0] === "get_my_discovery_preference")).toBe(true)
  );
  rpc.mockClear();
});

describe("preference write ordering", () => {
  it("ignores a late Paris acknowledgment after Lyon is chosen", async () => {
    let releaseParis: (value: unknown) => void = () => undefined;
    rpc.mockImplementation((name: string) => {
      if (name === "set_my_discovery_preference") {
        return new Promise((resolve) => {
          releaseParis = resolve;
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    const first = selectDiscoveryCity(paris);
    await vi.waitFor(() => expect(sets().length).toBe(1));
    expect(sets()[0][1].p_place_id).toBe(paris.geonameId);
    const second = selectDiscoveryCity(lyon);
    rpc.mockImplementation((name: string) => {
      if (name === "set_my_discovery_preference") {
        return Promise.resolve({
          data: storedRow({
            mode: "manual",
            placeId: lyon.geonameId,
            name: "Lyon",
            radius: 50000,
            updatedAt: "2026-12-17T00:02:00.000Z",
          }),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    releaseParis({
      data: storedRow({
        mode: "manual",
        placeId: paris.geonameId,
        name: "Paris",
        radius: 50000,
        updatedAt: "2026-12-17T00:01:00.000Z",
      }),
      error: null,
    });
    await first;
    await second;
    await pendingDiscoveryPreferenceWrite();
    expect(getDiscoveryLocationState().label).toContain("Lyon");
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
    expect(readDiscoveryPreferenceStamp().serverUpdatedAt).toBe("2026-12-17T00:02:00.000Z");
    const writes = sets();
    expect(writes[writes.length - 1]?.[1].p_place_id).toBe(lyon.geonameId);
    expect(sets().filter((call) => call[1].p_place_id === paris.geonameId)).toHaveLength(1);
  });

  it("does not send a newer write until a timed-out older RPC actually settles", async () => {
    vi.useFakeTimers();
    let releaseParis: (value: unknown) => void = () => undefined;
    rpc.mockImplementation((name: string, args?: { p_place_id?: number }) => {
      if (name === "set_my_discovery_preference" && args?.p_place_id === paris.geonameId) {
        return new Promise((resolve) => {
          releaseParis = resolve;
        });
      }
      if (name === "set_my_discovery_preference") {
        return Promise.resolve({
          data: storedRow({
            mode: "manual",
            placeId: lyon.geonameId,
            name: "Lyon",
            radius: 50000,
            updatedAt: "2026-12-17T00:12:00.000Z",
            latitude: 45.75,
            longitude: 4.85,
          }),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    try {
      const first = selectDiscoveryCity(paris);
      await vi.waitFor(() => expect(sets().length).toBe(1));
      const second = selectDiscoveryCity(lyon);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(sets().filter((call) => call[1].p_place_id === lyon.geonameId)).toHaveLength(0);
      expect(getDiscoveryLocationState().label).toContain("Lyon");
      releaseParis({
        data: storedRow({
          mode: "manual",
          placeId: paris.geonameId,
          name: "Paris",
          radius: 50000,
          updatedAt: "2026-12-17T00:11:00.000Z",
        }),
        error: null,
      });
      await first;
      await second;
      await pendingDiscoveryPreferenceWrite();
      expect(getDiscoveryLocationState().label).toContain("Lyon");
      expect(sets()[sets().length - 1]?.[1].p_place_id).toBe(lyon.geonameId);
      expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends only the latest of several rapid radius changes", async () => {
    rpc.mockResolvedValue({
      data: storedRow({
        mode: "manual",
        placeId: paris.geonameId,
        name: "Paris",
        radius: 20000,
        updatedAt: "2026-12-17T00:03:00.000Z",
      }),
      error: null,
    });
    await selectDiscoveryCity(paris, 50000);
    await pendingDiscoveryPreferenceWrite();
    const first = commitDiscoverySelection({
      mode: "manual",
      city: null,
      radiusMeters: 10000,
      deviceFix: null,
      resolved: null,
    });
    const second = commitDiscoverySelection({
      mode: "manual",
      city: null,
      radiusMeters: 20000,
      deviceFix: null,
      resolved: null,
    });
    const third = commitDiscoverySelection({
      mode: "manual",
      city: null,
      radiusMeters: 30000,
      deviceFix: null,
      resolved: null,
    });
    await Promise.all([first, second, third]);
    await pendingDiscoveryPreferenceWrite();
    const radiusWrites = sets().filter((call) => call[1].p_place_id === paris.geonameId);
    const afterCity = radiusWrites.slice(1);
    expect(afterCity).toHaveLength(1);
    expect(afterCity[0][1].p_radius_m).toBe(30000);
    expect(getDiscoveryLocationState().identity.radiusMeters).toBe(30000);
  });

  it("sends the newest choice after eight superseded writes", async () => {
    let writes = 0;
    rpc.mockImplementation((name: string) => {
      if (name !== "set_my_discovery_preference") {
        return Promise.resolve({ data: null, error: null });
      }
      writes += 1;
      if (writes < 9) {
        useManualDiscovery({
          countryCode: "FR",
          latitude: 48.86,
          longitude: 2.35,
          placeId: 1000 + writes,
          timeZone: "Europe/Paris",
          label: `Place ${1000 + writes}`,
          radiusMeters: 50000,
        });
      }
      return Promise.resolve({
        data: storedRow({
          mode: "manual",
          placeId: 1000 + writes,
          name: `Place ${1000 + writes}`,
          radius: 50000,
          updatedAt: "2026-12-17T00:04:00.000Z",
        }),
        error: null,
      });
    });
    await selectDiscoveryCity(paris);
    await pendingDiscoveryPreferenceWrite();
    expect(sets()).toHaveLength(9);
    expect(sets()[8][1].p_place_id).toBe(1008);
    expect(getDiscoveryLocationState().label).toContain("Place 1008");
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
  });

  it("retries an ambiguous failure once and then stops", async () => {
    let attempts = 0;
    rpc.mockImplementation((name: string) => {
      if (name !== "set_my_discovery_preference") {
        return Promise.resolve({ data: null, error: null });
      }
      attempts += 1;
      if (attempts === 1) return Promise.reject(new Error("Failed to fetch"));
      return Promise.resolve({
        data: storedRow({
          mode: "manual",
          placeId: paris.geonameId,
          name: "Paris",
          radius: 50000,
          updatedAt: "2026-12-17T00:04:00.000Z",
        }),
        error: null,
      });
    });
    await selectDiscoveryCity(paris);
    await pendingDiscoveryPreferenceWrite();
    expect(attempts).toBe(2);
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
  });

  it("acknowledges a lost response when the server already has the choice", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "set_my_discovery_preference") {
        return Promise.reject(new Error("Failed to fetch"));
      }
      return Promise.resolve({
        data: storedRow({
          mode: "manual",
          placeId: paris.geonameId,
          name: "Paris",
          radius: 50000,
          updatedAt: "2026-12-17T00:05:00.000Z",
        }),
        error: null,
      });
    });
    await selectDiscoveryCity(paris);
    await pendingDiscoveryPreferenceWrite();
    expect(sets()).toHaveLength(1);
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
    expect(readDiscoveryPreferenceStamp().serverUpdatedAt).toBe("2026-12-17T00:05:00.000Z");
    expect(getDiscoveryLocationState().label).toContain("Paris");
  });

  it("adopts a newer choice from another device instead of rewriting it", async () => {
    useManualDiscovery(
      {
        countryCode: "FR",
        latitude: 48.86,
        longitude: 2.35,
        placeId: paris.geonameId,
        timeZone: "Europe/Paris",
        label: "Paris",
        radiusMeters: 50000,
      },
      { fromServer: true, serverUpdatedAt: "2026-12-17T00:05:00.000Z" }
    );
    rpc.mockResolvedValue({
      data: storedRow({
        mode: "manual",
        placeId: lyon.geonameId,
        name: "Lyon",
        radius: 20000,
        updatedAt: "2026-12-17T00:06:00.000Z",
        latitude: 45.75,
        longitude: 4.85,
      }),
      error: null,
    });
    const { reconcileDiscoveryPreferenceOnResume } = await import("./discoveryLocation");
    await reconcileDiscoveryPreferenceOnResume();
    expect(sets()).toHaveLength(0);
    expect(getDiscoveryLocationState().label).toContain("Lyon");
    expect(getDiscoveryLocationState().identity.radiusMeters).toBe(20000);
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
  });

  it("drops an in-flight write when the account changes and keeps a token refresh", async () => {
    let release: (value: unknown) => void = () => undefined;
    rpc.mockImplementation((name: string) => {
      if (name === "set_my_discovery_preference") {
        return new Promise((resolve) => {
          release = resolve;
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    const writing = selectDiscoveryCity(paris);
    void writing;
    await vi.waitFor(() => expect(sets().length).toBe(1));
    applySessionAuthEvent("TOKEN_REFRESHED", "account-a");
    setDiscoveryAccount("account-a");
    release({
      data: storedRow({
        mode: "manual",
        placeId: paris.geonameId,
        name: "Paris",
        radius: 50000,
        updatedAt: "2026-12-17T00:07:00.000Z",
      }),
      error: null,
    });
    await writing;
    await pendingDiscoveryPreferenceWrite();
    expect(getDiscoveryLocationState().label).toContain("Paris");
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);

    let releaseNext: (value: unknown) => void = () => undefined;
    rpc.mockImplementation((name: string) => {
      if (name === "set_my_discovery_preference") {
        return new Promise((resolve) => {
          releaseNext = resolve;
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    const next = selectDiscoveryCity(lyon);
    await vi.waitFor(() => expect(sets().length).toBe(2));
    applySessionAuthEvent("SIGNED_IN", "account-b");
    setDiscoveryAccount("account-b");
    releaseNext({
      data: storedRow({
        mode: "manual",
        placeId: lyon.geonameId,
        name: "Lyon",
        radius: 50000,
        updatedAt: "2026-12-17T00:08:00.000Z",
      }),
      error: null,
    });
    await next;
    await pendingDiscoveryPreferenceWrite();
    expect(getDiscoveryLocationState().label ?? "").not.toContain("Lyon");
    expect(readDiscoveryPreferenceStamp().choicePending).not.toBe(true);
  });
});

describe("automatic preference", () => {
  const fix = {
    latitude: 9.03,
    longitude: 38.74,
    accuracyMeters: 20,
    capturedAt: Date.now(),
  };
  const resolved = {
    countryCode: "ET",
    confidence: "polygon" as const,
    timeZone: "Africa/Addis_Ababa",
    placeId: 344979,
    label: "Addis Ababa",
  };

  it("persists automatic mode once and does not write later GPS fixes", async () => {
    rpc.mockResolvedValue({
      data: storedRow({
        mode: "auto",
        placeId: 344979,
        name: "Addis Ababa",
        radius: 50000,
        updatedAt: "2026-12-17T00:09:00.000Z",
        countryCode: "ET",
        latitude: 9.03,
        longitude: 38.74,
      }),
      error: null,
    });
    await commitDiscoverySelection({
      mode: "automatic",
      city: null,
      radiusMeters: 50000,
      deviceFix: fix,
      resolved,
    });
    await pendingDiscoveryPreferenceWrite();
    expect(sets()).toHaveLength(1);
    expect(sets()[0][1].p_mode).toBe("auto");
    expect(sets()[0][1].p_radius_m).toBe(50000);
    const generation = getDiscoveryGeneration();
    applyDeviceFix(
      { ...fix, latitude: 9.034, capturedAt: Date.now() },
      resolved
    );
    await refreshForegroundDiscovery();
    expect(sets()).toHaveLength(1);
    expect(getDiscoveryLocationState().source).toBe("automatic");
    expect(getDiscoveryGeneration()).toBe(generation);
    await commitDiscoverySelection({
      mode: "automatic",
      city: null,
      radiusMeters: 20000,
      deviceFix: null,
      resolved: null,
    });
    await pendingDiscoveryPreferenceWrite();
    expect(sets()).toHaveLength(2);
    expect(sets()[1][1].p_mode).toBe("auto");
    expect(sets()[1][1].p_radius_m).toBe(20000);
    expect(getDiscoveryLocationState().identity.radiusMeters).toBe(20000);
  });

  it("keeps this device's fix when another automatic device stored a different center", async () => {
    beginAutomaticDiscovery();
    applyDeviceFix(fix, resolved);
    const ownKey = discoveryCacheKey(getDiscoveryLocationState().identity);
    rpc.mockResolvedValue({
      data: storedRow({
        mode: "auto",
        placeId: 5506956,
        name: "Las Vegas",
        radius: 20000,
        updatedAt: "2026-12-17T00:10:00.000Z",
        countryCode: "US",
        latitude: 36.17,
        longitude: -115.14,
      }),
      error: null,
    });
    const { reconcileDiscoveryPreferenceOnResume } = await import("./discoveryLocation");
    await reconcileDiscoveryPreferenceOnResume();
    expect(sets()).toHaveLength(0);
    expect(getDiscoveryLocationState().source).toBe("automatic");
    expect(getDiscoveryLocationState().identity.countryCode).toBe("ET");
    expect(getDiscoveryLocationState().identity.radiusMeters).toBe(20000);
    expect(discoveryCacheKey(getDiscoveryLocationState().identity)).not.toBe(ownKey);
  });

  it("does not let GPS replace a manual preference restored from the server", async () => {
    rpc.mockResolvedValue({
      data: storedRow({
        mode: "manual",
        placeId: paris.geonameId,
        name: "Paris",
        radius: 25000,
        updatedAt: "2026-12-17T00:11:00.000Z",
      }),
      error: null,
    });
    const { reconcileDiscoveryPreferenceOnResume } = await import("./discoveryLocation");
    await reconcileDiscoveryPreferenceOnResume();
    await refreshForegroundDiscovery();
    expect(getDiscoveryLocationState().source).toBe("manual");
    expect(getDiscoveryLocationState().label).toContain("Paris");
    expect(sets()).toHaveLength(0);
  });

  it("does not write when location permission is denied", async () => {
    notePermission("denied");
    await refreshForegroundDiscovery();
    expect(sets()).toHaveLength(0);
    expect(getDiscoveryLocationState().permission).toBe("denied");
  });
});

describe("preference recovery decisions", () => {
  const intent: PreferenceIntent = {
    mode: "manual",
    countryCode: "FR",
    placeId: paris.geonameId,
    latitude: 48.86,
    longitude: 2.35,
    radiusMeters: 50000,
    timeZone: "Europe/Paris",
  };
  const ticket: PreferenceWriteTicket = {
    accountId: "account-a",
    sessionGeneration: 1,
    choiceEpoch: 2,
    knownServerUpdatedAt: "2026-12-17T00:00:00.000Z",
    intent,
  };

  it("matches a stored row without treating another automatic center as different", () => {
    expect(
      storedPreferenceMatchesIntent(intent, {
        origin: "chosen",
        mode: "manual",
        countryCode: "FR",
        placeId: paris.geonameId,
        radiusMeters: 50000,
        timeZone: "Europe/Paris",
        latitude: 48.86,
        longitude: 2.35,
        updatedAt: "2026-12-17T00:01:00.000Z",
      })
    ).toBe(true);
    expect(
      storedPreferenceMatchesIntent(
        { ...intent, mode: "auto" },
        {
          origin: "chosen",
          mode: "auto",
          countryCode: "US",
          placeId: 1,
          radiusMeters: 50000,
          timeZone: "America/Los_Angeles",
          latitude: 36,
          longitude: -115,
          updatedAt: "2026-12-17T00:01:00.000Z",
        }
      )
    ).toBe(true);
  });

  it("treats a PostgREST permission error object as a confirmed rejection", () => {
    expect(
      classifyPreferenceWriteError({
        message: "permission denied for function set_my_discovery_preference",
        code: "42501",
      })
    ).toBe("rejected");
  });

  it("stops a superseded ticket and adopts a newer server row", () => {
    expect(
      decidePreferenceRecovery({
        owns: false,
        outcome: "success",
        server: null,
        serverReadFailed: false,
        alreadyRetried: false,
        ticket,
      })
    ).toBe("stop");
    expect(
      decidePreferenceRecovery({
        owns: true,
        outcome: "ambiguous",
        server: {
          origin: "chosen",
          mode: "manual",
          countryCode: "FR",
          placeId: lyon.geonameId,
          radiusMeters: 20000,
          timeZone: "Europe/Paris",
          latitude: 45.75,
          longitude: 4.85,
          updatedAt: "2026-12-17T00:02:00.000Z",
        },
        serverReadFailed: false,
        alreadyRetried: false,
        ticket,
      })
    ).toBe("adopt-server");
    expect(
      decidePreferenceRecovery({
        owns: true,
        outcome: "ambiguous",
        server: {
          origin: "chosen",
          mode: "manual",
          countryCode: "US",
          placeId: 5506956,
          radiusMeters: 25000,
          timeZone: "America/Los_Angeles",
          latitude: 36.17,
          longitude: -115.14,
          updatedAt: "2026-12-17T00:02:00.000Z",
        },
        serverReadFailed: false,
        alreadyRetried: false,
        ticket: { ...ticket, knownServerUpdatedAt: null },
      })
    ).toBe("retry-once");
    expect(
      decidePreferenceRecovery({
        owns: true,
        outcome: "rejected",
        server: null,
        serverReadFailed: false,
        alreadyRetried: false,
        ticket,
      })
    ).toBe("stop");
  });
});
