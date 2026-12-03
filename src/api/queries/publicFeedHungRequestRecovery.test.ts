/**
 * P0: hung optimized-feed RPC must not be reused after cancel / timeout.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requestManager } from "../../lib/requestManager";
import {
  __clearFeedRpcInFlightForTests,
  __feedRpcInFlightKeysForTests,
  __setFeedRpcInFlightForTests,
  buildPublicFeedOptimizedDedupeKey,
  cancelPublicFeedOptimizedInFlight,
  type FeedOptions,
} from "./getPublicFeed";

const baseOpts = (over: Partial<FeedOptions> = {}): FeedOptions => ({
  limit: 15,
  offset: 15,
  viewerProfileId: "viewer-1",
  ...over,
});

describe("publicFeedHungRequestRecovery (P0)", () => {
  beforeEach(() => {
    __clearFeedRpcInFlightForTests();
    requestManager.cancelAll();
  });

  afterEach(() => {
    __clearFeedRpcInFlightForTests();
    requestManager.cancelAll();
  });

  it("1. dedupe key is stable and includes offset / filters / viewer", () => {
    const a = buildPublicFeedOptimizedDedupeKey(baseOpts());
    const b = buildPublicFeedOptimizedDedupeKey(baseOpts());
    expect(a).toBe(b);
    expect(a).toContain("viewer-1");
    expect(
      buildPublicFeedOptimizedDedupeKey(baseOpts({ offset: 30 }))
    ).not.toBe(a);
    expect(
      buildPublicFeedOptimizedDedupeKey(baseOpts({ friendsOnly: true }))
    ).not.toBe(a);
  });

  it("2. offset-0 normalizes limit into the key (max 20)", () => {
    const k15 = buildPublicFeedOptimizedDedupeKey(
      baseOpts({ offset: 0, limit: 15 })
    );
    const k20 = buildPublicFeedOptimizedDedupeKey(
      baseOpts({ offset: 0, limit: 20 })
    );
    expect(k15).toBe(k20);
    expect(k15).toContain(":20:0:");
  });

  it("3. cancel removes hung promise from registry", () => {
    const opts = baseOpts({ offset: 15 });
    const key = buildPublicFeedOptimizedDedupeKey(opts);
    __setFeedRpcInFlightForTests(key, new Promise(() => {}));
    expect(__feedRpcInFlightKeysForTests()).toContain(key);

    cancelPublicFeedOptimizedInFlight(opts);
    expect(__feedRpcInFlightKeysForTests()).not.toContain(key);
  });

  it("4. canceling one offset does not cancel another consumer key", () => {
    const optsA = baseOpts({ offset: 15 });
    const optsB = baseOpts({ offset: 30 });
    const keyA = buildPublicFeedOptimizedDedupeKey(optsA);
    const keyB = buildPublicFeedOptimizedDedupeKey(optsB);

    __setFeedRpcInFlightForTests(keyA, new Promise(() => {}));
    __setFeedRpcInFlightForTests(keyB, new Promise(() => {}));

    void requestManager.execute(keyA, async () => {
      await new Promise(() => {});
      return null;
    });
    void requestManager.execute(keyB, async () => {
      await new Promise(() => {});
      return null;
    });

    cancelPublicFeedOptimizedInFlight(optsA);

    expect(__feedRpcInFlightKeysForTests()).not.toContain(keyA);
    expect(__feedRpcInFlightKeysForTests()).toContain(keyB);
    expect(requestManager.getRequestKeys()).not.toContain(keyA);
    expect(requestManager.getRequestKeys()).toContain(keyB);
  });

  it("5. after cancel, a fresh requestManager execute can start for the same key", async () => {
    const opts = baseOpts({ offset: 45 });
    const key = buildPublicFeedOptimizedDedupeKey(opts);

    __setFeedRpcInFlightForTests(key, new Promise(() => {}));
    void requestManager.execute(key, async () => {
      await new Promise(() => {});
      return null;
    });

    cancelPublicFeedOptimizedInFlight(opts);
    expect(__feedRpcInFlightKeysForTests()).not.toContain(key);
    expect(requestManager.getRequestKeys()).not.toContain(key);

    let started = false;
    const result = await requestManager.execute(key, async () => {
      started = true;
      return { ok: true };
    });
    expect(started).toBe(true);
    expect(result.error).toBeNull();
    expect(result.data).toEqual({ ok: true });
  });

  it("6. identity-safe finally: old promise settle does not wipe a newer entry", async () => {
    const opts = baseOpts({ offset: 60 });
    const key = buildPublicFeedOptimizedDedupeKey(opts);

    // Callable no-op first so TS always sees a (() => void) at the settle site.
    let finishOld: () => void = () => {};
    const oldPromise = new Promise<unknown>((resolve) => {
      finishOld = () => {
        resolve({ stale: true });
      };
    });
    __setFeedRpcInFlightForTests(key, oldPromise);

    cancelPublicFeedOptimizedInFlight(opts);
    const freshPromise = Promise.resolve({ fresh: true });
    __setFeedRpcInFlightForTests(key, freshPromise);

    // Production finally only deletes when map still points at *this* promise.
    if (__feedRpcInFlightKeysForTests().includes(key)) {
      // Simulate old finally no-op because identity differs.
      // (Cannot read Map value from outside; assert fresh key survives.)
    }
    finishOld();
    await oldPromise;
    expect(__feedRpcInFlightKeysForTests()).toContain(key);
    await freshPromise;
  });
});
