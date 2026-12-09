import { describe, expect, it, vi } from "vitest";
import { awaitDataCacheReady, DATA_CACHE_READY_WAIT_MS } from "./dataCache";
import {
  filteredEmptyScanNeedsUserResume,
  HOME_FEED_ATTEMPTS_PER_GENERATION,
  HOME_FEED_TIMEOUT_REPLACEMENTS,
  shouldContinueFilteredEmptyScan,
  shouldPauseFeedLookahead,
  shouldReplaceCancelledOwnedLoad,
  shouldReplaceTimedOutFeedLoad,
  shouldRetryOwnedFeedLoad,
} from "./homeFeedDelivery";
import { HOME_FEED_CYCLE_MAX_SCAN_PAGES } from "./homeFeedCycle";
import { inferHasMoreAfterPage } from "./homeFeedPagination";
import {
  claimInFlightOffset,
  createInFlightOffsetOwners,
} from "./progressiveFeedInFlightOwnership";
import {
  createHomeRecoveryState,
  reduceHomeRecovery,
} from "./homeFeedRecovery";

describe("timeout recovery", () => {
  it("does not retry a retired, hidden, or spent generation", () => {
    expect(
      shouldRetryOwnedFeedLoad({
        attempt: 1,
        requestGeneration: 4,
        currentGeneration: 4,
        mounted: true,
        visible: true,
      }),
    ).toBe(true);
    expect(
      shouldRetryOwnedFeedLoad({
        attempt: 1,
        requestGeneration: 4,
        currentGeneration: 5,
        mounted: true,
        visible: true,
      }),
    ).toBe(false);
    expect(
      shouldRetryOwnedFeedLoad({
        attempt: 1,
        requestGeneration: 4,
        currentGeneration: 4,
        mounted: true,
        visible: false,
      }),
    ).toBe(false);
    expect(
      shouldRetryOwnedFeedLoad({
        attempt: HOME_FEED_ATTEMPTS_PER_GENERATION,
        requestGeneration: 4,
        currentGeneration: 4,
        mounted: true,
        visible: true,
      }),
    ).toBe(false);
  });

  it("allows two hung replacements and then stops", () => {
    expect(shouldReplaceTimedOutFeedLoad({ consecutiveTimeouts: 1 })).toBe(true);
    expect(shouldReplaceTimedOutFeedLoad({ consecutiveTimeouts: 2 })).toBe(true);
    expect(
      shouldReplaceTimedOutFeedLoad({
        consecutiveTimeouts: HOME_FEED_TIMEOUT_REPLACEMENTS + 1,
      }),
    ).toBe(false);
  });
});

describe("filtered-empty chains", () => {
  const base = {
    enabled: true,
    maxScanPages: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
    deliveredCount: 0,
    consumedOffset: 15,
    hasMore: true,
  };

  it("keeps scanning a raw page that drew nothing, inside the cycle cap", () => {
    expect(shouldContinueFilteredEmptyScan({ ...base, pagesScanned: 1 })).toBe(
      true,
    );
    expect(
      shouldContinueFilteredEmptyScan({
        ...base,
        pagesScanned: HOME_FEED_CYCLE_MAX_SCAN_PAGES - 1,
      }),
    ).toBe(true);
    expect(
      shouldContinueFilteredEmptyScan({
        ...base,
        pagesScanned: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
      }),
    ).toBe(false);
  });

  it("stops on a delivered page, a raw empty page, or real exhaustion", () => {
    expect(
      shouldContinueFilteredEmptyScan({ ...base, pagesScanned: 1, deliveredCount: 3 }),
    ).toBe(false);
    expect(
      shouldContinueFilteredEmptyScan({ ...base, pagesScanned: 1, consumedOffset: 0 }),
    ).toBe(false);
    expect(
      shouldContinueFilteredEmptyScan({ ...base, pagesScanned: 1, hasMore: false }),
    ).toBe(false);
    expect(
      inferHasMoreAfterPage({
        consumedOffsetThisPage: 0,
        requestedLimit: 15,
        nextOffset: 30,
        count: 100,
        countIsAuthoritative: true,
      }),
    ).toBe(false);
  });

  it("asks the user to resume at the cap without declaring the feed finished", () => {
    expect(
      filteredEmptyScanNeedsUserResume({
        enabled: true,
        pagesScanned: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
        maxScanPages: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
        deliveredCount: 0,
        hasMore: true,
      }),
    ).toBe(true);
    expect(
      filteredEmptyScanNeedsUserResume({
        enabled: true,
        pagesScanned: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
        maxScanPages: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
        deliveredCount: 0,
        hasMore: false,
      }),
    ).toBe(false);
  });
});

