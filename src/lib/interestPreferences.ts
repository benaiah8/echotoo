/**
 * Interest discovery preferences — shared client contract (Phase 1 storage only).
 * Tag normalization mirrors create-flow hashtag tokens / SQL helpers.
 * Does not touch feed queries, People ranking, Duo, Group Up, or Profile feeds.
 */

import {
  CREATE_FLOW_HASHTAG_TOKEN_MAX,
  normalizeHashtagToken,
} from "./createFlowLimits";

/** Max unique tags kept per preference array (matches SQL normalize_interest_tag_array). */
export const INTEREST_PREF_TAG_ARRAY_MAX = 48;

/** Reject absurd raw input lengths before normalize (matches SQL). */
export const INTEREST_PREF_TAG_INPUT_MAX = 200;

export const INTEREST_PREF_TAG_TOKEN_MAX = CREATE_FLOW_HASHTAG_TOKEN_MAX;

export type InterestPreferences = {
  home_interested_tags: string[];
  home_excluded_tags: string[];
  home_include_untagged: boolean;
  apply_interests_to_people: boolean;
  interest_onboarding_completed: boolean;
};

/** Defaults for existing users / missing rows — no filtering until configured. */
export const DEFAULT_INTEREST_PREFERENCES: InterestPreferences = {
  home_interested_tags: [],
  home_excluded_tags: [],
  home_include_untagged: true,
  apply_interests_to_people: false,
  interest_onboarding_completed: false,
};

export type InterestPreferencesPatch = {
  home_interested_tags?: string[];
  home_excluded_tags?: string[];
  home_include_untagged?: boolean;
  apply_interests_to_people?: boolean;
  interest_onboarding_completed?: boolean;
};

/**
 * Normalize one tag token (trim, lower, strip #, cap length).
 * Empty / whitespace-only → "".
 */
export function normalizeInterestTagToken(raw: string): string {
  return normalizeHashtagToken(raw);
}

/**
 * Normalize + dedupe a tag list. Truncates to {@link INTEREST_PREF_TAG_ARRAY_MAX}.
 * Throws if raw input length exceeds {@link INTEREST_PREF_TAG_INPUT_MAX}.
 */
export function normalizeInterestTagArray(tags: string[]): string[] {
  if (tags.length > INTEREST_PREF_TAG_INPUT_MAX) {
    throw new Error(
      `Too many interest tags (max ${INTEREST_PREF_TAG_INPUT_MAX} raw inputs)`
    );
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    if (out.length >= INTEREST_PREF_TAG_ARRAY_MAX) break;
    const v = normalizeInterestTagToken(raw);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

/**
 * Apply product rule: exclusions win — drop any interested tag also in excluded.
 * Both arrays should already be normalized.
 */
export function applyExclusionPrecedence(
  interested: string[],
  excluded: string[]
): string[] {
  if (excluded.length === 0) return interested.slice();
  const blocked = new Set(excluded);
  return interested.filter((t) => !blocked.has(t));
}

/** Merge patch onto base, normalize tags, enforce exclusion precedence. */
export function mergeInterestPreferences(
  base: InterestPreferences,
  patch: InterestPreferencesPatch
): InterestPreferences {
  const interestedRaw =
    patch.home_interested_tags !== undefined
      ? normalizeInterestTagArray(patch.home_interested_tags)
      : base.home_interested_tags;
  const excluded =
    patch.home_excluded_tags !== undefined
      ? normalizeInterestTagArray(patch.home_excluded_tags)
      : base.home_excluded_tags;

  return {
    home_interested_tags: applyExclusionPrecedence(interestedRaw, excluded),
    home_excluded_tags: excluded,
    home_include_untagged:
      patch.home_include_untagged !== undefined
        ? patch.home_include_untagged
        : base.home_include_untagged,
    apply_interests_to_people:
      patch.apply_interests_to_people !== undefined
        ? patch.apply_interests_to_people
        : base.apply_interests_to_people,
    interest_onboarding_completed:
      patch.interest_onboarding_completed !== undefined
        ? patch.interest_onboarding_completed
        : base.interest_onboarding_completed,
  };
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/** Parse RPC jsonb into a typed prefs object; invalid → null. */
export function parseInterestPreferences(
  raw: unknown
): InterestPreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  if (!isStringArray(r.home_interested_tags)) return null;
  if (!isStringArray(r.home_excluded_tags)) return null;
  if (typeof r.home_include_untagged !== "boolean") return null;
  if (typeof r.apply_interests_to_people !== "boolean") return null;
  if (typeof r.interest_onboarding_completed !== "boolean") return null;

  const excluded = normalizeInterestTagArray(r.home_excluded_tags);
  const interested = applyExclusionPrecedence(
    normalizeInterestTagArray(r.home_interested_tags),
    excluded
  );

  return {
    home_interested_tags: interested,
    home_excluded_tags: excluded,
    home_include_untagged: r.home_include_untagged,
    apply_interests_to_people: r.apply_interests_to_people,
    interest_onboarding_completed: r.interest_onboarding_completed,
  };
}
