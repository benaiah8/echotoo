import { describe, expect, it } from "vitest";
import {
  PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX,
  nextDiscoverNoGrowthRetryCount,
  shouldClearDiscoverBlockedLengthOnSettle,
  shouldShowDiscoverPaginationSkeleton,
} from "./matchDeckNavigation";

describe("Discover no-growth pagination recovery (B1)", () => {
  it("1: near-end settle can clear blocked length while hasMore", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: 0,
      })
    ).toBe(true);
  });

  it("2: empty/no-growth then valid path — retries remain until max", () => {
    let retries = 0;
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: retries,
      })
    ).toBe(true);
    retries = nextDiscoverNoGrowthRetryCount({
      previousRetries: retries,
      lengthGrew: false,
      userScrolled: false,
    });
    expect(retries).toBe(1);
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: retries,
      })
    ).toBe(true);
    retries = nextDiscoverNoGrowthRetryCount({
      previousRetries: retries,
      lengthGrew: false,
      userScrolled: false,
    });
    expect(retries).toBe(PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX);
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: retries,
      })
    ).toBe(false);
  });

  it("3: no-growth while user stops scrolling still allows settle retry", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 40,
        orderedLength: 40,
        noGrowthRetries: 0,
      })
    ).toBe(true);
  });

  it("4: unchanged length while still in flight does not clear block", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: true,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: 0,
      })
    ).toBe(false);
  });

  it("5: genuine exhaustion never clears block for another fetch", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: false,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: 0,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: false,
        nearEnd: true,
        expectingPage: true,
      })
    ).toBe(false);
  });

  it("6: failed/settled path still respects hasMore for retry", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 12,
        orderedLength: 12,
        noGrowthRetries: 0,
      })
    ).toBe(true);
  });

  it("7: delayed response — not near-end yet keeps block until near-end", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: false,
        blockedLength: 20,
        orderedLength: 20,
        noGrowthRetries: 0,
      })
    ).toBe(false);
  });

  it("8: rapid near-end — retry count advances; scroll resets budget", () => {
    let retries = 0;
    retries = nextDiscoverNoGrowthRetryCount({
      previousRetries: retries,
      lengthGrew: false,
      userScrolled: false,
    });
    retries = nextDiscoverNoGrowthRetryCount({
      previousRetries: retries,
      lengthGrew: false,
      userScrolled: false,
    });
    expect(retries).toBe(2);
    retries = nextDiscoverNoGrowthRetryCount({
      previousRetries: retries,
      lengthGrew: false,
      userScrolled: true,
    });
    expect(retries).toBe(0);
  });

  it("9: hidden→visible modeled as userScrolled reset", () => {
    expect(
      nextDiscoverNoGrowthRetryCount({
        previousRetries: 2,
        lengthGrew: false,
        userScrolled: true,
      })
    ).toBe(0);
  });

  it("10: length growth resets retry budget", () => {
    expect(
      nextDiscoverNoGrowthRetryCount({
        previousRetries: 2,
        lengthGrew: true,
        userScrolled: false,
      })
    ).toBe(0);
  });

  it("11: Phase 3B / Home H2 — soft-block hides pending chrome; staging still shows", () => {
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: true,
        nearEnd: true,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: false,
        expectingPage: true,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        expectingPage: false,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: false,
        nearEnd: false,
        presentationPending: true,
        noGrowthBlocked: true,
      })
    ).toBe(true);
  });

  it("12: blocked length mismatch (growth) does not need settle clear", () => {
    expect(
      shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        blockedLength: 20,
        orderedLength: 35,
        noGrowthRetries: 0,
      })
    ).toBe(false);
  });
});
