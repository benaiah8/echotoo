import { contentGeographicFromRow } from "../../lib/contentGeographic";
import {
  getAppliedIsolationMode,
  isMinimalMediaIsolationMode,
} from "../../lib/iosStabilityDiagnostics";
import { authoritativeUpdatedAt } from "../../lib/contentFreshness";
import { supabase } from "../../lib/supabaseClient";
import { sortFeedItems, type FeedItemWithDates } from "../../lib/feedSorting";
import {
  dataCache,
  awaitDataCacheReady,
  cacheFeedResult,
  getCachedFeedResult,
} from "../../lib/dataCache";
import { retry } from "../../lib/retry";
import { filterExpiredHangouts } from "../../lib/feedExpiryFilters";
import { HOME_EVENT_TIMEZONE } from "../../lib/homeFeedConstants";
import {
  cachedFeedPageSlice,
  rpcConsumedOffset,
} from "../../lib/homeFeedPagination";
import { shouldApplyLegacyFeedDateSort } from "../../lib/homeMatchedOccurrence";
import { seedSocialActionsFromFeedItems } from "../../lib/seedSocialActionsFromFeed";
import {
  seedPublishedMediaFromFeedItems,
} from "../../lib/publishedMedia";
import { buildHomeSlot0Activities } from "../../lib/listCardSlot0";
import type { LatestCommentPreview } from "../../lib/latestCommentPreview";
import { normalizeLatestCommentPreview } from "../../lib/latestCommentPreview";
import {
  HomeFeedInterestRestUnsupportedError,
  hasActiveHomeFeedInterestPrefs,
  homeFeedInterestCacheSegments,
  normalizeHomeFeedInterestOptions,
  restFeedSupportsInterestSemantics,
} from "../../lib/homeFeedInterest";
import { requestManager } from "../../lib/requestManager";
import { unwrapOwnedRequest } from "../../lib/requestOutcome";
import { engagementFields } from "../../lib/postEngagement";
import {
  isCityAvailabilityRequest,
  noteHomeLocalAvailability,
  noteHomeLocalAvailabilityFailure,
} from "../../lib/homeLocalAvailability";
import {
  discoveryResponseIsCurrent,
  geographicRpcDisposition,
  getDiscoveryGeneration,
  internationalDiscoveryClosed,
  settleDiscoveryPlan,
  discoveryRequestScope,
} from "../../lib/discoveryRequest";

const IS_DEV_BUILD = Boolean(import.meta.env.DEV);

function mapSocialSnapshotFields(post: {
  duo_own_active?: unknown;
  group_own_active?: unknown;
  discoverable_group_count?: unknown;
  discoverable_pair_count?: unknown;
  social_discovery_boosted_at?: unknown;
}): Pick<
  FeedItem,
  | "duo_own_active"
  | "group_own_active"
  | "discoverable_group_count"
  | "discoverable_pair_count"
  | "social_discovery_boosted_at"
> {
  const duo =
    typeof post.duo_own_active === "boolean"
      ? post.duo_own_active
      : post.duo_own_active === null
        ? null
        : undefined;
  const group =
    typeof post.group_own_active === "boolean"
      ? post.group_own_active
      : post.group_own_active === null
        ? null
        : undefined;
  const countRaw = post.discoverable_group_count;
  const count =
    typeof countRaw === "number" && Number.isFinite(countRaw)
      ? Math.max(0, Math.floor(countRaw))
      : countRaw === null
        ? null
        : undefined;
  const pairRaw = post.discoverable_pair_count;
  const pairCount =
    typeof pairRaw === "number" && Number.isFinite(pairRaw)
      ? Math.max(0, Math.floor(pairRaw))
      : pairRaw === null
        ? null
        : undefined;
  const boostedRaw = post.social_discovery_boosted_at;
  const boostedAt =
    typeof boostedRaw === "string" && boostedRaw.trim().length > 0
      ? boostedRaw
      : boostedRaw === null
        ? null
        : undefined;
  return {
    duo_own_active: duo,
    group_own_active: group,
    discoverable_group_count: count,
    discoverable_pair_count: pairCount,
    social_discovery_boosted_at: boostedAt,
  };
}

/** Non-empty feed pages only — empty `[]` must not short-circuit network fetches (Phase 1.1). */
function isNonemptyFeedCache<T>(
  cached: T[] | null | undefined
): cached is T[] {
  return Array.isArray(cached) && cached.length > 0;
}

/** Re-evaluate discovery eligibility (handles stale cache / local day rollover). */
function applyDiscoveryExpiryFilter(items: FeedItem[]): FeedItem[] {
  if (items.length === 0) return items;
  return filterExpiredHangouts(
    items as FeedItemWithDates[],
    new Date(),
    HOME_EVENT_TIMEZONE
  ) as FeedItem[];
}

/** Cached snapshots are display rows — never treat list length as true_total. */
function cachedPublicFeedPage(
  cachedData: FeedItem[],
  requestedLimit: number,
  responseSource: NonNullable<
    PublicFeedWithCountResult["__feedDiag"]
  >["responseSource"]
): PublicFeedWithCountResult {
  const { pageItems, consumedOffset } = cachedFeedPageSlice(
    cachedData,
    requestedLimit
  );
  return {
    items: applyDiscoveryExpiryFilter(pageItems),
    consumedOffset,
    count: pageItems.length,
    countIsAuthoritative: false,
    __feedDiag: {
      responseSource,
      countSource: "fallback-cache-length",
      elapsedMs: null,
    },
  };
}

/** TEMP — paste target post UUID; remove after RSVP feed diagnosis */
const DEBUG_RSVP_POST_ID = "";

const isCloudinaryUrl = (u: string) =>
  typeof u === "string" && u.includes("res.cloudinary.com");

/**
 * Prefer non-Cloudinary (Supabase) over Cloudinary when both exist.
 * - If activity has BOTH Supabase and Cloudinary URLs: drop Cloudinary, keep Supabase.
 * - If activity has ONLY Cloudinary: leave as-is (log for migration tracking).
 */
function normalizeActivityImages(
  images: string[] | null | undefined
): string[] | null {
  if (!images || images.length === 0) return images ?? null;
  const arr = images.filter((u): u is string => !!u && typeof u === "string");
  if (arr.length === 0) return null;
  const hasNonCloudinary = arr.some((u) => !isCloudinaryUrl(u));
  const hasCloudinary = arr.some(isCloudinaryUrl);
  if (hasNonCloudinary && hasCloudinary) {
    return arr.filter((u) => !isCloudinaryUrl(u));
  }
  if (hasCloudinary && !hasNonCloudinary && IS_DEV_BUILD) {
    console.log(
      "[FeedMap][CLOUDINARY_ONLY] activity has only Cloudinary URLs, leaving as-is for migration tracking",
      {
        imagesCount: arr.length,
        first: arr[0]?.substring(0, 100),
      }
    );
  }
  return arr;
}

// Top-level in-flight dedupe: same dedupeKey (feed opts) produces one RPC even if called twice back-to-back (e.g. StrictMode)
const feedRpcInFlight = new Map<string, Promise<unknown>>();

