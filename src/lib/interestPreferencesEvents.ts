/**
 * Tiny typed signal after interest preferences are confirmed saved.
 * HomePage updates committedInterestPrefs — no polling / no Feed ranking edits.
 */

import type { InterestPreferences } from "./interestPreferences";

export const INTEREST_PREFERENCES_COMMITTED_EVENT =
  "interestPreferences:committed" as const;

export type InterestPreferencesCommittedDetail = {
  prefs: InterestPreferences;
};

export function emitInterestPreferencesCommitted(
  prefs: InterestPreferences
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(INTEREST_PREFERENCES_COMMITTED_EVENT, {
      detail: { prefs } satisfies InterestPreferencesCommittedDetail,
    })
  );
}

export function onInterestPreferencesCommitted(
  handler: (prefs: InterestPreferences) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const wrapped = (e: Event) => {
    const detail = (e as CustomEvent<InterestPreferencesCommittedDetail>)
      .detail;
    if (detail?.prefs && typeof detail.prefs === "object") {
      handler(detail.prefs);
    }
  };
  window.addEventListener(INTEREST_PREFERENCES_COMMITTED_EVENT, wrapped);
  return () =>
    window.removeEventListener(INTEREST_PREFERENCES_COMMITTED_EVENT, wrapped);
}
