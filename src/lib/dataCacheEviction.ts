/**
 * Pure eviction helpers for in-memory dataCache bounding (P3A).
 * Prefer expired entries, then least-recently-used by lastAccessed.
 */

export type DataCacheEvictionMeta = {
  timestamp: number;
  ttl: number;
  lastAccessed: number;
};

/**
 * In-memory entry cap for dataCache.
 *
 * Why not the legacy unused MAX_CACHE_SIZE=15:
 * Home alone can hold many concurrent keys (filter × offset pages,
 * home_display_v1 snapshots, profile_created/saved). A limit of 15
 * would thrash the active working set and increase Supabase RPCs.
 *
 * 48 ≈ several filter variants × a few pages + profile tabs + display
 * snapshots, while still bounding long-session heap growth.
 */
export const DATA_CACHE_MAX_MEMORY_ENTRIES = 48;

export function isDataCacheEntryExpired(
  meta: Pick<DataCacheEvictionMeta, "timestamp" | "ttl">,
  now: number
): boolean {
  if (!Number.isFinite(meta.ttl) || meta.ttl <= 0) return false;
  return now - meta.timestamp > meta.ttl;
}

/**
 * Choose the next key to evict. Prefer expired; else lowest lastAccessed
 * (ties → older timestamp, then key for determinism).
 */
export function pickDataCacheEvictionKey(
  entries: Iterable<[string, DataCacheEvictionMeta]>,
  now: number
): string | null {
  let expiredKey: string | null = null;
  let expiredAccessed = Number.POSITIVE_INFINITY;
  let expiredTimestamp = Number.POSITIVE_INFINITY;

  let lruKey: string | null = null;
  let lruAccessed = Number.POSITIVE_INFINITY;
  let lruTimestamp = Number.POSITIVE_INFINITY;

  for (const [key, meta] of entries) {
    const accessed = Number.isFinite(meta.lastAccessed)
      ? meta.lastAccessed
      : meta.timestamp;
    const ts = Number.isFinite(meta.timestamp) ? meta.timestamp : 0;

    if (isDataCacheEntryExpired(meta, now)) {
      if (
        accessed < expiredAccessed ||
        (accessed === expiredAccessed &&
          (ts < expiredTimestamp ||
            (ts === expiredTimestamp &&
              (expiredKey == null || key < expiredKey))))
      ) {
        expiredKey = key;
        expiredAccessed = accessed;
        expiredTimestamp = ts;
      }
      continue;
    }

    if (
      accessed < lruAccessed ||
      (accessed === lruAccessed &&
        (ts < lruTimestamp ||
          (ts === lruTimestamp && (lruKey == null || key < lruKey))))
    ) {
      lruKey = key;
      lruAccessed = accessed;
      lruTimestamp = ts;
    }
  }

  return expiredKey ?? lruKey;
}
