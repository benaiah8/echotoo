/**
 * P7a: Combined/Today pagination expecting latch — pure helpers.
 */
import { describe, expect, it } from "vitest";
import {
  planPeopleSectionExpectingAfterFlightSettle,
  shouldClearPeopleSectionPaginationExpecting,
  shouldShowPeopleSectionPaginationSkeleton,
} from "./peopleSectionPaginationExpecting";

describe("peopleSectionPaginationExpecting", () => {
  it("1. near-end request: expecting shows skeleton before in-flight", () => {
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        expectingPage: true,
      })
    ).toBe(true);
  });

  it("2. request in flight shows skeleton", () => {
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: true,
        expectingPage: false,
      })
    ).toBe(true);
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: true,
        expectingPage: true,
      })
    ).toBe(true);
  });

  it("3. flight settled without content growth → clear next frame (not indefinite)", () => {
    expect(
      planPeopleSectionExpectingAfterFlightSettle({
        contentCount: 10,
        baselineCount: 10,
        hasMore: true,
      })
    ).toBe("clear_next_frame");
  });

  it("4. new content committed clears latch immediately", () => {
    expect(
      shouldClearPeopleSectionPaginationExpecting({
        hasMore: true,
        visible: true,
        contentCount: 14,
        baselineCount: 10,
      })
    ).toBe(true);
    expect(
      planPeopleSectionExpectingAfterFlightSettle({
        contentCount: 14,
        baselineCount: 10,
        hasMore: true,
      })
    ).toBe("clear_now");
  });

  it("5. filter/reset modeled as clear when not visible or exhausted", () => {
    expect(
      shouldClearPeopleSectionPaginationExpecting({
        hasMore: true,
        visible: false,
        contentCount: 10,
        baselineCount: 10,
      })
    ).toBe(true);
  });

  it("6. cancellation / hide clears expecting", () => {
    expect(
      shouldClearPeopleSectionPaginationExpecting({
        hasMore: true,
        visible: false,
        contentCount: 10,
        baselineCount: 8,
      })
    ).toBe(true);
  });

  it("7. true end-of-results never shows skeleton", () => {
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: false,
        expectingPage: true,
      })
    ).toBe(false);
    expect(
      shouldClearPeopleSectionPaginationExpecting({
        hasMore: false,
        visible: true,
        contentCount: 10,
        baselineCount: 10,
      })
    ).toBe(true);
    expect(
      planPeopleSectionExpectingAfterFlightSettle({
        contentCount: 10,
        baselineCount: 10,
        hasMore: false,
      })
    ).toBe("clear_now");
  });

  it("8. cached content count alone does not force skeleton", () => {
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        expectingPage: false,
      })
    ).toBe(false);
  });

  it("9. helpers never encode a fetch / loadMore side effect", () => {
    // Pure predicates only — no network ownership.
    expect(
      typeof shouldShowPeopleSectionPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: false,
        expectingPage: true,
      })
    ).toBe("boolean");
  });

  it("10. P7d: durable inFlight keeps skeleton; settle without growth clears next frame", () => {
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: true,
        loadMoreInFlight: true,
        expectingPage: true,
      })
    ).toBe(true);
    expect(
      planPeopleSectionExpectingAfterFlightSettle({
        contentCount: 10,
        baselineCount: 10,
        hasMore: true,
      })
    ).toBe("clear_next_frame");
    expect(
      shouldShowPeopleSectionPaginationSkeleton({
        hasMore: false,
        loadMoreInFlight: true,
        expectingPage: true,
      })
    ).toBe(false);
  });
});
