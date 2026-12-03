/**
 * Phase 4F.4 / 4F.6 — Interest Discovery onboarding host gate + persist planning.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
  type InterestPreferences,
} from "./interestPreferences";
import { INTEREST_ONBOARDING_PREF_LIMIT_ERROR } from "./interestDiscoveryOnboarding";
import {
  decideInterestOnboardingGate,
  isInterestOnboardingSessionCurrent,
  planInterestOnboardingPersist,
  shouldAllowInterestOnboardingEscape,
} from "./interestDiscoveryOnboardingHost";

function prefs(partial: Partial<InterestPreferences> = {}): InterestPreferences {
  return { ...DEFAULT_INTEREST_PREFERENCES, ...partial };
}

describe("decideInterestOnboardingGate", () => {
  const loaded = {
    ok: true as const,
    preferences: prefs({ interest_onboarding_completed: false }),
  };

  it("shows onboarding for first-time profile completion when eligible", () => {
    const d = decideInterestOnboardingGate({
      isAuthenticated: true,
      firstTimeProfileCreationCompleted: true,
      backendEnabled: true,
      load: loaded,
    });
    expect(d).toEqual({ action: "show", preferences: loaded.preferences });
  });

  it("enters app on returning sign-in without first-time signal", () => {
    const d = decideInterestOnboardingGate({
      isAuthenticated: true,
      firstTimeProfileCreationCompleted: false,
      backendEnabled: true,
      load: loaded,
    });
    expect(d).toEqual({
      action: "enter_app",
      reason: "missing_first_time_signal",
    });
  });

  it("enters app when gate is off", () => {
    const d = decideInterestOnboardingGate({
      isAuthenticated: true,
      firstTimeProfileCreationCompleted: true,
      backendEnabled: false,
      load: loaded,
    });
    expect(d).toEqual({ action: "enter_app", reason: "gate_off" });
  });

  it("enters app when onboarding already completed", () => {
    const d = decideInterestOnboardingGate({
      isAuthenticated: true,
      firstTimeProfileCreationCompleted: true,
      backendEnabled: true,
      load: {
        ok: true,
        preferences: prefs({ interest_onboarding_completed: true }),
      },
    });
    expect(d).toEqual({ action: "enter_app", reason: "already_completed" });
  });

  it("enters app non-blocking on preference load failure (no fabricated defaults)", () => {
    const d = decideInterestOnboardingGate({
      isAuthenticated: true,
      firstTimeProfileCreationCompleted: true,
      backendEnabled: true,
      load: { ok: false, error: "network" },
    });
    expect(d).toEqual({ action: "enter_app", reason: "load_failed" });
  });

  it("enters app when not authenticated", () => {
    const d = decideInterestOnboardingGate({
      isAuthenticated: false,
      firstTimeProfileCreationCompleted: true,
      backendEnabled: true,
      load: loaded,
    });
    expect(d).toEqual({ action: "enter_app", reason: "not_authenticated" });
  });
});

describe("planInterestOnboardingPersist", () => {
  it("merges Interested and Not Interested selections", () => {
    const existing = prefs({
      home_interested_tags: ["music"],
      home_excluded_tags: ["spam"],
      home_include_untagged: false,
      apply_interests_to_people: true,
    });
    const result = planInterestOnboardingPersist(
      existing,
      {
        interestedTags: ["Coffee", "music", "አዲስ"],
        excludedTags: ["Noise"],
      },
      "continue"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch.home_interested_tags).toEqual([
      "music",
      "coffee",
      "አዲስ",
    ]);
    expect(result.patch.home_excluded_tags?.sort()).toEqual(
      ["noise", "spam"].sort()
    );
    expect(result.patch.home_include_untagged).toBe(false);
    expect(result.patch.apply_interests_to_people).toBe(true);
    expect(result.patch.interest_onboarding_completed).toBe(true);
  });

  it("preserves exclusions over selected Interested tags", () => {
    const existing = prefs({
      home_interested_tags: [],
      home_excluded_tags: ["coffee"],
    });
    const result = planInterestOnboardingPersist(
      existing,
      { interestedTags: ["coffee", "music"], excludedTags: [] },
      "continue"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch.home_interested_tags).toEqual(["music"]);
    expect(result.patch.home_excluded_tags).toEqual(["coffee"]);
  });

  it("empty Continue does not wipe preference arrays", () => {
    const existing = prefs({
      home_interested_tags: ["kept"],
      home_excluded_tags: ["x"],
      home_include_untagged: false,
    });
    const result = planInterestOnboardingPersist(
      existing,
      { interestedTags: [], excludedTags: [] },
      "continue"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch).toEqual({ interest_onboarding_completed: true });
    expect(result.patch.home_interested_tags).toBeUndefined();
    expect(result.patch.home_excluded_tags).toBeUndefined();
  });

  it("Skip does not wipe preference arrays", () => {
    const existing = prefs({
      home_interested_tags: ["kept"],
      home_excluded_tags: ["x"],
    });
    const result = planInterestOnboardingPersist(
      existing,
      { interestedTags: ["ignored"], excludedTags: ["also"] },
      "skip"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.patch).toEqual({ interest_onboarding_completed: true });
  });

  it("refuses Continue past the 48-tag preference cap", () => {
    const existing = prefs({
      home_interested_tags: Array.from(
        { length: INTEREST_PREF_TAG_ARRAY_MAX },
        (_, i) => `t${i}`
      ),
    });
    const result = planInterestOnboardingPersist(
      existing,
      { interestedTags: ["extra"], excludedTags: [] },
      "continue"
    );
    expect(result).toEqual({
      ok: false,
      error: INTEREST_ONBOARDING_PREF_LIMIT_ERROR,
    });
  });
});

describe("isInterestOnboardingSessionCurrent", () => {
  it("rejects sign-out and account switch", () => {
    expect(
      isInterestOnboardingSessionCurrent({
        sessionUserId: "a",
        activeUserId: null,
        requestId: 1,
        latestRequestId: 1,
      })
    ).toBe(false);
    expect(
      isInterestOnboardingSessionCurrent({
        sessionUserId: "a",
        activeUserId: "b",
        requestId: 1,
        latestRequestId: 1,
      })
    ).toBe(false);
  });

  it("rejects stale request generations", () => {
    expect(
      isInterestOnboardingSessionCurrent({
        sessionUserId: "a",
        activeUserId: "a",
        requestId: 1,
        latestRequestId: 2,
      })
    ).toBe(false);
  });

  it("accepts matching session", () => {
    expect(
      isInterestOnboardingSessionCurrent({
        sessionUserId: "a",
        activeUserId: "a",
        requestId: 3,
        latestRequestId: 3,
      })
    ).toBe(true);
  });
});

describe("shouldAllowInterestOnboardingEscape", () => {
  it("allows non-blocking escape after a persist failure", () => {
    expect(shouldAllowInterestOnboardingEscape(0)).toBe(false);
    expect(shouldAllowInterestOnboardingEscape(1)).toBe(true);
  });
});
