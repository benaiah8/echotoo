/**
 * Bounded public tag catalog client (Interest Discovery Phase 4D.3).
 *
 * Calls `get_bounded_tag_catalog` when available. Not wired into Create/Home UI yet.
 * Lightweight in-memory cache only — no persistence, polling, or realtime.
 */

import { supabase } from "../../lib/supabaseClient";
import { discoveryRequestScope, geographicRpcDisposition, getDiscoveryGeneration, settleDiscoveryPlan } from "../../lib/discoveryRequest";
import {
  BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS,
  BOUNDED_TAG_CATALOG_CACHE_TTL_MS,
  BOUNDED_TAG_CATALOG_DEFAULT_LIMIT,
  type BoundedTagCatalogEntry,
  type BoundedTagCatalogSource,
  buildStaticBoundedTagCatalogFallback,
  clampBoundedTagCatalogLimit,
  filterBoundedTagCatalogLocally,
  normalizeBoundedTagCatalogQuery,
  parseBoundedTagCatalogRows,
} from "../../lib/boundedTagCatalog";

export type {
  BoundedTagCatalogEntry,
  BoundedTagCatalogSource,
} from "../../lib/boundedTagCatalog";

export {
  BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS,
  BOUNDED_TAG_CATALOG_CACHE_TTL_MS,
  BOUNDED_TAG_CATALOG_DEFAULT_LIMIT,
  BOUNDED_TAG_CATALOG_MAX_LIMIT,
  BOUNDED_TAG_CATALOG_QUERY_MAX_CHARS,
  buildStaticBoundedTagCatalogFallback,
  canSatisfyTagQueryFromCachedPopular,
  clampBoundedTagCatalogLimit,
  filterBoundedTagCatalogLocally,
  formatBoundedTagUseCount,
  normalizeBoundedTagCatalogQuery,
  parseBoundedTagCatalogRows,
  sortBoundedTagCatalogEntries,
} from "../../lib/boundedTagCatalog";

export type BoundedTagCatalogOk = {
  ok: true;
  source: BoundedTagCatalogSource;
  entries: BoundedTagCatalogEntry[];
  fromCache: boolean;
  /** Normalized query used for this result ("" = popular). */
  query: string;
};

export type BoundedTagCatalogErr = {
  ok: false;
  error: Error;
  /** RPC not deployed / missing from schema cache. */
  missingRpc: boolean;
  /**
   * Starter vocabulary with `useCount: null` (unknown — not verified zero).
   * Present so callers can keep suggestions without fabricating popularity.
   */
  fallbackEntries: BoundedTagCatalogEntry[];
  query: string;
};

export type BoundedTagCatalogResult = BoundedTagCatalogOk | BoundedTagCatalogErr;

export type LoadBoundedTagCatalogOptions = {
  /** Empty / omitted → popular tags. */
  query?: string | null;
  /** Clamped 1–64 (default 48). */
  limit?: number | null;
  /** Bypass TTL and refetch. */
  forceRefresh?: boolean;
};

type CacheEntry = {
  entries: BoundedTagCatalogEntry[];
  fetchedAt: number;
};

type InFlight = Promise<BoundedTagCatalogResult>;

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, InFlight>();

function cacheKey(query: string, limit: number): string {
  return `${query || "__popular__"}|l:${limit}${discoveryRequestScope()}`;
}

function isMissingRpcError(message: string | undefined): boolean {
  if (!message) return false;
  const m = message.toLowerCase();
  // Prefer schema-cache / missing-function signals. Do not treat every
  // mention of the RPC name (e.g. permission denied) as undeployed.
  return (
    m.includes("could not find the function") ||
    m.includes("schema cache") ||
    (m.includes("get_bounded_tag_catalog") &&
      (m.includes("does not exist") || m.includes("not find")))
  );
}

function touchCache(key: string, entries: BoundedTagCatalogEntry[]): void {
  cache.set(key, { entries, fetchedAt: Date.now() });
  if (cache.size <= BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS) return;

  // Evict oldest first until within bound.
  const ranked = [...cache.entries()].sort(
    (a, b) => a[1].fetchedAt - b[1].fetchedAt
  );
  while (cache.size > BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS && ranked.length > 0) {
    const oldest = ranked.shift();
    if (!oldest) break;
    if (oldest[0] === key) continue;
    cache.delete(oldest[0]);
  }
}

/** Clear all in-memory catalog state (tests / explicit refresh). */
export function clearBoundedTagCatalogCache(): void {
  cache.clear();
  inFlight.clear();
}

/** Drop cached entries; in-flight requests are left to finish. */
export function invalidateBoundedTagCatalogCache(): void {
  cache.clear();
}

/**
 * Synchronous peek of the cached popular set (default limit).
 * Null when missing or expired. Does not fetch.
 */
