/**
 * Phase 3B.1: coalesce Open Plan / Duo own-cache persist + notify on bulk hydrate.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __resetSocialActionPersistForTests,
  persistDuoOwnState,
  persistOpenPlanOwnState,
  persistDuoOwnStatesBatch,
  persistOpenPlanOwnStatesBatch,
  readSocialActionPersistBag,
} from "../socialActionPersistCache";
import {
  __resetOpenPlanOwnCacheForTests,
  getCachedOpenPlanOwn,
  runOpenPlanOwnCacheBatch,
  setCachedOpenPlanOwn,
  subscribeOpenPlanCache,
} from "../openPlanCache";
import {
  __resetPairUpOwnCacheForTests,
  getCachedPairUp,
  runPairUpOwnCacheBatch,
  setCachedPairUp,
  subscribePairUpCache,
} from "../pairUpCache";
import {
  __resetOpenPlanOwnStoreForTests,
  __setOpenPlanOwnViewerForTests,
  applyFetchedOpenPlanOwnState,
  markLocalOpenPlanMutation,
} from "../openPlanOwnStore";
import {
  __resetPairUpJoinStoreForTests,
  __setPairUpJoinViewerForTests,
  applyFetchedPairUpJoinState,
  markLocalPairUpMutation,
} from "../pairUpJoinStore";
import type { OpenPlanOpportunity, PairUpOpportunity } from "../people/types";

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: vi.fn((k: string, v: string) => {
      map.set(k, v);
    }),
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function openPlanOpp(postId: string, id = `opp-${postId}`): OpenPlanOpportunity {
  return {
    id,
    source_post_id: postId,
    creator_id: "u1",
    created_at: new Date().toISOString(),
    occurs_at: new Date().toISOString(),
    description: null,
    occurs_time_explicit: true,
  } as OpenPlanOpportunity;
}

function pairOpp(postId: string, id = `duo-${postId}`): PairUpOpportunity {
  return {
    id,
    source_post_id: postId,
    status: "active",
    description: null,
    discoverable_until: "2099-01-01T00:00:00.000Z",
    created_at: new Date().toISOString(),
  };
}

describe("socialOwnCacheBatch (Phase 3B.1)", () => {
  let storage: ReturnType<typeof makeStorage>;

  beforeEach(() => {
    storage = makeStorage();
    vi.stubGlobal("localStorage", storage);
    __resetSocialActionPersistForTests();
    __resetOpenPlanOwnCacheForTests();
    __resetPairUpOwnCacheForTests();
    __resetOpenPlanOwnStoreForTests();
    __resetPairUpJoinStoreForTests();
    __setOpenPlanOwnViewerForTests("u1");
    __setPairUpJoinViewerForTests("u1");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("1. batch hydration of multiple IDs writes memory for each", () => {
    runOpenPlanOwnCacheBatch(() => {
      for (const id of ["p1", "p2", "p3"]) {
        applyFetchedOpenPlanOwnState("u1", id, openPlanOpp(id));
      }
    });
    expect(getCachedOpenPlanOwn("u1", "p1")?.id).toBe("opp-p1");
    expect(getCachedOpenPlanOwn("u1", "p2")?.id).toBe("opp-p2");
    expect(getCachedOpenPlanOwn("u1", "p3")?.id).toBe("opp-p3");
  });

  it("2. subscriber notified once per Open Plan batch, not per ID", () => {
    const listener = vi.fn();
    const unsub = subscribeOpenPlanCache(listener);
    runOpenPlanOwnCacheBatch(() => {
      for (const id of ["a", "b", "c", "d", "e"]) {
        setCachedOpenPlanOwn("u1", id, openPlanOpp(id));
      }
    });
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });

  it("3. persistence completes once with all IDs (eventual bag correctness)", () => {
    const setItem = storage.setItem as ReturnType<typeof vi.fn>;
    const before = setItem.mock.calls.length;
    runOpenPlanOwnCacheBatch(() => {
      setCachedOpenPlanOwn("u1", "p1", openPlanOpp("p1"));
      setCachedOpenPlanOwn("u1", "p2", null);
      setCachedOpenPlanOwn("u1", "p3", openPlanOpp("p3"));
    });
    // One bag write + last-user key (writeBag) — vs 3× that without coalesce.
    expect(setItem.mock.calls.length - before).toBe(2);
    const bag = readSocialActionPersistBag("u1");
    expect(bag.openPlan.p1?.active).toBe(true);
    expect(bag.openPlan.p2?.active).toBe(false);
    expect(bag.openPlan.p3?.active).toBe(true);
  });

  it("4. user mutation outside batch still notifies immediately", () => {
    const listener = vi.fn();
    const unsub = subscribeOpenPlanCache(listener);
    setCachedOpenPlanOwn("u1", "live", openPlanOpp("live"));
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });

  it("5. stale network hydrate loses to newer local mutation", () => {
    markLocalOpenPlanMutation("post-mut", true);
    setCachedOpenPlanOwn("u1", "post-mut", openPlanOpp("post-mut", "local-opp"));
    runOpenPlanOwnCacheBatch(() => {
      // Stale null from older fetch — mutation-wins rejects.
      expect(
        applyFetchedOpenPlanOwnState("u1", "post-mut", null)
      ).toBe(false);
    });
    expect(getCachedOpenPlanOwn("u1", "post-mut")?.id).toBe("local-opp");
  });

  it("6. partial apply (some null) still one notify; memory consistent", () => {
    const listener = vi.fn();
    const unsub = subscribePairUpCache(listener);
    runPairUpOwnCacheBatch(() => {
      applyFetchedPairUpJoinState("u1", "x", pairOpp("x"));
      applyFetchedPairUpJoinState("u1", "y", null);
      applyFetchedPairUpJoinState("u1", "z", pairOpp("z"));
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getCachedPairUp("u1", "x")?.id).toBe("duo-x");
    expect(getCachedPairUp("u1", "y")).toBeNull();
    expect(getCachedPairUp("u1", "z")?.id).toBe("duo-z");
    unsub();
  });

  it("7. repeated hydration coalesces each batch independently", () => {
    const listener = vi.fn();
    const unsub = subscribeOpenPlanCache(listener);
    runOpenPlanOwnCacheBatch(() => {
      setCachedOpenPlanOwn("u1", "r1", openPlanOpp("r1"));
    });
    runOpenPlanOwnCacheBatch(() => {
      setCachedOpenPlanOwn("u1", "r1", openPlanOpp("r1", "opp-r1-b"));
      setCachedOpenPlanOwn("u1", "r2", null);
    });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getCachedOpenPlanOwn("u1", "r1")?.id).toBe("opp-r1-b");
    unsub();
  });

  it("8. multiple subscribers each receive the single batch notify", () => {
    const a = vi.fn();
    const b = vi.fn();
    const ua = subscribePairUpCache(a);
    const ub = subscribePairUpCache(b);
    runPairUpOwnCacheBatch(() => {
      setCachedPairUp("u1", "s1", pairOpp("s1"));
      setCachedPairUp("u1", "s2", pairOpp("s2"));
    });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    ua();
    ub();
  });

  it("9. mutation during batch (nested sync write) last-wins persist; single emit", () => {
    const listener = vi.fn();
    const unsub = subscribeOpenPlanCache(listener);
    runOpenPlanOwnCacheBatch(() => {
      setCachedOpenPlanOwn("u1", "m1", null);
      // Same-turn local action while batch open — still coalesced.
      setCachedOpenPlanOwn("u1", "m1", openPlanOpp("m1"));
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getCachedOpenPlanOwn("u1", "m1")?.id).toBe("opp-m1");
    expect(readSocialActionPersistBag("u1").openPlan.m1?.active).toBe(true);
    unsub();
  });

  it("10. service batch paths wrap apply loops; single-ID persist APIs remain", () => {
    const openSvc = readFileSync(
      join(process.cwd(), "src/api/services/openPlans.ts"),
      "utf8"
    );
    const pairSvc = readFileSync(
      join(process.cwd(), "src/api/services/pairUp.ts"),
      "utf8"
    );
    expect(openSvc).toContain("runOpenPlanOwnCacheBatch");
    expect(pairSvc).toContain("runPairUpOwnCacheBatch");
    // Immediate mutation path still uses setCached outside batch helpers.
    expect(openSvc).toContain("setCachedOpenPlanOwn");
    expect(pairSvc).toContain("setCachedPairUp");
    persistOpenPlanOwnState("u1", "solo", true);
    persistDuoOwnState("u1", "solo", true);
    expect(readSocialActionPersistBag("u1").openPlan.solo?.active).toBe(true);
    expect(readSocialActionPersistBag("u1").duo.solo?.active).toBe(true);
  });

  it("11. batch persist helpers are one writeBag; empty is no-op", () => {
    const setItem = storage.setItem as ReturnType<typeof vi.fn>;
    const before = setItem.mock.calls.length;
    persistOpenPlanOwnStatesBatch("u1", []);
    persistDuoOwnStatesBatch("u1", []);
    expect(setItem.mock.calls.length).toBe(before);
    persistOpenPlanOwnStatesBatch("u1", [
      { postId: "a", active: true },
      { postId: "b", active: false },
    ]);
    // bag + last-user
    expect(setItem.mock.calls.length - before).toBe(2);
  });

  it("12. Duo local mutation-wins still applies under batch", () => {
    markLocalPairUpMutation("duo-m", true);
    setCachedPairUp("u1", "duo-m", pairOpp("duo-m", "local-duo"));
    runPairUpOwnCacheBatch(() => {
      expect(applyFetchedPairUpJoinState("u1", "duo-m", null)).toBe(false);
    });
    expect(getCachedPairUp("u1", "duo-m")?.id).toBe("local-duo");
  });
});
