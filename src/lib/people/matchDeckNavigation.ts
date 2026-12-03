/**
 * Shared Match Deck navigation helpers.
 * Session/window only — not rejection, not server-side seen state.
 */

/** Prefetch next page when this many candidates remain ahead of the current index. */
export const PEOPLE_DECK_PREFETCH_REMAINING = 8;

/**
 * Discover scroll prefetch: start the next page when remaining scroll distance
 * is within this many list viewports. Tall person rows make row-count estimates late.
 * Plans/Groups keep {@link PEOPLE_DECK_PREFETCH_REMAINING}.
 */
export const PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS = 2;

/** Remaining px below the viewport bottom of a vertical scroller. */
export function remainingFeedScrollPx(root: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): number {
  return root.scrollHeight - root.scrollTop - root.clientHeight;
}

/** Discover: prefetch / near-end chrome when scroll buffer is within N viewports. */
export function shouldPrefetchDiscoverByScrollDistance(options: {
  remainingPx: number;
  viewportHeight: number;
  viewports?: number;
}): boolean {
  const vh = Math.max(options.viewportHeight, 1);
  const n = options.viewports ?? PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS;
  return options.remainingPx <= vh * n;
}

/**
 * After a no-growth Discover page, allow this many settle-driven retries while
 * still near-end + hasMore before requiring a user scroll. Preserves the 400ms
 * lock; does not invent cursors.
 */
export const PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX = 2;

/**
 * Clear Discover `blockedLength` after a settled request when the list did not
 * grow, the user is still near the end, and retries remain. Respects `hasMore`
 * / in-flight ownership — never retries when exhausted or still fetching.
 */
export function shouldClearDiscoverBlockedLengthOnSettle(options: {
  hasMore: boolean;
  loadMoreInFlight: boolean;
  nearEnd: boolean;
  blockedLength: number | null;
  orderedLength: number;
  noGrowthRetries: number;
  maxRetries?: number;
}): boolean {
  if (!options.hasMore || options.loadMoreInFlight) return false;
  if (!options.nearEnd) return false;
  if (options.blockedLength == null) return false;
  if (options.blockedLength !== options.orderedLength) return false;
  const max = options.maxRetries ?? PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX;
  return options.noGrowthRetries < max;
}

/** Reset retry count on growth or scroll; otherwise advance after a settle retry. */
export function nextDiscoverNoGrowthRetryCount(options: {
  previousRetries: number;
  lengthGrew: boolean;
  userScrolled: boolean;
}): number {
  if (options.lengthGrew || options.userScrolled) return 0;
  return options.previousRetries + 1;
}

/**
 * Discover / People pagination skeleton — aligned with Home H2
 * (`shouldShowProgressiveFeedPaginationFooter`):
 * pending = in-flight OR expecting-page latch. Bare near-end alone must NOT
 * show a fake skeleton (Phase 3B).
 * `presentationPending` covers DEV staged reveal of already-accepted rows
 * (hasMore may be false for network while more accepted rows are withheld).
 * `nearEnd` is retained for call-site compatibility / prefetch; ignored for
 * skeleton visibility.
 */
export function shouldShowDiscoverPaginationSkeleton(options: {
  hasMore: boolean;
  loadMoreInFlight: boolean;
  /** @deprecated Ignored for skeleton visibility — near-end alone is not pending. */
  nearEnd?: boolean;
  /** True after a Discover loadMore was requested until settle/near-end catches up. */
  expectingPage?: boolean;
  /** Soft-block after empty-page budget — hide pending chrome (Home H2). */
  noGrowthBlocked?: boolean;
  /**
   * DEV staging: accepted tail still being revealed. Shows footer chrome without
   * implying server hasMore / triggering loadMore.
   */
  presentationPending?: boolean;
}): boolean {
  if (options.presentationPending === true) return true;
  if (!options.hasMore) return false;
  if (options.noGrowthBlocked) return false;
  return options.loadMoreInFlight || options.expectingPage === true;
}

export const RECENT_BACK_LIMIT = 15;
/** Prune only when behind-count exceeds limit + buffer (avoids reInit every card). */
export const RECENT_BACK_PRUNE_BUFFER = 4;

export type OpportunityIdRow = {
  opportunity_id: string | null;
  /** Fallback identity when opportunity_id is null (source-unavailable Groups). */
  conversation_id?: string | null;
};