export type FeedItem = {
  id: string;
  type: "experience" | "hangout";
  caption: string | null;
  is_anonymous: boolean | null;
  anonymous_name: string | null; // NEW: anonymous name
  anonymous_avatar: string | null; // NEW: anonymous avatar
  created_at: string;
  selected_dates?: string[] | null;
  discovery_place_id?: number | null;
  discovery_country_code?: string | null;
  discovery_label?: string | null;
  discovery_timezone?: string | null;
  /** Server posts.updated_at. Absent on responses saved before the projection. */
  updated_at?: string;
  tags?: string[] | null;

  author_id: string;
  author: {
    id: string;
    username: string | null;
    display_name: string | null;
    avatar_url: string | null;
    is_private?: boolean | null;
    /** Stored Echo from the author profile already joined by the feed payload. */
    echo_preset?: string | null;
  } | null;

  // [OPTIMIZATION: Phase 1 - PostgreSQL] Fields from PostgreSQL function
  // Optional for backward compatibility with old queries
  follow_status?: "none" | "pending" | "following" | "friends";
  is_liked?: boolean;
  is_saved?: boolean;
  comment_count?: number;
  like_count?: number;
  save_count?: number;
  effective_like_count?: number;
  effective_save_count?: number;
  share_count?: number;
  has_images?: boolean; // [OPTIMIZATION: Phase 3.1] Indicates if post has images (for immediate skeleton display)
  rsvp_data?: {
    users?: Array<{
      id: string;
      username: string | null;
      display_name: string | null;
      avatar_url: string | null;
      status: "going" | "maybe" | "not_going";
      created_at: string;
    }>;
    currentUserStatus: string | null;
    going_count?: number; // [SHRINK] Minimal feed: count only, no user list
  } | null;
  // [OPTIMIZATION: Phase 3.4] Additional fields for detail pages
  status?: "draft" | "published";
  visibility?: "public" | "friends" | "private";
  rsvp_capacity?: number | null;
  is_recurring?: boolean | null;
  recurrence_days?: string[] | null;
  /** Author opt-in for star ratings (optional until RPCs return it everywhere). */
  rating_enabled?: boolean;
  /** Aggregate average from post row (feed/detail RPC). */
  rating_average?: number | null;
  rating_count?: number | null;
  effective_rating_average?: number | null;
  effective_rating_count?: number | null;
  /** Current viewer's stars; null if logged out or unrated. */
  viewer_rating?: number | null;
  /**
   * Compact social first-paint snapshot from Feed/Detail RPC.
   * `undefined` = field absent (old cache → UNKNOWN).
   * `null` = signed-out / not applicable from server.
   * boolean/number = known for this viewer.
   */
  duo_own_active?: boolean | null;
  group_own_active?: boolean | null;
  discoverable_group_count?: number | null;
  /** Active discoverable Pair Ups (Duo) on this source — page-scoped feed scalar. */
  discoverable_pair_count?: number | null;
  /** Reviewer editorial boost for Home Event social-discovery rails. */
  social_discovery_boosted_at?: string | null;
  activities?: Array<{
    id?: string;
    title: string | null;
    images: string[] | null;
    order_idx: number | null;
    location_name?: string | null;
    location_desc?: string | null;
    location_url?: string | null;
    location_notes?: string | null;
    additional_info?: { title: string; value: string }[] | null;
    tags?: string[] | null;
    activity_type?: string | null;
    section_body?: string | null;
    custom_activity?: string | null;
  }>;
  // [SHRINK] Feed returns activity summary only; full activities fetched on detail
  activity_count?: number;
  first_image_url?: string | null;
  image_count?: number;
  /**
   * Compact published media manifest (PV2A list RPCs).
   * Present when feed/profile RPCs include media_order / attached post_media.
   */
  media_order?: unknown;
  post_media?: unknown;
  /** Slot-0 carrier from list RPCs (Home mapper stamps onto activities[0]). */
  slot0_location_name?: string | null;
  slot0_location_url?: string | null;
  slot0_key_info?: { title: string; value: string }[] | null;
  /** One latest eligible top-level comment; null/absent when none. */
  latest_comment_preview?: LatestCommentPreview | null;
};

export type FeedOptions = {
  type?: "experience" | "hangout";
  q?: string;
  tags?: string[];
  limit?: number;
  offset?: number;
  viewerProfileId?: string; // Optional: viewer's profile ID for privacy filtering
  /** YYYY-MM-DD viewer-local occurrence date for Today filter (RPC `p_occurs_on`). */
  occursOn?: string | null;
  /** IANA timezone (RPC `p_occurs_tz`). With `occursOn`, enables server-side Today filtering. */
  occursTz?: string | null;
  /** Inclusive viewer-local range start for week filters (RPC `p_occurs_from`). */
  occursFrom?: string | null;
  /** Inclusive viewer-local range end for week filters (RPC `p_occurs_to`). */
  occursTo?: string | null;
  /** When true, RPC returns only posts from mutual approved follows (`p_friends_only`). */
  friendsOnly?: boolean;
  /**
   * Soft Home interest tags (OR). Passed as `p_interested_tags`.
   * Empty/omitted preserves legacy ranking. Friends mode ignores boost server-side.
   */
  interestedTags?: string[] | null;
  /**
   * Hard exclusion tags (OR). Passed as `p_exclude_tags`.
   * Applied before LIMIT/OFFSET. Empty/omitted preserves legacy eligibility.
   */
  excludeTags?: string[] | null;
  /**
   * When false, exclude NULL/empty `posts.tags`. Default true (legacy include).
   * Passed as `p_include_untagged`.
   */
  includeUntagged?: boolean | null;
  /**
   * Phase 2B.2A: skip in-memory RPC page lookups for this request (offset-0 peek).
   * Not part of the cache key. Does not call clearFeedCache().
   */
  skipMemoryCache?: boolean;
};

/** True when this request must not read the in-memory RPC feed cache. */
export function shouldSkipPublicFeedMemoryCache(
  opts: Pick<FeedOptions, "skipMemoryCache">
): boolean {
  return opts.skipMemoryCache === true;
}

/** Map FeedOptions to dataCache.generateFeedKey input (`friendsOnly` → `filters` segment). */
export function feedOptionsForCacheKey(
  opts: FeedOptions
): Parameters<typeof dataCache.generateFeedKey>[0] {
  const {
    friendsOnly,
    type,
    q,
    tags,
    limit,
    offset,
    viewerProfileId,
    occursOn,
    occursTz,
    occursFrom,
    occursTo,
    interestedTags,
    excludeTags,
    includeUntagged,
  } = opts;
  // skipMemoryCache is intentionally omitted from the cache key.
  // Interest prefs fold into `filters` so cache identity changes without a dataCache API break.
  const interestSegs = homeFeedInterestCacheSegments({
    interestedTags,
    excludeTags,
    includeUntagged,
  });
  const filters = [
    ...(friendsOnly ? (["friends"] as string[]) : []),
    ...interestSegs,
  ];
  return {
    type,
    q,
    tags,
    limit,
    offset,
    viewerProfileId,
    occursOn,
    occursTz,
    occursFrom,
    occursTo,
    filters: filters.length > 0 ? filters : undefined,
  };
}

