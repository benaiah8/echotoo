/**
 * Phase 2C: authoritative sync loading gate for ProgressiveFeed.loadMore.
 *
 * After lease release, `loadingRef` is cleared immediately while React
 * `isLoadingMore` can lag until the next commit. Gating on closed-over state
 * caused orphaned `expectingPage` with no lease / inFlight / request.
 *
 * UI may still render from `isLoadingMore` state — it must not block pagination.
 */

export type ProgressiveFeedLoadMoreLoadingGate = {
  /** Sync lease/loading flag — authoritative. */
  loadingRef: boolean;
  hasMore: boolean;
};

export type ProgressiveFeedLoadMoreLoadingBlock = {
  reason: "loading_ref" | "has_more_false";
  /** Clear anticipatory expecting when no owner remains. */
  clearExpecting: boolean;
};

/**
 * Returns a block decision, or null when loadMore may proceed past the
 * loading/hasMore sync gate (inFlight dedupe and other guards still apply).
 */
export function getProgressiveFeedLoadMoreLoadingBlock(
  opts: ProgressiveFeedLoadMoreLoadingGate
): ProgressiveFeedLoadMoreLoadingBlock | null {
  if (!opts.hasMore) {
    return {
      reason: "has_more_false",
      clearExpecting: !opts.loadingRef,
    };
  }
  if (opts.loadingRef) {
    return {
      reason: "loading_ref",
      // Active lease owns the latch — do not clear.
      clearExpecting: false,
    };
  }
  return null;
}

/**
 * Stale React `isLoadingMore===true` with `loadingRef===false` must not block.
 * Kept as an explicit predicate for lifecycle tests.
 */
export function staleIsLoadingMoreMustNotBlock(opts: {
  loadingRef: boolean;
  isLoadingMoreState: boolean;
}): boolean {
  return !opts.loadingRef && opts.isLoadingMoreState;
}

/**
 * After anticipatory latch + loadMore sync prelude: rearm only when expecting
 * remains without a lease (orphan). Cleared expecting or active lease → no rearm.
 */
export function shouldRearmAfterFailedLoadMoreStart(opts: {
  loadingRef: boolean;
  expectingPage: boolean;
}): boolean {
  return !opts.loadingRef && opts.expectingPage;
}
