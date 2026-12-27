/**
 * Interest Discovery backend activation gate.
 *
 * ON for local Vite development and for native iOS/Android candidate builds
 * (`ECHOTOO_BUILD_TARGET=ios|android`). Ordinary web production, `vite preview`,
 * and Vitest stay OFF so the public website is not activated by this candidate.
 *
 * When false:
 * - Do not call get_my_interest_preferences / set_my_interest_preferences
 * - Do not pass interestedTags / excludeTags / includeUntagged into getPublicFeed*
 * - Temporary Category filters may still use existing `tags` / p_tags
 * - Preferences UI edits a local draft only (no fake persistence)
 */
const NATIVE_CANDIDATE_BUILD =
  typeof __ECHOTOO_NATIVE_CANDIDATE__ !== "undefined" &&
  __ECHOTOO_NATIVE_CANDIDATE__ === true;

export const HOME_INTEREST_PREFS_BACKEND_ENABLED: boolean =
  (import.meta.env.DEV === true && import.meta.env.MODE === "development") ||
  NATIVE_CANDIDATE_BUILD;

export function isHomeInterestPrefsBackendEnabled(): boolean {
  return HOME_INTEREST_PREFS_BACKEND_ENABLED === true;
}