export async function getPublicFeed(
  opts: FeedOptions = {}
): Promise<FeedItem[]> {
  const { offset = 0, viewerProfileId } = opts;
  if (
    !restFeedSupportsInterestSemantics({
      interestedTags: opts.interestedTags,
      excludeTags: opts.excludeTags,
      includeUntagged: opts.includeUntagged,
    })
  ) {
    throw new HomeFeedInterestRestUnsupportedError();
  }

  if (offset === 0 && !shouldSkipPublicFeedMemoryCache(opts)) {
    const cacheKey = dataCache.generateFeedKey(
      feedOptionsForCacheKey({ ...opts, viewerProfileId })
    );
    const cachedData = getCachedFeedResult<FeedItem>(cacheKey);
    if (isNonemptyFeedCache(cachedData)) {
      return applyDiscoveryExpiryFilter(cachedData);
    }
  }

  // A direct posts read cannot apply geographic eligibility before pagination.
  return getPublicFeedOptimized(opts);
}

/**
 * Optimized feed function using PostgreSQL function
 * Reduces egress by 60-70% and improves load times by 60-75%
 *
 * This function calls the PostgreSQL function `get_feed_with_related_data`
 * which aggregates all related data (follows, likes, saves, RSVPs) in a single query.
 */
/**
 * Internal function that returns both items and count from PostgreSQL function.
 * Used by ProgressiveFeed for reliable hasMore detection.
 */
export type PublicFeedWithCountResult = {
  items: FeedItem[];
  consumedOffset?: number;
  count: number;
  countIsAuthoritative?: boolean;
  /** A response from an older discovery identity. Callers must not paint or cache it. */
  discoveryStale?: boolean;
  /** The current international identity was rejected by the release gate. */
  discoveryClosed?: boolean;
  __feedDiag?: {
    responseSource?:
      | "network"
      | "memory-cache"
      | "fallback-cache"
      | "abort-fallback"
      | "error-fallback"
      | "unknown";
    countSource?: "rpc" | "fallback-cache-length" | "unknown" | "none";
    rpcError?: string | null;
    elapsedMs?: number | null;
  };
};

/**
 * P0: Stable identity for optimized feed RPC dedupe / cancel.
 * Must match the key used inside `getPublicFeedOptimizedWithCount`.
 */
export function buildPublicFeedOptimizedDedupeKey(
  opts: FeedOptions = {},
  discoveryScope = discoveryRequestScope()
): string {
  const {
    type,
    q,
    tags,
    limit = 12,
    offset = 0,
    viewerProfileId,
    occursOn = null,
    occursTz = null,
    occursFrom = null,
    occursTo = null,
    friendsOnly,
    interestedTags = null,
    excludeTags = null,
    includeUntagged = null,
    skipMemoryCache = false,
  } = opts;
  const interestDedupeSeg = homeFeedInterestCacheSegments({
    interestedTags,
    excludeTags,
    includeUntagged,
  }).join("|");
  const normalizedLimitForDedup = offset === 0 ? Math.max(limit, 20) : limit;
  return `feed_optimized:${type || "all"}:${q || ""}:${
    tags?.join(",") || ""
  }:${normalizedLimitForDedup}:${offset}:${viewerProfileId || "guest"}:${
    occursOn || ""
  }:${occursTz || ""}:${occursFrom || ""}:${occursTo || ""}:${
    friendsOnly ? "friends" : ""
  }:${interestDedupeSeg}${skipMemoryCache ? ":skipMem" : ""}${discoveryScope}`;
}

/**
 * P0: Drop a hung optimized-feed RPC so the next caller starts fresh.
 * Aborts `requestManager` work for this key and removes `feedRpcInFlight`.
 * Does not touch unrelated keys (other offsets / filters / viewers).
 */
export function cancelPublicFeedOptimizedInFlight(
  opts: FeedOptions = {}
): void {
  const key = buildPublicFeedOptimizedDedupeKey(opts);
  feedRpcInFlight.delete(key);
  requestManager.cancel(key);
}

/** Test helper — keys currently held in the top-level feed RPC registry. */
export function __feedRpcInFlightKeysForTests(): string[] {
  return Array.from(feedRpcInFlight.keys());
}

/** DEV diagnostics — raw in-flight optimized-feed keys (sanitize before display). */
export function getFeedRpcInFlightDebugKeys(): string[] {
  return Array.from(feedRpcInFlight.keys());
}

/** Test helper — clear registry between tests. */
export function __clearFeedRpcInFlightForTests(): void {
  feedRpcInFlight.clear();
}

/** Test helper — seed registry (simulates an in-flight optimized feed RPC). */
export function __setFeedRpcInFlightForTests(
  key: string,
  promise: Promise<unknown>
): void {
  feedRpcInFlight.set(key, promise);
}

