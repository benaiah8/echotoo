/**
 * Combined Discover page-0 cache — mirrors pairUp deck TTL / soft-stale.
 * Viewer-scoped; filter + window keys; no persistence.
 */
import type { CombinedDiscoverCandidatesPage } from "./people/types";

/** Hard cache lifetime (same as pair-up / open-plan decks). */
const TTL_MS = 120_000;
/** Soft-stale: UI may keep showing while a forced refresh runs. */
export const COMBINED_DISCOVER_DECK_SOFT_STALE_MS = 30_000;

type DeckCacheEntry = { ts: number; value: CombinedDiscoverCandidatesPage };

const deckCache = new Map<string, DeckCacheEntry>();

type CombinedDiscoverCacheListener = () => void;
const listeners = new Set<CombinedDiscoverCacheListener>();

export function subscribeCombinedDiscoverCache(
  listener: CombinedDiscoverCacheListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitCombinedDiscoverCacheChanged(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* A broken subscriber must not block the others. */
    }
  }
}

/**
 * Cache identity for Combined page 0.
 * `rankingKey` should include window (e.g. `:w=3`) when applicable.
 */
export function combinedDiscoverDeckCacheKey(
  userId: string,
  filterKey = "",
  rankingKey = ""
): string {
  return `combined_discover_deck:${userId}:start${filterKey}${rankingKey}`;
}

function readDeckCacheEntry(
  userId: string,
  filterKey = "",
  rankingKey = ""
): DeckCacheEntry | undefined {
  const key = combinedDiscoverDeckCacheKey(userId, filterKey, rankingKey);
  const entry = deckCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts >= TTL_MS) {
    deckCache.delete(key);
    return undefined;
  }
  return entry;
}

export function getCachedCombinedDiscoverDeck(
  userId: string,
  filterKey = "",
  rankingKey = ""
): CombinedDiscoverCandidatesPage | undefined {
  return readDeckCacheEntry(userId, filterKey, rankingKey)?.value;
}

export function getCombinedDiscoverDeckFetchedAt(
  userId: string,
  filterKey = "",
  rankingKey = ""
): number | undefined {
  return readDeckCacheEntry(userId, filterKey, rankingKey)?.ts;
}

export function isCombinedDiscoverDeckSoftStale(
  userId: string,
  filterKey = "",
  rankingKey = ""
): boolean {
  const fetchedAt = getCombinedDiscoverDeckFetchedAt(
    userId,
    filterKey,
    rankingKey
  );
  if (fetchedAt == null) return true;
  return Date.now() - fetchedAt >= COMBINED_DISCOVER_DECK_SOFT_STALE_MS;
}

export function setCachedCombinedDiscoverDeck(
  userId: string,
  value: CombinedDiscoverCandidatesPage,
  filterKey = "",
  rankingKey = ""
): void {
  deckCache.set(combinedDiscoverDeckCacheKey(userId, filterKey, rankingKey), {
    ts: Date.now(),
    value,
  });
  emitCombinedDiscoverCacheChanged();
}

/** Drop Combined page-0 entries for one viewer, or all viewers. */
export function invalidateCombinedDiscoverDeck(userId?: string): void {
  if (!userId) {
    if (deckCache.size === 0) return;
    deckCache.clear();
    emitCombinedDiscoverCacheChanged();
    return;
  }
  const prefix = `combined_discover_deck:${userId}:`;
  let removed = false;
  for (const key of Array.from(deckCache.keys())) {
    if (key.startsWith(prefix)) {
      deckCache.delete(key);
      removed = true;
    }
  }
  if (removed) emitCombinedDiscoverCacheChanged();
}

/** @internal Vitest */
export function __resetCombinedDiscoverCacheForTests(): void {
  deckCache.clear();
}
