/**
 * Pure draft helpers for Home Filters / Preferences UI (Phase 3A refinement).
 * Reuses Phase 1 normalization / exclusion precedence — no persistence.
 */

import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
  applyExclusionPrecedence,
  normalizeInterestTagToken,
  type InterestPreferences,
  type InterestPreferencesPatch,
} from "./interestPreferences";

export type HomeInterestFilterDraft = {
  interestedTags: string[];
  excludedTags: string[];
  includeUntagged: boolean;
  /** Session-only strict Category filter (OR). Not saved prefs. */
  temporaryTags: string[];
};

export type HomeFiltersSheetPane = "filters" | "preferences";

export const EMPTY_HOME_INTEREST_FILTER_DRAFT: HomeInterestFilterDraft = {
  interestedTags: [],
  excludedTags: [],
  includeUntagged: DEFAULT_INTEREST_PREFERENCES.home_include_untagged,
  temporaryTags: [],
};

export const HOME_INTEREST_INFO_TITLE = "Filters & Preferences";

export const HOME_INTEREST_INFO_MESSAGE = [
  "Interested: Posts matching these tags appear first. You'll still discover other posts.",
  "Not Interested: Posts containing any of these tags are hidden from discovery.",
  "Filters: Category filters only show matching posts until you clear them.",
  "You can change your saved preferences later.",
].join(" ");

function pushUniqueCap(list: string[], token: string): string[] {
  if (!token || list.includes(token)) return list;
  if (list.length >= INTEREST_PREF_TAG_ARRAY_MAX) return list;
  return [...list, token];
}

/** Add to Interested. Skipped when the tag is already Not Interested (exclusions win). */
export function addInterestedTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  if (draft.excludedTags.includes(token)) return draft;
  return {
    ...draft,
    interestedTags: pushUniqueCap(draft.interestedTags, token),
  };
}

export function removeInterestedTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  return {
    ...draft,
    interestedTags: draft.interestedTags.filter((t) => t !== token),
  };
}

/** Toggle Interested chip. Excluded tags cannot become interested. */
export function toggleInterestedTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  if (draft.excludedTags.includes(token)) return draft;
  if (draft.interestedTags.includes(token)) {
    return removeInterestedTag(draft, token);
  }
  return addInterestedTag(draft, token);
}

/** Add to Not Interested and drop from Interested (exclusions win). */
export function addExcludedTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  return {
    ...draft,
    excludedTags: pushUniqueCap(draft.excludedTags, token),
    interestedTags: draft.interestedTags.filter((t) => t !== token),
  };
}

export function removeExcludedTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  return {
    ...draft,
    excludedTags: draft.excludedTags.filter((t) => t !== token),
  };
}

/** Toggle Not Interested chip. Selecting always clears Interested for that tag. */
export function toggleExcludedTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  if (draft.excludedTags.includes(token)) {
    return removeExcludedTag(draft, token);
  }
  return addExcludedTag(draft, token);
}

export function setIncludeUntagged(
  draft: HomeInterestFilterDraft,
  include: boolean
): HomeInterestFilterDraft {
  return { ...draft, includeUntagged: include };
}

export function addTemporaryTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  return {
    ...draft,
    temporaryTags: pushUniqueCap(draft.temporaryTags, token),
  };
}

export function removeTemporaryTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  return {
    ...draft,
    temporaryTags: draft.temporaryTags.filter((t) => t !== token),
  };
}

export function toggleTemporaryTag(
  draft: HomeInterestFilterDraft,
  raw: string
): HomeInterestFilterDraft {
  const token = normalizeInterestTagToken(raw);
  if (!token) return draft;
  if (draft.temporaryTags.includes(token)) {
    return removeTemporaryTag(draft, token);
  }
  return addTemporaryTag(draft, token);
}

export function clearTemporaryTags(
  draft: HomeInterestFilterDraft
): HomeInterestFilterDraft {
  return { ...draft, temporaryTags: [] };
}

/** Reset saved-pref fields in the draft (not temporary). */
export function clearSavedPreferenceDraft(
  draft: HomeInterestFilterDraft
): HomeInterestFilterDraft {
  return {
    ...draft,
    interestedTags: [],
    excludedTags: [],
    includeUntagged: DEFAULT_INTEREST_PREFERENCES.home_include_untagged,
  };
}

/**
 * Discard unsaved Preference edits (Back / sheet dismiss without Save).
 * Keeps temporary Category filters. Restores `baseline` when provided
 * (last committed prefs); otherwise defaults (gate-off / empty).
 */
export function discardUnsavedPreferenceDraft(
  draft: HomeInterestFilterDraft,
  baseline?: InterestPreferences | null
): HomeInterestFilterDraft {
  if (baseline) {
    return {
      ...interestPreferencesToFilterDraft(baseline),
      temporaryTags: [...draft.temporaryTags],
    };
  }
  return clearSavedPreferenceDraft(draft);
}

/** Map committed prefs → Preferences draft fields (temporary tags separate). */
export function interestPreferencesToFilterDraft(
  prefs: InterestPreferences
): HomeInterestFilterDraft {
  return {
    interestedTags: [...prefs.home_interested_tags],
    excludedTags: [...prefs.home_excluded_tags],
    includeUntagged: prefs.home_include_untagged,
    temporaryTags: [],
  };
}

/** Map Preferences draft → owner RPC patch (does not include temporary Category). */
export function filterDraftToInterestPreferencesPatch(
  draft: HomeInterestFilterDraft
): InterestPreferencesPatch {
  return {
    home_interested_tags: [...draft.interestedTags],
    home_excluded_tags: [...draft.excludedTags],
    home_include_untagged: draft.includeUntagged,
  };
}

/** True when preference fields differ from a committed baseline (or defaults). */
export function draftDiffersFromPreferenceBaseline(
  draft: HomeInterestFilterDraft,
  baseline: InterestPreferences = DEFAULT_INTEREST_PREFERENCES
): boolean {
  if (draft.includeUntagged !== baseline.home_include_untagged) return true;
  if (draft.interestedTags.length !== baseline.home_interested_tags.length) {
    return true;
  }
  if (draft.excludedTags.length !== baseline.home_excluded_tags.length) {
    return true;
  }
  const interested = new Set(baseline.home_interested_tags);
  for (const t of draft.interestedTags) {
    if (!interested.has(t)) return true;
  }
  const excluded = new Set(baseline.home_excluded_tags);
  for (const t of draft.excludedTags) {
    if (!excluded.has(t)) return true;
  }
  return false;
}

export function resetInterestFilterDraft(): HomeInterestFilterDraft {
  return { ...EMPTY_HOME_INTEREST_FILTER_DRAFT, temporaryTags: [] };
}

/** Enforce exclusion precedence on any raw draft (defensive). */
export function sanitizeInterestFilterDraft(
  draft: HomeInterestFilterDraft
): HomeInterestFilterDraft {
  return {
    ...draft,
    interestedTags: applyExclusionPrecedence(
      draft.interestedTags,
      draft.excludedTags
    ),
  };
}

export function draftHasSavedPreferenceEdits(
  draft: HomeInterestFilterDraft
): boolean {
  return (
    draft.interestedTags.length > 0 ||
    draft.excludedTags.length > 0 ||
    draft.includeUntagged !==
      DEFAULT_INTEREST_PREFERENCES.home_include_untagged
  );
}

export function draftHasTemporaryTags(draft: HomeInterestFilterDraft): boolean {
  return draft.temporaryTags.length > 0;
}
