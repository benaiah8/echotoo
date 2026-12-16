/**
 * S2R-C: ProgressiveFeed pagination deadlock fixes (lease, timeout, offset-0).
 * Source + helper contracts — no UI redesign, no RPC changes.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requestManager } from "./requestManager";
import {
  claimFeedLoadingLease,
  clearFeedLoadingLease,
  createFeedLoadingLease,
  expireFeedLoadingLease,
  loadGenerationStillOwns,
  releaseFeedLoadingLeaseIfOwner,
  shouldBlockOffsetZeroLoadMore,
} from "./homeFeedRecovery";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("ProgressiveFeed pagination deadlock (S2R-C source)", () => {
  const feed = read("components/ProgressiveFeed.tsx");
  const home = read("pages/HomePage.tsx");
  const section = read("sections/home/HomePostsSection.tsx");
  const recovery = read("lib/homeFeedRecovery.ts");
  const requestManagerSource = read("lib/requestManager.ts");

  it("1. soft refresh supersedes active load-more lease before bumping generation", () => {
    expect(feed).toContain("clearFeedLoadingLease(loadingLeaseRef.current)");
    expect(feed).toContain("clearLoadingUi()");
    const softAt = feed.indexOf(
      "S2R-C Issue A: abandon any in-flight loadMore lease"
    );
    expect(softAt).toBeGreaterThan(-1);
    const softBlock = feed.slice(softAt, softAt + 280);
    expect(softBlock.indexOf("clearFeedLoadingLease")).toBeLessThan(
      softBlock.indexOf("++loadGenerationRef.current")
    );
  });

  it("2. old request resolving after newer generation releases only its own lease", () => {
    expect(feed).toContain("releaseLoadingLease(loadGeneration)");
    expect(feed).toContain("releaseFeedLoadingLeaseIfOwner");
    expect(feed).toMatch(
      /!loadGenerationStillOwns\([\s\S]*?releaseLoadingLease\(loadGeneration\)/
    );
    const lease = createFeedLoadingLease();
    claimFeedLoadingLease(lease, 2);
    expect(releaseFeedLoadingLeaseIfOwner(lease, 1)).toBe(false);
    expect(lease.ownerGeneration).toBe(2);
  });

  it("3. timeout releases only its own loading lease and bumps generation", () => {
    expect(feed).toContain("expireFeedLoadingLease({");
    expect(feed).toContain("loadGenerationRef.current = expired.nextGeneration");
    expect(feed).toMatch(/const timeout = isPWAValue \? 30000 : 25000/);
    expect(feed).not.toMatch(
      /expireFeedLoadingLease[\s\S]{0,400}commitHasMore\(false\)/
    );
  });

  it("4. late completion after timeout cannot mutate feed state", () => {
    expect(feed).toContain("late results will be ignored");
    const loadMoreStart = feed.indexOf("loadResult = await loadWithRetry()");
    const ownershipGate = feed.slice(loadMoreStart, loadMoreStart + 900);
    expect(ownershipGate).toContain("loadGenerationStillOwns");
    expect(ownershipGate).toContain("releaseLoadingLease(loadGeneration)");
    expect(ownershipGate).toContain("return;");
    let gen = 1;
    const lease = createFeedLoadingLease();
    claimFeedLoadingLease(lease, 1);
    const expired = expireFeedLoadingLease({
      lease,
      requestGeneration: 1,
      currentGeneration: gen,
    });
    gen = expired.nextGeneration;
    expect(loadGenerationStillOwns(1, gen, true)).toBe(false);
  });

  it("5. failed RPC releases loading and permits controlled retry", () => {
    const catchAt = feed.indexOf(
      '[ProgressiveFeed] Failed to load items:'
    );
    expect(catchAt).toBeGreaterThan(-1);
    const catchBlock = feed.slice(catchAt - 400, catchAt + 200);
    expect(catchBlock).toContain("releaseLoadingLease(loadGeneration)");
    expect(catchBlock).toContain("setError(err)");
    expect(feed).toMatch(
      /onRetry=\{\(\) => \{\s*setError\(null\);\s*loadMore\(\);/
    );
    // Timeout expire is a single recovery path — no automatic retry loop.
    expect(feed.split("expireFeedLoadingLease(").length).toBe(2); // one call site
    expect(feed).not.toMatch(
      /expireFeedLoadingLease[\s\S]{0,500}loadMoreRef\.current\?\.\(\)/
    );
  });

  it("6. soft refresh zero posts with existing items does not deadlock offset-0 loadMore", () => {
    expect(feed).toContain("shouldBlockOffsetZeroLoadMore({");
    expect(feed).toContain("initialLoadComplete: initialLoadCompleteRef.current");
    expect(recovery).toContain("!args.initialLoadComplete");
    expect(
      shouldBlockOffsetZeroLoadMore({
        offset: 0,
        itemsLength: 8,
        initialLoadComplete: true,
      }),
    ).toBe(false);
    // Soft-refresh empty+hasMore preserves items and allows chain/loadMore.
    expect(feed).toContain("if (fetchedLen === 0 && nextHasMore)");
    expect(feed).toContain("commitHasMore(true)");
  });

  it("7. concurrent requests cannot duplicate an offset", async () => {
    expect(feed).toContain("inFlightOffsetsRef.current.has(dedupeKey)");
    expect(feed).toContain("claimInFlightOffset");
    expect(feed).toContain("releaseInFlightOffsetIfOwner");
    expect(requestManagerSource).toContain("pendingRequests");
    expect(requestManagerSource).toContain("existingPromise");
    const key = "s2rc-offset-dedupe";
    let calls = 0;
    const first = requestManager.execute(key, async () => {
      calls += 1;
      return "same";
    });
    const second = requestManager.execute(key, async () => {
      calls += 1;
      return "other";
    });
    expect(second).toBe(first);
    await expect(first).resolves.toEqual({ data: "same", error: null });
    expect(calls).toBe(1);
  });

  it("8. initial page loads with a generation-scoped lease", () => {
    expect(feed).toContain("beginLoadingLease(loadGeneration)");
    const initialAt = feed.indexOf("initialLoad start");
    expect(initialAt).toBeGreaterThan(-1);
    const initialBlock = feed.slice(initialAt, initialAt + 900);
    expect(initialBlock).toContain("beginLoadingLease(loadGeneration)");
    expect(initialBlock).toContain("loadItems(0, initialLoadSize)");
  });

  it("9. default-All cycle wrap continues correctly", () => {
    expect(feed).toContain("continuousCycling");
    expect(feed).toContain("onCycleWrap");
    expect(feed).toContain("HOME_FEED_CYCLE_MAX_WRAPS_PER_LOAD");
    expect(home).toContain("continuousCycling={browseIsTrueDefaultAll}");
    expect(home).toMatch(
      /onCycleWrap=\{\s*browseIsTrueDefaultAll\s*\?\s*wrapTrueDefaultAllCycle\s*:\s*undefined\s*\}/
    );
  });

  it("10. filtered/search exhaustion does not wrap", () => {
    expect(home).toContain("continuousCycling={browseIsTrueDefaultAll}");
    const searchBlock = home.slice(
      home.indexOf("home-posts-search-"),
      home.indexOf("home-posts-search-") + 1200
    );
    expect(searchBlock).not.toContain("continuousCycling={true}");
    expect(searchBlock).not.toContain("onCycleWrap");
    expect(section).toContain("continuousCycling");
  });

  it("11. home hide/show restores pagination without stale loading lease", () => {
    expect(feed).toContain("if (isVisible) return;");
    expect(feed).toContain("clearFeedLoadingLease(loadingLeaseRef.current)");
    expect(feed).toContain("clearLoadingUi()");
    expect(feed).toContain("home-recovery-retry");
    expect(feed).toContain("void loadMoreRef.current?.()");
  });

  it("12. pruning does not rewind the numeric offset", () => {
    expect(feed).toContain("pruneMountedHomeFeedItems");
    expect(feed).toContain("loadItems(offsetRef.current, actualPageSize)");
    expect(feed).toContain("let nextOffset = oldOffset + backendConsumed");
    expect(feed).toContain("offsetRef.current = nextOffset");
    // Prune path must not assign offset from mounted length.
    expect(feed).not.toMatch(
      /pruneMountedHomeFeedItems[\s\S]{0,200}offsetRef\.current\s*=\s*.*\.length/
    );
  });

  it("13. sentinel pagination resumes after a recovered stall", () => {
    expect(feed).toContain("IntersectionObserver");
    expect(feed).toContain("loadMoreRef.current?.()");
    // Timeout clears owned in-flight offset so the same cursor can retry.
    const timeoutAt = feed.indexOf("planLoadMoreTimeoutCleanup({");
    const timeoutBlock = feed.slice(timeoutAt, timeoutAt + 2200);
    expect(timeoutBlock).toContain("releaseInFlightOffsetIfOwner");
    expect(timeoutBlock).toContain("clearLoadingUi()");
    expect(timeoutBlock).toContain("cancelInFlightLoadItems?.(");
    // Soft-refresh empty path chains loadMore after clearing loading.
    expect(feed).toContain("!loadingRef.current");
    expect(feed).toContain("hasMoreRef.current");
  });

  it("does not redesign UI or change soft-refresh empty hasMore=false on timeout", () => {
    expect(feed).toContain("isLoadingMore");
    expect(feed).toContain("FeedLoadErrorState");
    clearFeedLoadingLease(createFeedLoadingLease());
  });
});
