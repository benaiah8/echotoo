import React, {
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useState,
} from "react";
import HomeHangoutSection from "./HomeHangoutSection";
import HomeEventRailPlaceholder from "./HomeEventRailPlaceholder";
import HomeInertFeedPlaceholder from "./HomeInertFeedPlaceholder";
import { type FeedItem } from "../../api/queries/getPublicFeed";
import Post from "../../components/Post";
import PostSkeleton from "../../components/skeletons/PostSkeleton";
import ProgressiveFeed from "../../components/ProgressiveFeed";
import { getPublicFeed } from "../../api/queries/getPublicFeed";
import { getViewerId } from "../../api/services/follows";
import { dataCache } from "../../lib/dataCache";
import { type BatchLoadResult } from "../../types/legacy";
import { type OffsetAwareLoadResult } from "../../lib/offsetAwareLoader";
import { supabase } from "../../lib/supabaseClient";
import { HOME_FEED_FIRST_PAGE } from "../../lib/homeFeedConstants";
import {
  getHomeFeedItemPresentationKey,
  type WithHomeFeedPresentationKey,
} from "../../lib/homeFeedCycle";
import { getHomeFilterEndCopy, getHomeSearchPostsEmptyHeading } from "../../lib/homeFilterEndCopy";
import HomeFilterEndState from "../../components/home/HomeFilterEndState";
import { DiscoveryBrowseEmpty } from "../../components/discovery/DiscoveryBrowseEmpty";
import { HomeLocalAvailabilityNotice } from "../../components/home/HomeLocalAvailabilityNotice";
import { HomeLocationPermissionNotice } from "../../components/home/HomeLocationPermissionNotice";
import { discoveryLocationUiVisible } from "../../lib/discoveryLocationSelector";
import { discoveryRequestScope } from "../../lib/discoveryRequest";
import HomeSearchPostsEmptyReporter from "../../components/home/HomeSearchPostsEmptyReporter";
import {
  getMatchedOccurrenceDayKey,
  hasActiveHomeOccurrenceFilter,
  type HomeOccurrenceMatchContext,
} from "../../lib/homeMatchedOccurrence";
import {
  getDateSpotlightEmptyNotice,
  getDateSpotlightFallbackSectionTitle,
  type HomeDateFilter,
  type HomeDateFilterChip,
  type HomeFilterAction,
} from "../../lib/homeVerticalFilters";
import {
  PUBLISHED_LIST_VIDEO_HOST,
  useReleasePublishedListVideoOnHostHide,
} from "../../lib/publishedMedia";
import { HomeFeedHostVisibleProvider } from "../../lib/homeFeedHostVisible";
import {
  HomeMinimalPresentationProvider,
  useHomeDiagnosticIsolation,
} from "../../lib/homeMinimalPresentation";
// createOffsetAwareLoader removed - no longer needed with server-side filtering

/** TEMP â€” paste target post UUID; remove after RSVP feed diagnosis */
const DEBUG_RSVP_POST_ID = "";