export async function getPublicFeedOptimizedWithCount(
  opts: FeedOptions = {}
): Promise<PublicFeedWithCountResult> {
  const {
    type,
    q,
    tags,
    limit = 12,
    offset = 0,
    viewerProfileId,
    occursOn = null,
    occursTz = null,
    occursFrom = null,
    occursTo = null,
    friendsOnly,
    interestedTags = null,
    excludeTags = null,
    includeUntagged = null,
    skipMemoryCache = false,
  } = opts;
  const interestRpc = normalizeHomeFeedInterestOptions({
    interestedTags,
    excludeTags,
    includeUntagged,
  });
  const readMemoryCache = !shouldSkipPublicFeedMemoryCache({ skipMemoryCache });
  const discoveryScopeAtStart = discoveryRequestScope();
  const discoveryGenerationAtStart = getDiscoveryGeneration();
  const cacheKeyFor = (feedOpts: FeedOptions) =>
    dataCache.generateFeedKey(feedOptionsForCacheKey(feedOpts), discoveryScopeAtStart);

  // [PHASE 2.3 - FIX] Wait for cache preload to complete before checking cache
  // Why: Ensures cache is loaded from StorageManager before cache lookup
  // This prevents cache misses on second load when cache exists but isn't preloaded yet
  await awaitDataCacheReady(dataCache.ready);

  if (!discoveryResponseIsCurrent(discoveryGenerationAtStart)) {
    return {
      items: [],
      count: 0,
      countIsAuthoritative: false,
      discoveryStale: true,
    };
  }
  if (internationalDiscoveryClosed()) {
    return {
      items: [],
      count: 0,
      countIsAuthoritative: false,
      discoveryClosed: true,
    };
  }

  // [OPTIMIZATION: Phase 4] Normalize limit BEFORE cache lookup for offset=0
  // Why: Allows cache sharing between different limit requests (limit:5 and limit:10 both use limit:20 cache)
  // Strategy: Check normalized cache first, then exact cache, then larger limits
  // This must happen before cache lookup to ensure cache keys use normalized limit when appropriate
  const normalizedLimitForCache = offset === 0 ? Math.max(limit, 20) : limit;

  // [PHASE 2.3 - Layer 1] Smart Cache Lookup: Check cache first, including normalized and larger limits
  // Why: Allows cache sharing between main feed (limit: 5) and rails (limit: 20)
  // This eliminates duplicate RPC calls when data is already cached with larger limit
  if (offset === 0 && readMemoryCache) {
    // Step 1: Check normalized cache first (for offset=0 with limit < 20)
    // This allows limit:5 and limit:10 to share limit:20 cache
    // Only check if normalization would change the limit
    if (normalizedLimitForCache > limit) {
      const normalizedCacheKey = cacheKeyFor({
        ...opts,
        limit: normalizedLimitForCache,
      });
      const normalizedCachedData =
        getCachedFeedResult<FeedItem>(normalizedCacheKey);
      if (normalizedCachedData && normalizedCachedData.length >= limit) {
        const page = cachedPublicFeedPage(
          normalizedCachedData,
          limit,
          "memory-cache"
        );
        const exactCacheKey = cacheKeyFor(opts);
        cacheFeedResult(exactCacheKey, page.items, 2 * 60 * 1000);
        return page;
      }
    }

    // Step 2: Check exact cache key (fast path for exact matches)
    const cacheKey = cacheKeyFor(opts);
    const cachedData = getCachedFeedResult<FeedItem>(cacheKey);
    if (isNonemptyFeedCache(cachedData)) {
      return cachedPublicFeedPage(cachedData, limit, "memory-cache");
    }

    // Step 3: If exact miss, check larger limits (smart lookup)
    // This allows rails (limit: 20) to share cache with main feed (limit: 5)
    // Try common larger limits: 20, 40, 60 (multiples of typical rail sizes)
    const largerLimits = [20, 40, 60, 80, 100];
    for (const largerLimit of largerLimits) {
      if (largerLimit > limit) {
        const largerCacheKey = cacheKeyFor({
          ...opts,
          limit: largerLimit,
        });
        const largerCachedData = getCachedFeedResult<FeedItem>(largerCacheKey);
        if (largerCachedData && largerCachedData.length >= limit) {
          const page = cachedPublicFeedPage(
            largerCachedData,
            limit,
            "memory-cache"
          );
          cacheFeedResult(cacheKey, page.items, 2 * 60 * 1000);
          return page;
        }
      }
    }
  } else if (readMemoryCache && offset > 0 && offset < 100) {
    // [OPTIMIZATION: Phase 2] Cache lookup for paginated results (offset > 0)
    // Why: Reduces duplicate pagination requests when user scrolls or multiple rails load
    // Safety: Only cache offset < 100 to prevent memory bloat, 30s TTL for freshness
    const cacheKey = cacheKeyFor(opts);
    const cachedData = getCachedFeedResult<FeedItem>(cacheKey);
    if (isNonemptyFeedCache(cachedData)) {
      return cachedPublicFeedPage(cachedData, limit, "memory-cache");
    }
  } else {
    // SILENCED: Too verbose
    // console.log('[DIAG-FeedCache] ⏭️ SKIPPING CACHE (offset>=100):', {
    //   offset,
    //   limit,
    //   type: type || 'all',
    //   tags: tags?.join(',') || 'none',
    //   reason: 'Offset too large - not caching to prevent memory bloat',
    // });
  }

  // [PHASE 2.3 - Layer 2] RequestManager Deduplication: Wrap RPC call with RequestManager
  // Why: Multiple components calling simultaneously will share the same RPC request
  // This eliminates duplicate get_feed_with_related_data calls (e.g., from multiple rails)

  // [OPTIMIZATION: Phase 4] Use normalized limit (already calculated above) for RPC deduplication
  // Why: limit:5 and limit:10 requests for offset=0 should share the same RPC call
  // Strategy: For offset=0, normalize to max(limit, 20), then slice result to requested size
  // This allows different limit requests to deduplicate at the RequestManager level
  // Note: normalizedLimitForCache is already calculated above for cache lookup
  const normalizedLimitForDedup = normalizedLimitForCache;
  const shouldSliceResult = offset === 0 && normalizedLimitForDedup > limit;

  // Generate unique dedupe key based on feed options (using normalized limit for offset=0)
  const dedupeKey = buildPublicFeedOptimizedDedupeKey(opts, discoveryScopeAtStart);

  // [Top-level in-flight dedupe] Same requestKey → one RPC even if called twice back-to-back (e.g. StrictMode)
  const existingPromise = skipMemoryCache
    ? undefined
    : (feedRpcInFlight.get(dedupeKey) as
        | Promise<PublicFeedWithCountResult>
        | undefined);
  if (existingPromise) {
    return await existingPromise;
  }

  const promise = (async (): Promise<PublicFeedWithCountResult> => {
    const result = await requestManager.execute(
      dedupeKey,
      async (signal): Promise<PublicFeedWithCountResult> => {
        // Check if aborted before proceeding
        if (signal.aborted) {
          throw new Error("Aborted");
        }

        // Check cache again inside RequestManager (another call might have populated it)
        // This handles race conditions where multiple calls happen before first one completes
        // [OPTIMIZATION: Phase 4] Also check normalized cache here (might have been populated by another request)
        if (offset === 0 && readMemoryCache) {
          // Step 1: Check normalized cache first (if normalization applies)
          if (normalizedLimitForCache > limit) {
            const normalizedCacheKey = cacheKeyFor({
              ...opts,
              limit: normalizedLimitForCache,
            });
            const normalizedCachedData =
              getCachedFeedResult<FeedItem>(normalizedCacheKey);
            if (normalizedCachedData && normalizedCachedData.length >= limit) {
              const page = cachedPublicFeedPage(
                normalizedCachedData,
                limit,
                "memory-cache"
              );
              const exactCacheKey = cacheKeyFor(opts);
              cacheFeedResult(exactCacheKey, page.items, 2 * 60 * 1000);
              return page;
            }
          }

          // Step 2: Check exact cache key
          const cacheKey = cacheKeyFor(opts);
          const cachedData = getCachedFeedResult<FeedItem>(cacheKey);
          if (isNonemptyFeedCache(cachedData)) {
            return cachedPublicFeedPage(cachedData, limit, "memory-cache");
          }

          // Step 3: Also check larger limits again (might have been populated)
          const largerLimits = [20, 40, 60, 80, 100];
          for (const largerLimit of largerLimits) {
            if (largerLimit > limit) {
              const largerCacheKey = cacheKeyFor({
                ...opts,
                limit: largerLimit,
              });
              const largerCachedData =
                getCachedFeedResult<FeedItem>(largerCacheKey);
              if (largerCachedData && largerCachedData.length >= limit) {
                const page = cachedPublicFeedPage(
                  largerCachedData,
                  limit,
                  "memory-cache"
                );
                cacheFeedResult(cacheKey, page.items, 2 * 60 * 1000);
                return page;
              }
            }
          }
        }

        try {
          // Get current user's auth ID for viewer context
          // FIX: Add retry logic for PWA - session might not be ready immediately
          let viewerUserId: string | null = null;
          const maxRetries = 3;
          const retryDelay = 500; // Start with 500ms

          for (let attempt = 0; attempt < maxRetries; attempt++) {
            // Check if aborted during retry loop
            if (signal.aborted) {
              throw new Error("Aborted");
            }

            try {
              // Try to get current session first (most common case, no extra query)
              const {
                data: { session },
              } = await supabase.auth.getSession();

              // Check if aborted after async operation
              if (signal.aborted) {
                throw new Error("Aborted");
              }

              viewerUserId = session?.user?.id || null;

              // If we got a session, break out of retry loop
              if (viewerUserId) break;

              // If no session and we have viewerProfileId, try fallback
              if (!viewerUserId && viewerProfileId) {
                // Fallback: Get user_id from profile_id (rare case; exclude soft-deleted)
                const { data: profile } = await supabase
                  .from("profiles")
                  .select("user_id")
                  .eq("id", viewerProfileId)
                  .is("deleted_at", null)
                  .maybeSingle();

                // Check if aborted after database query
                if (signal.aborted) {
                  throw new Error("Aborted");
                }

                viewerUserId = profile?.user_id || null;
                if (viewerUserId) break;
              }

              // If still no session and not last attempt, wait and retry
              if (!viewerUserId && attempt < maxRetries - 1) {
                await new Promise((resolve) =>
                  setTimeout(resolve, retryDelay * (attempt + 1))
                );
              }
            } catch (sessionError) {
              // If error and not last attempt, wait and retry
              if (attempt < maxRetries - 1) {
                await new Promise((resolve) =>
                  setTimeout(resolve, retryDelay * (attempt + 1))
                );
              } else {
                console.warn(
                  "[getPublicFeedOptimized] Failed to get session after retries:",
                  sessionError
                );
              }
            }
          }

          // Check if aborted before RPC call
          if (signal.aborted) {
            throw new Error("Aborted");
          }

          // Call PostgreSQL function
          // Note: p_type expects post_type enum ('experience' | 'hangout' | 'rendezvous' | 'playbook')
          // Supabase should handle the type casting automatically
          // [OPTIMIZATION: Phase 4] Use normalized limit for RPC call if offset=0 and limit < 20
          // This allows deduplication: limit:5 and limit:10 requests will fetch limit:20 and slice results
          // Omit interest params when inactive so pre-Phase-2 RPC signatures stay callable.
          const interestParams = hasActiveHomeFeedInterestPrefs({
            interestedTags,
            excludeTags,
            includeUntagged,
          })
            ? {
                p_interested_tags: interestRpc.interestedTags,
                p_exclude_tags: interestRpc.excludeTags,
                p_include_untagged: interestRpc.includeUntagged,
              }
            : {};

          const rpcParams = {
            p_type: type || null,
            p_tags: tags && tags.length > 0 ? tags : null,
            p_search: q && q.trim() ? q.trim() : null,
            p_limit: normalizedLimitForDedup, // Use normalized limit for deduplication
            p_offset: offset,
            p_viewer_user_id: viewerUserId || null,
            p_occurs_on: occursOn ?? null,
            p_occurs_tz: occursTz ?? null,
            p_friends_only: friendsOnly ?? false,
            p_occurs_from: occursFrom ?? null,
            p_occurs_to: occursTo ?? null,
            ...interestParams,
          };

          const discoveryPlan = await settleDiscoveryPlan(rpcParams, signal);
          if (discoveryPlan.action === "empty") {
            return { items: [], count: 0, countIsAuthoritative: true };
          }
          if (discoveryPlan.action === "closed") {
            return {
              items: [],
              count: 0,
              countIsAuthoritative: false,
              discoveryClosed: true,
            };
          }
          const rpcStartedAt = import.meta.env.DEV ? performance.now() : 0;
          const { data, error } = await supabase.rpc(
            "get_feed_with_related_data",
            discoveryPlan.args
          );
          const rpcElapsedMs = import.meta.env.DEV
            ? Math.round(performance.now() - rpcStartedAt)
            : null;
          if (import.meta.env.DEV && rpcElapsedMs != null) {
            console.debug("[FeedRpcTiming]", {
              rpc: "get_feed_with_related_data",
              offset,
              limit: normalizedLimitForDedup,
              elapsedMs: rpcElapsedMs,
              error: error?.message ?? null,
            });
          }

          // Check if aborted after RPC call
          if (signal.aborted) {
            throw new Error("Aborted");
          }

          const discoveryOutcome = geographicRpcDisposition(
            error,
            discoveryGenerationAtStart
          );
          if (discoveryOutcome === "stale") {
            return {
              items: [],
              count: 0,
              countIsAuthoritative: false,
              discoveryStale: true,
            };
          }
          if (discoveryOutcome === "closed") {
            return {
              items: [],
              count: 0,
              countIsAuthoritative: false,
              discoveryClosed: true,
            };
          }
          if (error) {
            console.error("[getPublicFeedOptimized] RPC error:", error);
            if (IS_DEV_BUILD) {
              console.error(
                "[getPublicFeedOptimized] RPC params were:",
                rpcParams
              );
            }
            throw error;
          }

          if (IS_DEV_BUILD) {
            // [FeedPayload] Dev-only — avoids costly JSON.stringify of full RPC payload in production
            const totalBytes = JSON.stringify(data).length;
            const postsLength =
              (data as { posts?: unknown[] })?.posts?.length ?? 0;
            const avgKbPerPost =
              postsLength > 0
                ? (totalBytes / 1024 / postsLength).toFixed(2)
                : "0";
            console.log("[FeedPayload]", {
              totalBytes,
              postsLength,
              avgKbPerPost: `${avgKbPerPost} KB`,
            });
            // PV2A media manifest diagnostics (DEV only)
            const samplePosts =
              ((data as { posts?: unknown[] })?.posts as Record<
                string,
                unknown
              >[]) || [];
            let mediaManifestBytes = 0;
            let postsWithManifest = 0;
            let maxManifestBytes = 0;
            for (const p of samplePosts) {
              const slice = {
                media_order: p?.media_order ?? null,
                post_media: p?.post_media ?? null,
              };
              const n = JSON.stringify(slice).length;
              if (
                slice.media_order != null ||
                (Array.isArray(slice.post_media) && slice.post_media.length > 0)
              ) {
                postsWithManifest += 1;
                mediaManifestBytes += n;
                if (n > maxManifestBytes) maxManifestBytes = n;
              }
            }
            console.debug("[FeedPayload][PV2A media manifest]", {
              postsWithManifest,
              mediaManifestTotalBytes: mediaManifestBytes,
              avgManifestBytesPerPost:
                postsWithManifest > 0
                  ? Math.round(mediaManifestBytes / postsWithManifest)
                  : 0,
              maxManifestBytes,
            });

            const rawResponseSize = totalBytes;
            const responseSizeKB = Math.round(rawResponseSize / 1024);
            const responseSizeMB = parseFloat(
              (rawResponseSize / (1024 * 1024)).toFixed(2)
            );

            if (responseSizeMB > 1.0) {
              const posts = (data as any)?.posts || [];
              const firstPost = posts[0] || null;
              const firstActivity = firstPost?.activities?.[0] || null;
              const firstImageUrl = firstActivity?.images?.[0] || null;

              const postSizes = posts.map((p: any) => {
                try {
                  const postJson = JSON.stringify(p);
                  return {
                    postId: p?.id || "unknown",
                    sizeKB: Math.round(postJson.length / 1024),
                    hasActivities: !!p?.activities,
                    activitiesLength: p?.activities?.length || 0,
                    firstActivityImagesCount:
                      p?.activities?.[0]?.images?.length || 0,
                    firstImageUrlLength:
                      p?.activities?.[0]?.images?.[0]?.length || 0,
                    isBase64:
                      p?.activities?.[0]?.images?.[0]?.startsWith(
                        "data:image/"
                      ) || false,
                  };
                } catch {
                  return {
                    postId: p?.id || "unknown",
                    sizeKB: 0,
                    error: "Failed to stringify post",
                  };
                }
              });

              console.warn("⚠️⚠️⚠️ [LARGE RESPONSE DETECTED] ⚠️⚠️⚠️", {
                responseSizeKB,
                responseSizeMB: responseSizeMB.toFixed(2),
                params: {
                  ...rpcParams,
                  p_viewer_user_id: rpcParams.p_viewer_user_id
                    ? "[REDACTED]"
                    : null,
                },
                postsCount: posts.length,
                expectedLimit: rpcParams.p_limit,
                averageSizePerPostKB:
                  posts.length > 0
                    ? Math.round(responseSizeKB / posts.length)
                    : 0,
                postSizes: postSizes,
                firstPostId: firstPost?.id || "N/A",
                firstPostHasActivities: !!firstPost?.activities,
                firstPostActivitiesLength: firstPost?.activities?.length || 0,
                firstActivity: firstActivity || null,
                firstActivityImagesCount: firstActivity?.images?.length || 0,
                firstImageUrlLength: firstImageUrl?.length || 0,
                firstImageUrlPreview: firstImageUrl
                  ? firstImageUrl.substring(0, 200) + "..."
                  : "N/A",
                isBase64Image: firstImageUrl?.startsWith("data:image/") || false,
              });
            }
          }

          // SILENCED: Too verbose
          // console.log('[DIAG-PostgreSQL] Raw RPC response check:', {
          //   params: { ...rpcParams, p_viewer_user_id: rpcParams.p_viewer_user_id ? '[REDACTED]' : null },
          //   responseSizeKB,
          //   responseSizeMB: responseSizeMB.toFixed(2),
          //   hasData: !!data,
          //   dataType: typeof data,
          //   postsCount: (data as any)?.posts?.length || 0,
          //   count: (data as any)?.count || 0,
          //   firstPostId: (data as any)?.posts?.[0]?.id,
          //   firstPostActivities: (data as any)?.posts?.[0]?.activities,
          //   firstPostActivitiesType: typeof (data as any)?.posts?.[0]?.activities,
          //   firstPostActivitiesIsArray: Array.isArray((data as any)?.posts?.[0]?.activities),
          //   firstPostActivitiesLength: (data as any)?.posts?.[0]?.activities?.length || 0,
          // });

          // Parse response
          const result = data as {
            posts: Array<{
              id: string;
              type: "experience" | "hangout";
              caption: string | null;
              is_anonymous: boolean | null;
              anonymous_name: string | null;
              anonymous_avatar: string | null;
              created_at: string;
              selected_dates?: string[] | null;
              tags?: string[] | null;
              author_id: string;
              author: {
                id: string;
                username: string | null;
                display_name: string | null;
                avatar_url: string | null;
                is_private?: boolean | null;
                echo_preset?: string | null;
              } | null;
              // Extra fields (not in FeedItem, but available for batch data)
              follow_status?: string;
              is_liked?: boolean;
              is_saved?: boolean;
              comment_count?: number;
              like_count?: number;
              save_count?: number;
              effective_like_count?: number;
              effective_save_count?: number;
              share_count?: number;
              has_images?: boolean; // [OPTIMIZATION: Phase 3.1] Image presence flag
              is_recurring?: boolean | null;
              recurrence_days?: string[] | null;
              activities?: Array<{
                id?: string;
                images: string[] | null;
                order_idx: number | null;
              }>; // [OPTIMIZATION: Phase 2.2] First activity with images only (minimal fields for feed)
              rsvp_data?: any;
              rsvp_capacity?: number | null;
              rating_enabled?: boolean;
              rating_average?: number | null;
              rating_count?: number | null;
              effective_rating_average?: number | null;
              effective_rating_count?: number | null;
              viewer_rating?: number | null;
              slot0_location_name?: string | null;
              slot0_location_url?: string | null;
              slot0_key_info?: { title: string; value: string }[] | null;
              latest_comment_preview?: LatestCommentPreview | null;
            }>;
            count: number;
            local_post_count?: unknown;
            local_upcoming_event_count?: unknown;
          };

          const cityAvailabilityRequest = isCityAvailabilityRequest({
            offset,
            type,
            tags,
            search: q,
            friendsOnly,
            occursOn,
            occursFrom,
            occursTo,
            excludeTags: interestRpc.excludeTags,
            includeUntagged: interestRpc.includeUntagged,
          });
          if (cityAvailabilityRequest) {
            noteHomeLocalAvailability(discoveryScopeAtStart, result ?? {});
          }

          if (!result || !result.posts) {
            console.warn(
              "[getPublicFeedOptimizedWithCount] Invalid response structure"
            );
            return {
              items: [],
              consumedOffset: 0,
              count: 0,
              countIsAuthoritative: false,
              __feedDiag: {
                responseSource: "network",
                countSource: "none",
                rpcError: "invalid-response-structure",
                elapsedMs: rpcElapsedMs,
              },
            };
          }

          if (DEBUG_RSVP_POST_ID) {
            const raw = result.posts.find((p) => p.id === DEBUG_RSVP_POST_ID);
            if (raw) {
              const rc = (raw as { rsvp_capacity?: unknown }).rsvp_capacity;
              console.log("RSVP DEBUG raw rpc post", {
                id: raw.id,
                rsvp_capacity: rc,
                typeof_rsvp_capacity: typeof rc,
                optimizedFeedPath: true,
              });
            }
          }

          // Map to FeedItem format (SHRINK: first_image_url + slot-0 location / Key Details)
          const feedItems: FeedItem[] = result.posts.map((post) => {
            const firstUrl = (post as { first_image_url?: unknown }).first_image_url;
            const firstImage =
              typeof firstUrl === "string"
                ? normalizeActivityImages([firstUrl])
                : null;
            const activities = buildHomeSlot0Activities({
              images: firstImage,
              slot0: {
                slot0_location_name: post.slot0_location_name,
                slot0_location_url: post.slot0_location_url,
                slot0_key_info: post.slot0_key_info,
              },
            }) as FeedItem["activities"];

            // rsvp_data: new format { currentUserStatus, going_count }; adapt for RSVPComponent
            const rawRsvp = (post as any).rsvp_data;
            const rsvp_data: FeedItem["rsvp_data"] =
              rawRsvp != null
                ? {
                    users: (rawRsvp.users ?? []) as Array<{
                      id: string;
                      username: string | null;
                      display_name: string | null;
                      avatar_url: string | null;
                      status: "going" | "maybe" | "not_going";
                      created_at: string;
                    }>,
                    currentUserStatus: rawRsvp.currentUserStatus ?? null,
                    going_count: rawRsvp.going_count as number | undefined,
                  }
                : null;

            const rawCap = (post as { rsvp_capacity?: number | null }).rsvp_capacity;
            const mapped: FeedItem = {
              id: post.id,
              type: post.type,
              caption: post.caption,
              is_anonymous: post.is_anonymous,
              anonymous_name: post.anonymous_name,
              anonymous_avatar: post.anonymous_avatar,
              created_at: post.created_at,
              selected_dates: post.selected_dates,
              ...contentGeographicFromRow(post),
              ...authoritativeUpdatedAt(post),
              tags: post.tags,
              author_id: post.author_id,
              author: post.author,
              follow_status: post.follow_status as
                | "none"
                | "pending"
                | "following"
                | "friends"
                | undefined,
              is_liked: post.is_liked,
              is_saved: post.is_saved,
              ...engagementFields({
                type: post.type,
                like_count: post.like_count,
                effective_like_count: post.effective_like_count,
                save_count: post.save_count,
                effective_save_count: post.effective_save_count,
              }),
              comment_count: post.comment_count ?? 0,
              has_images: (post as { has_images?: boolean }).has_images ?? typeof firstUrl === "string",
              activities,
              rsvp_data,
              rsvp_capacity: rawCap ?? null,
              activity_count: (post as { activity_count?: number }).activity_count,
              first_image_url: typeof firstUrl === "string" ? firstUrl : null,
              image_count: (post as any).image_count,
              media_order: (post as any).media_order ?? null,
              post_media: (post as any).post_media ?? null,
              rating_enabled: post.rating_enabled,
              rating_average: post.rating_average ?? null,
              rating_count: post.rating_count ?? null,
              effective_rating_average:
                post.effective_rating_average ?? (post.rating_average ?? null),
              effective_rating_count:
                post.effective_rating_count ?? (post.rating_count ?? null),
              viewer_rating: post.viewer_rating ?? null,
              is_recurring: post.is_recurring ?? null,
              recurrence_days: post.recurrence_days ?? null,
              ...mapSocialSnapshotFields(post as {
                duo_own_active?: unknown;
                group_own_active?: unknown;
                discoverable_group_count?: unknown;
                discoverable_pair_count?: unknown;
                social_discovery_boosted_at?: unknown;
              }),
              latest_comment_preview: normalizeLatestCommentPreview(
                (post as { latest_comment_preview?: unknown })
                  .latest_comment_preview,
              ),
            };

            // PV2A/PV3.3: seed viewer-scoped published media cache during normalization (no per-card effects).
            if (
              mapped.media_order != null ||
              (Array.isArray(mapped.post_media) && mapped.post_media.length > 0)
            ) {
              seedPublishedMediaFromFeedItems({
                items: [mapped],
                viewerUserId,
                source: "feed",
              });
            }

            if (DEBUG_RSVP_POST_ID && post.id === DEBUG_RSVP_POST_ID) {
              console.log("RSVP DEBUG mapped feed item", {
                id: post.id,
                rsvp_capacity: mapped.rsvp_capacity,
                typeof_rsvp_capacity: typeof mapped.rsvp_capacity,
                normalization: "post.rsvp_capacity ?? null",
                rawBeforeNormalize: rawCap,
              });
            }

            return mapped;
          });

          // [DIAG: Phase 2.2] Check PostgreSQL response structure for activities
          // SILENCED: Too verbose
          // if (feedItems.length > 0) {
          //   const firstPost = result.posts[0];
          //   const firstMappedPost = feedItems[0];
          //   const responseSize = JSON.stringify(result).length;
          //   console.log('[DIAG-PostgreSQL] Response structure check:', {
          //     totalPosts: result.posts.length,
          //     count: result.count,
          //     responseSizeKB: Math.round(responseSize / 1024),
          //     firstPostId: firstPost?.id,
          //     firstPostActivitiesRaw: firstPost?.activities,
          //     firstPostActivitiesType: typeof firstPost?.activities,
          //     firstPostActivitiesIsArray: Array.isArray(firstPost?.activities),
          //     firstPostActivitiesLength: firstPost?.activities?.length || 0,
          //     firstMappedPostActivities: firstMappedPost?.activities,
          //     firstMappedPostActivitiesLength: firstMappedPost?.activities?.length || 0,
          //     firstActivity: firstMappedPost?.activities?.[0],
          //     hasImages: firstPost?.has_images,
          //   });
          // }

          const sortedData = shouldApplyLegacyFeedDateSort(opts)
            ? sortFeedItems(feedItems as FeedItemWithDates[])
            : (feedItems as FeedItemWithDates[]);

          // Temporary: if sorting removes items, return raw data instead
          if (feedItems.length > 0 && sortedData.length === 0) {
            console.warn(
              "[getPublicFeedOptimizedWithCount] Sorting removed all items, returning raw data"
            );
            seedSocialActionsFromFeedItems(feedItems, viewerUserId);
            return {
              items: feedItems,
              consumedOffset: result.posts.length,
              count: result.count,
              countIsAuthoritative: true,
              __feedDiag: {
                responseSource: "network",
                countSource: "rpc",
                elapsedMs: rpcElapsedMs,
              },
            };
          }

          // Drop past hangouts even when RPC returns them (calendar-day semantics).
          let finalData = applyDiscoveryExpiryFilter(sortedData as FeedItem[]);

          // [OPTIMIZATION: Phase 4] Slice result if we fetched with normalized limit
          // Why: If we fetched limit:20 but requested limit:5, slice to requested size
          // This allows deduplication: limit:5 and limit:10 requests share limit:20 fetch
          let fullDataForCache: FeedItem[] | null = null;
          if (shouldSliceResult && finalData.length > limit) {
            // Store full data for caching (for larger requests)
            fullDataForCache = [...finalData];
            // Slice to requested size (for this request)
            finalData = finalData.slice(0, limit);
            // SILENCED: Too verbose - only log if needed for debugging
            // console.log('[DIAG-LimitNormalization] ✅ Sliced result:', {
            //   fetchedLimit: normalizedLimitForDedup,
            //   requestedLimit: limit,
            //   fetchedItems: fullDataForCache.length,
            //   slicedItems: finalData.length,
            //   type: type || 'all',
            // });
          }

          // Seed canonical Duo/Group stores before UI consumes items (first paint).
          seedSocialActionsFromFeedItems(finalData, viewerUserId);
          if (fullDataForCache?.length) {
            seedSocialActionsFromFeedItems(fullDataForCache, viewerUserId);
          }

          // [OPTIMIZATION: Phase 3.2] Cache avatars from feed data for instant reuse (fire-and-forget)
          // Why: Profile pictures load instantly everywhere (home page, profile page, etc.)
          // Do NOT block returning feed items - run avatar preload after return
          if (finalData.length > 0) {
            const dataToPreload = [...finalData];
            queueMicrotask(() => {
              try {
                import("../../lib/avatarCache")
                  .then(({ setCachedAvatar, preloadAvatar }) => {
                    const suppressHomeMedia =
                      isMinimalMediaIsolationMode(getAppliedIsolationMode());
                    dataToPreload.forEach((item) => {
                      if (
                        item.author &&
                        item.author.id &&
                        item.author.avatar_url &&
                        !item.is_anonymous
                      ) {
                        setCachedAvatar(item.author.id, item.author.avatar_url);
                        if (!suppressHomeMedia) {
                          preloadAvatar(item.author.avatar_url);
                        }
                      }
                      if (item.rsvp_data?.users) {
                        item.rsvp_data.users.forEach((user) => {
                          if (user.id && user.avatar_url) {
                            setCachedAvatar(user.id, user.avatar_url);
                            if (!suppressHomeMedia) {
                              preloadAvatar(user.avatar_url);
                            }
                          }
                        });
                      }
                    });
                  })
                  .catch(() => {});
              } catch {
                // Ignore - must not crash feed
              }
            });
          }

          // Cache the result for first page queries (offset === 0, non-empty only)
          if (offset === 0 && finalData.length > 0) {
            const cacheKey = cacheKeyFor(opts);
            // Cache the exact result (sliced if applicable)
            cacheFeedResult(cacheKey, finalData, 2 * 60 * 1000); // Cache for 2 minutes

            // [OPTIMIZATION: Phase 4] Cache full result if we fetched with normalized limit
            // Why: Allows limit:20 request to hit cache when limit:5 request already fetched
            // This enables reverse deduplication: larger requests benefit from smaller requests
            if (
              fullDataForCache &&
              fullDataForCache.length > finalData.length
            ) {
              const fullCacheKey = cacheKeyFor({
                ...opts,
                limit: normalizedLimitForDedup,
              });
              cacheFeedResult(fullCacheKey, fullDataForCache, 2 * 60 * 1000); // Cache for 2 minutes
              // SILENCED: Too verbose
              // console.log('[DIAG-Cache] ✅ Full cache saved (offset=0, normalized limit):', {
              //   fullCacheKey,
              //   itemsCount: fullDataForCache.length,
              //   normalizedLimit: normalizedLimitForDedup,
              //   type: type || 'all',
              // });
            }

            // [DIAG: Phase 2.3] Minimal cache save log for verification
            // SILENCED: Too verbose
            // console.log('[DIAG-Cache] ✅ Cache saved (offset=0):', {
            //   cacheKey,
            //   itemsCount: finalData.length,
            //   limit,
            //   type: type || 'all',
            //   wasNormalized: shouldSliceResult,
            // });

            // DISABLED: Prefetching conflicts with ProgressiveFeed's loading mechanism
            // ProgressiveFeed handles loading efficiently with small batches (2-3 items)
            // Prefetching causes race conditions and multiple calls with offset 0
            // dataCache.prefetchFeedData(opts);
          } else if (offset > 0 && offset < 100 && finalData.length > 0) {
            // [OPTIMIZATION: Phase 2] Cache paginated results with shorter TTL
            // Why: Reduces duplicate pagination requests when user scrolls or multiple rails load
            // Safety: Only cache offset < 100 to prevent memory bloat, 30s TTL for freshness
            const cacheKey = cacheKeyFor(opts);
            cacheFeedResult(cacheKey, finalData, 30 * 1000); // Cache for 30 seconds (shorter than offset 0)

            // SILENCED: Too verbose
            // console.log('[DIAG-Cache] ✅ Paginated cache saved:', {
            //   cacheKey,
            //   itemsCount: finalData.length,
            //   offset,
            //   limit,
            //   type: type || 'all',
            //   tags: tags?.join(',') || 'none',
            // });
          }

          // consumedOffset = raw RPC posts for this request, before expiry / display slice
          return {
            items: finalData,
            consumedOffset: rpcConsumedOffset(result.posts.length, limit),
            count: result.count,
            countIsAuthoritative: true,
            __feedDiag: {
              responseSource: "network",
              countSource: "rpc",
              elapsedMs: rpcElapsedMs,
            },
          };
        } catch (error) {
          if (
            signal.aborted ||
            (error instanceof Error &&
              (error.message === "Aborted" ||
                error.message === "SessionSuperseded"))
          ) {
            throw error instanceof Error ? error : new Error("Aborted");
          }

          console.error("[getPublicFeedOptimizedWithCount] Error:", error);
          if (
            isCityAvailabilityRequest({
              offset,
              type,
              tags,
              search: q,
              friendsOnly,
              occursOn,
              occursFrom,
              occursTo,
              excludeTags: interestRpc.excludeTags,
              includeUntagged: interestRpc.includeUntagged,
            })
          ) {
            noteHomeLocalAvailabilityFailure(discoveryScopeAtStart);
          }

          // Graceful degradation: return cached data on error
          // Check cache for both offset 0 and paginated results
          if (
            readMemoryCache &&
            (offset === 0 || (offset > 0 && offset < 100))
          ) {
            const cacheKey = cacheKeyFor(opts);
            const cachedData = getCachedFeedResult<FeedItem>(cacheKey);
            if (isNonemptyFeedCache(cachedData)) {
              if (IS_DEV_BUILD) {
                console.log(
                  "[getPublicFeedOptimizedWithCount] Returning cached data after error",
                  { offset, cacheKey, cachedItems: cachedData.length }
                );
              }
              const page = cachedPublicFeedPage(
                cachedData,
                limit,
                "error-fallback"
              );
              return {
                ...page,
                __feedDiag: {
                  ...page.__feedDiag,
                  rpcError:
                    error instanceof Error ? error.message : String(error),
                },
              };
            }
          }

          throw error;
        }
      },
      "medium" // Medium priority - feed loading is important but not critical
    );

    return unwrapOwnedRequest(result);
  })();

  feedRpcInFlight.set(dedupeKey, promise);
  try {
    return await promise;
  } finally {
    // P0: only clear if we still own the slot — a cancel+retry may have replaced us.
    if (feedRpcInFlight.get(dedupeKey) === promise) {
      feedRpcInFlight.delete(dedupeKey);
    }
  }
}

