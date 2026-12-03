import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetOwnProfileTabScrollPositionForTests,
  applyOwnProfileScrollRestore,
  clearOwnProfileTabScrollPosition,
  getOwnProfileTabScrollPosition,
  isStaleOwnProfileScrollRestore,
  OWN_PROFILE_TAB_SCROLL_SS_KEY,
  resolveOwnProfileScrollYForLeave,
  resolveOwnProfileScrollYForRestore,
  saveOwnProfileTabScrollPosition,
  shouldTrackOwnProfileWindowScroll,
} from "./ownProfileTabScrollPosition";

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

describe("ownProfileTabScrollPosition", () => {
  beforeEach(() => {
    __resetOwnProfileTabScrollPositionForTests();
    vi.stubGlobal("sessionStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    __resetOwnProfileTabScrollPositionForTests();
  });

  it("stores and reads a single session-scoped Profile Y", () => {
    expect(getOwnProfileTabScrollPosition()).toBe(0);
    saveOwnProfileTabScrollPosition(500);
    expect(getOwnProfileTabScrollPosition()).toBe(500);
    expect(sessionStorage.getItem(OWN_PROFILE_TAB_SCROLL_SS_KEY)).toContain(
      "500"
    );
  });

  it("leave prefers Profile-owned latestY and ignores Home-restored window Y", () => {
    expect(
      resolveOwnProfileScrollYForLeave({ latestY: 500 })
    ).toBe(500);
    // Critical: after Profile→Home, Home restore may set windowY first.
    expect(
      resolveOwnProfileScrollYForLeave({ latestY: 0 })
    ).toBe(0);
    const saved = resolveOwnProfileScrollYForLeave({ latestY: 320 });
    saveOwnProfileTabScrollPosition(saved);
    expect(getOwnProfileTabScrollPosition()).toBe(320);
  });

  it("first visit / clear restores explicit 0", () => {
    expect(resolveOwnProfileScrollYForRestore()).toBe(0);
    const scrollTo = vi.fn();
    expect(applyOwnProfileScrollRestore(0, scrollTo, 1000)).toBe(0);
    expect(scrollTo).toHaveBeenCalledWith(0);

    saveOwnProfileTabScrollPosition(640);
    clearOwnProfileTabScrollPosition();
    expect(getOwnProfileTabScrollPosition()).toBe(0);
    expect(resolveOwnProfileScrollYForRestore()).toBe(0);
  });

  it("restore returns Profile Y independent of a deep Home position", () => {
    saveOwnProfileTabScrollPosition(500);
    // Fresh component latestY=0 must not wipe session/memory Profile Y.
    expect(
      resolveOwnProfileScrollYForRestore({ latestY: 0, storedY: 500 })
    ).toBe(500);
    const scrollTo = vi.fn();
    expect(applyOwnProfileScrollRestore(500, scrollTo, 2000)).toBe(500);
    expect(scrollTo).toHaveBeenCalledWith(500);
  });

  it("apply returns -1 when document height is not ready; retries can succeed", () => {
    const scrollTo = vi.fn();
    expect(applyOwnProfileScrollRestore(400, scrollTo, 0)).toBe(-1);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(applyOwnProfileScrollRestore(400, scrollTo, 800)).toBe(400);
    expect(scrollTo).toHaveBeenCalledWith(400);
  });

  it("stale generation rejects superseded restore callbacks", () => {
    expect(
      isStaleOwnProfileScrollRestore({
        scheduledGeneration: 1,
        currentGeneration: 1,
      })
    ).toBe(false);
    expect(
      isStaleOwnProfileScrollRestore({
        scheduledGeneration: 1,
        currentGeneration: 2,
      })
    ).toBe(true);
  });

  it("tracks window scroll only while Profile shell is visible", () => {
    expect(
      shouldTrackOwnProfileWindowScroll({ isProfileShellVisible: true })
    ).toBe(true);
    expect(
      shouldTrackOwnProfileWindowScroll({ isProfileShellVisible: false })
    ).toBe(false);
  });

  it("Profile→Home leave sequence does not capture Home restored window Y", () => {
    // User scrolled Profile to mid, then switched to Home (Home restores 900).
    const profileOwned = 500;
    const homeRestoredWindowY = 900;
    void homeRestoredWindowY; // must not be an input to leave resolver
    const y = resolveOwnProfileScrollYForLeave({ latestY: profileOwned });
    saveOwnProfileTabScrollPosition(y);
    expect(getOwnProfileTabScrollPosition()).toBe(500);
    expect(getOwnProfileTabScrollPosition()).not.toBe(homeRestoredWindowY);
  });
});
