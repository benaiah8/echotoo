import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  accumulateDiscoverBrowseScroll,
  bindPeoplePhotoBrowseGateViewer,
  clearPeoplePhotoBrowseGate,
  forcePeoplePhotoBrowseRequiredForTests,
  getPeoplePhotoBrowseGateInternalCountersForTests,
  getPeoplePhotoBrowseGateSnapshot,
  isPeoplePhotoBrowseRequired,
  noteDiscoverBrowseScroll,
  noteDiscoverBrowseScrollFromScroller,
  noteDuoCompletedCardTransition,
  PEOPLE_PHOTO_BROWSE_DISCOVER_VIEWPORT_RATIO,
  PEOPLE_PHOTO_BROWSE_DUO_COMPLETED_TRANSITIONS,
  subscribePeoplePhotoBrowseGate,
  syncPeoplePhotoBrowseGateWithEligibility,
} from "./peoplePhotoBrowseGate";

const USER_A = "browse-gate-user-a";
const USER_B = "browse-gate-user-b";
const PROFILE_A = "browse-gate-profile-a";
const PROFILE_B = "browse-gate-profile-b";

const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const ECHO = "preset:owl_01";
const HTTPS = "https://cdn.example.com/face.webp";
const UPLOADED = `${USER_A}/avatar/photo1.webp`;

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  clearPeoplePhotoBrowseGate();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => storage.clear(),
    key: () => null,
    length: 0,
  });
});

function seedCachedProfile(
  photos: string[],
  opts: { userId?: string; profileId?: string; photosKnown?: boolean } = {},
): void {
  const userId = opts.userId ?? USER_A;
  const profileId = opts.profileId ?? PROFILE_A;
  storage.set("my_profile_id", profileId);
  const existingRaw = storage.get("profile_cache");
  const existing = existingRaw
    ? (JSON.parse(existingRaw) as Record<string, unknown>)
    : {};
  storage.set(
    "profile_cache",
    JSON.stringify({
      ...existing,
      [profileId]: {
        id: profileId,
        user_id: userId,
        profile_photos: photos,
        // Authoritative test rows — empty means confirmed NO-PHOTO.
        profile_photos_known: opts.photosKnown ?? true,
        timestamp: Date.now(),
      },
    }),
  );
}

describe("accumulateDiscoverBrowseScroll", () => {
  it("activates after approximately one viewport of downward scroll", () => {
    const first = accumulateDiscoverBrowseScroll({
      scrollAccumPx: 0,
      deltaPx: 400,
      viewportHeightPx: 800,
    });
    expect(first.shouldActivate).toBe(false);
    expect(first.scrollAccumPx).toBe(400);

    const second = accumulateDiscoverBrowseScroll({
      scrollAccumPx: first.scrollAccumPx,
      deltaPx: 400,
      viewportHeightPx: 800,
      viewportRatio: PEOPLE_PHOTO_BROWSE_DISCOVER_VIEWPORT_RATIO,
    });
    expect(second.shouldActivate).toBe(true);
    expect(second.scrollAccumPx).toBe(800);
  });

  it("ignores non-positive deltas", () => {
    const next = accumulateDiscoverBrowseScroll({
      scrollAccumPx: 100,
      deltaPx: -40,
      viewportHeightPx: 800,
    });
    expect(next.scrollAccumPx).toBe(100);
    expect(next.shouldActivate).toBe(false);
  });
});

