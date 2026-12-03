/**
 * R1A.1: Soft refresh must not gate observer / near-end rearm pagination.
 * When those paths reach `loadMore`, R1A logically abandons soft refresh.
 * Soft in-flight is intentionally absent from these predicates.
 */

export type ProgressiveFeedObserverLoadEligibility = {
  intersecting: boolean;
  initialLoadComplete: boolean;
  loading: boolean;
  hasMore: boolean;
  noGrowthBlocked: boolean;
  hasLoadMoreFn: boolean;
  isVisible: boolean;
};

/** IntersectionObserver `canLoad` — soft refresh is not a blocker. */
export function canProgressiveFeedObserverLoadMore(
  s: ProgressiveFeedObserverLoadEligibility
): boolean {
  return (
    s.intersecting &&
    s.initialLoadComplete &&
    !s.loading &&
    s.hasMore &&
    !s.noGrowthBlocked &&
    s.hasLoadMoreFn &&
    s.isVisible
  );
}

export type ProgressiveFeedRearmEligibility = {
  mounted: boolean;
  isVisible: boolean;
  hasMore: boolean;
  loading: boolean;
  initialLoadComplete: boolean;
  noGrowthBlocked: boolean;
  itemsLength: number;
  emptyDisplayStreak: number;
  maxEmptyDisplayChains: number;
};

/** Near-end sticky rearm — soft refresh is not a blocker. */
export function canProgressiveFeedRearmNearEnd(
  s: ProgressiveFeedRearmEligibility
): boolean {
  if (!s.mounted || !s.isVisible) return false;
  if (!s.hasMore || s.loading) return false;
  if (!s.initialLoadComplete) return false;
  if (s.noGrowthBlocked) return false;
  if (s.itemsLength === 0) return false;
  if (s.emptyDisplayStreak > s.maxEmptyDisplayChains) return false;
  return true;
}

/**
 * Whether loadMore should logically abandon soft refresh and start a next-page
 * lease. Call only after hard guards that return without starting work.
 */
export function shouldAbandonSoftRefreshForNextPage(opts: {
  softRefreshInFlight: boolean;
  willStartNextPage: boolean;
}): boolean {
  return opts.softRefreshInFlight && opts.willStartNextPage;
}
