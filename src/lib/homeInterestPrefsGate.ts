/**
 * Interest Discovery Phase 3B/3N — backend activation gate.
 *
 * Local Vite development only (`import.meta.env.DEV` + MODE `development`).
 * Production builds, `vite preview`, and Vitest (`MODE === "test"`) stay OFF.
 *
 * When false:
 * - Do not call get_my_interest_preferences / set_my_interest_preferences
 * - Do not pass interestedTags / excludeTags / includeUntagged into getPublicFeed*
 * - Temporary Category filters may still use existing `tags` / p_tags
 * - Preferences UI edits a local draft only (no fake persistence)
 */
export const HOME_INTEREST_PREFS_BACKEND_ENABLED: boolean =
  import.meta.env.DEV === true && import.meta.env.MODE === "development";

export function isHomeInterestPrefsBackendEnabled(): boolean {
  return HOME_INTEREST_PREFS_BACKEND_ENABLED === true;
}