/**
 * Public function that returns FeedItem[] for backward compatibility.
 * Uses getPublicFeedOptimizedWithCount internally but only returns items.
 */
export async function getPublicFeedOptimized(
  opts: FeedOptions = {}
): Promise<FeedItem[]> {
  // A discovery identity change marks the in-flight page stale. Rails must not
  // treat that as an empty city; retry against the identity that replaced it.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await getPublicFeedOptimizedWithCount(opts);
    if (!result.discoveryStale) return result.items;
  }
  return [];
}

/**
 * Get all unique tags from published posts
 * [OPTIMIZATION: Phase 2] Uses RequestManager for deduplication + short cache for sequential requests
 */
export async function getAvailableTags(): Promise<string[]> {
  // [OPTIMIZATION] Check cache first (fast, synchronous path)
  // This prevents duplicate sequential requests (e.g., multiple components loading tags)
  const { getCachedTags, setCachedTags } = await import("../../lib/tagsCache");
  const discoveryScope = discoveryRequestScope();
  const cachedTags = discoveryScope ? null : getCachedTags();
  if (cachedTags !== null) {
    return cachedTags;
  }

  // [OPTIMIZATION] Use RequestManager for deduplication
  // Multiple components calling this simultaneously will share the same request
  const { requestManager } = await import("../../lib/requestManager");
  const dedupeKey = `available_tags${discoveryRequestScope()}`;

  const result = await requestManager.execute(
    dedupeKey,
    async (signal) => {
      // [RACE CONDITION FIX] Check cache again inside RequestManager
      // Another call might have populated it
      const cachedTagsAgain = discoveryScope ? null : getCachedTags();
      if (cachedTagsAgain !== null) {
        return cachedTagsAgain;
      }

      // [ABORT CHECK] Check if aborted before making request
      if (signal.aborted) {
        throw new Error("Request aborted");
      }

      const tagPlan = await settleDiscoveryPlan(
        {
          p_query: null,
          p_limit: 64,
        },
        signal,
        { occursTimezone: false }
      );
      if (tagPlan.action === "empty" || tagPlan.action === "closed") return [];
      const tagGeneration = getDiscoveryGeneration();
      const { data, error } = await supabase.rpc(
        "get_bounded_tag_catalog",
        tagPlan.args
      );

      // [ABORT CHECK] Check if aborted after async operation
      if (signal.aborted) {
        throw new Error("Request aborted");
      }

      const tagOutcome = geographicRpcDisposition(error, tagGeneration);
      if (tagOutcome === "stale") throw new Error("discovery-superseded");
      if (tagOutcome === "closed") return [];
      if (error) throw error;

      // Counts come from the shared geographic candidate set. Starter names
      // remain available as interest identities even when the local count is 0.
      const allTags = ((data ?? []) as { tag?: string | null }[])
        .map((row) => row.tag)
        .filter(
          (tag): tag is string => typeof tag === "string" && tag.trim() !== ""
        )
        .sort();

      // [CACHE UPDATE] Cache the result for 30 seconds
      // This prevents duplicate sequential requests
      if (!discoveryScope) setCachedTags(allTags);

      return allTags;
    },
    "medium" // Medium priority
  );

  if (result.error && result.error.message === "Request aborted") {
    return []; // Return empty array on abort
  }
  if (result.error) {
    throw result.error;
  }
  return result.data ?? [];
}
