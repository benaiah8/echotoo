/**
 * Home ProgressiveFeed pagination footer visibility (H2 correction).
 * Visual latch only — never proof of an in-flight RPC.
 *
 * Pending = in-flight lease OR expecting-page latch (empty-chain gaps).
 * Bare near-end without pending must NOT show a fake miniature skeleton.
 */

/** Min height while a real pending page is expected (one PostSkeleton-ish band). */
export const PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX = 120;

export function shouldShowProgressiveFeedPaginationFooter(options: {
  hasMore: boolean;
  isVisible: boolean;
  loadMoreInFlight: boolean;
  /** @deprecated Ignored for skeleton visibility — near-end alone is not pending. */
  nearEnd?: boolean;
  expectingPage: boolean;
  noGrowthBlocked: boolean;
}): boolean {
  if (!options.isVisible || !options.hasMore) return false;
  if (options.noGrowthBlocked) return false;
  return options.loadMoreInFlight || options.expectingPage;
}

/** User-driven recovery after empty-display chain budget is spent. */
export function shouldShowProgressiveFeedNoGrowthRetryFooter(options: {
  hasMore: boolean;
  isVisible: boolean;
  noGrowthBlocked: boolean;
  itemsLength: number;
}): boolean {
  return (
    options.isVisible &&
    options.hasMore &&
    options.noGrowthBlocked &&
    options.itemsLength > 0
  );
}

/**
 * Show recognizable PostSkeleton while pagination is pending
 * (in-flight or expecting-page latch — not bare near-end).
 */
export function shouldShowProgressiveFeedPendingSkeletons(options: {
  showFooter: boolean;
}): boolean {
  return options.showFooter;
}

/** @deprecated Use shouldShowProgressiveFeedPendingSkeletons */
export function shouldShowProgressiveFeedInFlightSkeletons(options: {
  showFooter: boolean;
  loadMoreInFlight: boolean;
}): boolean {
  return options.showFooter && options.loadMoreInFlight;
}

/** @deprecated Prefer PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX */
export const PROGRESSIVE_FEED_COMPACT_FOOTER_MIN_PX =
  PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX;
