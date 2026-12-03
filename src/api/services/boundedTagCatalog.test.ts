import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    rpc: vi.fn(),
  },
}));

import { supabase } from "../../lib/supabaseClient";
import { HOME_INTEREST_STATIC_TAG_VOCABULARY } from "../../lib/homeInterestTagCatalog";
import {
  BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS,
  BOUNDED_TAG_CATALOG_CACHE_TTL_MS,
  boundedTagCatalogCacheSizeForTests,
  clearBoundedTagCatalogCache,
  filterCachedPopularBoundedTagCatalog,
  loadBoundedTagCatalog,
  loadPopularBoundedTagCatalog,
  peekPopularBoundedTagCatalog,
  searchBoundedTagCatalog,
} from "./boundedTagCatalog";

const rpc = vi.mocked(supabase.rpc);

function okRows(
  rows: Array<{ tag: string; use_count: number }>
): Promise<{ data: unknown; error: null }> {
  return Promise.resolve({ data: rows, error: null });
}

describe("boundedTagCatalog service", () => {
  beforeEach(() => {
    clearBoundedTagCatalogCache();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  afterEach(() => {
    clearBoundedTagCatalogCache();
    vi.useRealTimers();
  });

  it("loads popular tags via RPC and parses counts", async () => {
    rpc.mockImplementation(() =>
      okRows([
        { tag: "coffee", use_count: 10 },
        { tag: "food", use_count: 0 },
      ]) as never
    );

    const result = await loadPopularBoundedTagCatalog();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe("server");
    expect(result.fromCache).toBe(false);
    expect(result.entries).toEqual([
      { tag: "coffee", useCount: 10 },
      { tag: "food", useCount: 0 },
    ]);
    expect(rpc).toHaveBeenCalledWith("get_bounded_tag_catalog", {
      p_query: null,
      p_limit: 48,
    });
  });

  it("reuses cache within TTL (no unnecessary requests)", async () => {
    rpc.mockImplementation(() =>
      okRows([{ tag: "music", use_count: 2 }]) as never
    );

    const first = await loadPopularBoundedTagCatalog();
    const second = await loadPopularBoundedTagCatalog();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.fromCache).toBe(true);
      expect(second.entries).toEqual(first.entries);
    }
  });

  it("expires cache after TTL and refetches", async () => {
    vi.useFakeTimers();
    rpc.mockImplementation(() =>
      okRows([{ tag: "art", use_count: 1 }]) as never
    );

    await loadPopularBoundedTagCatalog();
    expect(rpc).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(BOUNDED_TAG_CATALOG_CACHE_TTL_MS + 1);
    await loadPopularBoundedTagCatalog();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent identical requests", async () => {
    let resolveRpc!: (v: unknown) => void;
    rpc.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve;
        }) as never
    );

    const p1 = loadPopularBoundedTagCatalog();
    const p2 = loadPopularBoundedTagCatalog();
    await vi.waitUntil(() => rpc.mock.calls.length === 1);
    expect(rpc).toHaveBeenCalledTimes(1);

    resolveRpc({
      data: [{ tag: "park", use_count: 4 }],
      error: null,
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.ok && r2.ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("bounds cache key count via eviction", async () => {
    rpc.mockImplementation(((_name: string, args: { p_query?: string | null }) => {
      const q = args?.p_query ?? "popular";
      return okRows([{ tag: String(q).slice(0, 8) || "x", use_count: 1 }]);
    }) as never);

    for (let i = 0; i < BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS + 6; i++) {
      await searchBoundedTagCatalog(`tag${i}`);
    }
    expect(boundedTagCatalogCacheSizeForTests()).toBeLessThanOrEqual(
      BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS
    );
  });

  it("supports bounded server search before relying on local-only results", async () => {
    rpc.mockImplementation(((_name: string, args: { p_query?: string | null }) => {
      if (args?.p_query === "yoga") {
        return okRows([{ tag: "yoga", use_count: 1 }]);
      }
      return okRows([
        { tag: "coffee", use_count: 5 },
        { tag: "food", use_count: 2 },
      ]);
    }) as never);

    await loadPopularBoundedTagCatalog();
    const local = filterCachedPopularBoundedTagCatalog("yoga");
    expect(local).toEqual([]);

    const server = await searchBoundedTagCatalog("Yoga");
    expect(server.ok).toBe(true);
    if (!server.ok) return;
    expect(server.entries).toEqual([{ tag: "yoga", useCount: 1 }]);
    expect(rpc).toHaveBeenCalledWith(
      "get_bounded_tag_catalog",
      expect.objectContaining({ p_query: "yoga", p_limit: 48 })
    );
  });

  it("filters cached popular locally while typing (no extra RPC)", async () => {
    rpc.mockImplementation(() =>
      okRows([
        { tag: "coffee", use_count: 3 },
        { tag: "ቡና", use_count: 2 },
        { tag: "food", use_count: 1 },
      ]) as never
    );

    await loadPopularBoundedTagCatalog();
    rpc.mockClear();

    const filtered = filterCachedPopularBoundedTagCatalog("ቡ");
    expect(filtered).toEqual([{ tag: "ቡና", useCount: 2 }]);
    expect(peekPopularBoundedTagCatalog()?.length).toBe(3);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("handles unavailable RPC with static fallback and unknown counts", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        message:
          "Could not find the function public.get_bounded_tag_catalog without parameters in the schema cache",
      },
    } as never);

    const result = await loadBoundedTagCatalog();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingRpc).toBe(true);
    expect(result.fallbackEntries).toHaveLength(
      HOME_INTEREST_STATIC_TAG_VOCABULARY.length
    );
    expect(result.fallbackEntries.every((e) => e.useCount === null)).toBe(true);
    // Do not treat missing backend as verified zeros
    expect(result.fallbackEntries.some((e) => e.useCount === 0)).toBe(false);
  });

  it("surfaces non-missing RPC errors without fabricating counts", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "permission denied for function get_bounded_tag_catalog" },
    } as never);

    const result = await loadBoundedTagCatalog();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingRpc).toBe(false);
    expect(result.error.message).toMatch(/permission denied/i);
    expect(result.fallbackEntries.every((e) => e.useCount === null)).toBe(true);
  });

  it("forceRefresh bypasses TTL cache", async () => {
    rpc.mockImplementation(() =>
      okRows([{ tag: "beach", use_count: 1 }]) as never
    );
    await loadPopularBoundedTagCatalog();
    await loadPopularBoundedTagCatalog({ forceRefresh: true });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("does not request again for empty/unchanged popular query via search helper", async () => {
    rpc.mockImplementation(() =>
      okRows([{ tag: "party", use_count: 7 }]) as never
    );
    await searchBoundedTagCatalog("   ");
    await searchBoundedTagCatalog("#");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("get_bounded_tag_catalog", {
      p_query: null,
      p_limit: 48,
    });
  });
});
