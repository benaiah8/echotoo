/**
 * Combined/Today pagination skeleton continuity (P7a).
 *
 * Presentation-only latch: set when a next page is expected, clear when
 * content count grows (committed), hasMore ends, filter/reset, or hide.
 * Does not fetch, own cursors, or change ranking.
 */

import { shouldShowDiscoverPaginationSkeleton } from "./matchDeckNavigation";

/**
 * Whether the section pagination expecting latch should clear immediately
 * from a content / exhaustion / visibility signal (no timer).
 */
export function shouldClearPeopleSectionPaginationExpecting(opts: {
  hasMore: boolean;
  visible: boolean;
  contentCount: number;
  baselineCount: number;
}): boolean {
  if (!opts.visible) return true;
  if (!opts.hasMore) return true;
  if (opts.contentCount > opts.baselineCount) return true;
  return false;
}

/**
 * After in-flight settles: if content already grew, clear now; otherwise
 * allow one animation frame so a same-turn commit can land before chrome drops.
 * Never starts a request.
 */
export function planPeopleSectionExpectingAfterFlightSettle(opts: {
  contentCount: number;
  baselineCount: number;
  hasMore: boolean;
}): "clear_now" | "clear_next_frame" {
  if (!opts.hasMore) return "clear_now";
  if (opts.contentCount > opts.baselineCount) return "clear_now";
  return "clear_next_frame";
}

/** Skeleton visibility for Combined/Today section footers. */
export function shouldShowPeopleSectionPaginationSkeleton(opts: {
  hasMore: boolean;
  loadMoreInFlight: boolean;
  expectingPage: boolean;
}): boolean {
  return shouldShowDiscoverPaginationSkeleton({
    hasMore: opts.hasMore,
    loadMoreInFlight: opts.loadMoreInFlight,
    nearEnd: false,
    expectingPage: opts.expectingPage,
  });
}