describe("offline recovery", () => {
  it("publishes one pagination resume and does not replace posts by itself", () => {
    const started = createHomeRecoveryState(false);
    const back = reduceHomeRecovery(started, {
      type: "online",
      now: 1_000,
      homeVisible: true,
    });
    expect(back.publish).toMatchObject({
      epoch: 1,
      resumePagination: true,
      filteredSoftRefresh: false,
    });
    expect(
      reduceHomeRecovery(back.state, {
        type: "online",
        now: 2_000,
        homeVisible: true,
      }).publish,
    ).toBeNull();
  });

  it("holds the resume while Home is hidden", () => {
    const hidden = reduceHomeRecovery(createHomeRecoveryState(false), {
      type: "online",
      now: 50,
      homeVisible: false,
    });
    expect(hidden.publish).toBeNull();
    expect(hidden.state.pending?.resumePagination).toBe(true);
  });
});

describe("slow connections", () => {
  it("pauses lookahead and still allows a sentinel the user has reached", () => {
    expect(
      shouldPauseFeedLookahead({
        pauseLookahead: true,
        sentinelTop: 900,
        viewportBottom: 800,
        userDemanded: false,
      }),
    ).toBe(true);
    expect(
      shouldPauseFeedLookahead({
        pauseLookahead: true,
        sentinelTop: 700,
        viewportBottom: 800,
        userDemanded: false,
      }),
    ).toBe(false);
    expect(
      shouldPauseFeedLookahead({
        pauseLookahead: true,
        sentinelTop: 900,
        viewportBottom: 800,
        userDemanded: true,
      }),
    ).toBe(false);
    expect(
      shouldPauseFeedLookahead({
        pauseLookahead: false,
        sentinelTop: 900,
        viewportBottom: 800,
        userDemanded: false,
      }),
    ).toBe(false);
  });
});

describe("rapid scrolling", () => {
  it("keeps one owner for an offset that is already in flight", () => {
    const owners = createInFlightOffsetOwners();
    const key = "30:15";
    expect(owners.has(key)).toBe(false);
    claimInFlightOffset(owners, key, 1);
    expect(owners.has(key)).toBe(true);
    expect(owners.size).toBe(1);
    expect(owners.get(key)).toBe(1);
  });
});

describe("visibility transitions", () => {
  it("a hidden feed does not retry the generation it still owns", () => {
    expect(
      shouldRetryOwnedFeedLoad({
        attempt: 1,
        requestGeneration: 2,
        currentGeneration: 2,
        mounted: true,
        visible: false,
      }),
    ).toBe(false);
    expect(
      shouldRetryOwnedFeedLoad({
        attempt: 1,
        requestGeneration: 2,
        currentGeneration: 2,
        mounted: false,
        visible: true,
      }),
    ).toBe(false);
  });

  it("does not back off a cancellation, supersession, or authorization failure", () => {
    const owned = {
      attempt: 1,
      requestGeneration: 2,
      currentGeneration: 2,
      mounted: true,
      visible: true,
    };
    expect(
      shouldRetryOwnedFeedLoad({ ...owned, error: new Error("Aborted") }),
    ).toBe(false);
    expect(
      shouldRetryOwnedFeedLoad({
        ...owned,
        error: new Error("SessionSuperseded"),
      }),
    ).toBe(false);
    expect(
      shouldRetryOwnedFeedLoad({
        ...owned,
        error: Object.assign(new Error("denied"), { status: 401 }),
      }),
    ).toBe(false);
    expect(
      shouldRetryOwnedFeedLoad({
        ...owned,
        error: new TypeError("Failed to fetch"),
      }),
    ).toBe(true);
  });

  it("replaces one cancelled or superseded load that still owns the surface", () => {
    const owned = {
      replacements: 0,
      requestGeneration: 3,
      currentGeneration: 3,
      mounted: true,
      visible: true,
    };
    expect(
      shouldReplaceCancelledOwnedLoad({
        ...owned,
        error: new Error("Aborted"),
      }),
    ).toBe(true);
    expect(
      shouldReplaceCancelledOwnedLoad({
        ...owned,
        error: new Error("SessionSuperseded"),
      }),
    ).toBe(true);
    expect(
      shouldReplaceCancelledOwnedLoad({
        ...owned,
        replacements: 1,
        error: new Error("Aborted"),
      }),
    ).toBe(false);
    expect(
      shouldReplaceCancelledOwnedLoad({
        ...owned,
        visible: false,
        error: new Error("Aborted"),
      }),
    ).toBe(false);
    expect(
      shouldReplaceCancelledOwnedLoad({
        ...owned,
        error: Object.assign(new Error("denied"), { status: 403 }),
      }),
    ).toBe(false);
  });
});

describe("cache readiness", () => {
  it("continues when cache preload does not resolve", async () => {
    vi.useFakeTimers();
    let released = false;
    const ready = new Promise<void>(() => {});
    const pending = awaitDataCacheReady(ready, DATA_CACHE_READY_WAIT_MS).then(
      () => {
        released = true;
      },
    );
    await vi.advanceTimersByTimeAsync(DATA_CACHE_READY_WAIT_MS);
    await pending;
    expect(released).toBe(true);
    vi.useRealTimers();
  });
});
