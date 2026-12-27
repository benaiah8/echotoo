/**
 * Preference integration + draft baseline helpers.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_INTEREST_PREFERENCES } from "./interestPreferences";
import {
  discardUnsavedPreferenceDraft,
  draftDiffersFromPreferenceBaseline,
  filterDraftToInterestPreferencesPatch,
  interestPreferencesToFilterDraft,
  EMPTY_HOME_INTEREST_FILTER_DRAFT,
  addTemporaryTag,
  addInterestedTag,
} from "./homeInterestFilterDraft";
import {
  homeFeedInterestOptionsFromCommitted,
  homeInterestFeedKeySegment,
  inactiveHomeInterestPreferences,
  spreadHomeFeedInterestOptions,
} from "./homeInterestPrefsIntegration";
import {
  buildHomeVerticalFilterContext,
  buildVerticalLoadFeedOptions,
} from "./homeVerticalFilters";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Phase 3B interest prefs integration", () => {
  it("keeps ordinary preference helpers available under Vitest", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(inactiveHomeInterestPreferences()).toEqual(
      DEFAULT_INTEREST_PREFERENCES
    );
  });

  it("maps prefs ↔ draft and discards to baseline without clearing temporary tags", () => {
    const prefs = {
      ...DEFAULT_INTEREST_PREFERENCES,
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["loud"],
      home_include_untagged: false,
    };
    const draft = interestPreferencesToFilterDraft(prefs);
    expect(draft.interestedTags).toEqual(["coffee"]);
    expect(draft.excludedTags).toEqual(["loud"]);
    expect(draft.includeUntagged).toBe(false);
    expect(draft.temporaryTags).toEqual([]);

    const patch = filterDraftToInterestPreferencesPatch({
      ...draft,
      temporaryTags: ["food"],
    });
    expect(patch.home_interested_tags).toEqual(["coffee"]);
    expect(patch).not.toHaveProperty("temporaryTags");

    let dirty = addInterestedTag(
      { ...draft, temporaryTags: ["food"] },
      "music"
    );
    dirty = discardUnsavedPreferenceDraft(dirty, prefs);
    expect(dirty.interestedTags).toEqual(["coffee"]);
    expect(dirty.temporaryTags).toEqual(["food"]);
    expect(draftDiffersFromPreferenceBaseline(dirty, prefs)).toBe(false);
  });

  it("maps committed prefs into interest feed args", () => {
    const prefs = {
      ...DEFAULT_INTEREST_PREFERENCES,
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["loud"],
      home_include_untagged: false,
    };
    expect(homeFeedInterestOptionsFromCommitted(prefs)).toEqual({
      interestedTags: ["coffee"],
      excludeTags: ["loud"],
      includeUntagged: false,
    });
    expect(homeFeedInterestOptionsFromCommitted(null)).toBeUndefined();
    expect(spreadHomeFeedInterestOptions(undefined)).toEqual({});
    expect(homeInterestFeedKeySegment(undefined)).toBe("");
    expect(inactiveHomeInterestPreferences()).toEqual(
      DEFAULT_INTEREST_PREFERENCES
    );

    const ctx = buildHomeVerticalFilterContext({
      viewMode: "all",
      selectedTags: ["food"],
      viewerProfileId: "p1",
      friendsFilter: false,
    });
    const opts = buildVerticalLoadFeedOptions(ctx, { offset: 0, limit: 12 });
    expect(opts.tags).toEqual(["food"]);
    expect(opts.interestedTags).toBeUndefined();
    expect(opts.excludeTags).toBeUndefined();
    expect(opts.includeUntagged).toBeUndefined();
  });

  it("vertical builders pass interest when context fields are set (gate-on path)", () => {
    const ctx = buildHomeVerticalFilterContext({
      viewMode: "all",
      selectedTags: [],
      viewerProfileId: "p1",
      friendsFilter: true,
      interestedTags: ["coffee"],
      excludeTags: ["loud"],
      includeUntagged: false,
    });
    const opts = buildVerticalLoadFeedOptions(ctx, { offset: 0, limit: 12 });
    expect(opts.interestedTags).toEqual(["coffee"]);
    expect(opts.excludeTags).toEqual(["loud"]);
    expect(opts.includeUntagged).toBe(false);
    expect(opts.friendsOnly).toBe(true);
  });

  it("temporary Category stays session-scoped in draft helpers", () => {
    let d = EMPTY_HOME_INTEREST_FILTER_DRAFT;
    d = addTemporaryTag(d, "food");
    d = addInterestedTag(d, "coffee");
    expect(d.temporaryTags).toEqual(["food"]);
    expect(d.interestedTags).toEqual(["coffee"]);
  });

  it("HomePage / Overlay wire load-save without a candidate gate", () => {
    const home = read("src/pages/HomePage.tsx");
    const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
    expect(home).not.toContain("isHomeInterestPrefsBackendEnabled");
    expect(home).toContain("getMyInterestPreferences");
    expect(home).toContain("interestPrefsReady");
    expect(home).toContain("homeFeedInterestOptionsFromCommitted");
    expect(home).toContain("readInterestPreferencesSnapshot");
    expect(home).toContain("inactiveHomeInterestPreferences()");
    expect(home).not.toContain("setInterestPrefsReady(false)");
    expect(home).toContain("setSelectedTags");
    expect(home).toContain("onApplyTemporaryTags");
    expect(overlay).toContain("saveMyInterestPreferences");
    expect(overlay).toContain("filterDraftToInterestPreferencesPatch");
    expect(overlay).toContain("onApplyTemporaryTags");
    expect(overlay).toContain("disabled={!canSavePreferences || prefsSaving || !prefsDirty}");
    expect(overlay).toContain("preferencesCanPersist");
  });
});
