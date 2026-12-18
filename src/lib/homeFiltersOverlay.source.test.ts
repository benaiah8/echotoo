/**
 * Home filters overlay — bottom sheet over the Home feed.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("HomeFiltersOverlay", () => {
  const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
  const topBar = read("src/components/HomeTopBar.tsx");
  const home = read("src/pages/HomePage.tsx");
  const panel = read("src/components/home/HomeFilterCalendarPanel.tsx");
  const css = read("src/App.css");

  it("anchors a full-width sheet at 78% of the viewport", () => {
    expect(overlay).toContain('data-home-filters-shell="true"');
    expect(overlay).toContain('data-home-filters-sheet="true"');
    expect(overlay).toContain(
      "flex h-full w-full items-end justify-center pointer-events-none"
    );
    expect(overlay).toContain("h-[78%]");
    expect(overlay).toContain("w-full");
    expect(overlay).toContain("rounded-t-[28px]");
    expect(overlay).toContain("env(safe-area-inset-top, 0px)");
    expect(overlay).toContain("var(--safe-area-bottom-layout, 0px)");
    expect(overlay).not.toContain("items-center justify-center pointer-events-none");
    expect(overlay).not.toContain("h-fit");
    expect(overlay).not.toContain("self-center");
    expect(overlay).not.toContain("max-h-[80%]");
    expect(overlay).not.toContain("max-h-[90%]");
    expect(overlay).toContain('data-home-filters-scroll="true"');
    expect(overlay).toContain("overflow-y-auto");
    expect(overlay).toContain("min-h-0 flex-1");
  });

  it("leaves the Home feed visible behind a light dismiss scrim", () => {
    expect(overlay).toContain('data-home-filters-backdrop="true"');
    expect(overlay).toContain('aria-label="Dismiss filters"');
    expect(overlay).toContain('playAnimatedDismiss("drag")');
    expect(overlay).toContain("homeFiltersDismissBackdropClass");
    expect(overlay).toContain("bg-black/28");
    expect(overlay).toContain("app-light:bg-black/18");
    expect(overlay).not.toContain("glassActionSheetBackdropClass");
    expect(overlay).not.toContain("backdrop-blur-md");
    expect(overlay).toContain("homeFiltersSheetSurfaceClass");
    expect(overlay).not.toContain("backdrop-blur-[18px]");
    expect(overlay).toContain("bg-[var(--glass-bg)]");
    expect(overlay).toContain("backdrop-blur-[var(--glass-blur)]");
    expect(overlay).toContain("homeFiltersSheetSafeAreaStyle");
  });

  it("drops the visible Filters title and keeps Clear + Done anchored", () => {
    expect(overlay).not.toMatch(/<h2[\s\S]*?>\s*Filters\s*<\/h2>/);
    expect(overlay).not.toContain("home-filters-overlay-title");
    expect(overlay).toContain(
      'aria-label={inPreferences ? "Preferences" : "Filters"}'
    );
    expect(overlay).toContain('data-home-filters-drag-handle="true"');
    expect(overlay).toContain("pt-2 pb-2");
    expect(overlay).not.toContain("data-home-filters-pane-segment");
    expect(overlay).toContain('data-home-filters-settings="true"');
    expect(overlay).toContain("h-[78%]");
    expect(overlay).not.toContain("justify-between gap-2 pb-3");
    expect(overlay).toContain('data-home-filters-bottom-actions="true"');
    expect(overlay).toContain("grid-cols-[1fr_auto_1fr] items-center");
    expect(overlay).toContain("p-3.5");
    expect(overlay).toContain('aria-label="Done"');
    expect(overlay).toMatch(/>\s*Done\s*<\/button>/);
    expect(overlay).toContain("doneButtonClass");
    expect(overlay).toContain("bg-[var(--brand)]");
    expect(overlay).not.toContain("PiX");
    expect(overlay).not.toContain('aria-label="Close filters"');
    const scrollAt = overlay.indexOf('data-home-filters-scroll="true"');
    const socialAt = overlay.indexOf("home-filters-social-heading");
    const clearAt = overlay.indexOf("Clear all filters");
    const doneAt = overlay.indexOf('aria-label="Done"');
    expect(scrollAt).toBeGreaterThan(-1);
    expect(scrollAt).toBeLessThan(socialAt);
    expect(clearAt).toBeGreaterThan(socialAt);
    expect(doneAt).toBeGreaterThan(clearAt);
  });

  it("keeps the footer outside the scrollable filter content without a footer panel", () => {
    expect(overlay).toContain('data-home-filters-scroll="true"');
    expect(overlay).toContain('data-home-filters-bottom-actions="true"');
    expect(overlay).toContain("footerBarClass");
    expect(overlay).toContain("overflow-hidden");
    const footerClassStart = overlay.indexOf("const footerBarClass");
    const footerClassEnd = overlay.indexOf("].join(\" \");", footerClassStart);
    const footerClass = overlay.slice(footerClassStart, footerClassEnd);
    expect(footerClass).toContain("grid-cols-[1fr_auto_1fr] items-center");
    expect(footerClass).toContain("p-3.5");
    expect(footerClass).not.toContain("bg-[");
    expect(footerClass).not.toContain("backdrop-blur");
    expect(footerClass).not.toContain("backdrop-filter");
    expect(footerClass).not.toContain("border");
    expect(footerClass).not.toContain("shadow");
    expect(footerClass).not.toContain("gradient");
    const scrollAt = overlay.indexOf('data-home-filters-scroll="true"');
    const footerAt = overlay.indexOf('data-home-filters-bottom-actions="true"');
    const calendarAt = overlay.indexOf("home-filters-calendar-heading");
    const noteAt = overlay.indexOf(
      "Numbers show how many events are available on that day.",
    );
    expect(scrollAt).toBeGreaterThan(-1);
    expect(footerAt).toBeGreaterThan(scrollAt);
    expect(calendarAt).toBeGreaterThan(scrollAt);
    expect(calendarAt).toBeLessThan(footerAt);
    expect(noteAt).toBeGreaterThan(calendarAt);
    expect(noteAt).toBeLessThan(footerAt);
    const scrollBlock = overlay.slice(scrollAt, footerAt);
    expect(scrollBlock).toContain("overflow-y-auto");
    expect(scrollBlock).not.toContain("Clear all filters");
    expect(scrollBlock).not.toContain('aria-label="Done"');
  });

  it("does not render scroll-edge fades or Profile scroll-edge wiring", () => {
    expect(overlay).not.toContain("deriveProfileActionSheetScrollEdges");
    expect(overlay).not.toContain("updateScrollEdges");
    expect(overlay).not.toContain("canScrollUp");
    expect(overlay).not.toContain("canScrollDown");
    expect(overlay).not.toContain("data-home-filters-scroll-fade");
    expect(overlay).not.toContain("data-home-filters-panel-chrome");
    expect(overlay).not.toContain("onScroll={updateScrollEdges}");
  });

  it("hides the overlay scrollbar without disabling scroll", () => {
    expect(overlay).toContain("scroll-hide");
    expect(overlay).toContain("overflow-y-auto");
    expect(overlay).toContain("overscroll-contain");
    expect(overlay).toContain("[-webkit-overflow-scrolling:touch]");
  });

  it("applies feathered calendar contrast only inside the Home filters overlay", () => {
    expect(css).toContain(
      "[data-home-filters-overlay] [data-home-filters-calendar]",
    );
    expect(css).toContain("radial-gradient");
    expect(css).toContain("transparent 76%");
    expect(css).toContain("border: 0");
    expect(css).toContain("box-shadow: none");
    expect(css).toContain(
      "html.theme-light [data-home-filters-overlay] [data-home-filters-calendar]",
    );
    expect(panel).toContain('dayPickerClassName="rdp-theme--full-width"');
    expect(panel).toContain("bg-transparent");
    expect(css).toContain(
      "[data-home-filters-overlay] .rdp-theme .rdp-nav"
    );
    expect(css).toContain("background-color: transparent !important");
    expect(css).toContain(
      "color-mix(in oklab, var(--surface-2) 55%, transparent)"
    );
    expect(css).toContain("background-color: var(--brand) !important");
    expect(css).toContain("color: var(--brand-ink)");
    expect(css).toContain(".home-rdp-event-count");
    expect(css).toContain(".rdp-theme .rdp-nav");
    expect(css).toContain("background-color: var(--bg) !important");
    const createCalendar = read(
      "src/components/create/CreateScheduleCalendarBody.tsx"
    );
    expect(createCalendar).not.toContain("[data-home-filters-overlay]");
  });

  it("tightens Social→Date divider and opens Date heading→chips spacing", () => {
    expect(overlay).toContain('data-home-filters-divider="social-date"');
    expect(overlay).toContain("socialToDateDividerClass");
    expect(overlay).toContain("mt-5 mb-2.5");
    expect(overlay).toContain("dateSectionLabelClass");
    expect(overlay).toContain(
      "w-full pb-4 text-center text-[10px] font-semibold uppercase tracking-[0.14em]",
    );
    expect(overlay).toContain('data-home-filters-divider="date-category"');
    expect(overlay).toContain('data-home-filters-divider="category-calendar"');
    expect(overlay).toContain("my-5");
  });

  it("separates Social/Date/Category/Calendar with spaced hairline dividers", () => {
    expect(overlay.match(/role="separator"/g)?.length).toBe(3);
    expect(overlay).toContain("HomeShowOnlyFilterSection");
    expect(overlay).toContain('data-home-filters-date-scroll="horizontal"');
    expect(overlay).toContain("scroll-hide px-3");
    expect(overlay).toContain("border-t");
    expect(overlay).toContain("var(--border)");
  });

  it("keeps Done prominent with Clear left and Settings right", () => {
    expect(overlay).toContain("filtersClearActive");
    expect(overlay).toContain("draftHasTemporaryTags");
    expect(overlay).toContain("disabled={!filtersClearActive}");
    expect(overlay).toContain("doneButtonClass(hasActiveFilters)");
    expect(overlay).toContain("bg-[var(--brand)] text-[var(--brand-ink)]");
    expect(overlay).toContain("app-light:bg-black app-light:text-white");
    expect(overlay).toContain("app-dark:bg-white app-dark:text-black");
    expect(overlay).toContain("h-11 min-w-[7.5rem]");
    expect(overlay).toContain("text-[14px] font-semibold");
    expect(overlay).not.toContain("chipButtonClass(hasActiveFilters)");
    expect(overlay).toContain("Clear all filters");
    expect(overlay).toContain('data-home-filters-settings="true"');
    expect(overlay).toContain("PiGear");
    expect(overlay).toContain("PiArrowCounterClockwise");
    expect(overlay).toContain("justify-self-start");
    expect(overlay).toContain("grid-cols-[1fr_auto_1fr]");
    expect(overlay).toContain("justify-self-end");
    expect(overlay).toContain("onClearAllFilters");
    expect(overlay).toContain("Save preferences");
    expect(topBar).toContain("hasActiveFilters={hasActiveFilters}");
    const clearAt = overlay.indexOf("Clear all filters");
    const doneAt = overlay.indexOf('aria-label="Done"');
    expect(clearAt).toBeGreaterThan(-1);
    expect(doneAt).toBeGreaterThan(clearAt);
  });

  it("dismisses downward from the handle and does not use shared horizontal swipes", () => {
    expect(overlay).toContain("decideFiltersHandleDrag");
    expect(overlay).toContain('data-home-filters-drag-handle="true"');
    expect(overlay).toContain('touchAction: "none"');
    expect(overlay).not.toContain("useOverlayEdgeSwipeDismiss");
    expect(overlay).not.toContain("useOverlayContentSwipeDismiss");
    expect(overlay).not.toContain("edgeStripProps");
    expect(overlay).not.toContain("panelSwipeProps");
    const handleAt = overlay.indexOf('data-home-filters-drag-handle="true"');
    const scrollAt = overlay.indexOf('data-home-filters-scroll="true"');
    expect(handleAt).toBeGreaterThan(-1);
    expect(handleAt).toBeLessThan(scrollAt);
    expect(overlay).toContain("overflow-y-auto");
    expect(overlay).toContain('style={{ touchAction: "pan-y" }}');
    expect(overlay).toContain("HomeFilterCalendarPanel");
    expect(panel).not.toContain("data-no-overlay-swipe");
  });

  it("keeps overlay open on filter apply and Clear; Done closes without clearing", () => {
    expect(home).toContain("handleCloseHomeFilters");
    expect(home).toContain("onCloseFilters={handleCloseHomeFilters}");
    const applyStart = home.indexOf("const applyHomeFilterAction");
    const closeStart = home.indexOf("const handleCloseHomeFilters");
    const clearStart = home.indexOf("const clearAllHomeFilters");
    const applyFn = home.slice(applyStart, closeStart);
    expect(applyFn).toContain("commitFilterScrollToTop");
    expect(applyFn).not.toContain("setFiltersOpen(false)");
    const clearEnd = home.indexOf("const handleToggleDateFilter", clearStart);
    const clearFn = home.slice(clearStart, clearEnd);
    expect(clearFn).not.toContain("setFiltersOpen(false)");
    expect(clearFn).toContain('setSearch("")');
    const closeEnd = home.indexOf("const clearAllHomeFilters", closeStart);
    const closeFn = home.slice(closeStart, closeEnd);
    expect(closeFn).toContain("setFiltersOpen(false)");
    expect(closeFn).not.toContain("applyHomeFilterTransition");
    expect(overlay).toContain("shouldIgnoreHomeFiltersBackdropClick");
    expect(overlay).toContain('applyTemporaryAndDismiss("backdrop")');
    expect(overlay).toContain(
      'onClick={() => applyTemporaryAndDismiss("done")}'
    );
    expect(overlay).toContain("onApplyTemporaryTags");
  });

  it("blocks Home pull-to-refresh while the overlay is open", () => {
    expect(overlay).toContain("acquirePullToRefreshBlock");
    expect(overlay).toMatch(
      /useEffect\(\(\) => \{\s*if \(!open\) return;\s*return acquirePullToRefreshBlock\(\);\s*\}, \[open\]\);/
    );
    const dismissAt = overlay.indexOf("const playAnimatedDismiss =");
    const dismissEnd = overlay.indexOf(
      'playAnimatedDismissRef.current = () => playAnimatedDismiss("drag")'
    );
    const dismissFn = overlay.slice(dismissAt, dismissEnd);
    expect(dismissFn).not.toContain("acquirePullToRefreshBlock");
    expect(dismissFn).toContain("setTimeout");
    expect(dismissFn).toContain("onClose()");
    expect(overlay).toContain("decideFiltersHandleDrag");
    expect(overlay).toContain('style={{ touchAction: "pan-y" }}');
    const homePtr = read("src/hooks/useHomePullToRefresh.ts");
    const homePage = read("src/pages/HomePage.tsx");
    expect(homePtr).toContain("isPullToRefreshBlocked");
    expect(homePage).toContain("!showInfoModal");
    expect(homePage).not.toContain("filtersOpen &&");
    const enabledAt = homePage.indexOf("useHomePullToRefresh({");
    const enabledBlock = homePage.slice(enabledAt, enabledAt + 280);
    expect(enabledBlock).not.toContain("filtersOpen");
  });

  it("preserves Escape, Android back, tour targets, safe-area shell and borderless calendar", () => {
    expect(overlay).toContain('e.key === "Escape"');
    expect(overlay).toContain("subscribeAndroidHardwareBack");
    expect(overlay).toContain('data-tour-target="home-filter-panel"');
    expect(overlay).toContain('data-tour-target="home-filter-dates"');
    expect(topBar).toContain('data-tour-target="home-filter-trigger"');
    expect(topBar).toContain('data-tour-target="home-filter-shortcuts"');
    expect(panel).toContain('data-tour-target="home-filter-calendar"');
    expect(panel).toContain('dayPickerClassName="rdp-theme--full-width"');
    expect(overlay).toContain("env(safe-area-inset-top, 0px)");
    expect(overlay).toContain("var(--safe-area-bottom-layout, 0px)");
    expect(overlay).toContain("decideFiltersHandleDrag");
    expect(overlay).not.toContain("useOverlayEdgeSwipeDismiss");
    expect(overlay).not.toContain("useOverlayContentSwipeDismiss");
  });
});
