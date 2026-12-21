/**
 * F1: Home filter first-tap + header snap — source contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Home filter first-tap (F1) source", () => {
  const topBar = read("src/components/HomeTopBar.tsx");
  const home = read("src/pages/HomePage.tsx");
  const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
  const helper = read("src/lib/homeFilterFirstTap.ts");
  const bottomTab = read("src/components/BottomTab.tsx");

  it("1. both filter triggers use pointer-up commit + click for AT", () => {
    expect(topBar).toContain('onPointerUp={onFilterTriggerPointerUp("main")}');
    expect(topBar).toContain(
      'onPointerUp={onFilterTriggerPointerUp("compact")}'
    );
    expect(topBar).toContain("onClick={onFilterTriggerClick}");
    expect(topBar).toContain("shouldCommitHomeFilterPointerUp");
    expect(topBar).toContain("shouldIgnoreClickAfterHomeFilterPointer");
  });

  it("2. pointer-down quiets momentum but does not call onToggleFilters", () => {
    expect(topBar).toContain("quietHomeFilterScrollMomentum");
    const downAt = topBar.indexOf("const onFilterTriggerPointerDown");
    expect(downAt).toBeGreaterThan(-1);
    const downBlock = topBar.slice(downAt, downAt + 450);
    expect(downBlock).toContain("quietHomeFilterScrollMomentum");
    expect(downBlock).not.toContain("onToggleFilters()");
  });

  it("3. canceled / leave clears press origin without toggling", () => {
    expect(topBar).toContain("onPointerCancel={clearFilterPressTracking}");
    expect(topBar).toContain("onPointerLeave={clearFilterPressTracking}");
    expect(topBar).toContain("filterPressOriginRef.current = null");
  });

  it("4. synthetic click after pointer-up is deduped", () => {
    expect(topBar).toContain("lastFilterPointerTapAtRef");
    expect(helper).toContain("HOME_FILTER_CLICK_DEDUPE_MS");
    expect(helper).toContain("shouldIgnoreClickAfterHomeFilterPointer");
  });

  it("5. both main and compact triggers share independent filter tap state", () => {
    expect(topBar).toContain('onPointerDown={onFilterTriggerPointerDown("main")}');
    expect(topBar).toContain(
      'onPointerDown={onFilterTriggerPointerDown("compact")}'
    );
    expect(helper).toContain('HomeFilterTriggerId = "main" | "compact"');
  });

  it("6. search-mode restriction remains on HomePage handler", () => {
    const fnAt = home.indexOf("const handleFilterClick = useCallback");
    expect(fnAt).toBeGreaterThan(-1);
    const fn = home.slice(fnAt, fnAt + 550);
    expect(fn).toContain('searchMode === "users"');
    expect(fn).toContain("return");
  });

  it("7. header reveal while scrolled: auto scroll, no smooth; snap chrome for filters", () => {
    const fnAt = home.indexOf("const handleFilterClick = useCallback");
    const fn = home.slice(fnAt, fnAt + 1100);
    expect(fn).toContain("writeRetainedPaneScrollTop");
    expect(fn).toContain('retainedPaneScrollTop("home")');
    expect(fn).not.toContain('behavior: "smooth"');
    expect(fn).not.toContain("window.scrollTo");
    expect(fn).toContain("setForceRevealHeader(true)");
    expect(topBar).toContain("snapChromeForFilters");
    expect(topBar).toContain("filtersOverlayOpen");
    expect(topBar).toMatch(
      /searchChrome \|\| snapChromeForFilters[\s\S]{0,80}transition:\s*"none"/
    );
  });

  it("8. overlay dismissal and scroll lock preserved", () => {
    expect(overlay).toContain(
      'useOverlayBackgroundScrollLock(open, "android-overflow")'
    );
    expect(overlay).toContain("acquirePullToRefreshBlock");
    expect(overlay).toContain("onClose");
    expect(home).toContain("onCloseFilters={handleCloseHomeFilters}");
    expect(home).toContain("setFiltersOpen(false)");
  });

  it("9. pinned header while filters open preserved", () => {
    expect(home).toContain("pinHomeTopBar");
    expect(home).toMatch(/pinHomeTopBar\s*=\s*[\s\S]*?filtersOpen/);
  });

  it("10. does not change BottomTab or feed RPC / DayPicker / blur", () => {
    expect(bottomTab).not.toContain("homeFilterFirstTap");
    expect(bottomTab).not.toContain("onFilterTriggerPointerUp");
    expect(overlay).not.toContain("backdrop-blur-[18px]");
    expect(overlay).toContain("HomeFilterCalendarPanel");
    expect(home).not.toContain("get_feed_with_related_data");
  });
});
