/**
 * Tab-scoped refresh events. Listeners should no-op when that tab is not visible.
 */
export const HOME_TAB_REFRESH_EVENT = "echotoo:home-refresh";

/** Optional `detail` on {@link HOME_TAB_REFRESH_EVENT} — use to distinguish tab tap vs pull. */
export type HomeTabRefreshDetail = {
  source?: "home-tab" | "pull";
};
export const PROFILE_TAB_REFRESH_EVENT = "echotoo:profile-refresh";
/** Public city changed. Does not reload profile feeds. */
export const PROFILE_CITY_UPDATED_EVENT = "echotoo:profile-city";
export const NOTIFICATIONS_TAB_REFRESH_EVENT = "echotoo:notifications-refresh";
export const PEOPLE_TAB_REFRESH_EVENT = "echotoo:people-refresh";
export const MESSAGES_TAB_REFRESH_EVENT = "echotoo:messages-refresh";