interface Props {
  viewMode: "all" | "hangouts" | "experiences";
  // [OPTIMIZATION: Phase 2 - Progressive] Use ProgressiveFeed instead of items prop
  // Legacy support: if items provided, use them (backward compatibility)
  items?: FeedItem[];
  loading?: boolean;
  loadingMore?: boolean;
  hasActiveFilters?: boolean;
  // for tag fallback when no results match filters
  tagFallbackItems?: FeedItem[];
  tagFallbackLoading?: boolean;
  showTagFallback?: boolean;
  // [REMOVED: Phase 1.2] hangouts and hangoutsLoading props - no longer used, rails manage their own state
  // to know if we have tag filters active
  selectedTags?: string[];
  // [OPTIMIZATION: Phase 4 - Prefetch] Callback for prefetching next page
  onPrefetchNextPage?: () => Promise<void>;
  // [OPTIMIZATION: Phase 1 - Batch] Batched data for components
  batchedData?: BatchLoadResult | null;
  // [OPTIMIZATION: Phase 2 - Progressive] Progressive feed props
  useProgressiveFeed?: boolean; // Whether to use ProgressiveFeed
  loadItems?: (
    offset: number,
    limit: number,
  ) => Promise<FeedItem[] | OffsetAwareLoadResult<FeedItem>>; // Load function for ProgressiveFeed (supports both formats)
  /** P0: abort hung feed RPC for offset/limit (ProgressiveFeed timeout / hide). */
  cancelInFlightLoadItems?: (offset: number, limit: number) => void;
  initialItems?: FeedItem[]; // Initial items for ProgressiveFeed
  getCachedItems?: () => FeedItem[] | null; // Cache getter
  setCachedItems?: (items: FeedItem[]) => void; // Cache setter
  // Feed options (for ProgressiveFeed)
  feedOptions?: {
    type?: "experience" | "hangout";
    q?: string;
    tags?: string[];
    currentUserId?: string | null; // Include for feedKey to reset on auth change
    occursOn?: string | null;
    occursTz?: string | null;
    occursFrom?: string | null;
    occursTo?: string | null;
    friendsFilter?: boolean;
    /** Phase 3B — remount ProgressiveFeed when interest prefs change. */
    interestKey?: string;
  };
  // [FIX: Phase 1.2 - Horizontal Rail] Props for injected rails filtering
  railLoadItems?: (offset: number, limit: number) => Promise<FeedItem[]>;
  railGetCachedItems?: (offset: number) => FeedItem[] | null;
  railSetCachedItems?: (items: FeedItem[], offset: number) => void;
  /** When false (e.g. Home tab hidden on /u/me), ProgressiveFeed does not run initial load */
  isVisible?: boolean;
  /** [DEBUG] Tab id for visibility logging */
  tabId?: string;
  /** Bump to soft-refresh first page in place (e.g. filtered Home after a long resume) */
  softRefreshEpoch?: number;
  /** Home empty-error recovery cycle. Manual Retry does not use this. */
  homeRecoveryEpoch?: number;
  /** Refetch offset 0 after showing cached / initial Home rows */
  backgroundRevalidateOnMount?: boolean;
  /** Phase 2B.2A: skip offset-0 restack after unseen-first replacement */
  skipOffsetZeroHeadReplace?: boolean;
  /** Phase 2B.2B: continuous true-default-All cycling */
  continuousCycling?: boolean;
  /** P3B: mount prune without requiring cycle wrap (defaults inside ProgressiveFeed). */
  enableMountedPrune?: boolean;
  onCycleWrap?: (
    limit: number
  ) => Promise<
    | FeedItem[]
    | import("../../lib/offsetAwareLoader").OffsetAwareLoadResult<FeedItem>
    | null
  >;
  /** Phase 2B.2A: replace the visible vertical list in place */
  listReplaceRevision?: number;
  listReplaceItems?: FeedItem[];
  listReplaceBackendOffset?: number;
  listReplaceCount?: number;
  listReplaceCountIsAuthoritative?: boolean;
  /** Home Phase 1: hide horizontal Discover More rails while post search or explicit filters are active. */
  suppressBrowseRails?: boolean;
  /** Date spotlight (Today / Tomorrow) above normal feed â€” unused in explicit filtered Home. */
  dateSpotlightActive?: boolean;
  dateFilter?: HomeDateFilter;
  customOccursOn?: string | null;
  dateSpotlightItems?: FeedItem[];
  dateSpotlightFallbackFilter?: HomeDateFilterChip | null;
  dateSpotlightFallbackItems?: FeedItem[];
  dateSpotlightLoading?: boolean;
  dateSpotlightResolved?: boolean;
  /** Date / Events / Places / Friends â€” focused list + end-state UI. */
  explicitContentFilters?: boolean;
  onHomeFilterAction?: (action: HomeFilterAction) => void;
  onBackToFeed?: () => void;
  /** Non-empty posts search query (search overlay only). */
  searchQuery?: string;
  /** Settled zero-results signal for Search users ripple — search feed only. */
  onSearchPostsEmptyActiveChange?: (active: boolean) => void;
  /** Retained Home pane. The feed root itself is not the scroller. */
  scrollRootRef?: React.RefObject<HTMLElement | null>;
  /** Bumps after the pane is committed so the feed can bind to it. */
  scrollRootToken?: number;
}

const INJECT_EVERY = 8;
const EMPTY_INJECTED_RAIL_ITEMS: FeedItem[] = [];

