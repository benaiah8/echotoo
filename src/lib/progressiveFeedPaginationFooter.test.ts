import { describe, expect, it } from "vitest";
import {
  PROGRESSIVE_FEED_COMPACT_FOOTER_MIN_PX,
  PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX,
  shouldShowProgressiveFeedInFlightSkeletons,
  shouldShowProgressiveFeedNoGrowthRetryFooter,
  shouldShowProgressiveFeedPaginationFooter,
  shouldShowProgressiveFeedPendingSkeletons,
} from "./progressiveFeedPaginationFooter";

describe("progressiveFeedPaginationFooter (H2 correction)", () => {
  const base = {
    hasMore: true,
    isVisible: true,
    loadMoreInFlight: false,
    nearEnd: false,
    expectingPage: false,
    noGrowthBlocked: false,
  };

  it("1. bare near-end without pending does not show footer skeleton", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        nearEnd: true,
      })
    ).toBe(false);
    expect(
      shouldShowProgressiveFeedPendingSkeletons({ showFooter: false })
    ).toBe(false);
  });

  it("2. in-flight pagination shows footer + pending skeletons", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        loadMoreInFlight: true,
      })
    ).toBe(true);
    expect(
      shouldShowProgressiveFeedPendingSkeletons({ showFooter: true })
    ).toBe(true);
    expect(
      shouldShowProgressiveFeedInFlightSkeletons({
        showFooter: true,
        loadMoreInFlight: true,
      })
    ).toBe(true);
  });

  it("3. empty-page chain: expectingPage keeps footer without in-flight", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        expectingPage: true,
        loadMoreInFlight: false,
        nearEnd: false,
      })
    ).toBe(true);
    expect(
      shouldShowProgressiveFeedPendingSkeletons({ showFooter: true })
    ).toBe(true);
  });

  it("4. retry budget exhausted: no loading footer; show retry instead", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        nearEnd: true,
        expectingPage: true,
        noGrowthBlocked: true,
      })
    ).toBe(false);
    expect(
      shouldShowProgressiveFeedNoGrowthRetryFooter({
        hasMore: true,
        isVisible: true,
        noGrowthBlocked: true,
        itemsLength: 12,
      })
    ).toBe(true);
  });

  it("5. genuine hasMore=false clears all footers (filtered exhaustion)", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        hasMore: false,
        nearEnd: true,
        expectingPage: true,
        loadMoreInFlight: true,
      })
    ).toBe(false);
    expect(
      shouldShowProgressiveFeedNoGrowthRetryFooter({
        hasMore: false,
        isVisible: true,
        noGrowthBlocked: true,
        itemsLength: 12,
      })
    ).toBe(false);
  });

  it("6. hidden Home suppresses footer and retry", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        isVisible: false,
        nearEnd: true,
        expectingPage: true,
        loadMoreInFlight: true,
      })
    ).toBe(false);
    expect(
      shouldShowProgressiveFeedNoGrowthRetryFooter({
        hasMore: true,
        isVisible: false,
        noGrowthBlocked: true,
        itemsLength: 12,
      })
    ).toBe(false);
  });

  it("7. nearEnd alone is not pending (no misleading miniature stub)", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        nearEnd: true,
        expectingPage: false,
        loadMoreInFlight: false,
      })
    ).toBe(false);
  });

  it("8. after failure clear: no footer until a new pending latch/in-flight", () => {
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        expectingPage: false,
        loadMoreInFlight: false,
        nearEnd: true,
      })
    ).toBe(false);
  });

  it("9. pending footer reserves stable min height (layout jump guard)", () => {
    expect(PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX).toBeGreaterThanOrEqual(120);
    expect(PROGRESSIVE_FEED_COMPACT_FOOTER_MIN_PX).toBe(
      PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX
    );
  });

  it("10. retry footer requires items already on screen", () => {
    expect(
      shouldShowProgressiveFeedNoGrowthRetryFooter({
        hasMore: true,
        isVisible: true,
        noGrowthBlocked: true,
        itemsLength: 0,
      })
    ).toBe(false);
  });

  it("11. noGrowthBlocked is not mistaken for exhaustion (hasMore stays true)", () => {
    expect(
      shouldShowProgressiveFeedNoGrowthRetryFooter({
        hasMore: true,
        isVisible: true,
        noGrowthBlocked: true,
        itemsLength: 8,
      })
    ).toBe(true);
    expect(
      shouldShowProgressiveFeedPaginationFooter({
        ...base,
        noGrowthBlocked: true,
        loadMoreInFlight: true,
        expectingPage: true,
      })
    ).toBe(false);
  });
});
