/**
 * Shared bounded tag catalog helpers (Interest Discovery Phase 4D.3).
 * Pure parsing / formatting / local filter. Network + cache live in
 * `api/services/boundedTagCatalog`. Do not wire UI here.
 */

import { normalizeHashtagToken } from "./createFlowLimits";
import { HOME_INTEREST_STATIC_TAG_VOCABULARY } from "./homeInterestTagCatalog";

/** Matches server clamp upper bound. */
export const BOUNDED_TAG_CATALOG_MAX_LIMIT = 64;
/** Matches RPC default. */
export const BOUNDED_TAG_CATALOG_DEFAULT_LIMIT = 48;
/** In-memory TTL for popular/search responses (~90s). */
export const BOUNDED_TAG_CATALOG_CACHE_TTL_MS = 90_000;
/** Max distinct cache keys (popular + searches). */
export const BOUNDED_TAG_CATALOG_CACHE_MAX_KEYS = 24;
/** Raw query length bound (server raises above 64). */
export const BOUNDED_TAG_CATALOG_QUERY_MAX_CHARS = 64;

export type BoundedTagCatalogSource = "server" | "static_fallback";

/**
 * One catalog chip row.
 * `useCount: null` = unknown (static fallback / RPC unavailable).
 * `useCount: 0` = verified zero eligible posts.
 * Never fabricate nonzero counts.
 */
export type BoundedTagCatalogEntry = {
  tag: string;
  useCount: number | null;
};

export type BoundedTagCatalogSnapshot = {
  source: BoundedTagCatalogSource;
  entries: readonly BoundedTagCatalogEntry[];
};

export function clampBoundedTagCatalogLimit(
  limit?: number | null
): number {
  const raw =
    typeof limit === "number" && Number.isFinite(limit)
      ? Math.trunc(limit)
      : BOUNDED_TAG_CATALOG_DEFAULT_LIMIT;
  return Math.min(
    BOUNDED_TAG_CATALOG_MAX_LIMIT,
    Math.max(1, raw)
  );
}

/**
 * Normalize a search query for cache keys and local filter.
 * Empty / whitespace / "#" → "" (popular / no filter).
 */
export function normalizeBoundedTagCatalogQuery(
  query?: string | null
): string {
  if (query == null) return "";
  const trimmed = String(query).trim();
  if (!trimmed) return "";
  if (trimmed.length > BOUNDED_TAG_CATALOG_QUERY_MAX_CHARS) {
    return normalizeHashtagToken(
      trimmed.slice(0, BOUNDED_TAG_CATALOG_QUERY_MAX_CHARS)
    );
  }
  return normalizeHashtagToken(trimmed);
}

/** Deterministic: useCount DESC (nulls last), tag ASC. */
export function sortBoundedTagCatalogEntries(
  entries: readonly BoundedTagCatalogEntry[]
): BoundedTagCatalogEntry[] {
  return [...entries].sort((a, b) => {
    const ac = a.useCount;
    const bc = b.useCount;
    if (ac == null && bc != null) return 1;
    if (ac != null && bc == null) return -1;
    if (ac != null && bc != null && ac !== bc) return bc - ac;
    return a.tag.localeCompare(b.tag);
  });
}

/**
 * Parse RPC rows (`tag`, `use_count`). Drops invalid rows.
 * Does not invent counts.
 */
export function parseBoundedTagCatalogRows(
  data: unknown
): BoundedTagCatalogEntry[] {
  if (!Array.isArray(data)) return [];

  const seen = new Set<string>();
  const out: BoundedTagCatalogEntry[] = [];

  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const rawTag = rec.tag ?? rec.Tag;
    if (typeof rawTag !== "string") continue;
    const tag = normalizeHashtagToken(rawTag);
    if (!tag || seen.has(tag)) continue;

    const rawCount = rec.use_count ?? rec.useCount;
    if (typeof rawCount !== "number" || !Number.isFinite(rawCount)) continue;
    const useCount = Math.max(0, Math.trunc(rawCount));

    seen.add(tag);
    out.push({ tag, useCount });
  }

  return sortBoundedTagCatalogEntries(out).slice(
    0,
    BOUNDED_TAG_CATALOG_MAX_LIMIT
  );
}

/**
 * Starter vocabulary with unknown counts (not verified zeros).
 * Used when RPC is unavailable or as a merge base for UI later.
 */
export function buildStaticBoundedTagCatalogFallback(): BoundedTagCatalogEntry[] {
  return HOME_INTEREST_STATIC_TAG_VOCABULARY.map((tag) => ({
    tag,
    useCount: null,
  }));
}

/**
 * Local substring filter (Unicode/Amharic-safe via normalized lowercase).
 * No network. Empty query returns a copy of entries.
 */
export function filterBoundedTagCatalogLocally(
  entries: readonly BoundedTagCatalogEntry[],
  query?: string | null
): BoundedTagCatalogEntry[] {
  const q = normalizeBoundedTagCatalogQuery(query);
  if (!q) return [...entries];
  return entries.filter((e) => e.tag.includes(q));
}

/**
 * Display helper for verified counts.
 * Returns null when count is unknown — callers must not invent a label.
 * 0 → "0"; 1–99 → digits; ≥100 → "99+".
 */
export function formatBoundedTagUseCount(
  useCount: number | null | undefined
): string | null {
  if (useCount == null) return null;
  if (!Number.isFinite(useCount)) return null;
  const n = Math.max(0, Math.trunc(useCount));
  if (n >= 100) return "99+";
  return String(n);
}

/** Map service source → Home catalog data-attribute vocabulary. */
export function boundedCatalogSourceToHomeAttr(
  source: BoundedTagCatalogSource
): HomeInterestTagCatalogSourceCompat {
  return source === "server" ? "server_bounded" : "static_v1";
}

export type HomeInterestTagCatalogSourceCompat =
  | "static_v1"
  | "server_bounded";

/**
 * True when typing can stay on a cached popular set without a new RPC.
 * Empty query → use popular load (not this). Non-empty + local hits → local only.
 * Non-empty + no local hits → caller may invoke explicit server search.
 */
export function canSatisfyTagQueryFromCachedPopular(
  cachedPopular: readonly BoundedTagCatalogEntry[] | null | undefined,
  query?: string | null
): boolean {
  const q = normalizeBoundedTagCatalogQuery(query);
  if (!q) return false;
  if (!cachedPopular || cachedPopular.length === 0) return false;
  return filterBoundedTagCatalogLocally(cachedPopular, q).length > 0;
}