export default function HomePostsSection({
  viewMode,
  items: legacyItems = [],
  loading,
  loadingMore = false,
  hasActiveFilters = false,
  tagFallbackItems = [],
  tagFallbackLoading = false,
  showTagFallback = false,
  // [REMOVED: Phase 1.2] hangouts and hangoutsLoading - no longer used
  selectedTags = [],
  onPrefetchNextPage,
  batchedData,
  useProgressiveFeed = false,
  loadItems,
  cancelInFlightLoadItems,
  initialItems,
  getCachedItems,
  setCachedItems,
  feedOptions,
  railLoadItems: railLoadItemsProp,
  railGetCachedItems: railGetCachedItemsProp,
  railSetCachedItems: railSetCachedItemsProp,
  suppressBrowseRails = false,
  isVisible = true,
  tabId = "home",
  softRefreshEpoch,
  homeRecoveryEpoch = 0,
  backgroundRevalidateOnMount = false,
  skipOffsetZeroHeadReplace = false,
  continuousCycling = false,
  enableMountedPrune,
  onCycleWrap,
  listReplaceRevision = 0,
  listReplaceItems,
  listReplaceBackendOffset,
  listReplaceCount,
  listReplaceCountIsAuthoritative,
  dateSpotlightActive = false,
  dateFilter = "none",
  customOccursOn = null,
  dateSpotlightItems = [],
  dateSpotlightFallbackFilter = null,
  dateSpotlightFallbackItems = [],
  dateSpotlightLoading = false,
  dateSpotlightResolved = false,
  explicitContentFilters = false,
  onHomeFilterAction,
  onBackToFeed,
  searchQuery = "",
  onSearchPostsEmptyActiveChange,
  scrollRootRef,
  scrollRootToken = 0,
}: Props) {
  // Phase A.1: register Home host while visible; unregister releases ownership.
  useReleasePublishedListVideoOnHostHide(
    PUBLISHED_LIST_VIDEO_HOST.home,
    isVisible,
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const renderedItemsCountRef = useRef(0);
  const prefetchedRef = useRef(false);
  const homeDiagnosticIsolation = useHomeDiagnosticIsolation();
  const railsOff = homeDiagnosticIsolation.railsOff;
  const progressiveInert =
    !homeDiagnosticIsolation.ready || homeDiagnosticIsolation.progressiveInert;

  /** Auth user id (matches PostDetailBody owner check: session user id vs post.author_id). */
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!cancelled) setAuthUserId(session?.user?.id ?? null);
    })();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthUserId(session?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const homeOccurrenceCtx = useMemo((): HomeOccurrenceMatchContext | null => {
    if (!feedOptions) return null;
    const ctx: HomeOccurrenceMatchContext = {
      occursOn: feedOptions.occursOn,
      occursFrom: feedOptions.occursFrom,
      occursTo: feedOptions.occursTo,
      occursTz: feedOptions.occursTz,
    };
    return hasActiveHomeOccurrenceFilter(ctx) ? ctx : null;
  }, [
    feedOptions?.occursOn,
    feedOptions?.occursFrom,
    feedOptions?.occursTo,
    feedOptions?.occursTz,
  ]);

  const matchedScheduleDayKeyFor = useCallback(
    (item: FeedItem): string | null => {
      if (!homeOccurrenceCtx) return null;
      return getMatchedOccurrenceDayKey(
        {
          selected_dates: item.selected_dates,
          is_recurring: item.is_recurring,
          recurrence_days: item.recurrence_days,
        },
        homeOccurrenceCtx,
      );
    },
    [homeOccurrenceCtx],
  );
  // PostgreSQL now handles type filtering server-side, so no need for offsetAwareLoader wrapper

  // [FIX: Phase 1.2 - Horizontal Rail] Fallback must use an unconditional hook; pick prop vs fallback after.
  const fallbackRailLoadItems = useCallback(
    async (offset: number, limit: number) => {
      if (!loadItems) return [];
      // Use the vertical feed's loadItems which already handles viewMode filtering
      // The offset ensures we get different items than the top rail
      const result = await loadItems(offset, limit * 2);
      // Extract items from result (handles both array and OffsetAwareLoadResult formats)
      const allItems = Array.isArray(result) ? result : result.items;

      // Fallback only: mix hangouts + experiences (never use vertical segment loadItems for rails)
      const hangoutPosts = allItems.filter((p) => p.type === "hangout");
      const experiencePosts = allItems.filter((p) => p.type === "experience");
      const mixedPosts: FeedItem[] = [];
      const maxLength = Math.max(hangoutPosts.length, experiencePosts.length);
      for (let i = 0; i < maxLength && mixedPosts.length < limit; i++) {
        if (hangoutPosts[i]) mixedPosts.push(hangoutPosts[i]);
        if (experiencePosts[i] && mixedPosts.length < limit)
          mixedPosts.push(experiencePosts[i]);
      }
      return mixedPosts;
    },
    [loadItems],
  );

  const railLoadItems = railLoadItemsProp ?? fallbackRailLoadItems;
  const injectedRailGetCachedItems = useCallback(() => {
    if (railGetCachedItemsProp) return railGetCachedItemsProp(0);
    return getCachedItems?.() ?? null;
  }, [railGetCachedItemsProp, getCachedItems]);
  const injectedRailSetCachedItems = useCallback(
    (items: FeedItem[]) => {
      if (railSetCachedItemsProp) railSetCachedItemsProp(items, 0);
      else setCachedItems?.(items);
    },
    [railSetCachedItemsProp, setCachedItems],
  );

  // Render function with rail injection.
  // Phase 3B.3B: omit isVisible from deps so ProgressiveFeed presentation memo
  // stays stable across Home tab hide/show. Rails read HomeFeedHostVisibleProvider.
  // Playback hide safety is Phase A.1 host register/unregister + A.2 eligibility
  // (not a frozen slideshowHostVisible prop on memoized Posts).
  const renderItemWithRail = useCallback(
    (item: FeedItem, index: number) => {
      renderedItemsCountRef.current = index + 1;
      const shouldInjectRail =
        !suppressBrowseRails &&
        !explicitContentFilters &&
        renderedItemsCountRef.current % INJECT_EVERY === 0;

      if (DEBUG_RSVP_POST_ID && item.id === DEBUG_RSVP_POST_ID) {
        const row = item as Record<string, unknown>;
        console.log("RSVP DEBUG HomePostsSection -> Post", {
          id: item.id,
          rsvp_capacity: row.rsvp_capacity,
          typeof_rsvp_capacity: typeof row.rsvp_capacity,
        });
      }

      if (progressiveInert) {
        return (
          <React.Fragment
            key={getHomeFeedItemPresentationKey(
              item as WithHomeFeedPresentationKey<FeedItem>
            )}
          >
            <HomeInertFeedPlaceholder index={index} />
            {shouldInjectRail ? (
              <HomeEventRailPlaceholder variant="injected" />
            ) : null}
          </React.Fragment>
        );
      }

      return (
        <React.Fragment
          key={getHomeFeedItemPresentationKey(
            item as WithHomeFeedPresentationKey<FeedItem>
          )}
        >
          <Post
            postId={item.id}
            caption={item.caption ?? null}
            createdAt={item.created_at}
            authorId={item.author_id}
            author={item.author}
            type={item.type}
            isAnonymous={item.is_anonymous || false}
            anonymousName={item.anonymous_name}
            anonymousAvatar={item.anonymous_avatar}
            selectedDates={item.selected_dates}
            post={item}
            matchedScheduleDayKey={matchedScheduleDayKeyFor(item)}
            isOwner={authUserId != null && authUserId === item.author_id}
            publishedListOrigin="feed"
            listVideoHostId={PUBLISHED_LIST_VIDEO_HOST.home}
          />
          {shouldInjectRail && (
            <React.Fragment key={`rail-${item.id}`}>
              {/* Add spacing and separator line */}
              <div className="mt-6 mb-4">
                <div className="h-px bg-[var(--border)]/100 mb-4" />
                <div className="text-[var(--text)]/90 text-sm font-medium">
                  Discover More
                </div>
              </div>
              <div key={`rail-content-${item.id}`}>
                {railsOff ? (
                  <HomeEventRailPlaceholder variant="injected" />
                ) : (
                <HomeHangoutSection
                  items={EMPTY_INJECTED_RAIL_ITEMS}
                  loading={false}
                  batchedData={batchedData}
                  // [FIX: Phase 1.2 - Horizontal Rail] Use rail-specific cache functions for filters
                  useProgressiveLoading={true}
                  isVisible={isVisible}
                  tabId={tabId}
                  loadItems={railLoadItems}
                  initialItems={EMPTY_INJECTED_RAIL_ITEMS}
                  getCachedItems={injectedRailGetCachedItems}
                  setCachedItems={injectedRailSetCachedItems}
                  hasActiveFilters={false}
                />
                )}
              </div>
            </React.Fragment>
          )}
        </React.Fragment>
      );
    },
    [
      viewMode,
      batchedData,
      railLoadItems,
      injectedRailGetCachedItems,
      injectedRailSetCachedItems,
      tabId,
      authUserId,
      suppressBrowseRails,
      explicitContentFilters,
      matchedScheduleDayKeyFor,
      railsOff,
      progressiveInert,
    ],
  );

  // getCachedItemsFiltered removed - getCachedItems from HomePage already filters by type

  // Key to reset ProgressiveFeed when filters or auth change
  // FIX: Include currentUserId in feedKey so feed reloads when user logs in/out
  // This ensures ProgressiveFeed remounts and resets internal state (offsetRef, initialLoadCompleteRef)
  const feedKey = useMemo(
    () =>
      `feed-${viewMode}-${feedOptions?.type || ""}-${selectedTags.join(",")}-${
        feedOptions?.q || ""
      }-${feedOptions?.occursOn || ""}@${feedOptions?.occursTz || ""}-${
        feedOptions?.occursFrom || ""
      }..${feedOptions?.occursTo || ""}-${
        feedOptions?.currentUserId || "guest"
      }-${feedOptions?.friendsFilter ? "friends" : ""}-${
        feedOptions?.interestKey || ""
      }${discoveryRequestScope()}`,
    [
      viewMode,
      selectedTags,
      feedOptions?.type,
      feedOptions?.q,
      feedOptions?.occursOn,
      feedOptions?.occursTz,
      feedOptions?.occursFrom,
      feedOptions?.occursTo,
      feedOptions?.currentUserId,
      feedOptions?.friendsFilter,
      feedOptions?.interestKey,
      discoveryRequestScope(),
    ],
  );

  const verticalEmptyMessage = hasActiveFilters
    ? "No posts match your current filters."
    : "No posts to show right now.";

  const searchQueryActive = searchQuery.trim().length > 0;
  const reportSearchEmpty =
    Boolean(onSearchPostsEmptyActiveChange) && searchQueryActive;

  const filterEndCopy = explicitContentFilters
    ? getHomeFilterEndCopy({
        dateFilter,
        customOccursOn,
        viewMode,
        friendsFilter: Boolean(feedOptions?.friendsFilter),
        variant: "zero",
        searchActive: searchQueryActive,
      })
    : null;
  const filterExhaustedCopy = explicitContentFilters
    ? getHomeFilterEndCopy({
        dateFilter,
        customOccursOn,
        viewMode,
        friendsFilter: Boolean(feedOptions?.friendsFilter),
        variant: "exhausted",
        searchActive: searchQueryActive,
      })
    : null;

  const wrapSearchEmpty = (node: React.ReactNode) =>
    reportSearchEmpty ? (
      <HomeSearchPostsEmptyReporter
        active
        onActiveChange={onSearchPostsEmptyActiveChange}
      >
        {node}
      </HomeSearchPostsEmptyReporter>
    ) : (
      node
    );

  const filterEmptySurface =
    filterEndCopy && onHomeFilterAction && onBackToFeed
      ? wrapSearchEmpty(
          <HomeFilterEndState
            variant="zero"
            heading={filterEndCopy.heading}
            createPrompt={filterEndCopy.createPrompt}
            primaryLabel={filterEndCopy.primaryLabel}
            secondaryLabel={filterEndCopy.secondaryLabel}
            tertiaryLabel={filterEndCopy.tertiaryLabel}
            onSecondary={() => onHomeFilterAction(filterEndCopy.secondaryAction)}
            onTertiary={onBackToFeed}
          />
        )
        : searchQueryActive
        ? wrapSearchEmpty(
            <div className="w-full py-8 text-center">
              <p className="text-sm text-[var(--text)]/70">
                {getHomeSearchPostsEmptyHeading(false)}
              </p>
            </div>
          )
        : discoveryLocationUiVisible()
          ? <DiscoveryBrowseEmpty />
          : undefined;

  const filterExhaustedSurface =
    filterExhaustedCopy && onHomeFilterAction && onBackToFeed ? (
      <HomeFilterEndState
        variant="exhausted"
        heading={filterExhaustedCopy.heading}
        createPrompt={filterExhaustedCopy.createPrompt}
        primaryLabel={filterExhaustedCopy.primaryLabel}
        secondaryLabel={filterExhaustedCopy.secondaryLabel}
        tertiaryLabel={filterExhaustedCopy.tertiaryLabel}
        onSecondary={() =>
          onHomeFilterAction(filterExhaustedCopy.secondaryAction)
        }
        onTertiary={onBackToFeed}
      />
    ) : undefined;

  // Legacy mode: prefetch logic
  useEffect(() => {
    if (
      (!useProgressiveFeed && !containerRef.current) ||
      !onPrefetchNextPage ||
      legacyItems.length === 0 ||
      prefetchedRef.current
    )
      return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].intersectionRatio >= 0.8) {
          prefetchedRef.current = true;
          if (typeof window.requestIdleCallback === "function") {
            requestIdleCallback(onPrefetchNextPage, { timeout: 2000 });
          } else {
            setTimeout(onPrefetchNextPage, 0);
          }
        }
      },
      { threshold: 0.8 },
    );

    observer.observe(containerRef.current!);
    return () => observer.disconnect();
  }, [useProgressiveFeed, legacyItems.length, onPrefetchNextPage]);

  // Show appropriate items based on viewMode (legacy mode)
  const hangoutItems = legacyItems.filter(
    (p: FeedItem) => String(p.type).toLowerCase() === "hangout",
  );
  const experienceItems = legacyItems.filter(
    (p: FeedItem) => String(p.type).toLowerCase() === "experience",
  );

  const displayItems =
    viewMode === "hangouts"
      ? hangoutItems
      : viewMode === "experiences"
      ? experienceItems
      : [...hangoutItems, ...experienceItems];

  const fallbackItems = showTagFallback ? tagFallbackItems : [];

  const shouldShowEmptyState =
    !loading &&
    displayItems.length === 0 &&
    (!showTagFallback || fallbackItems.length === 0);

  const renderSpotlightPost = useCallback(
    (item: FeedItem, keyPrefix = "spotlight") =>
      progressiveInert ? (
        <HomeInertFeedPlaceholder
          key={`${keyPrefix}-${item.id}`}
          index={0}
          label="Home placeholder"
        />
      ) : (
      <Post
        key={`${keyPrefix}-${item.id}`}
        postId={item.id}
        caption={item.caption ?? null}
        createdAt={item.created_at}
        authorId={item.author_id}
        author={item.author}
        type={item.type}
        isAnonymous={item.is_anonymous || false}
        anonymousName={item.anonymous_name}
        anonymousAvatar={item.anonymous_avatar}
        selectedDates={item.selected_dates}
        post={item}
        matchedScheduleDayKey={matchedScheduleDayKeyFor(item)}
        slideshowHostVisible={isVisible}
        isOwner={authUserId != null && authUserId === item.author_id}
        publishedListOrigin="feed"
        listVideoHostId={PUBLISHED_LIST_VIDEO_HOST.home}
      />
      ),
    [isVisible, authUserId, matchedScheduleDayKeyFor, progressiveInert],
  );

  const showDateSpotlightEmptyNotice =
    !explicitContentFilters &&
    dateSpotlightActive &&
    dateSpotlightResolved &&
    !dateSpotlightLoading &&
    dateSpotlightItems.length === 0;

  const showDateSpotlightFallback =
    !explicitContentFilters &&
    dateSpotlightActive &&
    dateSpotlightResolved &&
    !dateSpotlightLoading &&
    dateSpotlightFallbackFilter !== null &&
    dateSpotlightFallbackItems.length > 0;

  // [OPTIMIZATION: Phase 2 - Progressive] Use ProgressiveFeed if enabled
  if (useProgressiveFeed && loadItems) {
    return (
      <HomeMinimalPresentationProvider>
      <div
        ref={containerRef}
        className="flex flex-col w-full px-1.5 gap-4 mt-3"
      >
        <HomeLocationPermissionNotice />
        <HomeLocalAvailabilityNotice
          filtered={
            explicitContentFilters ||
            hasActiveFilters ||
            viewMode !== "all" ||
            dateSpotlightActive ||
            searchQuery.trim().length > 0 ||
            selectedTags.length > 0 ||
            Boolean(feedOptions?.friendsFilter) ||
            Boolean(feedOptions?.type) ||
            Boolean(feedOptions?.q) ||
            Boolean(feedOptions?.occursOn) ||
            Boolean(feedOptions?.occursFrom) ||
            Boolean(feedOptions?.occursTo)
          }
        />
        {!explicitContentFilters && dateSpotlightActive ? (
          <div className="flex flex-col gap-4">
            {showDateSpotlightEmptyNotice && showDateSpotlightFallback ? (
              <p className="py-2 text-center text-sm text-[var(--text)]/70">
                {getDateSpotlightEmptyNotice(dateFilter)}{" "}
                {getDateSpotlightFallbackSectionTitle(
                  dateSpotlightFallbackFilter!,
                )}
                .
              </p>
            ) : showDateSpotlightEmptyNotice ? (
              <p className="py-2 text-center text-sm text-[var(--text)]/70">
                {getDateSpotlightEmptyNotice(dateFilter)}
              </p>
            ) : null}
            {dateSpotlightItems.map((item) =>
              renderSpotlightPost(item, "date-spotlight-primary"),
            )}
            {showDateSpotlightFallback ? (
              <div className="flex flex-col gap-4">
                {showDateSpotlightEmptyNotice ? null : (
                  <p className="text-[var(--text)]/90 text-sm font-medium">
                    {getDateSpotlightFallbackSectionTitle(
                      dateSpotlightFallbackFilter!,
                    )}
                  </p>
                )}
                {dateSpotlightFallbackItems.map((item) =>
                  renderSpotlightPost(item, "date-spotlight-fallback"),
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <HomeFeedHostVisibleProvider visible={isVisible}>
          <ProgressiveFeed
            key={feedKey} // Reset when filters change
            loadItems={loadItems} // PostgreSQL already filters by type
            cancelInFlightLoadItems={cancelInFlightLoadItems}
            errorPresentation="home"
            homeRecoveryEpoch={homeRecoveryEpoch}
            renderItem={renderItemWithRail}
            initialItems={initialItems}
            getCachedItems={getCachedItems} // Already filters by type in HomePage
            setCachedItems={setCachedItems}
            isVisible={isVisible}
            tabId={tabId}
            softRefreshEpoch={softRefreshEpoch}
            backgroundRevalidateOnMount={backgroundRevalidateOnMount}
            skipOffsetZeroHeadReplace={skipOffsetZeroHeadReplace}
            continuousCycling={continuousCycling}
            enableMountedPrune={enableMountedPrune}
            onCycleWrap={onCycleWrap}
            listReplaceRevision={listReplaceRevision}
            listReplaceItems={listReplaceItems}
            listReplaceBackendOffset={listReplaceBackendOffset}
            listReplaceCount={listReplaceCount}
            listReplaceCountIsAuthoritative={listReplaceCountIsAuthoritative}
            enableVirtualScrolling={false} // Disable for now, can enable later
            bufferSize="adaptive"
            enableLazyLoading={true}
            scrollRootRef={scrollRootRef}
            scrollRootToken={scrollRootToken}
            enableScrollStopDetection={true}
            loading={loading}
            loadingComponent={<PostSkeleton />}
            emptyMessage={verticalEmptyMessage}
            emptySurface={filterEmptySurface}
            exhaustedSurface={filterExhaustedSurface}
            pageSize={HOME_FEED_FIRST_PAGE} // Matches Home vertical dataCache.generateFeedKey first-page limit
          />
        </HomeFeedHostVisibleProvider>

        {/* Show fallback posts when tag filters are active */}
        {showTagFallback && selectedTags.length > 0 && (
          <>
            <div className="text-[var(--text)]/80 text-sm font-medium mt-4 mb-2">
              Other posts:
            </div>
            {tagFallbackLoading &&
              Array.from({ length: 2 }).map((_, i) => (
                <PostSkeleton key={`fallback-sk-${i}`} />
              ))}
            {tagFallbackItems.map((p: FeedItem) => (
              <Post
                key={`fallback-${p.id}`}
                postId={p.id}
                caption={p.caption ?? null}
                createdAt={p.created_at}
                authorId={p.author_id}
                author={p.author}
                type={p.type}
                isAnonymous={p.is_anonymous || false}
                anonymousName={p.anonymous_name}
                anonymousAvatar={p.anonymous_avatar}
                selectedDates={p.selected_dates}
                post={p}
                matchedScheduleDayKey={matchedScheduleDayKeyFor(p)}
                batchedData={batchedData}
                slideshowHostVisible={isVisible}
                isOwner={authUserId != null && authUserId === p.author_id}
                publishedListOrigin="feed"
        listVideoHostId={PUBLISHED_LIST_VIDEO_HOST.home}
              />
            ))}
          </>
        )}
      </div>
      </HomeMinimalPresentationProvider>
    );
  }

  // Legacy mode: use items prop (backward compatibility)
  if (shouldShowEmptyState) {
    return (
      <div className="text-[var(--text)]/70 text-sm px-1.5 py-4">
        {hasActiveFilters ? (
          <>
            <div className="font-medium mb-1">Oops, sorry!</div>
            <div>No posts match your current filters.</div>
          </>
        ) : (
          "No posts to show right now."
        )}
      </div>
    );
  }

  return (
    <HomeMinimalPresentationProvider>
    <div ref={containerRef} className="flex flex-col w-full px-1.5 gap-4 mt-3">
      {/* Show skeleton only when no posts are available yet */}
      {loading &&
        displayItems.length === 0 &&
        Array.from({ length: 3 }).map((_, i) => (
          <PostSkeleton key={`sk-${i}`} />
        ))}

      {/* Show "no matches" message when we have tag filters but no results, but have fallback */}
      {!loading &&
        selectedTags.length > 0 &&
        displayItems.length === 0 &&
        showTagFallback && (
          <div className="text-[var(--text)]/70 text-sm py-4">
            <div className="font-medium mb-1">Oops, sorry!</div>
            <div>No posts match your current tag filters.</div>
          </div>
        )}

      {/* Show main results if we have them - show appropriate items based on viewMode */}
      {displayItems.map((p: FeedItem, idx: number) => (
        <React.Fragment key={p.id}>
          <Post
            postId={p.id}
            caption={p.caption ?? null}
            createdAt={p.created_at}
            authorId={p.author_id}
            author={p.author}
            type={p.type}
            isAnonymous={p.is_anonymous || false}
            anonymousName={p.anonymous_name}
            anonymousAvatar={p.anonymous_avatar}
            selectedDates={p.selected_dates}
            post={p}
            matchedScheduleDayKey={matchedScheduleDayKeyFor(p)}
            batchedData={batchedData}
            slideshowHostVisible={isVisible}
            isOwner={authUserId != null && authUserId === p.author_id}
            publishedListOrigin="feed"
        listVideoHostId={PUBLISHED_LIST_VIDEO_HOST.home}
          />

          {/* Inject horizontal rail every 8 posts - Legacy mode (not used when useProgressiveFeed=true) */}
          {(idx + 1) % INJECT_EVERY === 0 &&
            !suppressBrowseRails &&
            !explicitContentFilters && (
              <>
                {/* Add spacing and separator line */}
                <div className="mt-6 mb-4">
                  <div className="h-px bg-[var(--border)]/100 mb-4" />
                  <div className="text-[var(--text)]/90 text-sm font-medium">
                    Discover More
                  </div>
                </div>
                {railsOff ? (
                  <HomeEventRailPlaceholder variant="injected" />
                ) : (
                <HomeHangoutSection
                  items={EMPTY_INJECTED_RAIL_ITEMS}
                  loading={false}
                  batchedData={batchedData}
                  useProgressiveLoading={true}
                  isVisible={isVisible}
                  tabId={tabId}
                  loadItems={railLoadItems}
                  initialItems={EMPTY_INJECTED_RAIL_ITEMS}
                  getCachedItems={injectedRailGetCachedItems}
                  setCachedItems={injectedRailSetCachedItems}
                />
                )}
              </>
            )}
        </React.Fragment>
      ))}

      {/* Show loading skeletons for pagination */}
      {loadingMore &&
        Array.from({ length: 2 }).map((_, i) => (
          <PostSkeleton key={`loading-more-${i}`} />
        ))}

      {/* Show fallback posts when tag filters are active */}
      {showTagFallback && selectedTags.length > 0 && (
        <>
          {/* Section header for fallback posts */}
          <div className="text-[var(--text)]/80 text-sm font-medium mt-4 mb-2">
            {displayItems.length === 0
              ? "Here are some other posts you might like:"
              : "Other posts:"}
          </div>

          {/* Loading state for fallback */}
          {tagFallbackLoading &&
            Array.from({ length: 2 }).map((_, i) => (
              <PostSkeleton key={`fallback-sk-${i}`} />
            ))}

          {/* Fallback posts - UNIFIED: now showing both types */}
          {fallbackItems.map((p: FeedItem, idx: number) => (
            <React.Fragment key={`fallback-${p.id}`}>
              <Post
                postId={p.id}
                caption={p.caption ?? null}
                createdAt={p.created_at}
                authorId={p.author_id}
                author={p.author}
                type={p.type}
                isAnonymous={p.is_anonymous || false}
                anonymousName={p.anonymous_name}
                anonymousAvatar={p.anonymous_avatar}
                selectedDates={p.selected_dates}
                post={p}
                matchedScheduleDayKey={matchedScheduleDayKeyFor(p)}
                batchedData={batchedData}
                slideshowHostVisible={isVisible}
                isOwner={authUserId != null && authUserId === p.author_id}
                publishedListOrigin="feed"
        listVideoHostId={PUBLISHED_LIST_VIDEO_HOST.home}
              />
            </React.Fragment>
          ))}
        </>
      )}
    </div>
    </HomeMinimalPresentationProvider>
  );
}
