import type {
  OpenPlanCandidatesPage,
  OpenPlanIncomingRequestsPage,
  OpenPlanOpportunity,
} from "./people/types";
import {
  persistOpenPlanOwnState,
  persistOpenPlanOwnStatesBatch,
} from "./socialActionPersistCache";

/** Soft-stale for own Open Plan UI: still readable; SWR should refresh. */
export const OPEN_PLAN_OWN_SOFT_STALE_MS = 120_000;
/** Hard retention for own Open Plan memory (account-scoped). */
const OWN_HARD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Hard cache lifetime for deck/incoming maps (unchanged browse semantics). */
const TTL_MS = 120_000;
/** Soft-stale: background revalidation may run while this data is still shown. */
export const OPEN_PLAN_DECK_SOFT_STALE_MS = 30_000;
export const OPEN_PLAN_INCOMING_SOFT_STALE_MS = 30_000;

type OwnCacheEntry = { ts: number; value: OpenPlanOpportunity | null };
type DeckCacheEntry = { ts: number; value: OpenPlanCandidatesPage };
type IncomingCacheEntry = { ts: number; value: OpenPlanIncomingRequestsPage };

const ownCache = new Map<string, OwnCacheEntry>();
const deckCache = new Map<string, DeckCacheEntry>();
const incomingCache = new Map<string, IncomingCacheEntry>();

type OpenPlanCacheListener = () => void;
const listeners = new Set<OpenPlanCacheListener>();

export function subscribeOpenPlanCache(
  listener: OpenPlanCacheListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitOpenPlanCacheChanged(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* A broken subscriber must not block the others. */
    }
  }
}

/**
 * Phase 3B.1: coalesce per-ID persist+emit during sync bulk hydration.
 * Nested scopes are supported; flush runs when depth returns to 0.
 * User mutations outside a batch still notify/persist immediately.
 */
let openPlanOwnBatchDepth = 0;
let openPlanOwnBatchDirty = false;
const openPlanOwnBatchPersist = new Map<
  string,
  { userId: string; postId: string; active: boolean }
>();

function flushOpenPlanOwnCacheBatch(): void {
  if (openPlanOwnBatchPersist.size > 0) {
    const byUser = new Map<
      string,
      Array<{ postId: string; active: boolean }>
    >();
    for (const entry of openPlanOwnBatchPersist.values()) {
      const list = byUser.get(entry.userId);
      if (list) list.push({ postId: entry.postId, active: entry.active });
      else byUser.set(entry.userId, [{ postId: entry.postId, active: entry.active }]);
    }
    openPlanOwnBatchPersist.clear();
    for (const [userId, entries] of byUser) {
      persistOpenPlanOwnStatesBatch(userId, entries);
    }
  }
  if (openPlanOwnBatchDirty) {
    openPlanOwnBatchDirty = false;
    emitOpenPlanCacheChanged();
  }
}

/** Run `fn` with coalesced own-cache persist + single subscriber notify. */
export function runOpenPlanOwnCacheBatch<T>(fn: () => T): T {
  openPlanOwnBatchDepth += 1;
  try {
    return fn();
  } finally {
    openPlanOwnBatchDepth -= 1;
    if (openPlanOwnBatchDepth === 0) {
      flushOpenPlanOwnCacheBatch();
    }
  }
}

/** Per-viewer own Open Plan for one source post. */
export function openPlanOwnCacheKey(userId: string, postId: string): string {
  return `open_plan_own:${userId}:${postId}`;
}

/** First-page Open Plans browse cache for one viewer. */
export function openPlanDeckCacheKey(userId: string, filterKey = ""): string {
  return `open_plan_deck:${userId}:mixed:0${filterKey}`;
}

/** First-page creator incoming Open Plan requests cache. */
export function openPlanIncomingCacheKey(userId: string): string {
  return `open_plan_requests:${userId}:incoming:0`;
}

export function getCachedOpenPlanOwn(
  userId: string,
  postId: string
): OpenPlanOpportunity | null | undefined {
  const key = openPlanOwnCacheKey(userId, postId);
  const entry = ownCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts >= OWN_HARD_TTL_MS) {
    ownCache.delete(key);
    return undefined;
  }
  return entry.value;
}

/** True when own entry exists but past soft-stale window (UI still uses value). */
export function isCachedOpenPlanOwnSoftStale(
  userId: string,
  postId: string
): boolean {
  const entry = ownCache.get(openPlanOwnCacheKey(userId, postId));
  if (!entry) return true;
  if (Date.now() - entry.ts >= OWN_HARD_TTL_MS) return true;
  return Date.now() - entry.ts >= OPEN_PLAN_OWN_SOFT_STALE_MS;
}

export function setCachedOpenPlanOwn(
  userId: string,
  postId: string,
  value: OpenPlanOpportunity | null
): void {
  const key = openPlanOwnCacheKey(userId, postId);
  ownCache.set(key, {
    ts: Date.now(),
    value,
  });
  if (openPlanOwnBatchDepth > 0) {
    // In-memory is authoritative now; coalesce disk + notify at batch end.
    openPlanOwnBatchPersist.set(key, {
      userId,
      postId,
      active: value != null,
    });
    openPlanOwnBatchDirty = true;
    return;
  }
  persistOpenPlanOwnState(userId, postId, value != null);
  emitOpenPlanCacheChanged();
}

