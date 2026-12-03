/**
 * Phase 4E.2 — post interest preference helper contracts.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
  type InterestPreferences,
} from "./interestPreferences";
import {
  POST_INTEREST_PREF_LIMIT_ERROR,
  applyPostInterestActionToDraft,
  cloneInterestPreferencesDraft,
  getPostTagPreferenceState,
  normalizePostInterestTags,
  postInterestDraftDiffersFromBaseline,
  resolveSharedPreferenceButtonPresentation,
  togglePostTagSelection,
} from "./postInterestPreferences";

function prefs(partial: Partial<InterestPreferences>): InterestPreferences {
  return { ...DEFAULT_INTEREST_PREFERENCES, ...partial };
}

describe("normalizePostInterestTags", () => {
  it("normalizes and deduplicates without mutating input", () => {
    const raw = ["#Coffee", "coffee", "  Tea ", "#tea", "Walk"];
    const copy = [...raw];
    expect(normalizePostInterestTags(raw)).toEqual(["coffee", "tea", "walk"]);
    expect(raw).toEqual(copy);
  });

  it("preserves Amharic / Unicode tokens", () => {
    expect(normalizePostInterestTags(["#ባህል", "ባህል", "ሙዚቃ"])).toEqual([
      "ባህል",
      "ሙዚቃ",
    ]);
  });

  it("keeps legacy >4 post tags (no CREATE_POST_TAG_MAX truncate)", () => {
    const many = ["a", "b", "c", "d", "e", "f", "g"];
    expect(normalizePostInterestTags(many)).toEqual(many);
  });

  it("handles null/empty", () => {
    expect(normalizePostInterestTags(null)).toEqual([]);
    expect(normalizePostInterestTags(undefined)).toEqual([]);
    expect(normalizePostInterestTags([])).toEqual([]);
  });
});

describe("getPostTagPreferenceState", () => {
  const draft = prefs({
    home_interested_tags: ["coffee", "music"],
    home_excluded_tags: ["gaming", "sports"],
  });

  it("returns interested / not_interested / none", () => {
    expect(getPostTagPreferenceState("coffee", draft)).toBe("interested");
    expect(getPostTagPreferenceState("#Gaming", draft)).toBe("not_interested");
    expect(getPostTagPreferenceState("food", draft)).toBe("none");
  });

  it("Not Interested takes precedence when both lists somehow contain the tag", () => {
    const both = prefs({
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["coffee"],
    });
    expect(getPostTagPreferenceState("coffee", both)).toBe("not_interested");
  });
});

describe("selection + shared button presentation", () => {
  const draft = prefs({
    home_interested_tags: ["coffee"],
    home_excluded_tags: ["gaming"],
  });

  it("toggles single and multi selection", () => {
    let selected = togglePostTagSelection([], "Coffee");
    expect(selected).toEqual(["coffee"]);
    selected = togglePostTagSelection(selected, "gaming");
    expect(selected).toEqual(["coffee", "gaming"]);
    selected = togglePostTagSelection(selected, "#coffee");
    expect(selected).toEqual(["gaming"]);
  });

  it("inactive when nothing selected", () => {
    expect(resolveSharedPreferenceButtonPresentation([], draft)).toBe(
      "inactive"
    );
  });

  it("active Interested for single interested selection", () => {
    expect(
      resolveSharedPreferenceButtonPresentation(["coffee"], draft)
    ).toBe("interested");
  });

  it("active Not Interested for single excluded selection", () => {
    expect(
      resolveSharedPreferenceButtonPresentation(["gaming"], draft)
    ).toBe("not_interested");
  });

  it("neutral for none-state or mixed selection", () => {
    expect(resolveSharedPreferenceButtonPresentation(["food"], draft)).toBe(
      "neutral"
    );
    expect(
      resolveSharedPreferenceButtonPresentation(["coffee", "gaming"], draft)
    ).toBe("neutral");
  });

  it("reflects common state across multi-select", () => {
    const multi = prefs({
      home_interested_tags: ["coffee", "tea"],
      home_excluded_tags: [],
    });
    expect(
      resolveSharedPreferenceButtonPresentation(["coffee", "tea"], multi)
    ).toBe("interested");
  });
});

describe("applyPostInterestActionToDraft", () => {
  it("sets Interested and removes from Not Interested", () => {
    const draft = prefs({
      home_interested_tags: ["music"],
      home_excluded_tags: ["coffee", "gaming"],
    });
    const result = applyPostInterestActionToDraft(draft, ["coffee"], "interested");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.prefs.home_interested_tags).toEqual(["music", "coffee"]);
    expect(result.prefs.home_excluded_tags).toEqual(["gaming"]);
    // Unselected prefs preserved
    expect(result.prefs.home_interested_tags).toContain("music");
  });

  it("sets Not Interested and removes from Interested (precedence)", () => {
    const draft = prefs({
      home_interested_tags: ["coffee", "music"],
      home_excluded_tags: [],
    });
    const result = applyPostInterestActionToDraft(
      draft,
      ["coffee"],
      "not_interested"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.prefs.home_interested_tags).toEqual(["music"]);
    expect(result.prefs.home_excluded_tags).toEqual(["coffee"]);
  });

  it("toggles active preference back to None", () => {
    const draft = prefs({
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["gaming"],
    });
    const clearInterested = applyPostInterestActionToDraft(
      draft,
      ["coffee"],
      "interested"
    );
    expect(clearInterested.ok).toBe(true);
    if (!clearInterested.ok) return;
    expect(clearInterested.prefs.home_interested_tags).toEqual([]);
    expect(clearInterested.prefs.home_excluded_tags).toEqual(["gaming"]);

    const clearExcluded = applyPostInterestActionToDraft(
      draft,
      ["gaming"],
      "not_interested"
    );
    expect(clearExcluded.ok).toBe(true);
    if (!clearExcluded.ok) return;
    expect(clearExcluded.prefs.home_excluded_tags).toEqual([]);
    expect(clearExcluded.prefs.home_interested_tags).toEqual(["coffee"]);
  });

  it("applies chosen state to all selected when mixed", () => {
    const draft = prefs({
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["gaming"],
    });
    const result = applyPostInterestActionToDraft(
      draft,
      ["coffee", "gaming", "food"],
      "interested"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.prefs.home_interested_tags.sort()).toEqual(
      ["coffee", "food", "gaming"].sort()
    );
    expect(result.prefs.home_excluded_tags).toEqual([]);
  });

  it("preserves prefs for tags not on the post/selection", () => {
    const draft = prefs({
      home_interested_tags: ["yoga", "coffee"],
      home_excluded_tags: ["spam"],
    });
    const result = applyPostInterestActionToDraft(
      draft,
      ["coffee"],
      "not_interested"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.prefs.home_interested_tags).toEqual(["yoga"]);
    expect(result.prefs.home_excluded_tags).toEqual(["spam", "coffee"]);
  });

  it("returns validation error instead of silently truncating at 48", () => {
    const full = Array.from(
      { length: INTEREST_PREF_TAG_ARRAY_MAX },
      (_, i) => `kept${i}`
    );
    const draft = prefs({
      home_interested_tags: full,
      home_excluded_tags: [],
    });
    const result = applyPostInterestActionToDraft(
      draft,
      ["brandnewtag"],
      "interested"
    );
    expect(result).toEqual({
      ok: false,
      error: POST_INTEREST_PREF_LIMIT_ERROR,
    });
    // Draft input not mutated
    expect(draft.home_interested_tags).toHaveLength(INTEREST_PREF_TAG_ARRAY_MAX);
  });

  it("allows moving a tag between lists when already at capacity", () => {
    const full = Array.from(
      { length: INTEREST_PREF_TAG_ARRAY_MAX },
      (_, i) => `kept${i}`
    );
    const draft = prefs({
      home_interested_tags: full,
      home_excluded_tags: [],
    });
    const move = applyPostInterestActionToDraft(
      draft,
      [full[0]!],
      "not_interested"
    );
    expect(move.ok).toBe(true);
    if (!move.ok) return;
    expect(move.prefs.home_interested_tags).not.toContain(full[0]!);
    expect(move.prefs.home_excluded_tags).toEqual([full[0]!]);
    expect(move.prefs.home_interested_tags).toHaveLength(
      INTEREST_PREF_TAG_ARRAY_MAX - 1
    );
  });

  it("does not mutate the input draft object", () => {
    const draft = prefs({
      home_interested_tags: ["coffee"],
      home_excluded_tags: [],
    });
    const before = JSON.stringify(draft);
    applyPostInterestActionToDraft(draft, ["coffee"], "not_interested");
    expect(JSON.stringify(draft)).toBe(before);
  });
});

describe("clone + dirty detection", () => {
  it("cloneInterestPreferencesDraft deep-copies arrays", () => {
    const saved = prefs({
      home_interested_tags: ["coffee"],
      home_excluded_tags: ["gaming"],
    });
    const draft = cloneInterestPreferencesDraft(saved);
    draft.home_interested_tags.push("tea");
    expect(saved.home_interested_tags).toEqual(["coffee"]);
  });

  it("postInterestDraftDiffersFromBaseline detects list changes", () => {
    const baseline = prefs({ home_interested_tags: ["coffee"] });
    const same = cloneInterestPreferencesDraft(baseline);
    expect(postInterestDraftDiffersFromBaseline(same, baseline)).toBe(false);
    const changed = applyPostInterestActionToDraft(
      same,
      ["coffee"],
      "not_interested"
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(
      postInterestDraftDiffersFromBaseline(changed.prefs, baseline)
    ).toBe(true);
  });
});

describe("Phase 4E.6 mixed-sequence regressions", () => {
  it("cake+icecream Interested then sweets Not Interested preserves both", () => {
    let draft = prefs({});
    let selected = togglePostTagSelection([], "cake");
    selected = togglePostTagSelection(selected, "icecream");
    const step1 = applyPostInterestActionToDraft(draft, selected, "interested");
    expect(step1.ok).toBe(true);
    if (!step1.ok) return;
    draft = step1.prefs;
    expect(getPostTagPreferenceState("cake", draft)).toBe("interested");
    expect(getPostTagPreferenceState("icecream", draft)).toBe("interested");
    expect(getPostTagPreferenceState("sweets", draft)).toBe("none");

    // Deselect cake+icecream; select sweets only — selection alone must not rewrite.
    selected = togglePostTagSelection(selected, "cake");
    selected = togglePostTagSelection(selected, "icecream");
    selected = togglePostTagSelection(selected, "sweets");
    expect(selected).toEqual(["sweets"]);
    expect(getPostTagPreferenceState("cake", draft)).toBe("interested");
    expect(getPostTagPreferenceState("icecream", draft)).toBe("interested");

    const step2 = applyPostInterestActionToDraft(
      draft,
      selected,
      "not_interested"
    );
    expect(step2.ok).toBe(true);
    if (!step2.ok) return;
    draft = step2.prefs;
    expect(draft.home_interested_tags.sort()).toEqual(
      ["cake", "icecream"].sort()
    );
    expect(draft.home_excluded_tags).toEqual(["sweets"]);
    expect(draft.home_interested_tags.includes("sweets")).toBe(false);
    expect(draft.home_excluded_tags.includes("cake")).toBe(false);
  });

  it("deselecting a tag preserves its draft preference state", () => {
    let draft = prefs({});
    let selected = ["cake", "icecream"];
    const applied = applyPostInterestActionToDraft(
      draft,
      selected,
      "interested"
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    draft = applied.prefs;
    selected = togglePostTagSelection(selected, "cake");
    expect(selected).toEqual(["icecream"]);
    expect(getPostTagPreferenceState("cake", draft)).toBe("interested");
    expect(getPostTagPreferenceState("icecream", draft)).toBe("interested");
  });

  it("mixed selection + Interested intentionally converts excluded tags", () => {
    let draft = prefs({
      home_interested_tags: ["cake", "icecream"],
      home_excluded_tags: ["sweets"],
    });
    expect(
      resolveSharedPreferenceButtonPresentation(
        ["cake", "icecream", "sweets"],
        draft
      )
    ).toBe("neutral");
    const forced = applyPostInterestActionToDraft(
      draft,
      ["cake", "icecream", "sweets"],
      "interested"
    );
    expect(forced.ok).toBe(true);
    if (!forced.ok) return;
    draft = forced.prefs;
    expect(getPostTagPreferenceState("sweets", draft)).toBe("interested");
    expect(draft.home_excluded_tags).toEqual([]);
  });

  it("switches Interested ↔ Not Interested for selected only", () => {
    let draft = prefs({
      home_interested_tags: ["cake", "yoga"],
      home_excluded_tags: ["spam"],
    });
    const toExcluded = applyPostInterestActionToDraft(
      draft,
      ["cake"],
      "not_interested"
    );
    expect(toExcluded.ok).toBe(true);
    if (!toExcluded.ok) return;
    draft = toExcluded.prefs;
    expect(draft.home_interested_tags).toEqual(["yoga"]);
    expect(draft.home_excluded_tags.sort()).toEqual(["cake", "spam"].sort());

    const toInterested = applyPostInterestActionToDraft(
      draft,
      ["cake"],
      "interested"
    );
    expect(toInterested.ok).toBe(true);
    if (!toInterested.ok) return;
    draft = toInterested.prefs;
    expect(draft.home_interested_tags.sort()).toEqual(["cake", "yoga"].sort());
    expect(draft.home_excluded_tags).toEqual(["spam"]);
  });

  it("active action re-tap clears selected tags to None", () => {
    let draft = prefs({
      home_interested_tags: ["cake", "icecream"],
      home_excluded_tags: ["sweets"],
    });
    const cleared = applyPostInterestActionToDraft(
      draft,
      ["cake", "icecream"],
      "interested"
    );
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    draft = cleared.prefs;
    expect(getPostTagPreferenceState("cake", draft)).toBe("none");
    expect(getPostTagPreferenceState("icecream", draft)).toBe("none");
    expect(getPostTagPreferenceState("sweets", draft)).toBe("not_interested");
  });

  it("reopening clone restores saved states after sequential edits", () => {
    let draft = prefs({
      home_interested_tags: ["unrelated"],
      home_excluded_tags: ["keepout"],
      home_include_untagged: false,
    });
    const a = applyPostInterestActionToDraft(
      draft,
      ["cake", "icecream"],
      "interested"
    );
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    draft = a.prefs;
    const b = applyPostInterestActionToDraft(draft, ["sweets"], "not_interested");
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    draft = b.prefs;

    // Simulate save payload + reopen
    const saved = cloneInterestPreferencesDraft(draft);
    const reopened = cloneInterestPreferencesDraft(saved);
    expect(getPostTagPreferenceState("cake", reopened)).toBe("interested");
    expect(getPostTagPreferenceState("icecream", reopened)).toBe("interested");
    expect(getPostTagPreferenceState("sweets", reopened)).toBe("not_interested");
    expect(reopened.home_interested_tags).toContain("unrelated");
    expect(reopened.home_excluded_tags).toContain("keepout");
    expect(reopened.home_include_untagged).toBe(false);
    expect(new Set(reopened.home_interested_tags).size).toBe(
      reopened.home_interested_tags.length
    );
    expect(new Set(reopened.home_excluded_tags).size).toBe(
      reopened.home_excluded_tags.length
    );
  });

  it("rapid sequential applies compose without losing prior selected work", () => {
    let draft = prefs({});
    const first = applyPostInterestActionToDraft(
      draft,
      ["cake", "icecream"],
      "interested"
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    draft = first.prefs;
    const second = applyPostInterestActionToDraft(
      draft,
      ["sweets"],
      "not_interested"
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    draft = second.prefs;
    const third = applyPostInterestActionToDraft(draft, ["ባህል"], "interested");
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    draft = third.prefs;
    expect(draft.home_interested_tags.sort()).toEqual(
      ["cake", "icecream", "ባህል"].sort()
    );
    expect(draft.home_excluded_tags).toEqual(["sweets"]);
  });

  it("exclusion precedence: never keep a tag in both arrays", () => {
    const draft = prefs({
      home_interested_tags: ["cake"],
      home_excluded_tags: [],
    });
    const result = applyPostInterestActionToDraft(
      draft,
      ["cake"],
      "not_interested"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const overlap = result.prefs.home_interested_tags.filter((t) =>
      result.prefs.home_excluded_tags.includes(t)
    );
    expect(overlap).toEqual([]);
  });
});
