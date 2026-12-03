import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LEGACY_PERFORMANCE_NAVIGATION_TYPE_RELOAD,
  applyHomeBrowseScrollRestore,
  clampHomeBrowseScrollY,
  getHomeBrowseScrollPosition,
  homeBrowseScrollStorageKey,
  isDocumentReloadNavigation,
  isHomeBrowseReloadScrollInitActive,
  isStaleHomeBrowseScrollRestore,
  planHomeBrowseReloadInitFeedKeyScroll,
  planHomeFilterScrollToTop,
  resolveHomeBrowseScrollYForLeave,
  resolveHomeBrowseScrollYForRestore,
  saveHomeBrowseScrollPosition,
  shouldCompleteHomeBrowseReloadScrollInit,
  shouldRestoreHomeBrowseScrollFromStorageOnMount,
  shouldTrackHomeBrowseWindowScroll,
} from "./homeBrowseScrollPosition";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe("homeBrowseScrollPosition", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stores and reads per feed-key scroll Y", () => {
    saveHomeBrowseScrollPosition("feed-a", 420);
    saveHomeBrowseScrollPosition("feed-b", 80);
    expect(getHomeBrowseScrollPosition("feed-a")).toBe(420);
    expect(getHomeBrowseScrollPosition("feed-b")).toBe(80);
    expect(homeBrowseScrollStorageKey("feed-a")).toBe("home_scroll:feed-a");
  });

  it("leaving Home prefers tracked Y over collapsed window Y", () => {
    expect(
      resolveHomeBrowseScrollYForLeave({ latestY: 640, windowY: 0 })
    ).toBe(640);
    expect(
      resolveHomeBrowseScrollYForLeave({ latestY: 0, windowY: 120 })
    ).toBe(120);
    expect(
      resolveHomeBrowseScrollYForLeave({ latestY: 0, windowY: 0 })
    ).toBe(0);
  });

  it("does not let rapid zero window overwrite a valid tracked Y", () => {
    const saved = resolveHomeBrowseScrollYForLeave({
      latestY: 900,
      windowY: 0,
    });
    expect(saved).toBe(900);
    saveHomeBrowseScrollPosition("feed-rapid", saved);
    // Simulated hidden-tab scroll noise must not be treated as Home tracking.
    expect(
      shouldTrackHomeBrowseWindowScroll({
        isHomeTabActive: false,
        homePostSearchActive: false,
      })
    ).toBe(false);
    expect(getHomeBrowseScrollPosition("feed-rapid")).toBe(900);
  });

  it("restore prefers in-memory Y then storage", () => {
    expect(
      resolveHomeBrowseScrollYForRestore({ latestY: 300, storedY: 10 })
    ).toBe(300);
    expect(
      resolveHomeBrowseScrollYForRestore({ latestY: 0, storedY: 250 })
    ).toBe(250);
  });

  it("intentional clear to 0 is authoritative for a feed key", () => {
    saveHomeBrowseScrollPosition("feed-reset", 500);
    saveHomeBrowseScrollPosition("feed-reset", 0);
    expect(getHomeBrowseScrollPosition("feed-reset")).toBe(0);
    expect(
      resolveHomeBrowseScrollYForRestore({ latestY: 0, storedY: 0 })
    ).toBe(0);
  });

  it("clamps restore to available document range", () => {
    expect(clampHomeBrowseScrollY(500, 200)).toBe(200);
    expect(clampHomeBrowseScrollY(50, 200)).toBe(50);
    expect(clampHomeBrowseScrollY(50, 0)).toBe(0);
  });

  it("apply restore skips when document height is not ready", () => {
    const scrollTo = vi.fn();
    expect(applyHomeBrowseScrollRestore(400, scrollTo, 0)).toBe(-1);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(applyHomeBrowseScrollRestore(400, scrollTo, 250)).toBe(250);
    expect(scrollTo).toHaveBeenCalledWith(250);
  });

  it("F3 filter identity change forces top; unchanged identity does not", () => {
    expect(
      planHomeFilterScrollToTop({ currentKey: "feed-a", nextKey: "feed-b" })
    ).toBe(true);
    expect(
      planHomeFilterScrollToTop({ currentKey: "feed-a", nextKey: "feed-a" })
    ).toBe(false);
    expect(
      planHomeFilterScrollToTop({
        currentKey: "feed-a",
        nextKey: "feed-a",
        forceEvenIfUnchanged: true,
      })
    ).toBe(true);
  });

  it("F3 deep scroll then new or previously visited filter starts at top", () => {
    saveHomeBrowseScrollPosition("feed-a", 900);
    saveHomeBrowseScrollPosition("feed-b", 640);
    let currentKey = "feed-a";
    const force = (nextKey: string) => {
      expect(
        planHomeFilterScrollToTop({
          currentKey,
          nextKey,
        })
      ).toBe(true);
      saveHomeBrowseScrollPosition(nextKey, 0);
      currentKey = nextKey;
    };
    force("feed-b");
    expect(getHomeBrowseScrollPosition("feed-b")).toBe(0);
    expect(
      resolveHomeBrowseScrollYForRestore({
        latestY: 0,
        storedY: getHomeBrowseScrollPosition("feed-b"),
      })
    ).toBe(0);
    force("feed-a");
    expect(getHomeBrowseScrollPosition("feed-a")).toBe(0);
  });

  it("F3 same filter leaves stored Y for tab return", () => {
    saveHomeBrowseScrollPosition("feed-a", 480);
    expect(
      planHomeFilterScrollToTop({ currentKey: "feed-a", nextKey: "feed-a" })
    ).toBe(false);
    expect(
      resolveHomeBrowseScrollYForRestore({
        latestY: 480,
        storedY: getHomeBrowseScrollPosition("feed-a"),
      })
    ).toBe(480);
  });

  it("F3 stale scheduled restore cannot override a newer filter generation", () => {
    const scheduledGeneration = 1;
    expect(
      isStaleHomeBrowseScrollRestore({
        scheduledGeneration,
        currentGeneration: 1,
      })
    ).toBe(false);
    expect(
      isStaleHomeBrowseScrollRestore({
        scheduledGeneration,
        currentGeneration: 2,
      })
    ).toBe(true);
    expect(
      isStaleHomeBrowseScrollRestore({
        scheduledGeneration: 3,
        currentGeneration: 4,
      })
    ).toBe(true);
  });

  it("tracks window scroll only while Home browse is visible", () => {
    expect(
      shouldTrackHomeBrowseWindowScroll({
        isHomeTabActive: true,
        homePostSearchActive: false,
      })
    ).toBe(true);
    expect(
      shouldTrackHomeBrowseWindowScroll({
        isHomeTabActive: false,
        homePostSearchActive: false,
      })
    ).toBe(false);
    expect(
      shouldTrackHomeBrowseWindowScroll({
        isHomeTabActive: true,
        homePostSearchActive: true,
      })
    ).toBe(false);
  });

  it("detects document reload via navigation timing and legacy fallback", () => {
    expect(
      isDocumentReloadNavigation(
        () => [{ type: "reload" }],
        () => null
      )
    ).toBe(true);
    expect(
      isDocumentReloadNavigation(
        () => [{ type: "navigate" }],
        () => null
      )
    ).toBe(false);
    expect(
      isDocumentReloadNavigation(
        () => [],
        () => LEGACY_PERFORMANCE_NAVIGATION_TYPE_RELOAD
      )
    ).toBe(true);
    expect(
      isDocumentReloadNavigation(
        () => [],
        () => 0
      )
    ).toBe(false);
  });

  it("reload blocks first stored mount restore; later mounts may restore", () => {
    expect(
      shouldRestoreHomeBrowseScrollFromStorageOnMount({
        blockStoredRestore: true,
      })
    ).toBe(false);
    expect(
      shouldRestoreHomeBrowseScrollFromStorageOnMount({
        blockStoredRestore: false,
      })
    ).toBe(true);
  });

  it("reload init stays active across feed-key hydration until prefs settle", () => {
    expect(
      isHomeBrowseReloadScrollInitActive({
        isDocumentReload: true,
        initComplete: false,
      })
    ).toBe(true);
    expect(
      isHomeBrowseReloadScrollInitActive({
        isDocumentReload: true,
        initComplete: true,
      })
    ).toBe(false);
    expect(
      isHomeBrowseReloadScrollInitActive({
        isDocumentReload: false,
        initComplete: false,
      })
    ).toBe(false);
    expect(
      shouldCompleteHomeBrowseReloadScrollInit({
        interestPrefsReady: false,
        homeShellVisible: true,
        homePostSearchActive: false,
      })
    ).toBe(false);
    expect(
      shouldCompleteHomeBrowseReloadScrollInit({
        interestPrefsReady: true,
        homeShellVisible: true,
        homePostSearchActive: false,
      })
    ).toBe(true);
    expect(
      shouldCompleteHomeBrowseReloadScrollInit({
        interestPrefsReady: true,
        homeShellVisible: false,
        homePostSearchActive: false,
      })
    ).toBe(false);
  });

  it("reload with deep saved Y pins current key to top; other keys untouched", () => {
    saveHomeBrowseScrollPosition("feed-reload", 2000);
    saveHomeBrowseScrollPosition("feed-other", 900);
    expect(getHomeBrowseScrollPosition("feed-reload")).toBe(2000);
    const plan = planHomeBrowseReloadInitFeedKeyScroll({
      reloadInitActive: true,
    });
    expect(plan.pinCurrentKeyToTop).toBe(true);
    expect(plan.blockStorageRestore).toBe(true);
    saveHomeBrowseScrollPosition("feed-reload", 0);
    expect(
      resolveHomeBrowseScrollYForRestore({
        latestY: 0,
        storedY: getHomeBrowseScrollPosition("feed-reload"),
      })
    ).toBe(0);
    const scrollTo = vi.fn();
    expect(applyHomeBrowseScrollRestore(0, scrollTo, 5000)).toBe(0);
    expect(scrollTo).toHaveBeenCalledWith(0);
    expect(getHomeBrowseScrollPosition("feed-other")).toBe(900);
  });

  it("reload then initial feed-key change zeros the new key without restoring deep Y", () => {
    saveHomeBrowseScrollPosition("feed-provisional", 1800);
    saveHomeBrowseScrollPosition("feed-settled", 2400);
    let initComplete = false;
    const pinKey = (key: string) => {
      expect(
        isHomeBrowseReloadScrollInitActive({
          isDocumentReload: true,
          initComplete,
        })
      ).toBe(true);
      const plan = planHomeBrowseReloadInitFeedKeyScroll({
        reloadInitActive: true,
      });
      expect(plan.pinCurrentKeyToTop).toBe(true);
      saveHomeBrowseScrollPosition(key, 0);
      expect(
        shouldRestoreHomeBrowseScrollFromStorageOnMount({
          blockStoredRestore: plan.blockStorageRestore,
        })
      ).toBe(false);
    };
    pinKey("feed-provisional");
    expect(getHomeBrowseScrollPosition("feed-provisional")).toBe(0);
    // Interest prefs settle → new feed identity; still in reload init.
    pinKey("feed-settled");
    expect(getHomeBrowseScrollPosition("feed-settled")).toBe(0);
    expect(getHomeBrowseScrollPosition("feed-provisional")).toBe(0);
    expect(
      shouldCompleteHomeBrowseReloadScrollInit({
        interestPrefsReady: true,
        homeShellVisible: true,
        homePostSearchActive: false,
      })
    ).toBe(true);
    initComplete = true;
    expect(
      planHomeBrowseReloadInitFeedKeyScroll({ reloadInitActive: false })
        .pinCurrentKeyToTop
    ).toBe(false);
  });

  it("tab return after reload still restores a newly tracked Y", () => {
    saveHomeBrowseScrollPosition("feed-tab", 0);
    const afterScroll = resolveHomeBrowseScrollYForLeave({
      latestY: 2000,
      windowY: 2000,
    });
    saveHomeBrowseScrollPosition("feed-tab", afterScroll);
    expect(
      resolveHomeBrowseScrollYForRestore({
        latestY: 2000,
        storedY: getHomeBrowseScrollPosition("feed-tab"),
      })
    ).toBe(2000);
  });

  it("post-init feed-key change may restore that key's saved Y (not reload pin)", () => {
    const initComplete = true;
    expect(
      isHomeBrowseReloadScrollInitActive({
        isDocumentReload: true,
        initComplete,
      })
    ).toBe(false);
    saveHomeBrowseScrollPosition("feed-hangouts", 640);
    expect(
      planHomeBrowseReloadInitFeedKeyScroll({ reloadInitActive: false })
        .pinCurrentKeyToTop
    ).toBe(false);
    expect(
      resolveHomeBrowseScrollYForRestore({
        latestY: 0,
        storedY: getHomeBrowseScrollPosition("feed-hangouts"),
      })
    ).toBe(640);
  });

  it("after init completes, user scroll is not forced back to top by reload plan", () => {
    expect(
      planHomeBrowseReloadInitFeedKeyScroll({ reloadInitActive: false })
    ).toEqual({ pinCurrentKeyToTop: false, blockStorageRestore: false });
    saveHomeBrowseScrollPosition("feed-user", 0);
    const y = resolveHomeBrowseScrollYForLeave({
      latestY: 900,
      windowY: 900,
    });
    saveHomeBrowseScrollPosition("feed-user", y);
    expect(getHomeBrowseScrollPosition("feed-user")).toBe(900);
  });

  it("stale rAF after reload generation bump does not apply deep Y", () => {
    let generation = 0;
    const scheduledBeforeReload = generation;
    generation += 1; // reload-to-top bumps restore gen
    expect(
      isStaleHomeBrowseScrollRestore({
        scheduledGeneration: scheduledBeforeReload,
        currentGeneration: generation,
      })
    ).toBe(true);
    const scrollTo = vi.fn();
    // Guard mirrors HomePage: stale scheduled restore returns early.
    if (
      !isStaleHomeBrowseScrollRestore({
        scheduledGeneration: scheduledBeforeReload,
        currentGeneration: generation,
      })
    ) {
      applyHomeBrowseScrollRestore(2000, scrollTo, 5000);
    }
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("paint-first: shell leave invalidates prior restore; re-enter restores saved Y", () => {
    // Models HomePage: bump gen on shell leave, restore on shell-visible edge.
    saveHomeBrowseScrollPosition("feed-pf", 720);
    let generation = 0;
    const scheduledFromFirstReveal = generation;
    generation += 1; // leave Home (e.g. reveal Profile / supersede)
    expect(
      isStaleHomeBrowseScrollRestore({
        scheduledGeneration: scheduledFromFirstReveal,
        currentGeneration: generation,
      })
    ).toBe(true);

    const target = resolveHomeBrowseScrollYForRestore({
      latestY: 720,
      storedY: getHomeBrowseScrollPosition("feed-pf"),
    });
    expect(target).toBe(720);
    const scrollTo = vi.fn();
    const scheduledFromSecondReveal = generation;
    expect(
      isStaleHomeBrowseScrollRestore({
        scheduledGeneration: scheduledFromSecondReveal,
        currentGeneration: generation,
      })
    ).toBe(false);
    expect(applyHomeBrowseScrollRestore(target, scrollTo, 1000)).toBe(720);
    expect(scrollTo).toHaveBeenCalledWith(720);
    // URL_SETTLED does not create a new shell edge — no second apply required.
  });
});
