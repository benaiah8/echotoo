/**
 * Shared bounded tag catalog browser for Create + Home.
 * Popular load once when enabled; local filter while typing; explicit
 * debounced server search only when the cached popular set cannot satisfy.
 * Reuses api/services/boundedTagCatalog cache (90s, dedupe). No polling.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  buildStaticBoundedTagCatalogFallback,
  canSatisfyTagQueryFromCachedPopular,
  filterBoundedTagCatalogLocally,
  loadPopularBoundedTagCatalog,
  normalizeBoundedTagCatalogQuery,
  peekPopularBoundedTagCatalog,
  searchBoundedTagCatalog,
  type BoundedTagCatalogEntry,
  type BoundedTagCatalogSource,
} from "../api/services/boundedTagCatalog";
import { sortBoundedTagCatalogEntries } from "../lib/boundedTagCatalog";
import { HOME_INTEREST_STATIC_TAG_VOCABULARY } from "../lib/homeInterestTagCatalog";
import {
  discoveryRequestScope,
  getInternationalReleaseEpoch,
  subscribeDiscoveryIdentity,
  subscribeInternationalDiscoveryClosed,
} from "../lib/discoveryRequest";

export function tagCatalogScopeAction(input: {
  enabled: boolean;
  loadedScope: string | null;
  scope: string;
}): "idle" | "invalidate" | "load" {
  if (!input.enabled) {
    return input.loadedScope != null && input.loadedScope !== input.scope
      ? "invalidate"
      : "idle";
  }
  if (input.loadedScope === input.scope) return "idle";
  return "load";
}

const DEFAULT_SERVER_SEARCH_DEBOUNCE_MS = 320;

export type UseBoundedTagCatalogBrowserOptions = {
  /** When false, no network and no state updates from in-flight replies. */
  enabled: boolean;
  /** Live search box value (may be empty). */
  search: string;
  /** Tags already selected — omitted from the available browser list. */
  excludeTags?: ReadonlySet<string> | readonly string[];
  serverSearchDebounceMs?: number;
};

export type UseBoundedTagCatalogBrowserResult = {
  /** Available entries after search filter + exclude. */
  entries: BoundedTagCatalogEntry[];
  source: BoundedTagCatalogSource;
  loadingPopular: boolean;
  searching: boolean;
  error: Error | null;
  /** Known counts (including for selected tags outside the available list). */
  countByTag: ReadonlyMap<string, number | null>;
};

function toExcludeSet(
  exclude?: ReadonlySet<string> | readonly string[]
): Set<string> {
  if (!exclude) return new Set();
  if (exclude instanceof Set) return exclude;
  return new Set(exclude);
}

/**
 * Ensure Home/Create starter tags remain selectable even when absent from
 * the top popular window. Missing starters get `useCount: null` (unknown),
 * never a fabricated nonzero. Verified zeros come only from the RPC.
 */
export function mergeStaticStarterEntries(
  entries: readonly BoundedTagCatalogEntry[]
): BoundedTagCatalogEntry[] {
  const byTag = new Map<string, BoundedTagCatalogEntry>();
  for (const e of entries) {
    if (!e.tag) continue;
    byTag.set(e.tag, e);
  }
  for (const tag of HOME_INTEREST_STATIC_TAG_VOCABULARY) {
    if (!byTag.has(tag)) {
      byTag.set(tag, { tag, useCount: null });
    }
  }
  return sortBoundedTagCatalogEntries([...byTag.values()]);
}

function buildCountMap(
  entries: readonly BoundedTagCatalogEntry[]
): Map<string, number | null> {
  const map = new Map<string, number | null>();
  for (const e of entries) {
    map.set(e.tag, e.useCount);
  }
  return map;
}

