/**
 * Discover progressive presentation.
 *
 * Default ON for local dev, production web, Android, and iOS.
 * Rollback (rebuild required): VITE_DISCOVER_STAGED_PRESENT=false
 *
 * Stages already-accepted Discover rows for paint; does not fetch, rank,
 * mutate pagination/seen history, or touch Plans/Duo/Group Up.
 * Chunk diagnostics stay on the DEV load-present logger.
 */
import { peopleFeatureEnabledUnlessExplicitFalse } from "../featureFlags";

import {
  planHomeFeedPresentationChunks,
  sliceItemsIntoPresentationChunks,
} from "../progressiveFeedStagedPresentation";

export const DISCOVER_STAGED_PRESENT_ENV = "VITE_DISCOVER_STAGED_PRESENT";

/**
 * Discover cards are heavier than Home posts — smaller first paint, more chunks.
 * Example: 20 → [2, 5, 5, 4, 4]
 */
export const DISCOVER_STAGED_FIRST_CHUNK = 2;
export const DISCOVER_STAGED_MAX_CHUNKS = 5;
/** Animation-frame boundaries between chunk enqueues (reuse Home primitive). */
export const DISCOVER_STAGED_FRAME_BOUNDARIES = 2;

export type DiscoverStagedCancelReason =
  | "flag_off"
  | "refresh"
  | "filter"
  | "account"
  | "tab_hidden"
  | "unmount"
  | "superseded"
  | "other";

let stagedPresentOverride: boolean | null = null;

/** Test override — null restores the env / default-on gate. */
export function __setDiscoverStagedPresentForTests(on: boolean | null): void {
  stagedPresentOverride = on;
}

/**
 * Default ON. Set VITE_DISCOVER_STAGED_PRESENT=false to restore batch paint.
 * Does not change fetch or ranking when false.
 */
export function isDiscoverStagedPresentationEnabled(): boolean {
  if (stagedPresentOverride != null) return stagedPresentOverride;
  return peopleFeatureEnabledUnlessExplicitFalse(
    import.meta.env.VITE_DISCOVER_STAGED_PRESENT
  );
}

export function shouldUseDiscoverStagedPresentation(opts: {
  enabled: boolean;
  isDiscoverScope: boolean;
  acceptedCount: number;
}): boolean {
  if (!opts.enabled) return false;
  if (!opts.isDiscoverScope) return false;
  return opts.acceptedCount > DISCOVER_STAGED_FIRST_CHUNK;
}

export function planDiscoverPresentationChunks(total: number): number[] {
  return planHomeFeedPresentationChunks(total, {
    firstChunk: DISCOVER_STAGED_FIRST_CHUNK,
    maxChunks: DISCOVER_STAGED_MAX_CHUNKS,
  });
}

export function sliceDiscoverPresentationChunks<T>(
  items: T[],
  chunkSizes: number[] = planDiscoverPresentationChunks(items.length)
): T[][] {
  return sliceItemsIntoPresentationChunks(items, chunkSizes);
}

/**
 * Whether `presented` is still a stable prefix of `accepted` (same ids/order).
 * Used to append without reshuffling already-displayed rows.
 */
export function isDiscoverPresentedPrefixOfAccepted<
  T extends { opportunity_id: string },
>(presented: readonly T[], accepted: readonly T[]): boolean {
  if (presented.length === 0) return true;
  if (presented.length > accepted.length) return false;
  for (let i = 0; i < presented.length; i += 1) {
    if (presented[i]!.opportunity_id !== accepted[i]!.opportunity_id) {
      return false;
    }
  }
  return true;
}

/**
 * Presented rows that are still eligible, in their current visual order,
 * when that order is still a prefix of the accepted list.
 * A deleted id drops out. A reorder is not a prefix and returns [].
 */
function stablePresentedPrefix<T extends { opportunity_id: string }>(
  presented: readonly T[],
  accepted: readonly T[]
): T[] {
  if (presented.length === 0 || accepted.length === 0) return [];
  const acceptedById = new Map<string, T>();
  for (const row of accepted) {
    if (!acceptedById.has(row.opportunity_id)) {
      acceptedById.set(row.opportunity_id, row);
    }
  }
  const kept: T[] = [];
  const seen = new Set<string>();
  for (const row of presented) {
    const next = acceptedById.get(row.opportunity_id);
    if (!next || seen.has(row.opportunity_id)) continue;
    seen.add(row.opportunity_id);
    kept.push(next);
  }
  if (!isDiscoverPresentedPrefixOfAccepted(kept, accepted)) return [];
  return kept;
}

/**
 * Plan the next presentation session from accepted rows vs currently shown.
 * - Stable prefix, including after a deleted id, keeps the rows already shown.
 * - A reorder or a different population restages from the start.
 */
