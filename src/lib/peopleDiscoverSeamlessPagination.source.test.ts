/**
 * Discover seamless pagination: viewport-distance prefetch + near-end skeleton.
 * Preserves Step A visibility gating and page size 20.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Discover seamless pagination UX (source)", () => {
  const feedList = read("components/people/PeopleFeedList.tsx");
  const nav = read("lib/people/matchDeckNavigation.ts");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const pairUp = read("hooks/usePairUpCandidates.ts");
  const plans = read("pages/people/OpenPlanDeckBody.tsx");
  const groups = read("pages/people/GroupUpDeckBody.tsx");

  it("page size remains 20; overlay opportunity threshold remains 8", () => {
    expect(pairUp).toContain("options?.limit ?? 20");
    expect(nav).toContain("export const PEOPLE_DECK_PREFETCH_REMAINING = 8");
    expect(overlay).toContain("PEOPLE_DECK_PREFETCH_REMAINING");
  });

  it("Discover scroll prefetch uses viewport distance, not vh/3 row estimate", () => {
    expect(nav).toContain(
      "export const PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS = 2"
    );
    expect(feedList).toContain("shouldPrefetchDiscoverByScrollDistance");
    expect(feedList).toContain("PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS");
    expect(feedList).toContain('loadMorePlaceholder === "discover"');
    // Non-discover path keeps the shared row-count threshold.
    expect(feedList).toContain("PEOPLE_DECK_PREFETCH_REMAINING");
  });

  it("pagination stays single-flight via loadMoreInFlight + lock", () => {
    expect(feedList).toContain(
      "if (!hasMore || loadMoreInFlight || loadMoreLockRef.current) return"
    );
    expect(feedList).toContain("measureFeedRef.current()");
    expect(feedList).toContain("blockedLengthRef.current = orderedLenRef.current");
    expect(feedList).toContain("if (root.clientHeight <= 0)");
    expect(overlay).toContain("loadMoreInFlightRef.current = true");
  });

  it("Discover skeleton shows via shouldShowDiscoverPaginationSkeleton near end, in flight, or expectingPage", () => {
    expect(feedList).toContain("shouldShowDiscoverPaginationSkeleton");
    expect(feedList).toContain('variant="pagination"');
    expect(feedList).toContain("data-people-feed-pagination-skeleton");
    expect(feedList).toContain("discoverNearEnd");
    expect(feedList).toContain("discoverExpectingPage");
    expect(feedList).toContain("expectingPage: discoverExpectingPage");
    expect(nav).toContain("expectingPage");
  });

  it("1–6. Discover tryLoadMore latches expectingPage before onLoadMore; cleans up safely", () => {
    const tryAt = feedList.indexOf("const tryLoadMore");
    const tryLoadMore = feedList.slice(tryAt, tryAt + 2200);
    expect(tryLoadMore).toContain("if (isDiscoverFeed)");
    expect(tryLoadMore).toContain("discoverExpectingGenRef.current += 1");
    expect(tryLoadMore.indexOf("setDiscoverExpectingPage(true)")).toBeGreaterThan(
      -1
    );
    expect(tryLoadMore.indexOf("setDiscoverExpectingPage(true)")).toBeLessThan(
      tryLoadMore.indexOf("onLoadMore()")
    );
    // Guards: no latch when hasMore/in-flight/lock/blocked.
    expect(tryLoadMore).toContain(
      "if (!hasMore || loadMoreInFlight || loadMoreLockRef.current) return"
    );
    expect(tryLoadMore).toContain(
      "if (blockedLengthRef.current === orderedLenRef.current) return"
    );
    // Bounded recovery when parent never flips in-flight (visibility no-op).
    expect(tryLoadMore).toContain("!loadMoreInFlightRef.current");
    expect(tryLoadMore).toContain("setDiscoverExpectingPage(false)");
    // In-flight path still reinforces latch; settle clears after one frame.
    expect(feedList).toContain("if (loadMoreInFlight)");
    expect(feedList).toContain("requestAnimationFrame");
    // Exhaustion / leave Discover clears latch.
    expect(feedList).toContain("if (!isDiscoverFeed || !hasMore)");
    // Segment/filter reset clears obsolete expecting state.
    expect(feedList).toContain("scrollResetKey");
    const resetBlock = feedList.slice(
      feedList.indexOf("if (scrollResetKey == null)"),
      feedList.indexOf("if (scrollResetKey == null)") + 900
    );
    expect(resetBlock).toContain("setDiscoverExpectingPage(false)");
  });

  it("does not add an always-on Discover loading footer", () => {
    expect(feedList).toContain("shouldShowDiscoverPaginationSkeleton");
    expect(feedList).toContain("showDiscoverSkeleton ? (");
    expect(nav).toContain("if (!options.hasMore) return false");
  });

  it("hidden-tab Discover auto pagination remains gated in MatchDeckOverlay", () => {
    expect(overlay).toContain("if (!isPeopleTabVisible) return;");
    expect(overlay).toContain("discoverEmptyHasMore");
    expect(overlay).toContain(
      'contentScope === "discover" && deckRows.length === 0'
    );
    expect(overlay).toContain('peopleScopePhase === "idle"');
    expect(overlay).toContain("node.clientHeight > 0");
    expect(plans).toContain("if (deckRows.length === 0) return;");
    expect(groups).toContain(
      'browseTab === "new" && deckRows.length === 0'
    );
    const discoverList = overlay.slice(
      overlay.indexOf('loadMorePlaceholder="discover"'),
      overlay.indexOf("</PeopleFeedList>")
    );
    expect(discoverList).toContain("!isPeopleTabVisible");
  });

  it("Plans/Groups do not opt into Discover viewport prefetch mode", () => {
    expect(plans).not.toContain('loadMorePlaceholder="discover"');
    expect(groups).not.toContain('loadMorePlaceholder="discover"');
    expect(plans).toContain("PeopleFeedList");
    expect(groups).toContain("PeopleFeedList");
  });

  it("PeopleFeedList does not own tab visibility; no routing/profile changes", () => {
    expect(feedList).not.toContain("useTabActive");
    expect(feedList).not.toContain("navigate(");
    expect(feedList).not.toContain("profileByUsername");
  });
});
