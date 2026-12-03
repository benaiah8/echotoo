import { describe, expect, it } from "vitest";
import {
  PEOPLE_DECK_PREFETCH_REMAINING,
  PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS,
  remainingFeedScrollPx,
  shouldPrefetchDiscoverByScrollDistance,
  shouldShowDiscoverPaginationSkeleton,
} from "./matchDeckNavigation";

describe("Discover seamless pagination helpers", () => {
  it("keeps shared overlay/row threshold at 8 and Discover viewport prefetch at 2", () => {
    expect(PEOPLE_DECK_PREFETCH_REMAINING).toBe(8);
    expect(PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS).toBe(2);
  });

  it("prefetch begins within two viewports of remaining scroll", () => {
    const viewportHeight = 700;
    expect(
      shouldPrefetchDiscoverByScrollDistance({
        remainingPx: viewportHeight * 2,
        viewportHeight,
      })
    ).toBe(true);
    expect(
      shouldPrefetchDiscoverByScrollDistance({
        remainingPx: viewportHeight * 2 + 1,
        viewportHeight,
      })
    ).toBe(false);
    expect(
      shouldPrefetchDiscoverByScrollDistance({
        remainingPx: 0,
        viewportHeight,
      })
    ).toBe(true);
  });

  it("remainingFeedScrollPx matches scroll geometry", () => {
    expect(
      remainingFeedScrollPx({
        scrollHeight: 4000,
        scrollTop: 1000,
        clientHeight: 700,
      })
    ).toBe(2300);
  });

  it("Phase 3B / Home H2: skeleton only for in-flight or expectingPage; never bare nearEnd", () => {
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: true,
        nearEnd: false,
      })
    ).toBe(true);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: false,
        expectingPage: true,
      })
    ).toBe(true);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: false,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: true,
        nearEnd: true,
        expectingPage: true,
      })
    ).toBe(false);
  });

  it("soft-blocked suppresses pending chrome (Home H2)", () => {
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        nearEnd: true,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: true,
        nearEnd: true,
        noGrowthBlocked: true,
      })
    ).toBe(false);
  });

  it("presentationPending shows skeleton even when network hasMore is false", () => {
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: false,
        nearEnd: false,
        presentationPending: true,
      })
    ).toBe(true);
    expect(
      shouldShowDiscoverPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: false,
        nearEnd: true,
        presentationPending: false,
      })
    ).toBe(false);
  });
});
