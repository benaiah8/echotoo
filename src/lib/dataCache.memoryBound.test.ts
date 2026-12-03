/**
 * In-memory bound for the dataCache singleton (P3A).
 * Uses a unique key prefix and cleans up so parallel suites stay isolated.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  DATA_CACHE_MAX_MEMORY_ENTRIES,
  dataCache,
} from "./dataCache";

const PREFIX = `p3a_bound_${Math.random().toString(36).slice(2)}:`;

function wipePrefix(): void {
  for (let i = 0; i < DATA_CACHE_MAX_MEMORY_ENTRIES + 40; i++) {
    dataCache.delete(`${PREFIX}${i}`);
    dataCache.delete(`${PREFIX}pressure_${i}`);
  }
  dataCache.delete(`${PREFIX}lru-keep`);
  dataCache.delete(`${PREFIX}lru-drop`);
  dataCache.delete(`${PREFIX}expired`);
  dataCache.delete(`${PREFIX}fresh`);
}

afterEach(() => {
  wipePrefix();
});

describe("dataCache memory bound", () => {
  it("cannot exceed DATA_CACHE_MAX_MEMORY_ENTRIES after many inserts", () => {
    for (let i = 0; i < DATA_CACHE_MAX_MEMORY_ENTRIES + 20; i++) {
      dataCache.set(`${PREFIX}${i}`, { i }, 60_000);
    }
    expect(dataCache.memorySize).toBeLessThanOrEqual(
      DATA_CACHE_MAX_MEMORY_ENTRIES
    );
    // Newest inserts remain available.
    expect(
      dataCache.get(`${PREFIX}${DATA_CACHE_MAX_MEMORY_ENTRIES + 19}`)
    ).toEqual({ i: DATA_CACHE_MAX_MEMORY_ENTRIES + 19 });
  });

  it("LRU touch protects a hot key while colder siblings are eligible for eviction", () => {
    // Isolate: clear only our keys first, then fill almost to capacity with ours.
    wipePrefix();
    for (let i = 0; i < DATA_CACHE_MAX_MEMORY_ENTRIES - 2; i++) {
      dataCache.set(`${PREFIX}${i}`, { i }, 60_000);
    }
    dataCache.set(`${PREFIX}lru-drop`, { role: "drop" }, 60_000);
    dataCache.set(`${PREFIX}lru-keep`, { role: "keep" }, 60_000);
    expect(dataCache.get(`${PREFIX}lru-keep`)).toEqual({ role: "keep" });

    // If the map is already at the cap (our keys dominate), one more insert
    // should prefer colder keys over the just-touched keep.
    dataCache.set(`${PREFIX}pressure_0`, { role: "new" }, 60_000);

    expect(dataCache.get(`${PREFIX}lru-keep`)).toEqual({ role: "keep" });
    expect(dataCache.memorySize).toBeLessThanOrEqual(
      DATA_CACHE_MAX_MEMORY_ENTRIES
    );
  });

  it("expires on get and does not retain expired entries", () => {
    dataCache.set(`${PREFIX}expired`, { v: 1 }, 1);
    // Force expiry without timers by relying on ttl=1ms + busy wait briefly.
    const start = Date.now();
    while (Date.now() - start < 5) {
      /* spin */
    }
    expect(dataCache.get(`${PREFIX}expired`)).toBeNull();
  });

  it("preserves generateFeedKey viewer isolation contract", () => {
    const a = dataCache.generateFeedKey({
      type: "all",
      limit: 15,
      offset: 0,
      viewerProfileId: "user-a",
    });
    const b = dataCache.generateFeedKey({
      type: "all",
      limit: 15,
      offset: 0,
      viewerProfileId: "user-b",
    });
    expect(a).not.toBe(b);
    expect(a).toContain("user-a");
    expect(b).toContain("user-b");
  });

  it("exports a stable public API surface", () => {
    expect(typeof dataCache.set).toBe("function");
    expect(typeof dataCache.get).toBe("function");
    expect(typeof dataCache.delete).toBe("function");
    expect(typeof dataCache.clear).toBe("function");
    expect(typeof dataCache.clearFeedCache).toBe("function");
    expect(typeof dataCache.generateFeedKey).toBe("function");
    expect(DATA_CACHE_MAX_MEMORY_ENTRIES).toBe(48);
  });
});
