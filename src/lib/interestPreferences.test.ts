import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
  INTEREST_PREF_TAG_INPUT_MAX,
  applyExclusionPrecedence,
  mergeInterestPreferences,
  normalizeInterestTagArray,
  normalizeInterestTagToken,
  parseInterestPreferences,
} from "./interestPreferences";

describe("interestPreferences defaults", () => {
  it("existing users start with no filtering", () => {
    expect(DEFAULT_INTEREST_PREFERENCES).toEqual({
      home_interested_tags: [],
      home_excluded_tags: [],
      home_include_untagged: true,
      apply_interests_to_people: false,
      interest_onboarding_completed: false,
    });
  });
});

describe("normalizeInterestTagToken", () => {
  it("trims, lowercases, strips leading #, caps length", () => {
    expect(normalizeInterestTagToken("  #Coffee  ")).toBe("coffee");
    expect(normalizeInterestTagToken("##Hiking")).toBe("hiking");
    expect(normalizeInterestTagToken("#")).toBe("");
    expect(normalizeInterestTagToken("   ")).toBe("");
    expect(normalizeInterestTagToken("a".repeat(40)).length).toBe(24);
  });
});

describe("normalizeInterestTagArray", () => {
  it("dedupes and preserves first-seen order", () => {
    expect(
      normalizeInterestTagArray(["#Coffee", "coffee", "  Tea ", "#tea", "Walk"])
    ).toEqual(["coffee", "tea", "walk"]);
  });

  it("allows empty arrays", () => {
    expect(normalizeInterestTagArray([])).toEqual([]);
  });

  it("truncates to array max", () => {
    const many = Array.from({ length: INTEREST_PREF_TAG_ARRAY_MAX + 5 }, (_, i) =>
      `tag${i}`
    );
    expect(normalizeInterestTagArray(many)).toHaveLength(
      INTEREST_PREF_TAG_ARRAY_MAX
    );
  });

  it("rejects oversized raw input", () => {
    const huge = Array.from(
      { length: INTEREST_PREF_TAG_INPUT_MAX + 1 },
      (_, i) => `t${i}`
    );
    expect(() => normalizeInterestTagArray(huge)).toThrow(/Too many interest tags/);
  });
});

describe("exclusion precedence", () => {
  it("removes overlapping interested tags", () => {
    expect(
      applyExclusionPrecedence(
        ["coffee", "tea", "walk"],
        ["tea", "other"]
      )
    ).toEqual(["coffee", "walk"]);
  });

  it("mergeInterestPreferences drops overlap after normalize", () => {
    const next = mergeInterestPreferences(DEFAULT_INTEREST_PREFERENCES, {
      home_interested_tags: ["#Coffee", "Tea", "coffee"],
      home_excluded_tags: ["tea", "#Walk"],
    });
    expect(next.home_interested_tags).toEqual(["coffee"]);
    expect(next.home_excluded_tags).toEqual(["tea", "walk"]);
  });
});

describe("parseInterestPreferences", () => {
  it("accepts valid RPC payload", () => {
    expect(
      parseInterestPreferences({
        home_interested_tags: ["coffee"],
        home_excluded_tags: [],
        home_include_untagged: true,
        apply_interests_to_people: false,
        interest_onboarding_completed: true,
      })
    ).toEqual({
      home_interested_tags: ["coffee"],
      home_excluded_tags: [],
      home_include_untagged: true,
      apply_interests_to_people: false,
      interest_onboarding_completed: true,
    });
  });

  it("rejects malformed values", () => {
    expect(parseInterestPreferences(null)).toBeNull();
    expect(parseInterestPreferences({})).toBeNull();
    expect(
      parseInterestPreferences({
        ...DEFAULT_INTEREST_PREFERENCES,
        home_interested_tags: "coffee",
      })
    ).toBeNull();
    expect(
      parseInterestPreferences({
        ...DEFAULT_INTEREST_PREFERENCES,
        home_include_untagged: "yes",
      })
    ).toBeNull();
  });

  it("enforces exclusion precedence on parse", () => {
    const parsed = parseInterestPreferences({
      home_interested_tags: ["a", "b"],
      home_excluded_tags: ["b"],
      home_include_untagged: true,
      apply_interests_to_people: false,
      interest_onboarding_completed: false,
    });
    expect(parsed?.home_interested_tags).toEqual(["a"]);
    expect(parsed?.home_excluded_tags).toEqual(["b"]);
  });
});

describe("clear / partial merge behavior", () => {
  it("clear interests leaves exclusions and toggles", () => {
    const base = mergeInterestPreferences(DEFAULT_INTEREST_PREFERENCES, {
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["loud"],
      apply_interests_to_people: true,
      interest_onboarding_completed: true,
    });
    const cleared = mergeInterestPreferences(base, {
      home_interested_tags: [],
    });
    expect(cleared.home_interested_tags).toEqual([]);
    expect(cleared.home_excluded_tags).toEqual(["loud"]);
    expect(cleared.apply_interests_to_people).toBe(true);
    expect(cleared.interest_onboarding_completed).toBe(true);
  });

  it("clear exclusions leaves interests", () => {
    const base = mergeInterestPreferences(DEFAULT_INTEREST_PREFERENCES, {
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["loud"],
    });
    const cleared = mergeInterestPreferences(base, {
      home_excluded_tags: [],
    });
    expect(cleared.home_interested_tags).toEqual(["coffee"]);
    expect(cleared.home_excluded_tags).toEqual([]);
  });
});
