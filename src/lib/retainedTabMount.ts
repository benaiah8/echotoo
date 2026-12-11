/**
 * Lazy first mount for Home, People, Messages, and own Profile.
 * A visited tab stays mounted for the same owner. An owner change drops
 * every retained tree except the one the URL needs right now.
 * Token refresh keeps the same owner key, so it does not remount.
 */

export type RetainedMajorTab = "home" | "people" | "messages" | "profile";

export type RetainedMountState = Record<RetainedMajorTab, boolean>;

export const EMPTY_RETAINED_MOUNTS: RetainedMountState = {
  home: false,
  people: false,
  messages: false,
  profile: false,
};

export function retainedOwnerKey(authUserId: string | null | undefined): string {
  return authUserId ? authUserId : "guest";
}

/** Tabs that must exist for this URL. Create covers Home, so Home mounts then. */
export function requiredRetainedMount(input: {
  activeTab: string;
  mountHome: boolean;
  tabsCovered: boolean;
  /** False while the session is uninitialized or the resolve cap fired. */
  accountSurfacesReady?: boolean;
  /** Destination of an in-progress slide. Does not mount tabs in between. */
  slideTo?: string | null;
}): RetainedMountState {
  if (input.accountSurfacesReady === false) return EMPTY_RETAINED_MOUNTS;
  const slideTo = input.slideTo ?? null;
  return {
    home:
      input.mountHome &&
      (input.activeTab === "home" || input.tabsCovered || slideTo === "home"),
    people: input.activeTab === "people" || slideTo === "people",
    messages: input.activeTab === "messages" || slideTo === "messages",
    profile: input.activeTab === "profile" || slideTo === "profile",
  };
}

export function nextRetainedMountState(
  previous: RetainedMountState,
  previousOwnerKey: string,
  ownerKey: string,
  required: RetainedMountState,
  replace = false,
): RetainedMountState {
  if (replace || previousOwnerKey !== ownerKey) return required;
  return {
    home: previous.home || required.home,
    people: previous.people || required.people,
    messages: previous.messages || required.messages,
    profile: previous.profile || required.profile,
  };
}
