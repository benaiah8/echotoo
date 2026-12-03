import { describe, expect, it } from "vitest";
import {
  EMPTY_HOME_INTEREST_FILTER_DRAFT,
  HOME_INTEREST_INFO_MESSAGE,
  HOME_INTEREST_INFO_TITLE,
  addExcludedTag,
  addInterestedTag,
  addTemporaryTag,
  clearSavedPreferenceDraft,
  clearTemporaryTags,
  discardUnsavedPreferenceDraft,
  draftHasSavedPreferenceEdits,
  draftHasTemporaryTags,
  removeInterestedTag,
  resetInterestFilterDraft,
  setIncludeUntagged,
  toggleExcludedTag,
  toggleInterestedTag,
  toggleTemporaryTag,
} from "./homeInterestFilterDraft";
import { DEFAULT_INTEREST_PREFERENCES } from "./interestPreferences";
import { HOME_INTEREST_PREFS_BACKEND_ENABLED } from "./homeInterestPrefsGate";
import {
  filterHomeInterestTagCatalog,
  getHomeInterestTagCatalog,
  HOME_INTEREST_STATIC_TAG_VOCABULARY,
  HOME_TAG_BROWSER_INITIAL_VISIBLE,
  shouldRevealNextTagBatch,
  sliceHomeTagBrowser,
  toHomeInterestTagChipModels,
} from "./homeInterestTagCatalog";

describe("homeInterestFilterDraft selection + precedence", () => {
  it("adds interested and excluded tags with normalization", () => {
    let d = EMPTY_HOME_INTEREST_FILTER_DRAFT;
    d = addInterestedTag(d, "#Coffee");
    d = addInterestedTag(d, "coffee");
    d = addExcludedTag(d, "  Loud ");
    expect(d.interestedTags).toEqual(["coffee"]);
    expect(d.excludedTags).toEqual(["loud"]);
  });

  it("exclusions win: cannot keep a tag in both groups", () => {
    let d = addInterestedTag(EMPTY_HOME_INTEREST_FILTER_DRAFT, "tea");
    d = addExcludedTag(d, "tea");
    expect(d.interestedTags).toEqual([]);
    expect(d.excludedTags).toEqual(["tea"]);
    d = toggleInterestedTag(d, "tea");
    expect(d.interestedTags).toEqual([]);
  });

  it("toggle helpers select and deselect without creating conflicts", () => {
    let d = toggleInterestedTag(EMPTY_HOME_INTEREST_FILTER_DRAFT, "coffee");
    expect(d.interestedTags).toEqual(["coffee"]);
    d = toggleExcludedTag(d, "coffee");
    expect(d.interestedTags).toEqual([]);
    expect(d.excludedTags).toEqual(["coffee"]);
  });

  it("Category temporary toggles stay separate from preferences", () => {
    let d = addInterestedTag(EMPTY_HOME_INTEREST_FILTER_DRAFT, "coffee");
    d = toggleTemporaryTag(d, "food");
    expect(draftHasTemporaryTags(d)).toBe(true);
    d = clearTemporaryTags(d);
    expect(d.temporaryTags).toEqual([]);
    expect(d.interestedTags).toEqual(["coffee"]);
    expect(removeInterestedTag(d, "coffee").interestedTags).toEqual([]);
  });

  it("reset preferences draft leaves Category temporary tags", () => {
    let d = addInterestedTag(EMPTY_HOME_INTEREST_FILTER_DRAFT, "walk");
    d = addTemporaryTag(d, "tonight");
    d = setIncludeUntagged(d, false);
    expect(draftHasSavedPreferenceEdits(d)).toBe(true);
    d = clearSavedPreferenceDraft(d);
    expect(d.interestedTags).toEqual([]);
    expect(d.includeUntagged).toBe(true);
    expect(d.temporaryTags).toEqual(["tonight"]);
  });

  it("discardUnsavedPreferenceDraft drops prefs and keeps temporary tags", () => {
    let d = addInterestedTag(EMPTY_HOME_INTEREST_FILTER_DRAFT, "coffee");
    d = addExcludedTag(d, "loud");
    d = addTemporaryTag(d, "food");
    d = discardUnsavedPreferenceDraft(d);
    expect(d.interestedTags).toEqual([]);
    expect(d.excludedTags).toEqual([]);
    expect(d.temporaryTags).toEqual(["food"]);
  });

  it("discardUnsavedPreferenceDraft restores committed baseline when provided", () => {
    const baseline = {
      ...DEFAULT_INTEREST_PREFERENCES,
      home_interested_tags: ["walk"],
      home_excluded_tags: ["party"],
      home_include_untagged: false,
    };
    let d = addInterestedTag(EMPTY_HOME_INTEREST_FILTER_DRAFT, "coffee");
    d = addTemporaryTag(d, "food");
    d = discardUnsavedPreferenceDraft(d, baseline);
    expect(d.interestedTags).toEqual(["walk"]);
    expect(d.excludedTags).toEqual(["party"]);
    expect(d.includeUntagged).toBe(false);
    expect(d.temporaryTags).toEqual(["food"]);
  });

  it("resetInterestFilterDraft restores empty draft", () => {
    expect(resetInterestFilterDraft()).toEqual(EMPTY_HOME_INTEREST_FILTER_DRAFT);
  });
});

