/**
 * Phase 3A — Preferences tag browser scroll reliability (full static catalog).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HOME_CATEGORY_EXPANDED_VISIBLE_ROWS,
  HOME_INTEREST_STATIC_TAG_VOCABULARY,
  HOME_PREFS_BROWSER_LIST_MAX_H,
  HOME_PREFS_BROWSER_VISIBLE_ROWS,
  HOME_PREFS_SELECTED_LIST_MAX_H,
  HOME_PREFS_SELECTED_VISIBLE_ROWS,
  HOME_TAG_CHIP_GAP_PX,
  HOME_TAG_CHIP_H_PX,
  HOME_TAG_LIST_PAD_Y_PX,
  homeTagListMaxHeightPx,
} from "./homeInterestTagCatalog";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Preferences tag browser scroll reliability", () => {
  const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
  const prefs = read("src/components/home/HomeInterestsFilterSection.tsx");
  const category = read("src/components/home/HomeShowOnlyFilterSection.tsx");
  const catalog = read("src/lib/homeInterestTagCatalog.ts");
  const css = read("src/index.css");
  const gate = read("src/lib/homeInterestPrefsGate.ts");

  it("Preferences uses shared bounded catalog and renders available chips (no batching)", () => {
    expect(HOME_INTEREST_STATIC_TAG_VOCABULARY.length).toBe(24);
    expect(prefs).toContain("useBoundedTagCatalogBrowser");
    expect(prefs).toContain("availableEntries.map");
    expect(prefs).toContain("formatBoundedTagUseCount");
    expect(prefs).toContain("data-home-interests-available-count");
    expect(prefs).not.toContain("sliceHomeTagBrowser");
    expect(prefs).not.toContain("HOME_TAG_BROWSER_INITIAL_VISIBLE");
    expect(prefs).not.toContain("shouldRevealNextTagBatch");
    expect(prefs).not.toContain("tagListNeedsFillToScroll");
    expect(prefs).not.toContain("visibleCount");
    expect(prefs).not.toContain("Show more");
    expect(prefs).not.toContain("See more");
    expect(prefs).not.toContain("getAvailableTags");
  });

  it("uses a definite ~5-row fixed height overflow scroller", () => {
    expect(HOME_PREFS_BROWSER_VISIBLE_ROWS).toBe(5);
    expect(HOME_PREFS_BROWSER_LIST_MAX_H).toBe(
      `${homeTagListMaxHeightPx(5)}px`
    );
    expect(homeTagListMaxHeightPx(5)).toBe(
      5 * HOME_TAG_CHIP_H_PX + 4 * HOME_TAG_CHIP_GAP_PX + HOME_TAG_LIST_PAD_Y_PX
    );
    expect(prefs).toContain("HOME_PREFS_BROWSER_LIST_MAX_H");
    expect(prefs).toContain("HOME_PREFS_LIST_FIXED_HEIGHT_MIN_TAGS");
    expect(prefs).toContain("useFixedListHeight");
    expect(prefs).toContain("overflow-y-scroll home-prefs-tag-list-scroll");
    expect(prefs).toContain("height: useFixedListHeight");
    expect(prefs).toContain("WebkitOverflowScrolling: \"touch\"");
    expect(prefs).not.toContain("scroll-hide");
  });

  it("shows a visible right-edge scrollbar when the list is bounded", () => {
    expect(css).toContain(".home-prefs-tag-list-scroll");
    expect(css).toContain("scrollbar-gutter: stable");
    expect(css).toContain("width: 6px");
    expect(prefs).toContain('data-home-interests-list-overflows=');
    expect(prefs).not.toContain("data-home-interests-list-fade");
  });

  it("keeps wheel pans on the list when it overflows; no global touch stop", () => {
    expect(prefs).toContain("onWheel");
    expect(prefs).toContain("stopPropagation");
    expect(prefs).not.toContain("onTouchMove");
    expect(prefs).not.toContain("onTouchStart");
  });

  it("preserves Category four-row browser and compact chips", () => {
    expect(HOME_CATEGORY_EXPANDED_VISIBLE_ROWS).toBe(4);
    expect(category).toContain("HOME_CATEGORY_EXPANDED_LIST_MAX_H");
    expect(category).toContain('data-home-category-chevron="true"');
    expect(overlay).toContain("box-border inline-flex h-7");
  });

  it("uses labeled Interested / Not interested mode controls under search", () => {
    expect(prefs).toContain('data-home-interests-search="true"');
    expect(prefs).toContain('data-home-interests-mode-pill="true"');
    expect(prefs).toContain(">Interested</span>");
    expect(prefs).toContain(">Not interested</span>");
    expect(prefs).toContain("modeLabelButtonClass");
    expect(prefs).not.toContain("modeIconButtonClass");
    const controlsIdx = prefs.indexOf(
      'data-home-interests-browser-controls="true"'
    );
    const searchIdx = prefs.indexOf(
      'data-home-interests-search="true"',
      controlsIdx
    );
    const modeIdx = prefs.indexOf(
      'data-home-interests-mode-selector="true"',
      controlsIdx
    );
    expect(controlsIdx).toBeGreaterThan(-1);
    expect(searchIdx).toBeGreaterThan(controlsIdx);
    expect(modeIdx).toBeGreaterThan(searchIdx);
  });

  it("caps selected preference boxes at ~4 chip rows with internal scroll", () => {
    expect(HOME_PREFS_SELECTED_VISIBLE_ROWS).toBe(4);
    expect(HOME_PREFS_SELECTED_LIST_MAX_H).toBe(
      `${homeTagListMaxHeightPx(4, 0)}px`
    );
    expect(homeTagListMaxHeightPx(4, 0)).toBe(
      4 * HOME_TAG_CHIP_H_PX + 3 * HOME_TAG_CHIP_GAP_PX
    );
    expect(prefs).toContain("HOME_PREFS_SELECTED_LIST_MAX_H");
    expect(prefs).toContain('data-home-interests-selected-scroll="vertical"');
    expect(prefs).toContain("maxHeight: HOME_PREFS_SELECTED_LIST_MAX_H");
  });

  it("selected boxes switch browse mode; chip remove stops propagation", () => {
    expect(prefs).toContain('aria-label="Switch catalog to Interested"');
    expect(prefs).toContain('aria-label="Switch catalog to Not interested"');
    expect(prefs).toContain("activateBrowseMode");
    expect(prefs).toContain("onRemoveChip");
    expect(prefs).toContain("e.stopPropagation()");
    expect(prefs).toContain('data-home-interests-box-active=');
    expect(prefs).toContain("onSelectedBoxKeyDown");
  });

  it("preserves utilities, discard, and gated Save", () => {
    expect(prefs).toContain('data-home-interests-reset="true"');
    expect(prefs).toContain('data-home-interests-untagged="true"');
    expect(overlay).toContain("discardUnsavedPreferenceDraft");
    expect(overlay).toContain("Save preferences");
    expect(gate).toContain('import.meta.env.DEV === true');
    expect(gate).toContain('import.meta.env.MODE === "development"');
    expect(gate).toContain("__ECHOTOO_NATIVE_CANDIDATE__");
    expect(gate).toContain("ECHOTOO_INTEREST_PREFS_CANDIDATE=1");
    expect(gate).not.toMatch(
      /HOME_INTEREST_PREFS_BACKEND_ENABLED(?::\s*boolean)?\s*=\s*true\s*;/
    );
    expect(catalog).toContain("HOME_INTEREST_STATIC_TAG_VOCABULARY");
    expect(catalog).toContain("HOME_PREFS_SELECTED_VISIBLE_ROWS");
  });
});
