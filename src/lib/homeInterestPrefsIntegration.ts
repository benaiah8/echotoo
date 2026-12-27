/**
 * Home preference + temporary Category wiring helpers.
 */

import type { FeedOptions } from "../api/queries/getPublicFeed";
import {
  DEFAULT_INTEREST_PREFERENCES,
  type InterestPreferences,
} from "./interestPreferences";
import {
  homeFeedInterestCacheSegments,
  type HomeFeedInterestOptions,
} from "./homeFeedInterest";

/** Default prefs used for guests and before a successful preference read. */
export function inactiveHomeInterestPreferences(): InterestPreferences {
  return { ...DEFAULT_INTEREST_PREFERENCES };
}

/**
 * Interest args for getPublicFeed*. Empty when committed prefs are not loaded.
 */
export function homeFeedInterestOptionsFromCommitted(
  prefs: InterestPreferences | null | undefined
): HomeFeedInterestOptions | undefined {
  if (!prefs) return undefined;
  return {
    interestedTags: prefs.home_interested_tags,
    excludeTags: prefs.home_excluded_tags,
    includeUntagged: prefs.home_include_untagged,
  };
}

/** Stable ProgressiveFeed / cache key segment for interest prefs. */
export function homeInterestFeedKeySegment(
  opts: HomeFeedInterestOptions | undefined
): string {
  if (!opts) return "";
  return homeFeedInterestCacheSegments(opts).join("|");
}

/** Spread onto FeedOptions only when interest options exist. */
export function spreadHomeFeedInterestOptions(
  opts: HomeFeedInterestOptions | undefined
): Pick<FeedOptions, "interestedTags" | "excludeTags" | "includeUntagged"> {
  if (!opts) return {};
  return {
    interestedTags: opts.interestedTags,
    excludeTags: opts.excludeTags,
    includeUntagged: opts.includeUntagged,
  };
}