describe("home interest catalog + info + gate", () => {
  it("filters bounded catalog in memory and prepares optional counts", () => {
    const catalog = getHomeInterestTagCatalog();
    expect(catalog.source).toBe("static_v1");
    expect(catalog.tags).toEqual(HOME_INTEREST_STATIC_TAG_VOCABULARY);
    expect(filterHomeInterestTagCatalog(catalog.tags, "cof")).toEqual([
      "coffee",
    ]);
    expect(filterHomeInterestTagCatalog(catalog.tags, "#Food")).toEqual([
      "food",
    ]);
    const models = toHomeInterestTagChipModels(["coffee"]);
    expect(models[0]).toEqual({ tag: "coffee", count: null });
    const page = sliceHomeTagBrowser(
      catalog.tags,
      HOME_TAG_BROWSER_INITIAL_VISIBLE
    );
    expect(page.visible.length).toBe(
      Math.min(HOME_TAG_BROWSER_INITIAL_VISIBLE, catalog.tags.length)
    );
    expect(page.hasMore).toBe(
      catalog.tags.length > HOME_TAG_BROWSER_INITIAL_VISIBLE
    );
    // Exhaustion: nextCount never exceeds catalog length; no loop.
    let count = HOME_TAG_BROWSER_INITIAL_VISIBLE;
    let guard = 0;
    while (guard < 20) {
      const step = sliceHomeTagBrowser(catalog.tags, count);
      if (!step.hasMore) {
        expect(step.visible.length).toBe(catalog.tags.length);
        expect(step.nextCount).toBe(catalog.tags.length);
        break;
      }
      expect(step.nextCount).toBeGreaterThan(count);
      count = step.nextCount;
      guard += 1;
    }
    expect(guard).toBeLessThan(20);
    expect(
      shouldRevealNextTagBatch({
        scrollTop: 0,
        clientHeight: 100,
        scrollHeight: 400,
        hasMore: true,
      })
    ).toBe(false);
    expect(
      shouldRevealNextTagBatch({
        scrollTop: 320,
        clientHeight: 100,
        scrollHeight: 400,
        hasMore: true,
      })
    ).toBe(true);
    expect(
      shouldRevealNextTagBatch({
        scrollTop: 999,
        clientHeight: 100,
        scrollHeight: 400,
        hasMore: false,
      })
    ).toBe(false);
  });

  it("info copy covers interested, excluded, category, change later", () => {
    expect(HOME_INTEREST_INFO_TITLE).toBe("Filters & Preferences");
    expect(HOME_INTEREST_INFO_MESSAGE).toContain("appear first");
    expect(HOME_INTEREST_INFO_MESSAGE).toContain("hidden from discovery");
    expect(HOME_INTEREST_INFO_MESSAGE).toContain("only show matching posts");
    expect(HOME_INTEREST_INFO_MESSAGE).toContain(
      "change your saved preferences later"
    );
  });

  it("backend gate stays off under Vitest", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(HOME_INTEREST_PREFS_BACKEND_ENABLED).toBe(false);
  });
});
