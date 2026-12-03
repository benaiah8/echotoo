/**
 * Phase 4F.2 / 4F.6 — First-time Interest Discovery onboarding eligibility + safe patches.
 * Pure helpers only. Parent wires OnboardingWrapper + RPCs.
 *
 * Existing users must not become eligible from the completion flag alone.
 */

import { isHomeInterestPrefsBackendEnabled } from "./homeInterestPrefsGate";
import {
  INTEREST_PREF_TAG_ARRAY_MAX,
  applyExclusionPrecedence,
  normalizeInterestTagToken,
  type InterestPreferences,
  type InterestPreferencesPatch,
} from "./interestPreferences";

export const INTEREST_DISCOVERY_ONBOARDING_TITLE = "What are you into?";
export const INTEREST_DISCOVERY_ONBOARDING_SUBTITLE =
  "Choose topics to personalize your feed.";

export const INTEREST_ONBOARDING_PREF_LIMIT_ERROR = `You can save at most ${INTEREST_PREF_TAG_ARRAY_MAX} tags per preference list. Remove some selections first.`;

/**
 * Explicit signals OnboardingWrapper (or tests) must provide.
 * Never infer “new user” from empty Interested lists or the completion flag alone.
 */
export type InterestDiscoveryOnboardingEligibilityInput = {
  /** Viewer has an authenticated session. */
  isAuthenticated: boolean;
  /**
   * True only when first-time FullScreenProfileCreation completed in the
   * current onboarding flow. Must be passed explicitly by the host.
   */
  firstTimeProfileCreationCompleted: boolean;
  /**
   * Interest prefs backend gate. Defaults to {@link isHomeInterestPrefsBackendEnabled}
   * when omitted (tests may override).
   */
  backendEnabled?: boolean;
  /**
   * Successfully loaded preference record. `null` means not loaded / failed —
   * never treat as eligible.
   */
  preferences: InterestPreferences | null;
  /** Must be true only after getMyInterestPreferences succeeded. */
  preferencesLoadSucceeded: boolean;
};

/** Draft selection passed from UI → parent persist (Phase 4F.6). */
export type InterestOnboardingSelection = {
  interestedTags: readonly string[];
  excludedTags: readonly string[];
};

export const EMPTY_INTEREST_ONBOARDING_SELECTION: InterestOnboardingSelection = {
  interestedTags: [],
  excludedTags: [],
};

/** Normalize + dedupe onboarding chip selections (no silent 48 truncate). */
export function normalizeInterestOnboardingSelection(
  selectedTags: readonly string[] | null | undefined
): string[] {
  if (!selectedTags?.length) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of selectedTags) {
    if (typeof raw !== "string") continue;
    const v = normalizeInterestTagToken(raw);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function mergeUniqueCap(
  base: readonly string[],
  extra: readonly string[],
  max: number
): { ok: true; tags: string[] } | { ok: false } {
  const out = [...base];
  const seen = new Set(out);
  for (const tag of extra) {
    if (seen.has(tag)) continue;
    if (out.length >= max) return { ok: false };
    seen.add(tag);
    out.push(tag);
  }
  return { ok: true, tags: out };
}

/**
 * First-time interest onboarding may show only when every signal is true.
 * Returning users with interest_onboarding_completed false are still excluded
 * unless the host passes firstTimeProfileCreationCompleted.
 */
export function isInterestDiscoveryOnboardingEligible(
  input: InterestDiscoveryOnboardingEligibilityInput
): boolean {
  const backendEnabled =
    input.backendEnabled ?? isHomeInterestPrefsBackendEnabled();
  if (!backendEnabled) return false;
  if (!input.isAuthenticated) return false;
  if (!input.firstTimeProfileCreationCompleted) return false;
  if (!input.preferencesLoadSucceeded) return false;
  if (!input.preferences) return false;
  if (input.preferences.interest_onboarding_completed === true) return false;
  return true;
}

export type InterestOnboardingPatchResult =
  | { ok: true; patch: InterestPreferencesPatch }
  | { ok: false; error: string };

/**
 * Continue with Interested and/or Not Interested selections.
 * Merges into existing lists; exclusions win; other fields preserved.
 * Marks onboarding complete. Refuses silent truncation past 48 per list.
 * Empty selection → complete-only (never wipe arrays).
 */
export function buildInterestOnboardingContinuePatch(
  existing: InterestPreferences,
  selection: InterestOnboardingSelection
): InterestOnboardingPatchResult {
  const selectedExcluded = normalizeInterestOnboardingSelection(
    selection.excludedTags
  );
  const selectedInterestedRaw = normalizeInterestOnboardingSelection(
    selection.interestedTags
  );
  // Within the draft, Not Interested wins.
  const selectedInterested = applyExclusionPrecedence(
    selectedInterestedRaw,
    selectedExcluded
  );

  if (selectedInterested.length === 0 && selectedExcluded.length === 0) {
    return { ok: true, patch: buildInterestOnboardingCompleteOnlyPatch() };
  }

  const mergedExcludedResult = mergeUniqueCap(
    existing.home_excluded_tags,
    selectedExcluded,
    INTEREST_PREF_TAG_ARRAY_MAX
  );
  if (!mergedExcludedResult.ok) {
    return { ok: false, error: INTEREST_ONBOARDING_PREF_LIMIT_ERROR };
  }
  const mergedExcluded = mergedExcludedResult.tags;

  const mergedInterestedResult = mergeUniqueCap(
    existing.home_interested_tags,
    selectedInterested,
    INTEREST_PREF_TAG_ARRAY_MAX
  );
  if (!mergedInterestedResult.ok) {
    return { ok: false, error: INTEREST_ONBOARDING_PREF_LIMIT_ERROR };
  }

  const mergedInterested = applyExclusionPrecedence(
    mergedInterestedResult.tags,
    mergedExcluded
  );

  return {
    ok: true,
    patch: {
      home_interested_tags: mergedInterested,
      home_excluded_tags: mergedExcluded,
      home_include_untagged: existing.home_include_untagged,
      apply_interests_to_people: existing.apply_interests_to_people,
      interest_onboarding_completed: true,
    },
  };
}

/**
 * Continue with Interested tags only (compat wrapper).
 * Prefer {@link buildInterestOnboardingContinuePatch} for dual lists.
 */
export function buildInterestOnboardingContinueWithTagsPatch(
  existing: InterestPreferences,
  selectedTags: readonly string[]
): InterestOnboardingPatchResult {
  return buildInterestOnboardingContinuePatch(existing, {
    interestedTags: selectedTags,
    excludedTags: [],
  });
}

/**
 * Continue with no selection, or Skip for now.
 * Marks completion only — never overwrites preference arrays.
 */
export function buildInterestOnboardingCompleteOnlyPatch(): InterestPreferencesPatch {
  return { interest_onboarding_completed: true };
}

/** Alias for Skip for now (same safe patch). */
export function buildInterestOnboardingSkipPatch(): InterestPreferencesPatch {
  return buildInterestOnboardingCompleteOnlyPatch();
}

/** Toggle a tag in a local interested-only list (legacy UI helper). */
export function toggleInterestOnboardingSelection(
  selectedTags: readonly string[],
  rawTag: string
): string[] {
  const token = normalizeInterestTagToken(rawTag);
  if (!token) return [...selectedTags];
  if (selectedTags.includes(token)) {
    return selectedTags.filter((t) => t !== token);
  }
  return [...selectedTags, token];
}