function rowDeckIdentity(row: OpportunityIdRow): string {
  const opp =
    typeof row.opportunity_id === "string" ? row.opportunity_id.trim() : "";
  if (opp) return opp;
  return typeof row.conversation_id === "string"
    ? row.conversation_id.trim()
    : "";
}

/** Index of id in rows, or -1. Never coerces a miss to 0. */
export function indexOfOpportunity(
  rows: readonly OpportunityIdRow[],
  opportunityId: string | null | undefined
): number {
  if (!opportunityId || rows.length === 0) return -1;
  return rows.findIndex((row) => rowDeckIdentity(row) === opportunityId);
}

/**
 * Resolve replacement current id from PRE-REMOVAL order.
 * 1) first id after leavingId still in remaining
 * 2) else last id before leavingId still in remaining
 * 3) else null
 */
export function resolveNearestOpportunityId(
  orderedIds: readonly string[],
  remainingIds: ReadonlySet<string> | readonly string[],
  leavingId: string
): string | null {
  if (!leavingId) return null;
  const remaining = new Set(Array.from(remainingIds).filter(Boolean));

  const leaveIndex = orderedIds.indexOf(leavingId);
  if (leaveIndex < 0) {
    for (const id of orderedIds) {
      if (id !== leavingId && remaining.has(id)) return id;
    }
    return null;
  }

  for (let i = leaveIndex + 1; i < orderedIds.length; i += 1) {
    const id = orderedIds[i];
    if (id && remaining.has(id)) return id;
  }
  for (let i = leaveIndex - 1; i >= 0; i -= 1) {
    const id = orderedIds[i];
    if (id && remaining.has(id)) return id;
  }
  return null;
}

/** When current is missing from remaining, pick nearest from restored order. */
export function resolveCurrentOrNearestId(
  orderedIds: readonly string[],
  remainingIds: ReadonlySet<string> | readonly string[],
  currentId: string | null
): string | null {
  const remaining = new Set(Array.from(remainingIds).filter(Boolean));

  if (currentId && remaining.has(currentId)) return currentId;
  if (currentId) {
    return resolveNearestOpportunityId(orderedIds, remaining, currentId);
  }
  for (const id of orderedIds) {
    if (remaining.has(id)) return id;
  }
  return null;
}

export function shouldPruneActiveWindow(
  orderedIds: readonly string[],
  currentId: string | null
): boolean {
  if (!currentId || orderedIds.length === 0) return false;
  const currentIndex = orderedIds.indexOf(currentId);
  if (currentIndex < 0) return false;
  return currentIndex > RECENT_BACK_LIMIT + RECENT_BACK_PRUNE_BUFFER;
}

/**
 * Keep ids from (currentIndex - RECENT_BACK_LIMIT) through end.
 * Never drops current or anything after it.
 * Returns null if no prune needed.
 */
export function pruneActiveOrderedIds(
  orderedIds: readonly string[],
  currentId: string | null
): { kept: string[]; retired: string[] } | null {
  if (!currentId || orderedIds.length === 0) return null;
  const currentIndex = orderedIds.indexOf(currentId);
  if (currentIndex < 0) return null;
  if (currentIndex <= RECENT_BACK_LIMIT + RECENT_BACK_PRUNE_BUFFER) {
    return null;
  }
  const start = currentIndex - RECENT_BACK_LIMIT;
  const retired = orderedIds.slice(0, start);
  const kept = orderedIds.slice(start);
  if (retired.length === 0) return null;
  return { kept: [...kept], retired: [...retired] };
}

/** Filter ordered ids that still exist in eligible rows; drop stale. */
export function filterOrderedIdsToEligible(
  orderedIds: readonly string[],
  eligibleIds: ReadonlySet<string>
): string[] {
  return orderedIds.filter((id) => eligibleIds.has(id));
}

export function isTrueCaughtUpState(options: {
  visibleCount: number;
  hasLoaded: boolean;
  hasMore: boolean;
  loadMoreInFlight: boolean;
}): boolean {
  return (
    options.visibleCount === 0 &&
    options.hasLoaded &&
    !options.hasMore &&
    !options.loadMoreInFlight
  );
}

export function shouldLoadMoreForEmptyWindow(options: {
  visibleCount: number;
  hasMore: boolean;
  loadMoreInFlight: boolean;
}): boolean {
  return (
    options.visibleCount === 0 &&
    options.hasMore &&
    !options.loadMoreInFlight
  );
}