/** Hydrate without rewriting persist (already on disk). */
export function setCachedOpenPlanOwnFromPersist(
  userId: string,
  postId: string,
  value: OpenPlanOpportunity | null
): void {
  ownCache.set(openPlanOwnCacheKey(userId, postId), {
    ts: Date.now(),
    value,
  });
  if (openPlanOwnBatchDepth > 0) {
    openPlanOwnBatchDirty = true;
    return;
  }
  emitOpenPlanCacheChanged();
}

/** Test helper — clears own map + batch latch (not deck/incoming). */
export function __resetOpenPlanOwnCacheForTests(): void {
  ownCache.clear();
  openPlanOwnBatchDepth = 0;
  openPlanOwnBatchDirty = false;
  openPlanOwnBatchPersist.clear();
}

export function invalidateOpenPlanOwnForPost(postId: string): void {
  const suffix = `:${postId}`;
  for (const key of Array.from(ownCache.keys())) {
    if (key.endsWith(suffix)) ownCache.delete(key);
  }
  emitOpenPlanCacheChanged();
}

function readDeckCacheEntry(
  userId: string,
  filterKey = ""
): DeckCacheEntry | undefined {
  const key = openPlanDeckCacheKey(userId, filterKey);
  const entry = deckCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts >= TTL_MS) {
    deckCache.delete(key);
    return undefined;
  }
  return entry;
}

function readIncomingCacheEntry(
  userId: string
): IncomingCacheEntry | undefined {
  const key = openPlanIncomingCacheKey(userId);
  const entry = incomingCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts >= TTL_MS) {
    incomingCache.delete(key);
    return undefined;
  }
  return entry;
}

export function getCachedOpenPlanDeck(
  userId: string,
  filterKey = ""
): OpenPlanCandidatesPage | undefined {
  return readDeckCacheEntry(userId, filterKey)?.value;
}

export function getOpenPlanDeckFetchedAt(
  userId: string,
  filterKey = ""
): number | undefined {
  return readDeckCacheEntry(userId, filterKey)?.ts;
}

export function isOpenPlanDeckSoftStale(
  userId: string,
  filterKey = ""
): boolean {
  const fetchedAt = getOpenPlanDeckFetchedAt(userId, filterKey);
  if (fetchedAt == null) return true;
  return Date.now() - fetchedAt >= OPEN_PLAN_DECK_SOFT_STALE_MS;
}

export function setCachedOpenPlanDeck(
  userId: string,
  value: OpenPlanCandidatesPage,
  filterKey = ""
): void {
  deckCache.set(openPlanDeckCacheKey(userId, filterKey), {
    ts: Date.now(),
    value,
  });
  emitOpenPlanCacheChanged();
}

export function invalidateOpenPlanDeck(userId: string): void {
  const prefix = openPlanDeckCacheKey(userId);
  for (const key of Array.from(deckCache.keys())) {
    if (key === prefix || key.startsWith(`${prefix}:`)) deckCache.delete(key);
  }
  emitOpenPlanCacheChanged();
}

export function getCachedOpenPlanIncoming(
  userId: string
): OpenPlanIncomingRequestsPage | undefined {
  return readIncomingCacheEntry(userId)?.value;
}

export function getOpenPlanIncomingFetchedAt(
  userId: string
): number | undefined {
  return readIncomingCacheEntry(userId)?.ts;
}

export function isOpenPlanIncomingSoftStale(userId: string): boolean {
  const fetchedAt = getOpenPlanIncomingFetchedAt(userId);
  if (fetchedAt == null) return true;
  return Date.now() - fetchedAt >= OPEN_PLAN_INCOMING_SOFT_STALE_MS;
}

export function setCachedOpenPlanIncoming(
  userId: string,
  value: OpenPlanIncomingRequestsPage
): void {
  incomingCache.set(openPlanIncomingCacheKey(userId), {
    ts: Date.now(),
    value,
  });
  emitOpenPlanCacheChanged();
}

export function invalidateOpenPlanIncoming(userId: string): void {
  incomingCache.delete(openPlanIncomingCacheKey(userId));
  emitOpenPlanCacheChanged();
}

/**
 * Drop one request from the first-page incoming cache without emitting.
 * Keeps local Accept/remove in sync without triggering an immediate SWR race.
 */
export function removeFromCachedOpenPlanIncoming(
  userId: string,
  requestId: string
): void {
  if (!userId || !requestId) return;
  const key = openPlanIncomingCacheKey(userId);
  const entry = incomingCache.get(key);
  if (!entry) return;
  if (Date.now() - entry.ts >= TTL_MS) {
    incomingCache.delete(key);
    return;
  }
  const nextRequests = entry.value.requests.filter(
    (row) => row.request_id !== requestId
  );
  if (nextRequests.length === entry.value.requests.length) return;
  incomingCache.set(key, {
    ts: entry.ts,
    value: {
      ...entry.value,
      requests: nextRequests,
    },
  });
}
