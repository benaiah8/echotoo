import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { resetDiscoveryBootstrapForTests } from "./discoveryBootstrap";
import {
  acknowledgeDiscoveryPreferenceWrite,
  getDiscoveryLocationState,
  readDiscoveryPreferenceStamp,
  reconcileDiscoveryPreferenceOnResume,
  resetDiscoveryLocationForTests,
  setDiscoveryAccount,
  setDiscoveryRadius,
  setDiscoveryStorageForTests,
  useManualDiscovery,
} from "./discoveryLocation";
import { refreshForegroundDiscovery } from "./discoveryLocationSelector";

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

function serverCity(placeId: number, name: string, updatedAt: string) {
  return {
    data: {
      origin: "chosen",
      mode: "manual",
      country_code: "US",
      place_id: placeId,
      radius_m: 25000,
      timezone: "America/Los_Angeles",
      latitude: 36.17,
      longitude: -115.14,
      updated_at: updatedAt,
      place_name: name,
    },
    error: null,
  };
}

beforeEach(() => {
  rpc.mockReset();
  setDiscoveryStorageForTests(memoryStorage());
  resetDiscoveryLocationForTests();
  resetDiscoveryBootstrapForTests();
});

describe("discovery preference resume", () => {
  it("keeps a pending manual city and radius when a newer server row arrives", async () => {
    let resolveRpc: (value: unknown) => void = () => undefined;
    rpc.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve;
        })
    );
    setDiscoveryAccount("account-a");
    useManualDiscovery({
      countryCode: "FR",
      latitude: 48.86,
      longitude: 2.35,
      placeId: 2988507,
      timeZone: "Europe/Paris",
      label: "Paris",
      radiusMeters: 20000,
    });
    setDiscoveryRadius(40000);
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(true);
    expect(getDiscoveryLocationState().identity.placeId).toBe(2988507);
    expect(getDiscoveryLocationState().identity.radiusMeters).toBe(40000);
    resolveRpc(serverCity(5506956, "Las Vegas", "2026-12-12T00:00:00.000Z"));
    await vi.waitFor(() => {
      expect(rpc).toHaveBeenCalled();
    });
    await Promise.resolve();
    expect(getDiscoveryLocationState().label).toBe("Paris");

    rpc.mockImplementation((name: string) => {
      if (name === "set_my_discovery_preference") {
        return Promise.resolve({
          data: {
            origin: "chosen",
            mode: "manual",
            country_code: "FR",
            place_id: 2988507,
            radius_m: 40000,
            timezone: "Europe/Paris",
            latitude: 48.86,
            longitude: 2.35,
            updated_at: "2026-12-13T00:00:00.000Z",
            place_name: "Paris",
          },
          error: null,
        });
      }
      return Promise.resolve(serverCity(5506956, "Las Vegas", "2026-12-13T00:00:00.000Z"));
    });
    await reconcileDiscoveryPreferenceOnResume();
    expect(getDiscoveryLocationState().label).toBe("Paris");
    expect(getDiscoveryLocationState().source).toBe("manual");
    await refreshForegroundDiscovery();
    expect(getDiscoveryLocationState().source).toBe("manual");
    expect(getDiscoveryLocationState().identity.placeId).toBe(2988507);

    acknowledgeDiscoveryPreferenceWrite({
      serverUpdatedAt: "2026-12-13T00:00:00.000Z",
    });
    expect(readDiscoveryPreferenceStamp().choicePending).toBe(false);
    rpc.mockResolvedValue(serverCity(5506956, "Las Vegas", "2026-12-14T00:00:00.000Z"));
    await reconcileDiscoveryPreferenceOnResume();
    expect(getDiscoveryLocationState().label).toBe("Las Vegas");
    expect(getDiscoveryLocationState().source).toBe("manual");
  });

  it("shares one resume read across overlapping callers and isolates accounts", async () => {
    let resolveRpc: (value: unknown) => void = () => undefined;
    rpc.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve;
        })
    );
    setDiscoveryAccount("account-a");
    useManualDiscovery({
      countryCode: "FR",
      latitude: 48.86,
      longitude: 2.35,
      placeId: 2988507,
      timeZone: "Europe/Paris",
      label: "Paris",
    });
    resolveRpc(serverCity(5506956, "Las Vegas", "2026-12-12T00:00:00.000Z"));
    await vi.waitFor(() => expect(rpc.mock.calls.length).toBeGreaterThan(0));

    rpc.mockClear();
    let calls = 0;
    const pendingResolvers: Array<(value: unknown) => void> = [];
    rpc.mockImplementation(
      () =>
        new Promise((resolve) => {
          calls += 1;
          pendingResolvers.push(resolve);
        })
    );
    const first = reconcileDiscoveryPreferenceOnResume();
    const second = reconcileDiscoveryPreferenceOnResume();
    expect(second).toBe(first);
    pendingResolvers.shift()?.(serverCity(5506956, "Las Vegas", "2026-12-14T00:00:00.000Z"));
    await vi.waitFor(() => expect(pendingResolvers.length).toBeGreaterThan(0));
    pendingResolvers.shift()?.({
      data: {
        origin: "chosen",
        mode: "manual",
        country_code: "FR",
        place_id: 2988507,
        radius_m: 50000,
        timezone: "Europe/Paris",
        latitude: 48.86,
        longitude: 2.35,
        updated_at: "2026-12-14T00:01:00.000Z",
        place_name: "Paris",
      },
      error: null,
    });
    await first;
    expect(calls).toBeGreaterThanOrEqual(1);
    expect(getDiscoveryLocationState().label).toBe("Paris");

    setDiscoveryAccount("account-b");
    expect(readDiscoveryPreferenceStamp().choicePending).not.toBe(true);
    expect(getDiscoveryLocationState().label).not.toBe("Paris");
  });
});
