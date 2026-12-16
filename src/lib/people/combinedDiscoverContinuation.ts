/**
 * Combined Discover page-zero ownership.
 *
 * The accepted list and its cursor are the continuation. A cached or
 * revalidated first page is not a new browsing session. It may refresh a
 * stable head. It must not replace the tail or the cursor that belongs to
 * that tail. An explicit replace (new identity or pull-to-refresh) may.
 */
import { PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX } from "./matchDeckNavigation";

export type DiscoverIdentityBumpReason =
  | "initial"
  | "account"
  | "filter"
  | "scope"
  | "other";

export type DiscoverIdentityParts = {
  userId: string;
  filterKey: string;
  scope: string;
};

export function classifyDiscoverIdentityBump(
  previous: DiscoverIdentityParts | null,
  next: DiscoverIdentityParts
): DiscoverIdentityBumpReason {
  if (!previous) return "initial";
  if (previous.userId !== next.userId) return "account";
  if (previous.filterKey !== next.filterKey) return "filter";
  if (previous.scope !== next.scope) return "scope";
  return "other";
}

/**
 * True when the browsing scope changed only by the international release
 * epoch. The deck cache key does not include that epoch, so this load must
 * not reuse the previous page.
 */
export function discoverScopeChangeBypassesCache(
  previousScope: string | null,
  nextScope: string
): boolean {
  if (!previousScope || previousScope === nextScope) return false;
  const previousGeo = previousScope.split("|r")[0] ?? previousScope;
  const nextGeo = nextScope.split("|r")[0] ?? nextScope;
  return previousGeo === nextGeo;
}

/** Same filter segment listCombinedDiscoverCandidates writes into the deck cache. */
export function combinedDiscoverDeckFilterKey(
  filterKey: string,
  geographicScope: string
): string {
  return `${filterKey}${geographicScope}`;
}

type Row = { row: { opportunity_id: string } };

export type CombinedDiscoverPageZeroPlan<T> =
  | { action: "replace"; items: T[] }
  | { action: "refresh_head"; items: T[] }
  | { action: "keep" };

/**
 * Decide how a first-page response meets an already accepted list.
 * forceReplace is a new identity or an explicit refresh.
 * Any already accepted page, including a first page with no tail yet,
 * keeps its cursor. A reorder or a new id does not become a new session.
 */
export function planCombinedDiscoverPageZero<T extends Row>(input: {
  current: readonly T[];
  incoming: readonly T[];
  continued: boolean;
  forceReplace: boolean;
  /** First-page size. Reconciliation may only edit this prefix, never the tail. */
  headLimit: number;
}): CombinedDiscoverPageZeroPlan<T> {
  const incoming = uniqueRows(input.incoming);
  if (input.forceReplace || input.current.length === 0) {
    return { action: "replace", items: incoming };
  }
  const refreshed = reconcileContinuedHead(input.current, incoming, input.headLimit);
  if (!refreshed) return { action: "keep" };
  return { action: "refresh_head", items: refreshed };
}

/**
 * Incoming ids are an in-order subsequence of the current head.
 * Deletions inside that head are applied. A new id, a reorder, or a tail id
 * pulled forward keeps the accepted list and its cursor untouched.
 */
function reconcileContinuedHead<T extends Row>(
  current: readonly T[],
  incoming: readonly T[],
  headLimit: number
): T[] | null {
  if (incoming.length === 0) return null;
  const bound = Math.max(headLimit, incoming.length);
  const head = current.slice(0, bound);
  const incomingIds = incoming.map((item) => item.row.opportunity_id);
  let incomingIndex = 0;
  for (const item of head) {
    if (item.row.opportunity_id === incomingIds[incomingIndex]) {
      incomingIndex += 1;
      if (incomingIndex >= incomingIds.length) break;
    }
  }
  if (incomingIndex !== incomingIds.length) return null;
  return [...incoming, ...current.slice(bound)];
}

export function combinedDiscoverReplaceFailure(
  existingCount: number
): "keep_rows" | "clear_unloaded" {
  return existingCount > 0 ? "keep_rows" : "clear_unloaded";
}

/**
 * A continuation that adds no accepted rows does not exhaust the feed.
 * After the existing retry bound, automatic continuation pauses.
 * hasMore stays whatever the server last reported. An explicit refresh clears the pause.
 */
export function nextCombinedDiscoverContinuation(input: {
  previousCount: number;
  nextCount: number;
  hasMore: boolean;
  retries: number;
}): { retries: number; pause: boolean } {
  if (!input.hasMore) return { retries: 0, pause: false };
  if (input.nextCount > input.previousCount) return { retries: 0, pause: false };
  const retries = input.retries + 1;
  return {
    retries,
    pause: retries >= PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX,
  };
}

function uniqueRows<T extends Row>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = item.row.opportunity_id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}