export function peekPopularBoundedTagCatalog(
  limit: number = BOUNDED_TAG_CATALOG_DEFAULT_LIMIT
): BoundedTagCatalogEntry[] | null {
  const key = cacheKey("", clampBoundedTagCatalogLimit(limit));
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.fetchedAt > BOUNDED_TAG_CATALOG_CACHE_TTL_MS) {
    return null;
  }
  return hit.entries;
}

/**
 * Filter the cached popular catalog locally (no network).
 * Returns null when popular cache is missing/expired.
 */
export function filterCachedPopularBoundedTagCatalog(
  query?: string | null,
  limit: number = BOUNDED_TAG_CATALOG_DEFAULT_LIMIT
): BoundedTagCatalogEntry[] | null {
  const popular = peekPopularBoundedTagCatalog(limit);
  if (!popular) return null;
  return filterBoundedTagCatalogLocally(popular, query);
}

async function fetchFromRpc(
  query: string,
  limit: number
): Promise<BoundedTagCatalogResult> {
  const args: Record<string, unknown> = {
    p_limit: limit,
  };
  // Omit null query so server default applies; empty → popular.
  if (query) {
    args.p_query = query;
  } else {
    args.p_query = null;
  }

  const plan = await settleDiscoveryPlan(args, undefined, {
    occursTimezone: false,
  });
  if (plan.action === "empty" || plan.action === "closed") {
    return {
      ok: true,
      source: "server",
      entries: [],
      fromCache: false,
      query,
    };
  }
  const started = getDiscoveryGeneration();
  const { data, error } = await supabase.rpc("get_bounded_tag_catalog", plan.args);

  const disposition = geographicRpcDisposition(error, started);
  if (disposition === "stale") {
    return {
      ok: false,
      error: new Error("discovery-superseded"),
      missingRpc: false,
      fallbackEntries: [],
      query,
    };
  }
  if (disposition === "closed") {
    return {
      ok: true,
      source: "server",
      entries: [],
      fromCache: false,
      query,
    };
  }
  if (error) {
    const missingRpc = isMissingRpcError(error.message);
    return {
      ok: false,
      error: new Error(error.message || "Tag catalog request failed"),
      missingRpc,
      fallbackEntries: buildStaticBoundedTagCatalogFallback(),
      query,
    };
  }

  return {
    ok: true,
    source: "server",
    entries: parseBoundedTagCatalogRows(data),
    fromCache: false,
    query,
  };
}

/**
 * Load popular tags or run an explicit bounded server search.
 *
 * Callers should:
 * - open: `loadBoundedTagCatalog()` once
 * - typing: `filterCachedPopularBoundedTagCatalog(q)` (no RPC)
 * - when local cache cannot satisfy: `loadBoundedTagCatalog({ query: q })`
 *
 * Does not auto-invoke from Create/Home UI in this phase.
 */
export async function loadBoundedTagCatalog(
  options: LoadBoundedTagCatalogOptions = {}
): Promise<BoundedTagCatalogResult> {
  const query = normalizeBoundedTagCatalogQuery(options.query);
  const limit = clampBoundedTagCatalogLimit(options.limit);
  const key = cacheKey(query, limit);

  if (!options.forceRefresh) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.fetchedAt <= BOUNDED_TAG_CATALOG_CACHE_TTL_MS) {
      return {
        ok: true,
        source: "server",
        entries: hit.entries,
        fromCache: true,
        query,
      };
    }
  }

  const existing = inFlight.get(key);
  if (existing) {
    return existing;
  }

  const promise: InFlight = (async () => {
    try {
      const result = await fetchFromRpc(query, limit);
      if (result.ok) {
        touchCache(key, result.entries);
      }
      return result;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Tag catalog request failed";
      return {
        ok: false,
        error: new Error(message),
        missingRpc: isMissingRpcError(message),
        fallbackEntries: buildStaticBoundedTagCatalogFallback(),
        query,
      };
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

/** Popular tags (empty query). */
export async function loadPopularBoundedTagCatalog(
  options: Omit<LoadBoundedTagCatalogOptions, "query"> = {}
): Promise<BoundedTagCatalogResult> {
  return loadBoundedTagCatalog({ ...options, query: null });
}

/**
 * Explicit bounded server search. Skips RPC when query is empty
 * (delegates to popular) or when `forceRefresh` is false and an
 * identical cached search exists.
 */
export async function searchBoundedTagCatalog(
  query: string,
  options: Omit<LoadBoundedTagCatalogOptions, "query"> = {}
): Promise<BoundedTagCatalogResult> {
  const normalized = normalizeBoundedTagCatalogQuery(query);
  if (!normalized) {
    return loadPopularBoundedTagCatalog(options);
  }
  return loadBoundedTagCatalog({ ...options, query: normalized });
}

/** Test helper: current cache key count. */
export function boundedTagCatalogCacheSizeForTests(): number {
  return cache.size;
}
