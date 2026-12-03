/**
 * Phase 2C: stale isLoadingMore must not orphan expecting / block pagination.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  claimInFlightOffset,
  createInFlightOffsetOwners,
  planLoadMoreTimeoutCleanup,
  releaseInFlightOffsetIfOwner,
} from "./progressiveFeedInFlightOwnership";
import {
  canProgressiveFeedObserverLoadMore,
  canProgressiveFeedRearmNearEnd,
  shouldAbandonSoftRefreshForNextPage,
} from "./progressiveFeedSoftRefreshPriority";
import {
  shouldShowProgressiveFeedNoGrowthRetryFooter,
  shouldShowProgressiveFeedPaginationFooter,
} from "./progressiveFeedPaginationFooter";
import {
  getProgressiveFeedLoadMoreLoadingBlock,
  shouldRearmAfterFailedLoadMoreStart,
  staleIsLoadingMoreMustNotBlock,
} from "./progressiveFeedLoadMoreGate";

const feed = readFileSync(
  join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
  "utf8"
);

describe("progressiveFeedLoadMoreGate (Phase 2C)", () => {
  it("1. page complete: loadingRef=false + stale isLoadingMore must not block", () => {
    expect(
      staleIsLoadingMoreMustNotBlock({
        loadingRef: false,
        isLoadingMoreState: true,
      })
    ).toBe(true);
    expect(
      getProgressiveFeedLoadMoreLoadingBlock({
        loadingRef: false,
        hasMore: true,
      })
    ).toBeNull();
  });

  it("2. next-page may start under valid ownership when only React state lags", () => {
    const block = getProgressiveFeedLoadMoreLoadingBlock({
      loadingRef: false,
      hasMore: true,
    });
    expect(block).toBeNull();
    // Observer path agrees (ref-only loading).
    expect(
      canProgressiveFeedObserverLoadMore({
        intersecting: true,
        initialLoadComplete: true,
        loading: false,
        hasMore: true,
        noGrowthBlocked: false,
        hasLoadMoreFn: true,
        isVisible: true,
      })
    ).toBe(true);
  });

  it("3. same-turn chain after accept: loading gate allows progress", () => {
    // Lease released → loadingRef false → chain may call loadMore.
    expect(
      getProgressiveFeedLoadMoreLoadingBlock({
        loadingRef: false,
        hasMore: true,
      })
    ).toBeNull();
  });

  it("4. failed anticipatory start: orphan expecting schedules rearm; cleared does not", () => {
    expect(
      shouldRearmAfterFailedLoadMoreStart({
        loadingRef: false,
        expectingPage: true,
      })
    ).toBe(true);
    expect(
      shouldRearmAfterFailedLoadMoreStart({
        loadingRef: false,
        expectingPage: false,
      })
    ).toBe(false);
    expect(
      shouldRearmAfterFailedLoadMoreStart({
        loadingRef: true,
        expectingPage: true,
      })
    ).toBe(false);
  });

  it("5. sticky IO recovery eligibility when idle near end", () => {
    expect(
      canProgressiveFeedRearmNearEnd({
        mounted: true,
        isVisible: true,
        hasMore: true,
        loading: false,
        initialLoadComplete: true,
        noGrowthBlocked: false,
        itemsLength: 30,
        emptyDisplayStreak: 0,
        maxEmptyDisplayChains: 3,
      })
    ).toBe(true);
  });

  it("6. genuine active lease still blocks duplicate next-page", () => {
    const block = getProgressiveFeedLoadMoreLoadingBlock({
      loadingRef: true,
      hasMore: true,
    });
    expect(block).toEqual({
      reason: "loading_ref",
      clearExpecting: false,
    });
  });

  it("7. in-flight dedupe + generation ownership remain intact", () => {
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "195:15", 4);
    expect(owners.has("195:15")).toBe(true);
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 4,
      currentGeneration: 4,
      leaseOwnerGeneration: 4,
      pinOwnerGeneration: owners.get("195:15"),
      didMarkInFlight: true,
    });
    expect(plan.releasePin).toBe(true);
    expect(releaseInFlightOffsetIfOwner(owners, "195:15", 4)).toBe(true);
    expect(owners.has("195:15")).toBe(false);
  });

  it("8. R1A.1 soft refresh still does not gate observer/rearm", () => {
    expect(
      shouldAbandonSoftRefreshForNextPage({
        softRefreshInFlight: true,
        willStartNextPage: true,
      })
    ).toBe(true);
    expect(
      canProgressiveFeedObserverLoadMore({
        intersecting: true,
        initialLoadComplete: true,
        loading: false,
        hasMore: true,
        noGrowthBlocked: false,
        hasLoadMoreFn: true,
        isVisible: true,
      })
    ).toBe(true);
  });

  it("9. Phase 2B superseded timeout still releases pin only", () => {
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 5,
      currentGeneration: 6,
      leaseOwnerGeneration: null,
      pinOwnerGeneration: 5,
      didMarkInFlight: true,
    });
    expect(plan.kind).toBe("superseded_pin_only");
    expect(plan.cancelRpc).toBe(false);
  });

  it("10. H2 empty-chain footer + no-growth semantics unchanged", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        hasMore: true,
        isVisible: true,
        loadMoreInFlight: false,
        expectingPage: true,
        noGrowthBlocked: false,
      })
    ).toBe(true);
    expect(
      shouldShowProgressiveFeedNoGrowthRetryFooter({
        hasMore: true,
        isVisible: true,
        noGrowthBlocked: true,
        itemsLength: 30,
      })
    ).toBe(true);
    expect(
      getProgressiveFeedLoadMoreLoadingBlock({
        loadingRef: false,
        hasMore: false,
      })
    ).toEqual({ reason: "has_more_false", clearExpecting: true });
  });

  it("11. ProgressiveFeed uses loadingRef gate; no is_loading_more_state block", () => {
    expect(feed).toContain("getProgressiveFeedLoadMoreLoadingBlock");
    expect(feed).not.toContain("is_loading_more_state");
    expect(feed).toContain(
      "if (!loadingRef.current && expectingPageRef.current)"
    );
    // loadMore must not OR closed-over isLoadingMore into the loading gate.
    const gateAt = feed.indexOf("getProgressiveFeedLoadMoreLoadingBlock({");
    expect(gateAt).toBeGreaterThan(-1);
    const gateBlock = feed.slice(gateAt, gateAt + 200);
    expect(gateBlock).toContain("loadingRef: loadingRef.current");
    expect(gateBlock).toContain("hasMore: hasMoreRef.current");
    expect(gateBlock).not.toContain("isLoadingMore");
  });

  it("12. Home/Profile/PTR compatibility: isLoadingMore remains UI state", () => {
    expect(feed).toContain("const [isLoadingMore, setIsLoadingMore]");
    expect(feed).toContain("setIsLoadingMore(true)");
    expect(feed).toContain("setIsLoadingMore(false)");
    // Footer still considers React loading UI for skeleton.
    expect(feed).toContain("loadMoreInFlight: isLoadingMore");
  });
});
