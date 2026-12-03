/**
 * Phase 3B — gate-safe Home preference + temporary Category wiring helpers.
 * Does not enable the backend gate.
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
import { isHomeInterestPrefsBackendEnabled } from "./homeInterestPrefsGate";

/** Committed prefs used when gate is OFF (no RPC; no fake persistence). */
export function inactiveHomeInterestPreferences(): InterestPreferences {
  return { ...DEFAULT_INTEREST_PREFERENCES };
}

/**
 * Interest args for getPublicFeed* — empty when gate OFF so no RPC interest
 * parameters are sent.
 */
export function homeFeedInterestOptionsFromCommitted(
  prefs: InterestPreferences | null | undefined
): HomeFeedInterestOptions | undefined {
  if (!isHomeInterestPrefsBackendEnabled()) return undefined;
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

/** Spread onto FeedOptions only when gate-enabled options exist. */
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
