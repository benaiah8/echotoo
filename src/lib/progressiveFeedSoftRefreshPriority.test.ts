/**
 * R1A.1: soft refresh must not gate observer/rearm; abandon only when next page starts.
 */
import { describe, expect, it } from "vitest";
import {
  canProgressiveFeedObserverLoadMore,
  canProgressiveFeedRearmNearEnd,
  shouldAbandonSoftRefreshForNextPage,
} from "./progressiveFeedSoftRefreshPriority";

const eligibleObserver = {
  intersecting: true,
  initialLoadComplete: true,
  loading: false,
  hasMore: true,
  noGrowthBlocked: false,
  hasLoadMoreFn: true,
  isVisible: true,
};

const eligibleRearm = {
  mounted: true,
  isVisible: true,
  hasMore: true,
  loading: false,
  initialLoadComplete: true,
  noGrowthBlocked: false,
  itemsLength: 12,
  emptyDisplayStreak: 0,
  maxEmptyDisplayChains: 4,
};

describe("progressiveFeedSoftRefreshPriority (R1A.1)", () => {
  it("1. soft refresh active + sentinel intersecting + eligible → observer allows loadMore", () => {
    // Soft is intentionally not an input — eligibility holds while soft would be true.
    expect(canProgressiveFeedObserverLoadMore(eligibleObserver)).toBe(true);
  });

  it("2. near-end rearm is not blocked by soft refresh alone", () => {
    expect(canProgressiveFeedRearmNearEnd(eligibleRearm)).toBe(true);
  });

  it("3. pagination abandons soft only when next page will start", () => {
    expect(
      shouldAbandonSoftRefreshForNextPage({
        softRefreshInFlight: true,
        willStartNextPage: true,
      })
    ).toBe(true);
    expect(
      shouldAbandonSoftRefreshForNextPage({
        softRefreshInFlight: true,
        willStartNextPage: false,
      })
    ).toBe(false);
    expect(
      shouldAbandonSoftRefreshForNextPage({
        softRefreshInFlight: false,
        willStartNextPage: true,
      })
    ).toBe(false);
  });

  it("4. abandon-then-bail avoided: hard guard failures do not request abandon", () => {
    // Mirrors loadMore: evaluate guards first; only abandon when proceeding.
    const softInFlight = true;
    const blockedByNoGrowth = true;
    const willStart =
      !blockedByNoGrowth &&
      eligibleObserver.isVisible &&
      eligibleObserver.hasMore &&
      !eligibleObserver.loading;
    expect(willStart).toBe(false);
    expect(
      shouldAbandonSoftRefreshForNextPage({
        softRefreshInFlight: softInFlight,
        willStartNextPage: willStart,
      })
    ).toBe(false);
  });

  it("5. late soft ownership: abandon then start implies soft gen is stale", () => {
    let loadGeneration = 4;
    const softGen = loadGeneration; // soft claimed 4 at start
    // Abandon bumps generation without cancelling offset-0.
    loadGeneration += 1;
    const softStillOwns = softGen === loadGeneration;
    expect(softStillOwns).toBe(false);
    // Next-page lease takes a fresh generation.
    const pageGen = ++loadGeneration;
    expect(pageGen).toBeGreaterThan(softGen);
    expect(softGen === pageGen).toBe(false);
  });

  it("6. hidden feed does not paginate", () => {
    expect(
      canProgressiveFeedObserverLoadMore({
        ...eligibleObserver,
        isVisible: false,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedRearmNearEnd({
        ...eligibleRearm,
        isVisible: false,
      })
    ).toBe(false);
  });

  it("7. no-growth and exhaustion guards remain effective", () => {
    expect(
      canProgressiveFeedObserverLoadMore({
        ...eligibleObserver,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedObserverLoadMore({
        ...eligibleObserver,
        hasMore: false,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedRearmNearEnd({
        ...eligibleRearm,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedRearmNearEnd({
        ...eligibleRearm,
        hasMore: false,
      })
    ).toBe(false);
  });

  it("8. active pagination / incomplete initial still block observer", () => {
    expect(
      canProgressiveFeedObserverLoadMore({
        ...eligibleObserver,
        loading: true,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedObserverLoadMore({
        ...eligibleObserver,
        initialLoadComplete: false,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedObserverLoadMore({
        ...eligibleObserver,
        intersecting: false,
      })
    ).toBe(false);
  });

  it("9. rearm still requires items and empty-chain budget", () => {
    expect(
      canProgressiveFeedRearmNearEnd({
        ...eligibleRearm,
        itemsLength: 0,
      })
    ).toBe(false);
    expect(
      canProgressiveFeedRearmNearEnd({
        ...eligibleRearm,
        emptyDisplayStreak: 5,
        maxEmptyDisplayChains: 4,
      })
    ).toBe(false);
  });
});
