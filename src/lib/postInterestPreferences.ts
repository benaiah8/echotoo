/**
 * Phase 4E.2 — Pure helpers for post-tag interest preference overlay.
 * Selection + shared Interested / Not Interested actions against a local draft.
 * Does not persist, mutate post.tags, or call RPCs.
 */

import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
  applyExclusionPrecedence,
  normalizeInterestTagToken,
  type InterestPreferences,
} from "./interestPreferences";

export type PostInterestTagState = "interested" | "not_interested" | "none";

export type PostInterestAction = "interested" | "not_interested";

/**
 * Shared footer-button presentation for the current selection.
 * - inactive: nothing selected
 * - interested / not_interested: all selected share that saved/draft state
 * - neutral: mixed states, or all selected are none
 */
export type SharedPreferenceButtonPresentation =
  | "inactive"
  | "interested"
  | "not_interested"
  | "neutral";

export type ApplyPostInterestActionResult =
  | { ok: true; prefs: InterestPreferences }
  | { ok: false; error: string };

export const POST_INTEREST_PREF_LIMIT_ERROR = `You can save at most ${INTEREST_PREF_TAG_ARRAY_MAX} tags per preference list. Remove some preferences first.`;

export const POST_INTEREST_OVERLAY_TITLE = "Update my interests";
export const POST_INTEREST_OVERLAY_SUBTITLE =
  "Select topics to personalize your feed.";

/** Clone saved prefs into a mutable working draft (arrays copied). */
export function cloneInterestPreferencesDraft(
  saved: InterestPreferences | null | undefined
): InterestPreferences {
  const base = saved ?? DEFAULT_INTEREST_PREFERENCES;
  return {
    home_interested_tags: [...base.home_interested_tags],
    home_excluded_tags: [...base.home_excluded_tags],
    home_include_untagged: base.home_include_untagged,
    apply_interests_to_people: base.apply_interests_to_people,
    interest_onboarding_completed: base.interest_onboarding_completed,
  };
}

/**
 * Normalize + dedupe post tags for overlay display/selection.
 * Does not cap at CREATE_POST_TAG_MAX — legacy posts may expose >4 tags.
 * Does not mutate the input array.
 */
export function normalizePostInterestTags(
  postTags: readonly string[] | null | undefined
): string[] {
  if (!postTags || postTags.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of postTags) {
    if (typeof raw !== "string") continue;
    const v = normalizeInterestTagToken(raw);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

/** Preference state for one normalized tag against a draft/saved prefs object. */
export function getPostTagPreferenceState(
  tag: string,
  prefs: Pick<
    InterestPreferences,
    "home_interested_tags" | "home_excluded_tags"
  >
): PostInterestTagState {
  const token = normalizeInterestTagToken(tag);
  if (!token) return "none";
  // Exclusions win if both somehow present.
  if (prefs.home_excluded_tags.includes(token)) return "not_interested";
  if (prefs.home_interested_tags.includes(token)) return "interested";
  return "none";
}

export function togglePostTagSelection(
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

/**
 * Presentation for the two shared action buttons given the current selection
 * and draft preference lists.
 */
export function resolveSharedPreferenceButtonPresentation(
  selectedTags: readonly string[],
  prefs: Pick<
    InterestPreferences,
    "home_interested_tags" | "home_excluded_tags"
  >
): SharedPreferenceButtonPresentation {
  if (selectedTags.length === 0) return "inactive";

  let common: PostInterestTagState | null = null;
  for (const tag of selectedTags) {
    const state = getPostTagPreferenceState(tag, prefs);
    if (common === null) {
      common = state;
      continue;
    }
    if (state !== common) return "neutral";
  }

  if (common === "interested") return "interested";
  if (common === "not_interested") return "not_interested";
  return "neutral";
}

function removeTokens(list: readonly string[], tokens: Set<string>): string[] {
  return list.filter((t) => !tokens.has(t));
}

function appendUniqueCapped(
  list: readonly string[],
  tokens: readonly string[],
  max: number
): { ok: true; list: string[] } | { ok: false } {
  const next = [...list];
  const seen = new Set(next);
  for (const token of tokens) {
    if (seen.has(token)) continue;
    if (next.length >= max) return { ok: false };
    seen.add(token);
    next.push(token);
  }
  return { ok: true, list: next };
}

/**
 * Apply Interested / Not Interested to the selected tags on a working draft.
 *
 * - If every selected tag already has `action`, clear those tags to None.
 * - Otherwise assign `action` to all selected (mixed → force that state).
 * - Tags outside the selection are preserved unchanged.
 * - Refuses updates that would exceed {@link INTEREST_PREF_TAG_ARRAY_MAX}
 *   instead of silently truncating.
 */
export function applyPostInterestActionToDraft(
  draft: InterestPreferences,
  selectedTags: readonly string[],
  action: PostInterestAction
): ApplyPostInterestActionResult {
  const selected = normalizePostInterestTags([...selectedTags]);
  if (selected.length === 0) {
    return { ok: true, prefs: cloneInterestPreferencesDraft(draft) };
  }

  const selectedSet = new Set(selected);
  const presentation = resolveSharedPreferenceButtonPresentation(
    selected,
    draft
  );
  const clearToNone =
    (action === "interested" && presentation === "interested") ||
    (action === "not_interested" && presentation === "not_interested");

  let interested = [...draft.home_interested_tags];
  let excluded = [...draft.home_excluded_tags];

  if (clearToNone) {
    interested = removeTokens(interested, selectedSet);
    excluded = removeTokens(excluded, selectedSet);
  } else if (action === "interested") {
    excluded = removeTokens(excluded, selectedSet);
    const appended = appendUniqueCapped(
      removeTokens(interested, selectedSet),
      selected,
      INTEREST_PREF_TAG_ARRAY_MAX
    );
    if (!appended.ok) {
      return { ok: false, error: POST_INTEREST_PREF_LIMIT_ERROR };
    }
    interested = appended.list;
  } else {
    interested = removeTokens(interested, selectedSet);
    const appended = appendUniqueCapped(
      removeTokens(excluded, selectedSet),
      selected,
      INTEREST_PREF_TAG_ARRAY_MAX
    );
    if (!appended.ok) {
      return { ok: false, error: POST_INTEREST_PREF_LIMIT_ERROR };
    }
    excluded = appended.list;
  }

  interested = applyExclusionPrecedence(interested, excluded);

  return {
    ok: true,
    prefs: {
      ...draft,
      home_interested_tags: interested,
      home_excluded_tags: excluded,
    },
  };
}

/** True when working draft preference lists differ from the open baseline. */
export function postInterestDraftDiffersFromBaseline(
  draft: InterestPreferences,
  baseline: InterestPreferences
): boolean {
  if (draft.home_include_untagged !== baseline.home_include_untagged) {
    return true;
  }
  if (draft.apply_interests_to_people !== baseline.apply_interests_to_people) {
    return true;
  }
  if (
    draft.interest_onboarding_completed !==
    baseline.interest_onboarding_completed
  ) {
    return true;
  }
  if (
    draft.home_interested_tags.length !== baseline.home_interested_tags.length ||
    draft.home_excluded_tags.length !== baseline.home_excluded_tags.length
  ) {
    return true;
  }
  const interested = new Set(baseline.home_interested_tags);
  for (const t of draft.home_interested_tags) {
    if (!interested.has(t)) return true;
  }
  const excluded = new Set(baseline.home_excluded_tags);
  for (const t of draft.home_excluded_tags) {
    if (!excluded.has(t)) return true;
  }
  return false;
}
