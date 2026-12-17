/**
 * P0/H2 correction: Near-end pagination — sticky IO + pending footer + empty-display chains.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const feed = readFileSync(join(root, "components/ProgressiveFeed.tsx"), "utf8");
const emptyFlash = readFileSync(
  join(root, "lib/progressiveFeedEmptyFlash.source.test.ts"),
  "utf8"
);
const footerHelper = readFileSync(
  join(root, "lib/progressiveFeedPaginationFooter.ts"),
  "utf8"
);

describe("ProgressiveFeed near-end load reliability", () => {
  it("1. rearranges sticky IntersectionObserver after settle when still near end", () => {
    expect(feed).toContain("rearmNearEndObserver");
    expect(feed).toContain("Sticky IO recovery");
    expect(feed).toContain("obs.unobserve(el)");
    expect(feed).toContain("obs.observe(el)");
  });

  it("2. IO canLoad uses loadingRef + hasMoreRef, not stale isLoadingMore state", () => {
    const ioAt = feed.indexOf("Use loadingRef only — isLoadingMore state");
    expect(ioAt).toBeGreaterThan(-1);
    const block = feed.slice(ioAt, ioAt + 1600);
    expect(block).toContain("canProgressiveFeedObserverLoadMore");
    expect(block).toContain("loading: loadingRef.current");
    expect(block).toContain("hasMore: hasMoreRef.current");
    expect(block).toContain("noGrowthBlocked: noGrowthBlockedRef.current");
    expect(block).not.toContain("!isLoadingMore");
  });

  it("3. empty displayed mid-feed allows multiple scan chains", () => {
    expect(feed).toContain("MAX_EMPTY_DISPLAY_CHAINS");
    expect(feed).toMatch(/MAX_EMPTY_DISPLAY_CHAINS\s*=\s*4/);
    expect(feed).toContain("emptyDisplayStreakRef");
  });

  it("4. H2 pending footer: expecting / in-flight only; bare nearEnd is not pending", () => {
    expect(feed).toContain("shouldShowProgressiveFeedPaginationFooter");
    expect(feed).toContain("shouldShowProgressiveFeedPendingSkeletons");
    expect(feed).toContain("setExpectingPageLatch");
    expect(feed).toContain("data-pf-pagination-footer");
    const windowStart = feed.indexOf("function ContinuationFooterWindow");
    const windowEnd = feed.indexOf("export default function ProgressiveFeed");
    const windowFn = feed.slice(windowStart, windowEnd);
    expect(windowStart).toBeGreaterThan(-1);
    expect(windowFn).toContain('data-pf-pagination-skeleton="extent"');
    expect(windowFn).toContain('overflow: "hidden"');
    expect(windowFn).toContain("marginBottom");
    expect(windowFn).not.toContain("import.meta.env");
    expect(feed).toContain("<ContinuationFooterWindow>");
    expect(feed).toContain("PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX");
    expect(footerHelper).toContain("expectingPage");
    expect(footerHelper).toContain(
      "Bare near-end without pending must NOT show"
    );
    expect(footerHelper).toContain(
      "return options.loadMoreInFlight || options.expectingPage"
    );
    // Must not require isLoadingMore alone for footer visibility.
    expect(feed).not.toContain(
      "hasMore && isLoadingMore && loadingComponent"
    );
  });

  it("5. timeout releases lease and rearms near-end observer", () => {
    expect(feed).toContain("expireFeedLoadingLease({");
    expect(feed).toContain("planLoadMoreTimeoutCleanup");
    expect(feed).toContain(
      "Allow near-end pagination to resume after a hung request."
    );
    expect(feed).toMatch(
      /late results will be ignored\.[\s\S]{0,800}rearmNearEndObserver\(\)/
    );
  });

  it("6. successful append resets empty streak and rearms when chain stops", () => {
    expect(feed).toContain("emptyDisplayStreakRef.current = 0");
    expect(feed).toContain(
      "Sticky IO: re-arm so a still-intersecting sentinel can fire again."
    );
  });

  it("7. does not add always-on window scroll listeners for near-end", () => {
    expect(feed).not.toMatch(
      /rearmNearEndObserver[\s\S]{0,200}addEventListener\(\s*["']scroll["']/
    );
  });

  it("8. initial empty-flash guards remain present", () => {
    expect(emptyFlash).toContain("does not clear awaiting unconditionally");
    expect(feed).toContain(
      "Do not clear emptySurfaceAwaitingInitialResponse here"
    );
    expect(feed).toContain(
      "Unresolved bootstrap / initial load: reuse existing skeleton"
    );
  });

  it("9. H2 empty-chain keeps expecting latch; budget shows Load more not caught-up", () => {
    expect(feed).toContain(
      "H2: keep expecting latch across chain gaps"
    );
    expect(feed).toContain("setNoGrowthBlockedState(true)");
    expect(feed).toContain("retryAfterNoGrowth");
    expect(feed).toContain('data-pf-pagination-footer="no-growth-retry"');
    expect(feed).toContain("Load more");
    // Exhausted copy stays behind genuine hasMore, and a closed city never uses it.
    expect(feed).toContain("closedScope: internationalClosed");
    expect(feed).toMatch(
      /caughtUpFooterVisible\(\{[\s\S]*?You're all caught up!/
    );
  });

  it("10. hidden Home clears expecting/nearEnd but preserves noGrowthBlocked budget", () => {
    const hideAt = feed.indexOf(
      "Persistent tabs: when hidden, clear guard/loading"
    );
    expect(hideAt).toBeGreaterThan(-1);
    // Bound by the next effect comment so P0 cancel lines cannot push the
    // H2 budget comment outside a fixed character window.
    const nextBlockAt = feed.indexOf("Component mount tracking", hideAt);
    expect(nextBlockAt).toBeGreaterThan(hideAt);
    const hideBlock = feed.slice(hideAt, nextBlockAt);
    expect(hideBlock).toContain("setExpectingPageLatch(false)");
    expect(hideBlock).toContain("setNearEnd(false)");
    expect(hideBlock).toContain(
      "do NOT clear noGrowthBlocked or emptyDisplayStreak on hide"
    );
    expect(hideBlock).not.toContain("setNoGrowthBlockedState(false)");
    expect(hideBlock).not.toContain("emptyDisplayStreakRef.current = 0");
  });

  it("11. IO latches expecting before loadMore; rearm respects noGrowthBlocked", () => {
    expect(feed).toContain(
      "Latch pending UI before loadMore guards/lease"
    );
    expect(feed).toContain("setExpectingPageLatch(true)");
    const rearmAt = feed.indexOf("const rearmNearEndObserver");
    expect(rearmAt).toBeGreaterThan(-1);
    const rearmBlock = feed.slice(rearmAt, rearmAt + 800);
    expect(rearmBlock).toContain("noGrowthBlockedRef.current");
  });

  it("12. exhaustedSurface remains distinct from noGrowthBlocked retry", () => {
    expect(feed).toContain("exhaustedSurface");
    expect(feed).toContain(
      '"No more posts" — only when hasMore is false'
    );
    expect(feed).toContain("shouldShowProgressiveFeedNoGrowthRetryFooter");
  });

  it("13. S2R-C lease helpers still own loadMore / soft-refresh recovery", () => {
    expect(feed).toContain("claimFeedLoadingLease");
    expect(feed).toContain("releaseFeedLoadingLeaseIfOwner");
    expect(feed).toContain("expireFeedLoadingLease");
    expect(feed).toContain("shouldBlockOffsetZeroLoadMore");
  });

  it("14. manual retry rearms one controlled attempt without clearing hasMore", () => {
    const retryAt = feed.indexOf("const retryAfterNoGrowth");
    expect(retryAt).toBeGreaterThan(-1);
    const retryBlock = feed.slice(retryAt, retryAt + 450);
    expect(retryBlock).toContain("emptyDisplayStreakRef.current = 0");
    expect(retryBlock).toContain("setNoGrowthBlockedState(false)");
    expect(retryBlock).toContain("setExpectingPageLatch(true)");
    expect(retryBlock).toContain("loadMoreRef.current?.({ userDemanded: true })");
    expect(retryBlock).not.toContain("setHasMore(false)");
  });
});
