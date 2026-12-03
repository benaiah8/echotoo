import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  __peekSocialActionPersistMemoUserForTests,
  __peekSocialActionPersistNextHardExpireAtForTests,
  __peekSocialActionPersistPruneScanCountForTests,
  __resetSocialActionPersistForTests,
  isPersistedCountSoftStale,
  persistDuoOwnState,
  persistGroupCount,
  persistGroupOwnState,
  persistOpenPlanOwnState,
  persistOpenPlanOwnStatesBatch,
  persistDuoOwnStatesBatch,
  readSocialActionLastUserId,
  readSocialActionPersistBag,
  SOCIAL_COUNT_PERSIST_TTL_MS,
  SOCIAL_OWN_PERSIST_TTL_MS,
  clearSocialActionPersistForUser,
} from "../socialActionPersistCache";

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: vi.fn((k: string) => (map.has(k) ? map.get(k)! : null)),
    setItem: vi.fn((k: string, v: string) => {
      map.set(k, v);
    }),
    removeItem: vi.fn((k: string) => {
      map.delete(k);
    }),
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
    _map: map,
  };
}

describe("socialActionPersistCache", () => {
  let storage: ReturnType<typeof makeStorage>;

  beforeEach(() => {
    storage = makeStorage();
    vi.stubGlobal("localStorage", storage);
    __resetSocialActionPersistForTests();
    storage.getItem.mockClear();
    storage.setItem.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("scopes duo/group/openPlan/count by user and sets last user", () => {
    persistDuoOwnState("u1", "p1", true);
    persistOpenPlanOwnState("u1", "p1", true);
    persistGroupOwnState("u1", "p1", true);
    persistGroupCount("u1", "p1", 3);
    expect(readSocialActionLastUserId()).toBe("u1");
    const bag = readSocialActionPersistBag("u1");
    expect(bag.duo.p1?.active).toBe(true);
    expect(bag.openPlan.p1?.active).toBe(true);
    expect(bag.groupOwn.p1?.active).toBe(true);
    expect(bag.counts.p1?.count).toBe(3);
    expect(readSocialActionPersistBag("u2").duo.p1).toBeUndefined();
  });

  it("does not leak across clear for account switch last-user", () => {
    persistDuoOwnState("u1", "p1", true);
    clearSocialActionPersistForUser("u1");
    expect(__peekSocialActionPersistMemoUserForTests()).toBeNull();
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBeNull();
    expect(readSocialActionPersistBag("u1").duo.p1).toBeUndefined();
  });

  it("exposes longer own TTL than count TTL", () => {
    expect(SOCIAL_OWN_PERSIST_TTL_MS).toBeGreaterThan(SOCIAL_COUNT_PERSIST_TTL_MS);
    expect(SOCIAL_COUNT_PERSIST_TTL_MS).toBeLessThanOrEqual(5 * 60 * 1000);
  });

  it("Phase 3B.1: batch own persist writes once for many IDs", () => {
    persistOpenPlanOwnStatesBatch("u1", [
      { postId: "a", active: true },
      { postId: "b", active: false },
    ]);
    persistDuoOwnStatesBatch("u1", [
      { postId: "a", active: true },
      { postId: "c", active: false },
    ]);
    const bag = readSocialActionPersistBag("u1");
    expect(bag.openPlan.a?.active).toBe(true);
    expect(bag.openPlan.b?.active).toBe(false);
    expect(bag.duo.a?.active).toBe(true);
    expect(bag.duo.c?.active).toBe(false);
  });

  it("repeated reads reuse memo — one bag getItem for many rehydrates", () => {
    persistDuoOwnState("u1", "p1", true);
    storage.getItem.mockClear();

    for (let i = 0; i < 40; i++) {
      expect(readSocialActionPersistBag("u1").duo.p1?.active).toBe(true);
    }

    const bagGets = storage.getItem.mock.calls.filter(([k]) =>
      String(k).startsWith("echotoo_social_action_v1:")
    );
    expect(bagGets.length).toBe(0);
    expect(__peekSocialActionPersistMemoUserForTests()).toBe("u1");
  });

  it("repeated reads before hard expiry avoid full-bag prune scans", () => {
    vi.useFakeTimers();
    const t0 = new Date("2024-06-15T12:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    persistDuoOwnState("u1", "p1", true);
    const afterWarm = __peekSocialActionPersistPruneScanCountForTests();
    expect(afterWarm).toBeGreaterThan(0);
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(
      t0 + SOCIAL_OWN_PERSIST_TTL_MS
    );

    for (let i = 0; i < 50; i++) {
      expect(readSocialActionPersistBag("u1").duo.p1?.active).toBe(true);
    }
    expect(__peekSocialActionPersistPruneScanCountForTests()).toBe(afterWarm);
  });

  it("first read after reset hits storage once; subsequent reads do not", () => {
    persistDuoOwnState("u1", "warm", true);
    __resetSocialActionPersistForTests();
    // Re-seed disk without going through persist (simulates cold start with existing bag)
    const key = "echotoo_social_action_v1:u1";
    storage._map.set(
      key,
      JSON.stringify({
        v: 1,
        userId: "u1",
        duo: { warm: { active: true, ts: Date.now() } },
        openPlan: {},
        groupOwn: {},
        counts: {},
      })
    );
    storage.getItem.mockClear();

    expect(readSocialActionPersistBag("u1").duo.warm?.active).toBe(true);
    const scansAfterCold = __peekSocialActionPersistPruneScanCountForTests();
    expect(readSocialActionPersistBag("u1").duo.warm?.active).toBe(true);
    expect(readSocialActionPersistBag("u1").duo.warm?.active).toBe(true);

    const bagGets = storage.getItem.mock.calls.filter(([k]) => k === key);
    expect(bagGets.length).toBe(1);
    expect(__peekSocialActionPersistPruneScanCountForTests()).toBe(scansAfterCold);
  });

  it("writes refresh memo and hard-expiry watermark", () => {
    vi.useFakeTimers();
    const t0 = new Date("2024-06-01T00:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    persistDuoOwnState("u1", "p1", true);
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(
      t0 + SOCIAL_OWN_PERSIST_TTL_MS
    );

    vi.setSystemTime(t0 + 60_000);
    persistDuoOwnState("u1", "p2", false);
    // Earliest remaining is still p1 at t0
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(
      t0 + SOCIAL_OWN_PERSIST_TTL_MS
    );
    expect(readSocialActionPersistBag("u1").duo.p2?.active).toBe(false);
    expect(readSocialActionPersistBag("u1").duo.p1?.active).toBe(true);
  });

  it("batch writes refresh the hard-expiry watermark", () => {
    vi.useFakeTimers();
    const t0 = new Date("2024-06-01T00:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    persistDuoOwnStatesBatch("u1", [
      { postId: "a", active: true },
      { postId: "b", active: false },
    ]);
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(
      t0 + SOCIAL_OWN_PERSIST_TTL_MS
    );
    const scans = __peekSocialActionPersistPruneScanCountForTests();
    expect(readSocialActionPersistBag("u1").duo.a?.active).toBe(true);
    expect(__peekSocialActionPersistPruneScanCountForTests()).toBe(scans);
  });

  it("user switch does not return previous user entries", () => {
    persistDuoOwnState("u1", "only-u1", true);
    persistDuoOwnState("u2", "only-u2", true);
    expect(readSocialActionPersistBag("u1").duo["only-u2"]).toBeUndefined();
    expect(readSocialActionPersistBag("u2").duo["only-u1"]).toBeUndefined();
    expect(readSocialActionPersistBag("u2").duo["only-u2"]?.active).toBe(true);
  });

  it("storage event invalidates memo so next read hits disk", () => {
    // Node vitest has no window; install a minimal EventTarget so the
    // module's cross-tab listener can register (reset clears memo only).
    const listeners = new Map<string, Set<EventListener>>();
    const fakeWindow = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent: (event: Event) => {
        listeners.get(event.type)?.forEach((fn) => fn(event));
        return true;
      },
    };
    vi.stubGlobal("window", fakeWindow);

    // Fresh module path: reset memo, then warm via persist (installs listener)
    __resetSocialActionPersistForTests();
    persistDuoOwnState("u1", "p1", true);
    storage.getItem.mockClear();
    expect(readSocialActionPersistBag("u1").duo.p1?.active).toBe(true);
    expect(
      storage.getItem.mock.calls.filter(([k]) =>
        String(k).startsWith("echotoo_social_action_v1:")
      ).length
    ).toBe(0);

    // Receiving tab's localStorage already reflects the other tab's write
    storage._map.set(
      "echotoo_social_action_v1:u1",
      JSON.stringify({
        v: 1,
        userId: "u1",
        duo: { p1: { active: false, ts: Date.now() } },
        openPlan: {},
        groupOwn: {},
        counts: {},
      })
    );

    fakeWindow.dispatchEvent({
      type: "storage",
      key: "echotoo_social_action_v1:u1",
      newValue: storage._map.get("echotoo_social_action_v1:u1")!,
    } as StorageEvent);

    storage.getItem.mockClear();
    expect(readSocialActionPersistBag("u1").duo.p1?.active).toBe(false);
    expect(
      storage.getItem.mock.calls.filter(([k]) =>
        String(k).startsWith("echotoo_social_action_v1:")
      ).length
    ).toBe(1);
  });

  it("hard-expired own entries are not returned after TTL", () => {
    vi.useFakeTimers();
    const t0 = new Date("2024-01-01T00:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    persistDuoOwnState("u1", "old", true);
    // Still valid one ms before hard expiry
    vi.setSystemTime(t0 + SOCIAL_OWN_PERSIST_TTL_MS - 1);
    expect(readSocialActionPersistBag("u1").duo.old?.active).toBe(true);
    // Exact boundary: now - ts < TTL is false when equal
    vi.setSystemTime(t0 + SOCIAL_OWN_PERSIST_TTL_MS);
    expect(readSocialActionPersistBag("u1").duo.old).toBeUndefined();
  });

  it("earliest expiry drops first; later entries survive until their boundary", () => {
    vi.useFakeTimers();
    const t0 = new Date("2024-01-01T00:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    persistDuoOwnState("u1", "early", true);
    vi.setSystemTime(t0 + 24 * 60 * 60 * 1000);
    persistDuoOwnState("u1", "late", true);

    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(
      t0 + SOCIAL_OWN_PERSIST_TTL_MS
    );

    const scansBefore = __peekSocialActionPersistPruneScanCountForTests();
    vi.setSystemTime(t0 + SOCIAL_OWN_PERSIST_TTL_MS);
    expect(readSocialActionPersistBag("u1").duo.early).toBeUndefined();
    expect(readSocialActionPersistBag("u1").duo.late?.active).toBe(true);
    // One rescan at the boundary; subsequent reads before late expiry skip
    const scansAfterBoundary = __peekSocialActionPersistPruneScanCountForTests();
    expect(scansAfterBoundary).toBe(scansBefore + 1);
    expect(readSocialActionPersistBag("u1").duo.late?.active).toBe(true);
    expect(__peekSocialActionPersistPruneScanCountForTests()).toBe(
      scansAfterBoundary
    );

    vi.setSystemTime(t0 + 24 * 60 * 60 * 1000 + SOCIAL_OWN_PERSIST_TTL_MS);
    expect(readSocialActionPersistBag("u1").duo.late).toBeUndefined();
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(Infinity);
  });

  it("soft-stale count remains returned after 3m; hard prune still 7d", () => {
    vi.useFakeTimers();
    const t0 = new Date("2024-03-01T00:00:00.000Z").getTime();
    vi.setSystemTime(t0);
    persistGroupCount("u1", "c1", 7);
    vi.setSystemTime(t0 + SOCIAL_COUNT_PERSIST_TTL_MS + 1);
    const bag = readSocialActionPersistBag("u1");
    expect(bag.counts.c1?.count).toBe(7);
    expect(isPersistedCountSoftStale(bag.counts.c1)).toBe(true);
    vi.setSystemTime(t0 + SOCIAL_OWN_PERSIST_TTL_MS);
    expect(readSocialActionPersistBag("u1").counts.c1).toBeUndefined();
  });

  it("malformed JSON recovers to empty bag; bad entries are dropped", () => {
    storage._map.set("echotoo_social_action_v1:u1", "{not-json");
    expect(readSocialActionPersistBag("u1").duo).toEqual({});
    persistDuoOwnState("u1", "ok", true);
    expect(readSocialActionPersistBag("u1").duo.ok?.active).toBe(true);

    __resetSocialActionPersistForTests();
    storage._map.set(
      "echotoo_social_action_v1:u1",
      JSON.stringify({
        v: 1,
        userId: "u1",
        duo: {
          bad: { active: "yes", ts: Date.now() },
          good: { active: true, ts: Date.now() },
        },
        openPlan: {},
        groupOwn: {},
        counts: { badCount: { count: "x", ts: Date.now() } },
      })
    );
    const bag = readSocialActionPersistBag("u1");
    expect(bag.duo.bad).toBeUndefined();
    expect(bag.duo.good?.active).toBe(true);
    expect(bag.counts.badCount).toBeUndefined();
  });

  it("caller mutation of returned bag does not corrupt memo until write", () => {
    persistDuoOwnState("u1", "p1", true);
    const a = readSocialActionPersistBag("u1");
    a.duo.p1 = { active: false, ts: Date.now() };
    // Memo still has active:true until a persist write
    expect(readSocialActionPersistBag("u1").duo.p1?.active).toBe(true);
  });

  it("empty bag memo uses Infinity hard-expiry watermark", () => {
    expect(readSocialActionPersistBag("nobody").duo).toEqual({});
    expect(__peekSocialActionPersistNextHardExpireAtForTests()).toBe(Infinity);
    const scans = __peekSocialActionPersistPruneScanCountForTests();
    expect(readSocialActionPersistBag("nobody").duo).toEqual({});
    expect(__peekSocialActionPersistPruneScanCountForTests()).toBe(scans);
  });
});