export function useBoundedTagCatalogBrowser(
  options: UseBoundedTagCatalogBrowserOptions
): UseBoundedTagCatalogBrowserResult {
  const {
    enabled,
    search,
    excludeTags,
    serverSearchDebounceMs = DEFAULT_SERVER_SEARCH_DEBOUNCE_MS,
  } = options;

  /** Server popular rows only (no static fillers) — drives search-satisfy checks. */
  const [serverPopular, setServerPopular] = useState<BoundedTagCatalogEntry[]>(
    []
  );
  const [source, setSource] =
    useState<BoundedTagCatalogSource>("static_fallback");
  const [serverSearchEntries, setServerSearchEntries] = useState<
    BoundedTagCatalogEntry[] | null
  >(null);
  const [serverSearchQuery, setServerSearchQuery] = useState("");
  const [loadingPopular, setLoadingPopular] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const popularGenRef = useRef(0);
  const searchGenRef = useRef(0);
  const lastServerQueryRef = useRef<string | null>(null);
  const loadedScopeRef = useRef<string | null>(null);
  const discoveryScope = useSyncExternalStore(
    subscribeDiscoveryIdentity,
    discoveryRequestScope,
    () => ""
  );
  const releaseEpoch = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    getInternationalReleaseEpoch,
    () => 0
  );
  const catalogScope = enabled ? `${discoveryScope}|r${releaseEpoch}` : discoveryScope;

  const normalizedSearch = useMemo(
    () => normalizeBoundedTagCatalogQuery(search),
    [search]
  );

  const displayPopular = useMemo(() => {
    if (serverPopular.length > 0) {
      return mergeStaticStarterEntries(serverPopular);
    }
    return mergeStaticStarterEntries(buildStaticBoundedTagCatalogFallback());
  }, [serverPopular]);

  // Popular load when the surface opens — cache reuse / dedupe in the service.
  useEffect(() => {
    const action = tagCatalogScopeAction({
      enabled,
      loadedScope: loadedScopeRef.current,
      scope: catalogScope,
    });
    if (action === "idle") return;
    if (action === "invalidate") {
      loadedScopeRef.current = null;
      setServerPopular([]);
      setSource("static_fallback");
      setError(null);
      return;
    }
    loadedScopeRef.current = catalogScope;

    const cached = peekPopularBoundedTagCatalog();
    if (cached && cached.length > 0) {
      setServerPopular(cached);
      setSource("server");
      setError(null);
    }

    const gen = ++popularGenRef.current;
    setLoadingPopular(true);
    let cancelled = false;

    void loadPopularBoundedTagCatalog().then((result) => {
      if (cancelled || gen !== popularGenRef.current) return;
      setLoadingPopular(false);
      if (result.ok) {
        setServerPopular(result.entries);
        setSource("server");
        setError(null);
        return;
      }
      setServerPopular([]);
      setSource("static_fallback");
      setError(result.error);
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, catalogScope]);

  // Reset server-search pane when query clears.
  useEffect(() => {
    if (!normalizedSearch) {
      setServerSearchEntries(null);
      setServerSearchQuery("");
      lastServerQueryRef.current = null;
      setSearching(false);
      searchGenRef.current += 1;
    }
  }, [normalizedSearch]);

  // Explicit bounded server search — debounced, only when server popular misses.
  // Static starter fillers must NOT suppress this (verified zeros / uncommon tags).
  useEffect(() => {
    if (!enabled) return;
    if (!normalizedSearch) return;

    const popularForSatisfy =
      peekPopularBoundedTagCatalog() ?? serverPopular;

    if (
      canSatisfyTagQueryFromCachedPopular(
        popularForSatisfy,
        normalizedSearch
      ) ||
      filterBoundedTagCatalogLocally(popularForSatisfy, normalizedSearch)
        .length > 0
    ) {
      setServerSearchEntries(null);
      setServerSearchQuery("");
      lastServerQueryRef.current = null;
      setSearching(false);
      searchGenRef.current += 1;
      return;
    }

    if (
      lastServerQueryRef.current === normalizedSearch &&
      serverSearchEntries !== null
    ) {
      return;
    }

    const gen = ++searchGenRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchBoundedTagCatalog(normalizedSearch).then((result) => {
        if (gen !== searchGenRef.current) return;
        setSearching(false);
        if (result.ok) {
          setServerSearchEntries(result.entries);
          setServerSearchQuery(result.query);
          lastServerQueryRef.current = result.query;
          setSource("server");
          setError(null);
          return;
        }
        setServerSearchEntries([]);
        setServerSearchQuery(normalizedSearch);
        lastServerQueryRef.current = normalizedSearch;
        setError(result.error);
      });
    }, serverSearchDebounceMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    enabled,
    normalizedSearch,
    serverPopular,
    serverSearchDebounceMs,
    serverSearchEntries,
  ]);

  const baseEntries = useMemo(() => {
    if (
      normalizedSearch &&
      serverSearchEntries &&
      serverSearchQuery === normalizedSearch
    ) {
      // Server search results already filtered; still surface matching starters.
      return mergeStaticStarterEntries(
        filterBoundedTagCatalogLocally(serverSearchEntries, normalizedSearch)
      ).filter((e) => e.tag.includes(normalizedSearch));
    }
    return filterBoundedTagCatalogLocally(displayPopular, normalizedSearch);
  }, [
    normalizedSearch,
    displayPopular,
    serverSearchEntries,
    serverSearchQuery,
  ]);

  const excludeSet = useMemo(
    () => toExcludeSet(excludeTags),
    [excludeTags]
  );

  const entries = useMemo(() => {
    if (excludeSet.size === 0) return baseEntries;
    return baseEntries.filter((e) => !excludeSet.has(e.tag));
  }, [baseEntries, excludeSet]);

  const countByTag = useMemo(() => {
    const map = buildCountMap(displayPopular);
    if (serverSearchEntries) {
      for (const e of serverSearchEntries) {
        map.set(e.tag, e.useCount);
      }
    }
    return map;
  }, [displayPopular, serverSearchEntries]);

  return {
    entries,
    source,
    loadingPopular,
    searching,
    error,
    countByTag,
  };
}
