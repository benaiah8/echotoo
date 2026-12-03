import { describe, expect, it } from "vitest";
import {
  DATA_CACHE_MAX_MEMORY_ENTRIES,
  isDataCacheEntryExpired,
  pickDataCacheEvictionKey,
  type DataCacheEvictionMeta,
} from "./dataCacheEviction";

describe("dataCacheEviction", () => {
  it("documents a working-set-safe memory bound above the unused legacy 15", () => {
    expect(DATA_CACHE_MAX_MEMORY_ENTRIES).toBeGreaterThan(15);
    expect(DATA_CACHE_MAX_MEMORY_ENTRIES).toBeLessThanOrEqual(96);
  });

  it("detects expired entries from timestamp + ttl", () => {
    const now = 1_000_000;
    expect(
      isDataCacheEntryExpired({ timestamp: now - 100, ttl: 50 }, now)
    ).toBe(true);
    expect(
      isDataCacheEntryExpired({ timestamp: now - 10, ttl: 50 }, now)
    ).toBe(false);
  });

  it("prefers expired keys before valid LRU keys", () => {
    const now = 10_000;
    const entries: Array<[string, DataCacheEvictionMeta]> = [
      [
        "valid-old",
        { timestamp: 1000, ttl: 60_000, lastAccessed: 1000 },
      ],
      [
        "expired",
        { timestamp: 1000, ttl: 100, lastAccessed: 9000 },
      ],
      [
        "valid-new",
        { timestamp: 8000, ttl: 60_000, lastAccessed: 9000 },
      ],
    ];
    expect(pickDataCacheEvictionKey(entries, now)).toBe("expired");
  });

  it("evicts least-recently-used among valid entries", () => {
    const now = 10_000;
    const entries: Array<[string, DataCacheEvictionMeta]> = [
      ["a", { timestamp: 1000, ttl: 60_000, lastAccessed: 5000 }],
      ["b", { timestamp: 2000, ttl: 60_000, lastAccessed: 2000 }],
      ["c", { timestamp: 3000, ttl: 60_000, lastAccessed: 8000 }],
    ];
    expect(pickDataCacheEvictionKey(entries, now)).toBe("b");
  });

  it("breaks ties deterministically by timestamp then key", () => {
    const now = 10_000;
    const entries: Array<[string, DataCacheEvictionMeta]> = [
      ["z", { timestamp: 1000, ttl: 60_000, lastAccessed: 1000 }],
      ["a", { timestamp: 1000, ttl: 60_000, lastAccessed: 1000 }],
    ];
    expect(pickDataCacheEvictionKey(entries, now)).toBe("a");
  });
});
