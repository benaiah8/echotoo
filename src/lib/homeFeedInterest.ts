/**
 * Home Feed interest preference query contract (Phase 2).
 * Prefs are passed as RPC args; storage lives in Phase 1.
 * Does not implement UI.
 */

import {
  applyExclusionPrecedence,
  normalizeInterestTagArray,
} from "./interestPreferences";

export type HomeFeedInterestOptions = {
  /** Soft priority tags (OR). Empty/undefined = no boost. */
  interestedTags?: string[] | null;
  /** Hard exclusion tags (OR). Empty/undefined = no exclusions. */
  excludeTags?: string[] | null;
  /** When false, drop NULL/empty tags. Default true. */
  includeUntagged?: boolean | null;
};

export type NormalizedHomeFeedInterest = {
  interestedTags: string[] | null;
  excludeTags: string[] | null;
  includeUntagged: boolean;
};

/** True when options match legacy feed defaults (no interest semantics). */
export function hasActiveHomeFeedInterestPrefs(
  opts: HomeFeedInterestOptions
): boolean {
  const interested = opts.interestedTags?.length ?? 0;
  const excluded = opts.excludeTags?.length ?? 0;
  const includeUntagged = opts.includeUntagged !== false;
  return interested > 0 || excluded > 0 || !includeUntagged;
}

/**
 * Normalize for RPC. Exclusions win over interests.
 * Empty arrays become null so the server keeps legacy behavior.
 */
export function normalizeHomeFeedInterestOptions(
  opts: HomeFeedInterestOptions
): NormalizedHomeFeedInterest {
  const excludeTags =
    opts.excludeTags && opts.excludeTags.length > 0
      ? normalizeInterestTagArray(opts.excludeTags)
      : [];
  const interestedRaw =
    opts.interestedTags && opts.interestedTags.length > 0
      ? normalizeInterestTagArray(opts.interestedTags)
      : [];
  const interestedTags = applyExclusionPrecedence(interestedRaw, excludeTags);

  return {
    interestedTags: interestedTags.length > 0 ? interestedTags : null,
    excludeTags: excludeTags.length > 0 ? excludeTags : null,
    includeUntagged: opts.includeUntagged !== false,
  };
}

/**
 * REST/PostgREST cannot safely express:
 * - soft interest-bucket ordering
 * - exclusion that keeps NULL tags (`NOT (tags && x)` is NULL when tags IS NULL)
 * - empty-array untagged exclusion
 * Fail closed instead of client-side page filtering.
 */
export function restFeedSupportsInterestSemantics(
  opts: HomeFeedInterestOptions
): boolean {
  return !hasActiveHomeFeedInterestPrefs(opts);
}

export class HomeFeedInterestRestUnsupportedError extends Error {
  readonly code = "HOME_FEED_INTEREST_REST_UNSUPPORTED" as const;

  constructor() {
    super(
      "Home feed interest preferences require get_feed_with_related_data; REST fallback cannot express exclusion/priority/untagged safely"
    );
    this.name = "HomeFeedInterestRestUnsupportedError";
  }
}

/** Stable cache/dedupe segments (sorted). Empty when prefs inactive. */
export function homeFeedInterestCacheSegments(
  opts: HomeFeedInterestOptions
): string[] {
  const n = normalizeHomeFeedInterestOptions(opts);
  const segs: string[] = [];
  if (n.interestedTags?.length) {
    segs.push(`i:${[...n.interestedTags].sort().join(",")}`);
  }
  if (n.excludeTags?.length) {
    segs.push(`x:${[...n.excludeTags].sort().join(",")}`);
  }
  if (!n.includeUntagged) {
    segs.push("no-untagged");
  }
  return segs;
}

/** Pure eligibility helpers for tests (mirrors SQL rules). */
export function postPassesExcludeTags(
  postTags: string[] | null | undefined,
  excludeTags: string[] | null
): boolean {
  if (!excludeTags || excludeTags.length === 0) return true;
  if (postTags == null) return true;
  if (postTags.length === 0) return true;
  const blocked = new Set(excludeTags);
  return !postTags.some((t) => blocked.has(t));
}

export function postPassesIncludeUntagged(
  postTags: string[] | null | undefined,
  includeUntagged: boolean
): boolean {
  if (includeUntagged) return true;
  return Array.isArray(postTags) && postTags.length > 0;
}

export function interestBucketForPost(
  postTags: string[] | null | undefined,
  interestedTags: string[] | null,
  friendsOnly: boolean
): 0 | 1 {
  if (friendsOnly) return 0;
  if (!interestedTags || interestedTags.length === 0) return 0;
  if (!postTags || postTags.length === 0) return 0;
  const want = new Set(interestedTags);
  return postTags.some((t) => want.has(t)) ? 1 : 0;
}

export function compareFeedInterestOrder(
  a: { interest_bucket: number; created_at: string; id: string },
  b: { interest_bucket: number; created_at: string; id: string }
): number {
  if (a.interest_bucket !== b.interest_bucket) {
    return b.interest_bucket - a.interest_bucket;
  }
  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}