describe("peoplePhotoBrowseGate — snapshot identity (useSyncExternalStore)", () => {
  it("repeated snapshot reads without changes return the same reference", () => {
    const a = getPeoplePhotoBrowseGateSnapshot();
    const b = getPeoplePhotoBrowseGateSnapshot();
    expect(a).toBe(b);
    expect(Object.is(a, b)).toBe(true);

    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    const c = getPeoplePhotoBrowseGateSnapshot();
    const d = getPeoplePhotoBrowseGateSnapshot();
    expect(c).toBe(d);
    expect(c.userId).toBe(USER_A);
    expect(c.required).toBe(false);
  });

  it("does not notify listeners for unchanged published state", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    const listener = vi.fn();
    const unsub = subscribePeoplePhotoBrowseGate(listener);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);
    expect(listener).not.toHaveBeenCalled();
    unsub();
  });

  it("required activation produces one meaningful notification", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    const listener = vi.fn();
    const unsub = subscribePeoplePhotoBrowseGate(listener);
    const before = getPeoplePhotoBrowseGateSnapshot();

    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 500,
      viewportHeightPx: 800,
      allow: true,
    });
    expect(listener).not.toHaveBeenCalled();

    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 400,
      viewportHeightPx: 800,
      allow: true,
    });
    expect(listener).toHaveBeenCalledTimes(1);
    const after = getPeoplePhotoBrowseGateSnapshot();
    expect(after).not.toBe(before);
    expect(after.required).toBe(true);
    expect(after.userId).toBe(USER_A);
    unsub();
  });

  it("scroll accumulation does not change snapshot identity or notify", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    const listener = vi.fn();
    const unsub = subscribePeoplePhotoBrowseGate(listener);
    const snap = getPeoplePhotoBrowseGateSnapshot();

    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 200,
      viewportHeightPx: 800,
      allow: true,
    });
    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 200,
      viewportHeightPx: 800,
      allow: true,
    });

    expect(getPeoplePhotoBrowseGateSnapshot()).toBe(snap);
    expect(listener).not.toHaveBeenCalled();
    expect(
      getPeoplePhotoBrowseGateInternalCountersForTests().scrollAccumPx,
    ).toBe(400);
    unsub();
  });

  it("eligibility unlock updates the snapshot once", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    forcePeoplePhotoBrowseRequiredForTests(USER_A);
    const listener = vi.fn();
    const unsub = subscribePeoplePhotoBrowseGate(listener);
    const before = getPeoplePhotoBrowseGateSnapshot();
    expect(before.required).toBe(true);

    seedCachedProfile([UPLOADED]);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);

    expect(listener).toHaveBeenCalledTimes(1);
    const after = getPeoplePhotoBrowseGateSnapshot();
    expect(after).not.toBe(before);
    expect(after.required).toBe(false);
    expect(after.userId).toBe(USER_A);
    unsub();
  });

  it("useSyncExternalStore-style polling stays stable across identical reads", () => {
    // Mirrors React's Object.is check without mounting React.
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    let prev = getPeoplePhotoBrowseGateSnapshot();
    for (let i = 0; i < 50; i += 1) {
      const next = getPeoplePhotoBrowseGateSnapshot();
      expect(Object.is(prev, next)).toBe(true);
      prev = next;
    }
  });
});

describe("peoplePhotoBrowseGate — Discover", () => {
  it("does not require before threshold (normal entry)", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
    expect(
      noteDiscoverBrowseScroll({
        userId: USER_A,
        deltaPx: 200,
        viewportHeightPx: 800,
        allow: true,
      }),
    ).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
  });

  it("activates after meaningful user scroll", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 500,
      viewportHeightPx: 800,
      allow: true,
    });
    expect(
      noteDiscoverBrowseScroll({
        userId: USER_A,
        deltaPx: 400,
        viewportHeightPx: 800,
        allow: true,
      }),
    ).toBe(true);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(true);
  });

  it("does not accumulate when allow is false (restore / inactive)", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(
      noteDiscoverBrowseScroll({
        userId: USER_A,
        deltaPx: 900,
        viewportHeightPx: 800,
        allow: false,
      }),
    ).toBe(false);
    expect(
      getPeoplePhotoBrowseGateInternalCountersForTests().scrollAccumPx,
    ).toBe(0);
  });

  it("fromScroller syncs last top without activating on reverse scroll", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    const last = { current: 400 };
    const scroller = {
      scrollTop: 100,
      clientHeight: 800,
    } as HTMLElement;
    expect(
      noteDiscoverBrowseScrollFromScroller({
        userId: USER_A,
        scroller,
        lastScrollTopRef: last,
        allow: true,
      }),
    ).toBe(false);
    expect(last.current).toBe(100);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
  });

  it("unknown eligibility never activates", () => {
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(
      noteDiscoverBrowseScroll({
        userId: USER_A,
        deltaPx: 2000,
        viewportHeightPx: 800,
        allow: true,
      }),
    ).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
  });

  it("Google-only, Echo-only, and HTTPS-only remain ineligible and can activate", () => {
    seedCachedProfile([GOOGLE]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 900,
      viewportHeightPx: 800,
      allow: true,
    });
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(true);

    clearPeoplePhotoBrowseGate();
    seedCachedProfile([ECHO], { userId: USER_B, profileId: PROFILE_B });
    bindPeoplePhotoBrowseGateViewer(USER_B);
    noteDiscoverBrowseScroll({
      userId: USER_B,
      deltaPx: 900,
      viewportHeightPx: 800,
      allow: true,
    });
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(true);

    clearPeoplePhotoBrowseGate();
    seedCachedProfile([HTTPS]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    noteDiscoverBrowseScroll({
      userId: USER_A,
      deltaPx: 900,
      viewportHeightPx: 800,
      allow: true,
    });
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(true);
  });

  it("eligible users remain unrestricted", () => {
    seedCachedProfile([UPLOADED]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(
      noteDiscoverBrowseScroll({
        userId: USER_A,
        deltaPx: 2000,
        viewportHeightPx: 800,
        allow: true,
      }),
    ).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
  });
});

