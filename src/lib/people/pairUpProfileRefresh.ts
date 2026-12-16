/**
 * Discover Pair Up profile:updated ownership.
 * A hidden or inactive deck must not force a fetch.
 * The update stays deferred until that deck is the active surface again.
 */

export type PairUpProfileUpdateDisposition =
  | "reset"
  | "revalidate"
  | "defer"
  | "ignore";

/**
 * The standalone Discover pair-up list is on screen for Events and Plans.
 * Combined and Today paint other bodies, so this deck must not fetch for them.
 */
export function discoverPairUpDeckOwnsPresentation(feed: string): boolean {
  return feed === "events" || feed === "plans";
}

/** The deck is the surface that should apply a profile update now. */
export function pairUpSurfaceActive(opts: {
  peopleActive: boolean;
  enabled: boolean;
  followBrowsing: boolean;
}): boolean {
  return opts.peopleActive && opts.enabled && opts.followBrowsing;
}

export function pairUpProfileUpdateDisposition(opts: {
  hasUser: boolean;
  ownDiscoverDisabled: boolean;
  surfaceActive: boolean;
}): PairUpProfileUpdateDisposition {
  if (opts.ownDiscoverDisabled) return "reset";
  if (!opts.hasUser) return "ignore";
  if (!opts.surfaceActive) return "defer";
  return "revalidate";
}

/**
 * On the next legitimate activation, a deferred profile update forces
 * one revalidation. Soft-stale still refreshes. A hidden surface does neither.
 */
export function pairUpActivationShouldForceProfileRefresh(opts: {
  deferred: boolean;
  surfaceActive: boolean;
  softStale: boolean;
}): boolean {
  if (!opts.surfaceActive) return false;
  return opts.deferred || opts.softStale;
}