export function planDiscoverStagedSession<T extends { opportunity_id: string }>(
  accepted: T[],
  presented: T[]
): {
  mode: "batch" | "keep_prefix" | "reset";
  immediate: T[];
  remaining: T[];
  chunkSizes: number[];
} {
  if (accepted.length === 0) {
    return { mode: "batch", immediate: [], remaining: [], chunkSizes: [] };
  }

  const stable = stablePresentedPrefix(presented, accepted);
  if (stable.length > 0) {
    const remaining = accepted.slice(stable.length);
    if (remaining.length === 0) {
      return {
        mode: "keep_prefix",
        immediate: stable,
        remaining: [],
        chunkSizes: [],
      };
    }
    const sizes = planDiscoverPresentationChunks(remaining.length);
    return {
      mode: "keep_prefix",
      immediate: stable,
      remaining,
      chunkSizes: sizes,
    };
  }

  const sizes = planDiscoverPresentationChunks(accepted.length);
  if (sizes.length <= 1) {
    return {
      mode: "batch",
      immediate: accepted,
      remaining: [],
      chunkSizes: sizes,
    };
  }
  const chunks = sliceDiscoverPresentationChunks(accepted, sizes);
  const first = chunks[0] ?? [];
  const remaining = accepted.slice(first.length);
  return {
    mode: "reset",
    immediate: first,
    remaining,
    chunkSizes: sizes,
  };
}

/** Classify cancelKey segment changes for diagnostics (no PII). */
export function classifyDiscoverStagedCancel(
  prevKey: string | null,
  nextKey: string
): DiscoverStagedCancelReason {
  if (prevKey == null) return "other";
  if (prevKey === nextKey) return "superseded";
  const [prevAccount = "", prevFilter = "", prevReset = ""] = prevKey.split("|");
  const [nextAccount = "", nextFilter = "", nextReset = ""] = nextKey.split("|");
  if (prevAccount !== nextAccount) return "account";
  if (prevFilter !== nextFilter) return "filter";
  if (prevReset !== nextReset) return "refresh";
  return "other";
}

/**
 * Module-stable empty accepted list for non-Discover consumers.
 * Prevents inline `[]` identity churn in MatchDeckOverlay.
 */
export const EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS: {
  opportunity_id: string;
}[] = [];

/**
 * Structural fingerprint for accepted rows (order-sensitive, every id).
 * Phase 2U — full ordered-ID join (O(n)); sampled head/mid/tail was removed
 * because n>24 interior swaps could collide. Not used for field freshness —
 * same-id content updates use shallow row-ref inequality
 * (see areDiscoverAcceptedRowRefsEqual / refreshDiscoverPresentedRowsFromAccepted).
 */
export function discoverAcceptedRowsSignature<
  T extends { opportunity_id: string },
>(rows: readonly T[]): string {
  if (rows.length === 0) return "";
  // Single pass; length prefix makes empty vs non-empty and size changes obvious.
  let out = `${rows.length}:`;
  for (let i = 0; i < rows.length; i += 1) {
    if (i > 0) out += ",";
    out += rows[i]!.opportunity_id;
  }
  return out;
}

/**
 * O(n) ordered-id equality without allocating a signature string.
 * Same structural contract as discoverAcceptedRowsSignature equality.
 */
export function areDiscoverAcceptedRowIdsEqual<
  T extends { opportunity_id: string },
>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]!.opportunity_id !== b[i]!.opportunity_id) return false;
  }
  return true;
}

/**
 * True when both arrays are the same reference or same length with
 * `Object.is`-equal elements. Cheap; allows same-id content updates when
 * callers allocate new row objects.
 */
export function areDiscoverAcceptedRowRefsEqual<T>(
  a: readonly T[],
  b: readonly T[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * Phase 2P — whether the pre-fix batch layout sync would call setState.
 * Always-true commit reproduces the unstable-`[]` max-update-depth loop.
 * Idempotent path commits only when staging/pending work exists (generation
 * teardown); presented output is derived from acceptedRows in batch mode.
 */
export function shouldRunDiscoverStagedBatchTeardown(opts: {
  stagingActive: boolean;
  hasPendingPump: boolean;
}): boolean {
  return opts.stagingActive || opts.hasPendingPump;
}

/**
 * Whether an in-flight or completed session already covers this accepted set
 * at the current presented length (no need to restart pumps).
 */
export function shouldSkipEquivalentDiscoverStaging(opts: {
  acceptedSignature: string;
  activeSignature: string | null;
  presentedCount: number;
  acceptedCount: number;
  stagingActive: boolean;
}): boolean {
  if (!opts.activeSignature) return false;
  if (opts.activeSignature !== opts.acceptedSignature) return false;
  if (opts.stagingActive) return true;
  return (
    opts.acceptedCount > 0 && opts.presentedCount >= opts.acceptedCount
  );
}

/**
 * Phase 2S — refresh already-presented rows from accepted by index when
 * opportunity ids still match (same-id field updates). Does not grow length
 * or reshuffle; returns previous array identity when nothing changed.
 */
export function refreshDiscoverPresentedRowsFromAccepted<
  T extends { opportunity_id: string },
>(
  presented: readonly T[],
  accepted: readonly T[]
): { rows: T[]; changed: boolean } {
  if (presented.length === 0) {
    return { rows: presented as T[], changed: false };
  }
  const limit = Math.min(presented.length, accepted.length);
  for (let i = 0; i < limit; i += 1) {
    if (presented[i]!.opportunity_id !== accepted[i]!.opportunity_id) {
      return { rows: presented as T[], changed: false };
    }
  }
  let changed = false;
  const next = new Array<T>(presented.length);
  for (let i = 0; i < limit; i += 1) {
    const row = accepted[i]!;
    if (!Object.is(presented[i], row)) changed = true;
    next[i] = row;
  }
  for (let i = limit; i < presented.length; i += 1) {
    next[i] = presented[i]!;
  }
  if (!changed) return { rows: presented as T[], changed: false };
  return { rows: next, changed: true };
}