describe("peoplePhotoBrowseGate — Duo", () => {
  it("activates after completed card transitions without mid-count notifies", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    const listener = vi.fn();
    const unsub = subscribePeoplePhotoBrowseGate(listener);

    expect(noteDuoCompletedCardTransition(USER_A)).toBe(false);
    expect(
      getPeoplePhotoBrowseGateInternalCountersForTests().duoCompletedTransitions,
    ).toBe(1);
    expect(listener).not.toHaveBeenCalled();
    expect(getPeoplePhotoBrowseGateSnapshot().required).toBe(false);

    expect(noteDuoCompletedCardTransition(USER_A)).toBe(
      PEOPLE_PHOTO_BROWSE_DUO_COMPLETED_TRANSITIONS <= 2,
    );
    expect(listener).toHaveBeenCalledTimes(1);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(true);
    unsub();
  });

  it("does not count after already required", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    forcePeoplePhotoBrowseRequiredForTests(USER_A);
    expect(noteDuoCompletedCardTransition(USER_A)).toBe(false);
  });
});

describe("peoplePhotoBrowseGate — latch semantics", () => {
  it("survives remount bind of the same viewer (filter/tab remount / token refresh)", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    forcePeoplePhotoBrowseRequiredForTests(USER_A);
    const snap = getPeoplePhotoBrowseGateSnapshot();
    const listener = vi.fn();
    const unsub = subscribePeoplePhotoBrowseGate(listener);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(true);
    expect(getPeoplePhotoBrowseGateSnapshot()).toBe(snap);
    expect(listener).not.toHaveBeenCalled();
    unsub();
  });

  it("clears on genuine app restart (module wipe)", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    forcePeoplePhotoBrowseRequiredForTests(USER_A);
    clearPeoplePhotoBrowseGate();
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
    expect(
      getPeoplePhotoBrowseGateInternalCountersForTests().scrollAccumPx,
    ).toBe(0);
  });

  it("isolates accounts on switch", () => {
    seedCachedProfile([]);
    seedCachedProfile([], { userId: USER_B, profileId: PROFILE_B });
    bindPeoplePhotoBrowseGateViewer(USER_A);
    forcePeoplePhotoBrowseRequiredForTests(USER_A);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(false);
    expect(getPeoplePhotoBrowseGateSnapshot().userId).toBe(USER_B);
    expect(getPeoplePhotoBrowseGateSnapshot().required).toBe(false);
  });

  it("unlocks when qualifying photo becomes eligible", () => {
    seedCachedProfile([]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    forcePeoplePhotoBrowseRequiredForTests(USER_A);
    seedCachedProfile([UPLOADED]);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
  });

  it("losing qualifying photo restores ineligibility without auto-require", () => {
    seedCachedProfile([UPLOADED]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    seedCachedProfile([]);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
    expect(
      getPeoplePhotoBrowseGateInternalCountersForTests().scrollAccumPx,
    ).toBe(0);
  });
});
