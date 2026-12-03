/**
 * Phase 4F.2 — first-time interest onboarding eligibility + patch helpers.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
  type InterestPreferences,
} from "./interestPreferences";
import {
  INTEREST_ONBOARDING_PREF_LIMIT_ERROR,
  buildInterestOnboardingCompleteOnlyPatch,
  buildInterestOnboardingContinuePatch,
  buildInterestOnboardingContinueWithTagsPatch,
  buildInterestOnboardingSkipPatch,
  isInterestDiscoveryOnboardingEligible,
  normalizeInterestOnboardingSelection,
  toggleInterestOnboardingSelection,
} from "./interestDiscoveryOnboarding";

function prefs(partial: Partial<InterestPreferences> = {}): InterestPreferences {
  return { ...DEFAULT_INTEREST_PREFERENCES, ...partial };
}

const eligibleBase = {
  isAuthenticated: true,
  firstTimeProfileCreationCompleted: true,
  backendEnabled: true,
  preferences: prefs({ interest_onboarding_completed: false }),
  preferencesLoadSucceeded: true,
};

describe("isInterestDiscoveryOnboardingEligible", () => {
  it("allows new-user first-time path when all signals pass", () => {
    expect(isInterestDiscoveryOnboardingEligible(eligibleBase)).toBe(true);
  });

  it("excludes returning users without first-time profile signal", () => {
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        firstTimeProfileCreationCompleted: false,
      })
    ).toBe(false);
  });

  it("excludes when gate is off", () => {
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        backendEnabled: false,
      })
    ).toBe(false);
  });

  it("excludes signed-out viewers", () => {
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        isAuthenticated: false,
      })
    ).toBe(false);
  });

  it("excludes failed preference load (null prefs / load failed)", () => {
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        preferences: null,
        preferencesLoadSucceeded: false,
      })
    ).toBe(false);
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        preferences: null,
        preferencesLoadSucceeded: true,
      })
    ).toBe(false);
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        preferences: prefs(),
        preferencesLoadSucceeded: false,
      })
    ).toBe(false);
  });

  it("excludes already completed onboarding", () => {
    expect(
      isInterestDiscoveryOnboardingEligible({
        ...eligibleBase,
        preferences: prefs({ interest_onboarding_completed: true }),
      })
    ).toBe(false);
  });

  it("does not use empty Interested list as new-user proof", () => {
    // Returning user with empty lists + completed=false still needs first-time signal
    expect(
      isInterestDiscoveryOnboardingEligible({
        isAuthenticated: true,
        firstTimeProfileCreationCompleted: false,
        backendEnabled: true,
        preferences: prefs({
          home_interested_tags: [],
          home_excluded_tags: [],
          interest_onboarding_completed: false,
        }),
        preferencesLoadSucceeded: true,
      })
    ).toBe(false);
  });
});

describe("normalizeInterestOnboardingSelection", () => {
  it("normalizes and dedupes", () => {
    expect(
      normalizeInterestOnboardingSelection(["#Coffee", "coffee", "  Tea "])
    ).toEqual(["coffee", "tea"]);
  });

  it("preserves Amharic / Unicode", () => {
    expect(normalizeInterestOnboardingSelection(["#ባህል", "ባህል", "ሙዚቃ"])).toEqual(
      ["ባህል", "ሙዚቃ"]
    );
  });
});

describe("buildInterestOnboardingContinuePatch", () => {
  it("merges Interested and Not Interested selections", () => {
    const existing = prefs({
      home_interested_tags: ["yoga"],
      home_excluded_tags: ["spam"],
      home_include_untagged: false,
      apply_interests_to_people: true,
    });
    const result = buildInterestOnboardingContinuePatch(existing, {
      interestedTags: ["Coffee", "#tea"],
      excludedTags: ["Noise"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch.home_interested_tags?.sort()).toEqual(
      ["coffee", "tea", "yoga"].sort()
    );
    expect(result.patch.home_excluded_tags?.sort()).toEqual(
      ["noise", "spam"].sort()
    );
    expect(result.patch.home_include_untagged).toBe(false);
    expect(result.patch.apply_interests_to_people).toBe(true);
    expect(result.patch.interest_onboarding_completed).toBe(true);
  });

  it("applies exclusion precedence across draft lists", () => {
    const existing = prefs({
      home_interested_tags: ["music"],
      home_excluded_tags: [],
    });
    const result = buildInterestOnboardingContinuePatch(existing, {
      interestedTags: ["gaming", "food"],
      excludedTags: ["gaming"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch.home_interested_tags?.sort()).toEqual(
      ["food", "music"].sort()
    );
    expect(result.patch.home_excluded_tags).toEqual(["gaming"]);
    expect(result.patch.home_interested_tags?.includes("gaming")).toBe(false);
  });

  it("preserves existing excluded preferences when selecting Interested", () => {
    const existing = prefs({
      home_interested_tags: ["music"],
      home_excluded_tags: ["gaming"],
    });
    const result = buildInterestOnboardingContinueWithTagsPatch(existing, [
      "gaming",
      "food",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch.home_interested_tags?.sort()).toEqual(
      ["food", "music"].sort()
    );
    expect(result.patch.home_excluded_tags).toEqual(["gaming"]);
  });

  it("empty Continue does not wipe preference arrays", () => {
    const existing = prefs({
      home_interested_tags: ["yoga"],
      home_excluded_tags: ["spam"],
      home_include_untagged: false,
    });
    const result = buildInterestOnboardingContinuePatch(existing, {
      interestedTags: [],
      excludedTags: [],
    });
    expect(result).toEqual({
      ok: true,
      patch: { interest_onboarding_completed: true },
    });
    expect(result.ok && result.patch.home_interested_tags).toBeUndefined();
    expect(result.ok && result.patch.home_excluded_tags).toBeUndefined();
  });

  it("respects 48-tag preference cap without silent truncate", () => {
    const full = Array.from(
      { length: INTEREST_PREF_TAG_ARRAY_MAX },
      (_, i) => `kept${i}`
    );
    const existing = prefs({ home_interested_tags: full });
    const result = buildInterestOnboardingContinuePatch(existing, {
      interestedTags: ["brandnew"],
      excludedTags: [],
    });
    expect(result).toEqual({
      ok: false,
      error: INTEREST_ONBOARDING_PREF_LIMIT_ERROR,
    });
  });

  it("allows selecting a tag already present without growing past cap", () => {
    const full = Array.from(
      { length: INTEREST_PREF_TAG_ARRAY_MAX },
      (_, i) => `kept${i}`
    );
    const existing = prefs({ home_interested_tags: full });
    const result = buildInterestOnboardingContinueWithTagsPatch(existing, [
      full[0]!,
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch.home_interested_tags).toHaveLength(
      INTEREST_PREF_TAG_ARRAY_MAX
    );
  });
});

describe("skip / complete-only patches", () => {
  it("Skip does not wipe data", () => {
    expect(buildInterestOnboardingSkipPatch()).toEqual({
      interest_onboarding_completed: true,
    });
    expect(buildInterestOnboardingCompleteOnlyPatch()).toEqual({
      interest_onboarding_completed: true,
    });
  });
});

describe("toggleInterestOnboardingSelection", () => {
  it("toggles selection for search/chips", () => {
    let selected = toggleInterestOnboardingSelection([], "#Coffee");
    expect(selected).toEqual(["coffee"]);
    selected = toggleInterestOnboardingSelection(selected, "tea");
    expect(selected).toEqual(["coffee", "tea"]);
    selected = toggleInterestOnboardingSelection(selected, "coffee");
    expect(selected).toEqual(["tea"]);
  });
});
