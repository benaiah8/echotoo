import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertDisposableLabReady,
  geographicEndpointIsDisposableLocal,
  resetGeographicLabGuardForTests,
} from "./geographicLabGuard";

const marker = "echotoo-l93a-marker-0001";

afterEach(() => {
  resetGeographicLabGuardForTests();
  vi.restoreAllMocks();
});

describe("disposable geographic lab endpoint", () => {
  it("accepts only an http loopback URL that is not production", () => {
    expect(geographicEndpointIsDisposableLocal("http://127.0.0.1:55421")).toBe(true);
    expect(geographicEndpointIsDisposableLocal("http://localhost:55421")).toBe(true);
    expect(geographicEndpointIsDisposableLocal("https://127.0.0.1:55421")).toBe(false);
    expect(geographicEndpointIsDisposableLocal("http://otfbgcvxevwtybfltvuf.supabase.co")).toBe(false);
    expect(
      geographicEndpointIsDisposableLocal("http://127.0.0.1:55421/?ref=otfbgcvxevwtybfltvuf")
    ).toBe(false);
    expect(geographicEndpointIsDisposableLocal("http://192.168.1.8:55421")).toBe(false);
  });

  it("does not call the network when the URL is not the disposable lab", async () => {
    const fetchImpl = vi.fn();
    await expect(
      assertDisposableLabReady({
        enabled: true,
        url: "https://otfbgcvxevwtybfltvuf.supabase.co",
        marker,
        anonKey: "local-anon",
        fetchImpl,
      })
    ).rejects.toThrow(/not the disposable local stack/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("requires the marker returned by the disposable database", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify("other-lab"), { status: 200 }));
    await expect(
      assertDisposableLabReady({
        enabled: true,
        url: "http://127.0.0.1:55421",
        marker,
        anonKey: "local-anon",
        fetchImpl,
      })
    ).rejects.toThrow(/did not match/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    resetGeographicLabGuardForTests();
    fetchImpl.mockResolvedValue(new Response(JSON.stringify(marker), { status: 200 }));
    await assertDisposableLabReady({
      enabled: true,
      url: "http://127.0.0.1:55421",
      marker,
      anonKey: "local-anon",
      fetchImpl,
    });
    await assertDisposableLabReady({
      enabled: true,
      url: "http://127.0.0.1:55421",
      marker,
      anonKey: "local-anon",
      fetchImpl,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
