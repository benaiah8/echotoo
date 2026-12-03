/**
 * P0: PeopleFeedList scroll/IO thrash reductions.
 * Source contracts — no MatchDeckOverlay / PeoplePage edits.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("PeopleFeedList observer and scroll performance (source)", () => {
  const list = read("components/people/PeopleFeedList.tsx");

  it("1–3. scroll listener and ResizeObserver are not recreated for focus-only updates", () => {
    expect(list).toContain("focusedIdRef");
    expect(list).toContain("focusedIdRef.current = focusedId");
    expect(list).toContain("onFocusedIdChangeRef");
    const scrollEffectDeps = list.slice(
      list.indexOf("root.addEventListener(\"scroll\""),
      list.indexOf("root.addEventListener(\"scroll\"") + 1200
    );
    expect(scrollEffectDeps).toContain("cancelAnimationFrame");
    expect(scrollEffectDeps).toMatch(
      /\}, \[isDiscoverFeed, measureFeed, orderedIds\.length, scrollMemoryKey\]\)/
    );
    expect(scrollEffectDeps).not.toContain("focusedId,");
    expect(scrollEffectDeps).not.toContain("onFocusedIdChange,");
  });

  it("2. scroll focus measurement is coalesced to one animation frame", () => {
    expect(list).toContain("requestAnimationFrame(runScrollFrame)");
    expect(list).toContain("if (scrollRaf !== 0) return");
    expect(list).toContain("rememberPeopleFeedScroll");
    expect(list).toContain("measureFeed()");
    expect(list).toContain("shouldUpdatePeopleFeedFocusId");
    expect(list).toContain("resolvePeopleFeedFocusId");
  });

  it("3–5. IntersectionObserver does not reconnect on children; syncs by opportunity id", () => {
    expect(list).not.toMatch(
      /\[onRowVisible,\s*orderedIds\.join\("\|"\),\s*children\]/
    );
    expect(list).toContain("syncObservedRows");
    expect(list).toContain("io.unobserve(el)");
    expect(list).toContain("io.observe(el)");
    expect(list).toContain("syncObservedRowsRef.current()");
    expect(list).toContain("useLayoutEffect");
    expect(list).toContain("[onRowVisible, orderedIdsKey]");
    expect(list).toMatch(/window\.addEventListener\(APP_SAFE_BOTTOM_SYNC_EVENT,\s*connect\)/);
    // Recreate effect deps are onRowVisible only (not children / orderedIds).
    expect(list).toMatch(
      /removeEventListener\(APP_SAFE_BOTTOM_SYNC_EVENT,\s*connect\);\s*\};\s*\}, \[onRowVisible\]\);/
    );
  });

  it("6–8. focus, scroll-memory, and near-end load-more remain wired", () => {
    expect(list).toContain("onFocusedIdChangeRef.current");
    expect(list).toContain("restorePeopleFeedScroll");
    expect(list).toContain("rememberPeopleFeedScroll");
    expect(list).toContain("if (nearEnd && hasMore && !loadMoreInFlight)");
    expect(list).toContain("tryLoadMore()");
    expect(list).toContain("if (root.clientHeight <= 0)");
  });

  it("11. cleanup cancels frames and disconnects observers", () => {
    expect(list).toContain("window.cancelAnimationFrame(scrollRaf)");
    expect(list).toContain("resizeObserver.disconnect()");
    expect(list).toContain("io?.disconnect()");
    expect(list).toContain("removeEventListener(\"scroll\"");
  });

  it("does not virtualize or prune cards in this phase", () => {
    expect(list).not.toContain("virtualiz");
    expect(list).not.toContain("pruneMounted");
  });

  it("preserves anticipatory Discover expectingPage latch in tryLoadMore", () => {
    const tryAt = list.indexOf("const tryLoadMore");
    const tryLoadMore = list.slice(tryAt, tryAt + 2200);
    expect(tryLoadMore.indexOf("setDiscoverExpectingPage(true)")).toBeLessThan(
      tryLoadMore.indexOf("onLoadMore()")
    );
  });
});
