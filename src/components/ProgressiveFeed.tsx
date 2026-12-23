/**
 * [OPTIMIZATION: Phase 2 - Progressive Rendering]
 *
 * Progressive Feed Component
 *
 * Renders items one-by-one as they become available, with intelligent caching,
 * virtual scrolling, scroll stop detection, and mobile optimizations.
 *
 * Features:
 * - Shows first item from cache immediately
 * - Streams remaining items one-by-one
 * - Stops loading when user stops scrolling
 * - Virtual scrolling for long lists
 * - Mobile-optimized buffers
 * - Integrates with batching
 */

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  useSyncExternalStore,
  startTransition,
} from "react";
import { useStaleWhileRevalidate } from "../hooks/useStaleWhileRevalidate";
import { useVirtualScrolling } from "../hooks/useVirtualScrolling";
import { useAdaptiveBuffer } from "../hooks/useAdaptiveBuffer";
import { isPWA } from "../lib/pwaDetection";
import { useConnectionAware } from "../hooks/useConnectionAware";
import {
  type OffsetAwareLoadResult,
  normalizeLoadResult,
} from "../lib/offsetAwareLoader";
import { caughtUpFooterVisible } from "../lib/requestOutcome";
import {
  internationalDiscoveryClosed,
  subscribeInternationalDiscoveryClosed,
} from "../lib/discoveryRequest";
import {
  nextCollectionWindow,
  shouldRequestCollectionReconcile,
  type CollectionMembership,
} from "../lib/collectionMembership";
import { getSessionGeneration, sessionStillOwns } from "../lib/sessionOwnership";
import {
  IOS_STABILITY_DIAGNOSTICS_ENABLED,
  getAppliedIsolationMode,
  isMinimalMediaIsolationMode,
  isStagedAppendIsolationMode,
  isolationModeReady,
  noteFeedPopulationSnapshot,
  noteFeedStability,
  onIsolationModeReady,
  sampleMountedMedia,
} from "../lib/iosStabilityDiagnostics";
import {
  listItemPresentationClass,
  listWrapperUsesRestingTransform,
} from "../lib/listItemPresentationClass";
import { observeFeedItemIntrinsicHeights } from "../lib/feedItemOffscreenRendering";
import { inferHasMoreAfterPage } from "../lib/homeFeedPagination";
import {
  getHomeFeedItemPresentationKey,
  pruneMountedHomeFeedItems,
  HOME_FEED_CYCLE_MAX_SCAN_PAGES,
  HOME_FEED_CYCLE_MAX_WRAPS_PER_LOAD,
  type WithHomeFeedPresentationKey,
} from "../lib/homeFeedCycle";
import {
  filteredEmptyScanNeedsUserResume,
  shouldContinueFilteredEmptyScan,
  shouldPauseFeedLookahead,
  shouldReplaceCancelledOwnedLoad,
  shouldReplaceTimedOutFeedLoad,
  shouldRetryOwnedFeedLoad,
} from "../lib/homeFeedDelivery";
import {
  HOME_FEED_MAX_MOUNTED_ITEMS,
  HOME_FEED_PRUNE_TO_ITEMS,
} from "../lib/homeFeedConstants";
import { noteFeedHasMoreTransition } from "../lib/feedStopDiagnostics";
import {
  PROGRESSIVE_FEED_PREFETCH_PX,
  isPaneNearScrollEnd,
  isSentinelNearScrollViewport,
} from "../lib/progressiveFeedNearEnd";

/** Use a pane root only when that element actually owns vertical scrolling. */
function progressiveFeedScrollRoot(
  ref: React.RefObject<HTMLElement | null> | undefined,
): HTMLElement | null {
  const el = ref?.current ?? null;
  if (!(el instanceof HTMLElement)) return null;
  if (el.getAttribute("data-home-scroll-owner") === "document") return null;
  const overflowY = window.getComputedStyle(el).overflowY;
  if (overflowY !== "auto" && overflowY !== "scroll") return null;
  return el;
}
import { onPostChanged, onPostDeleted } from "../lib/postEvents";
import { onBlockStatusChanged } from "../lib/blockStatusCache";
import { applyPostPatch, preserveViewerLocalFeedFields } from "../lib/applyPostPatch";
import { applyPendingPostPatchesToItems } from "../lib/pendingPostPatches";
import {
  clearHiddenEngagementPending,
  createHiddenEngagementPendingMap,
  deleteHiddenEngagementPendingByAuthor,
  deleteHiddenEngagementPendingPost,
  dropHiddenEngagementPendingForIds,
  enqueueHiddenEngagementPatch,
  flushHiddenEngagementPatchesToItems,
  isEngagementOnlyPostPatch,
} from "../lib/hiddenFeedEngagementPatches";
import {
  onProfileAuthorDisplayUpdated,
  patchPostAuthorForProfileUpdate,
} from "../lib/profileAuthorSync";
import { getPostDeleteExitDurationMs } from "../lib/postDeleteExitAnimation";
import { logFetchStart } from "../lib/tabVisibilityDebug";
import { batchFetchActivitiesForPosts } from "../api/services/activitiesBatch";
import FeedLoadErrorState from "./ui/FeedLoadErrorState";
import {
  getProgressiveFeedErrorCopy,
  isBrowserOffline,
  shouldSurfaceFeedLoadError,
} from "../lib/progressiveFeedErrorCopy";
import {
  claimFeedLoadingLease,
  clearFeedLoadingLease,
  createFeedLoadingLease,
  expireFeedLoadingLease,
  loadGenerationStillOwns,
  releaseFeedLoadingLeaseIfOwner,
  shouldBlockOffsetZeroLoadMore,
} from "../lib/homeFeedRecovery";
import {
  PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX,
  shouldShowProgressiveFeedNoGrowthRetryFooter,
  shouldShowProgressiveFeedPaginationFooter,
  shouldShowProgressiveFeedPendingSkeletons,
} from "../lib/progressiveFeedPaginationFooter";
import {
  continuationScrollAdjustment,
  continuationSkeletonTailPx,
} from "../lib/continuationScrollAnchor";
import {
  canProgressiveFeedObserverLoadMore,
  canProgressiveFeedRearmNearEnd,
} from "../lib/progressiveFeedSoftRefreshPriority";
import { getProgressiveFeedLoadMoreLoadingBlock } from "../lib/progressiveFeedLoadMoreGate";
import {
  claimInFlightOffset,
  createInFlightOffsetOwners,
  planLoadMoreTimeoutCleanup,
  releaseInFlightOffsetIfOwner,
} from "../lib/progressiveFeedInFlightOwnership";
import {
  allocateEchoFeedLoadAttemptId,
  computeEchoFeedFooterState,
  echoDebugClearPageAppendPending,
  echoDebugNote,
  echoDebugNoteFooter,
  echoDebugNoteFooterSkeleton,
  echoDebugNotePageAppendCommit,
  echoDebugNotePageAppendPaint,
  echoDebugNotePageAppendPending,
  echoDebugNotePageMediaSample,
  registerEchoFeedDebug,
} from "../lib/echoFeedDebug";
import {
  HOME_FEED_STAGED_FRAME_BOUNDARIES,
  HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES,
  type HomeFeedStagedPendingCommit,
  isHomeFeedStagedPresentationEnabled,
  isTabActivationWorkReady,
  planHomeFeedContinuationAppendChunks,
  planHomeFeedPresentationChunks,
  scheduleAfterAnimationFrames,
  armStagedPresentationFinalEpoch,
  beginStagedPresentationSettlement,
  consumeStagedPresentationSettlement,
  shouldApplyStagedItemsAppend,
  shouldUseHomeFeedStagedPresentation,
  sliceItemsIntoPresentationChunks,
  takeStagedCommitsReadyForReactCommit,
  type StagedPresentationSettlement,
} from "../lib/progressiveFeedStagedPresentation";
import {
  tabTransitionNoteContentVisible,
  type TabTransitionDest,
} from "../lib/tabTransitionDebug";
import {
  getPublishedMediaCache,
  publishedMediaViewerKey,
} from "../lib/publishedMedia/publishedMediaCache";

/** TEMP — paste target post UUID; remove after RSVP feed diagnosis */
const DEBUG_RSVP_POST_ID = "";

function debugRsvpFreshFetch<T extends { id: string }>(
  fetchedItems: T[],
  ctx: string
) {
  if (!DEBUG_RSVP_POST_ID) return;
  const h = fetchedItems.find((i) => i.id === DEBUG_RSVP_POST_ID);
  if (!h) return;
  const row = h as Record<string, unknown>;
  console.log("RSVP DEBUG fresh fetch hit", {
    id: h.id,
    rsvp_capacity: row.rsvp_capacity,
    typeof_rsvp_capacity: typeof row.rsvp_capacity,
    ctx,
  });
}

function debugRsvpMerged<T extends { id: string }>(
  merged: T[],
  ctx: string,
  extra?: Record<string, unknown>
) {
  if (!DEBUG_RSVP_POST_ID) return;
  const h = merged.find((i) => i.id === DEBUG_RSVP_POST_ID);
  if (!h) return;
  const row = h as Record<string, unknown>;
  console.log("RSVP DEBUG merged feed state", {
    id: h.id,
    rsvp_capacity: row.rsvp_capacity,
    typeof_rsvp_capacity: typeof row.rsvp_capacity,
    ctx,
    ...extra,
  });
}

/** Draft rows prepend on Created offset 0; backend offset excludes them */
function isDraftLikeFeedRow<T extends { id: string }>(row: T): boolean {
  return Boolean((row as { isDraft?: boolean }).isDraft);
}

export interface ProgressiveFeedProps<T> {
  // Data loading
  // Supports both old format (Promise<T[]>) and new format (Promise<OffsetAwareLoadResult<T>>)
  loadItems: (
    offset: number,
    limit: number
  ) => Promise<T[] | OffsetAwareLoadResult<T>>;
  renderItem: (item: T, index: number) => React.ReactNode;

  // Initial data (for immediate display)
  initialItems?: T[];

  // Caching
  cacheKey?: string;
  getCachedItems?: () => T[] | null;
  setCachedItems?: (items: T[]) => void;

  // Virtual scrolling
  enableVirtualScrolling?: boolean;
  itemHeight?: number; // Required if virtual scrolling enabled
  bufferSize?: number | "adaptive"; // "adaptive" uses connection + mobile detection

  // Lazy loading
  enableLazyLoading?: boolean;
  loadMoreThreshold?: number; // Pixels from bottom to trigger load (default: 200px)

  // [STEP 2] Scroll stop detection removed - caused IO disconnect and "skeleton until scroll" behavior
  /** @deprecated Ignored - scroll stop detection removed */
  enableScrollStopDetection?: boolean;
  /** @deprecated Ignored - scroll stop detection removed */
  scrollStopDelay?: number;

  // Loading states
  loading?: boolean;
  error?: string | null;
  /**
   * Home vertical feed uses classified empty-state copy.
   * Other callers keep the historical shared copy.
   */
  errorPresentation?: "default" | "home";
  /**
   * Home-only automatic recovery cycle. Profile and other feeds omit this.
   * Manual Retry does not go through this epoch.
   */
  homeRecoveryEpoch?: number;
  emptyMessage?: string;
  /** Optional zero-results surface; defaults to `emptyMessage`. */
  emptySurface?: React.ReactNode;
  /** Optional exhausted surface; defaults to the All-feed caught-up copy. */
  exhaustedSurface?: React.ReactNode;

  // Loading skeleton component
  loadingComponent?: React.ReactNode;

  // Orientation
  orientation?: "vertical" | "horizontal";

  // Container. When set, this element is also the feed root.
  containerRef?: React.RefObject<HTMLElement>;
  /**
   * Ancestor that actually scrolls, when it is not the feed root.
   * Home passes the retained pane. Omitted feeds keep the viewport root.
   */
  scrollRootRef?: React.RefObject<HTMLElement | null>;
  /** Changes once the scroll root element exists, so the listener can bind. */
  scrollRootToken?: number;

  // Options
  pageSize?: number; // Items to load per page (default: 6)
  maxItems?: number; // Maximum items to load (0 = unlimited)
  isVisible?: boolean; // Default: true (backward compatible) - gates auto-load when hidden
  /**
   * P0: abort the underlying feed RPC for this offset/limit after a load timeout
   * (or hide) so retries do not await a hung in-flight promise.
   */
  cancelInFlightLoadItems?: (offset: number, limit: number) => void;
  /** [PROFILE] Bump to refetch first page without remounting — see soft-refresh effect */
  softRefreshEpoch?: number;
  /** Home: after cache/initialItems hydrate, refetch offset 0 in background (once per mount) */
  backgroundRevalidateOnMount?: boolean;
  /**
   * Phase 2B.2A: skip offset-0 head restack (native resume / mount revalidate)
   * after an explicit unseen-first replacement in the current cycle.
   */
  skipOffsetZeroHeadReplace?: boolean;
  /**
   * Phase 2B.2B: true default All continuous cycling — wrap at exhaustion,
   * presentation-key append dedupe, front prune, suppress caught-up end state.
   */
  continuousCycling?: boolean;
  /**
   * P3B: front-prune mounted list (90→75) + scroll-height compensation.
   * Defaults to `continuousCycling` so default-All behavior is unchanged.
   * Filtered/search Home can enable prune without cycle wrap.
   * Pagination offsets stay on backend consumedOffset — not mounted length.
   */
  enableMountedPrune?: boolean;
  /**
   * Called when continuous cycling hits genuine exhaustion. Should start the
   * next cycle and return its first page (or null/empty to stop safely).
   */
  onCycleWrap?: (
    limit: number
  ) => Promise<T[] | OffsetAwareLoadResult<T> | null>;

  /** Telemetry for targeted flows (Created tab publish refresh) */
  onSoftRefreshStart?: () => void;
  onSoftRefreshDone?: (args: {
    returnedCount: number;
    firstPostId: string | null;
  }) => void;

  /** Bump with items to prepend at head (deduped by id); does not call loadItems */
  externalPrependRevision?: number;
  externalPrependItems?: T[];

  /** Bump to replace in-place by id (silent reconcile) */
  externalReplaceRevision?: number;
  externalReplaceItem?: T | null;

  /** Bump to remove a post by id (e.g. ownership left Created tab) */
  externalRemoveRevision?: number;
  externalRemovePostId?: string | null;

  /**
   * Saved membership. Hidden feeds do not fetch. A visible feed replaces the
   * loaded window from one authoritative request.
   */
  collectionMembership?: CollectionMembership | null;
  onCollectionReconciled?: (revision: number, items: T[]) => void;
  onCollectionReconcileFailed?: (revision: number) => void;
  /** Confirmed empty collection. Do not refetch until membership changes. */
  settledEmptyCollection?: boolean;

  /**
   * Phase 2B.2A: replace the entire visible list (Home-tab / pull unseen page).
   * Does not append onto the previous page.
   */
  listReplaceRevision?: number;
  listReplaceItems?: T[];
  listReplaceBackendOffset?: number;
  listReplaceCount?: number;
  listReplaceCountIsAuthoritative?: boolean;

  /**
   * Own Profile Created publish return: merged cache rows + locally built new post (+ drafts).
   * Skips immediate `loadItems(0)`, mount cache hydrate, sentinel load-more, and keeps `hasMore` false until remount/manual refresh bumps the feed key / soft refresh epoch.
   */
  authoritativeHydratedSeed?: T[];

  tabId?: string;
}

/**
 * Progressive Feed Component
 *
 * @example
 * ```tsx
 * <ProgressiveFeed
 *   loadItems={(offset, limit) => getPublicFeed({ offset, limit })}
 *   renderItem={(post, index) => <Post key={post.id} {...post} />}
 *   initialItems={cachedPosts}
 *   getCachedItems={() => getCachedFeed()}
 *   setCachedItems={(posts) => setCachedFeed(posts)}
 *   batchedData={batchedData}
 *   enableVirtualScrolling={true}
 *   itemHeight={400}
 *   bufferSize="adaptive"
 *   enableScrollStopDetection={true}
 * />
 * ```
 */
function ContinuationFooterWindow({
  children,
}: {
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const first = el.children[0];
      const second = el.children[1];
      if (!(first instanceof HTMLElement) || !(second instanceof HTMLElement)) return;
      const visibleSecond =
        second.offsetHeight - continuationSkeletonTailPx(second.offsetHeight);
      const windowHeight = first.offsetHeight + visibleSecond;
      if (windowHeight > 0) el.style.height = `${windowHeight}px`;
      const pane = el.closest("[data-tab]");
      const paneOwnsScroll =
        pane instanceof HTMLElement &&
        (getComputedStyle(pane).overflowY === "auto" ||
          getComputedStyle(pane).overflowY === "scroll");
      const margin = parseFloat(el.style.marginBottom || "0") || 0;
      const footerBottom = paneOwnsScroll
        ? el.getBoundingClientRect().bottom -
          pane.getBoundingClientRect().top +
          pane.scrollTop
        : el.getBoundingClientRect().bottom + window.scrollY;
      const gapNow =
        (paneOwnsScroll
          ? pane.scrollHeight
          : document.documentElement.scrollHeight) - footerBottom;
      const desired = Math.round(margin - gapNow);
      el.style.marginBottom = desired < -1 ? `${desired}px` : "";
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      data-pf-pagination-skeleton="extent"
      style={{ overflow: "hidden", overflowAnchor: "none" }}
    >
      {children}
    </div>
  );
}

export default function ProgressiveFeed<T extends { id: string; author_id?: string | null }>({
  loadItems,
  renderItem,
  initialItems,
  cacheKey,
  getCachedItems,
  setCachedItems,
  enableVirtualScrolling = false,
  itemHeight = 400,
  bufferSize = "adaptive",
  enableLazyLoading = true,
  loadMoreThreshold = 200,
  enableScrollStopDetection: _enableScrollStopDetection = undefined, // [STEP 2] Ignored - removed
  scrollStopDelay: _scrollStopDelay = undefined, // [STEP 2] Ignored - removed
  loading: externalLoading = false,
  error: externalError = null,
  errorPresentation = "default",
  homeRecoveryEpoch = 0,
  emptyMessage = "No items to display",
  emptySurface,
  exhaustedSurface,
  loadingComponent,
  orientation = "vertical",
  containerRef: externalContainerRef,
  scrollRootRef,
  scrollRootToken = 0,
  pageSize = 1, // Default: load one item at a time for true progressive loading
  maxItems = 0,
  isVisible = true, // [STEP 1] Default: true for backward compatibility
  cancelInFlightLoadItems,
  tabId = "unknown",
  softRefreshEpoch,
  backgroundRevalidateOnMount = false,
  skipOffsetZeroHeadReplace = false,
  continuousCycling = false,
  enableMountedPrune,
  onCycleWrap,
  onSoftRefreshStart,
  onSoftRefreshDone,
  externalPrependRevision = 0,
  externalPrependItems,
  externalReplaceRevision = 0,
  externalReplaceItem = null,
  externalRemoveRevision = 0,
  externalRemovePostId = null,
  collectionMembership = null,
  onCollectionReconciled,
  onCollectionReconcileFailed,
  settledEmptyCollection = false,
  listReplaceRevision = 0,
  listReplaceItems,
  listReplaceBackendOffset,
  listReplaceCount,
  listReplaceCountIsAuthoritative,
  authoritativeHydratedSeed,
}: ProgressiveFeedProps<T>) {
  // Mounted DOM prune is independent of cycle wrap (onCycleWrap + continuousCycling).
  const shouldPruneMounted =
    enableMountedPrune !== undefined ? enableMountedPrune : continuousCycling;

  // PWA detection: Use centralized utility
  const isPWAValue = (() => {
    try {
      return isPWA();
    } catch {
      // Fallback if module not available
      return (
        typeof window !== "undefined" &&
        (window.matchMedia("(display-mode: standalone)").matches ||
          (window.navigator as any).standalone === true ||
          document.referrer.includes("android-app://"))
      );
    }
  })();
  /**
   * Calculate initial load size - fixed at 15 items (egress reduction)
   */
  const calculateInitialLoadSize = useCallback((): number => {
    return 15; // Fixed: load 15 items initially for fewer RPCs
  }, []);

  // Bootstrap: authoritative publish seed wins on first snapshot, then `initialItems`;
  // ref freezes after first assignment (same intent as the old empty-deps `initialItems` memo).
  const authoritativeSeedUsedRef = useRef(
    Boolean(authoritativeHydratedSeed?.length)
  );
  const initialBootstrapSnapshotRef = useRef<T[] | null>(null);
  if (initialBootstrapSnapshotRef.current === null) {
    let rows: T[] = [];
    if (authoritativeHydratedSeed?.length) {
      rows = Array.from(
        new Map(authoritativeHydratedSeed.map((item) => [item.id, item])).values()
      );
    } else if (initialItems?.length) {
      rows = Array.from(
        new Map(initialItems.map((item) => [item.id, item])).values()
      );
    }
    if (rows.length > 0) {
      rows = applyPendingPostPatchesToItems(
        rows as Array<Record<string, unknown> & { id?: string }>
      ) as T[];
    }
    initialBootstrapSnapshotRef.current = rows;
  }
  const initialItemsArray = initialBootstrapSnapshotRef.current!;

  const initialPublishedBootstrapOffset = initialItemsArray.filter(
    (r) => !isDraftLikeFeedRow(r)
  ).length;

  const initialOffset = initialPublishedBootstrapOffset;

  // Internal state
  const [items, setItems] = useState<T[]>(initialItemsArray);
  const internationalClosed = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    internationalDiscoveryClosed,
    () => false
  );
  /** Rows mid–exit animation (fade/slide) before removal from `items`. */
  const [exitingPostIds, setExitingPostIds] = useState(() => new Set<string>());
  const deleteExitTimersRef = useRef<Map<string, number>>(new Map());
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(
    () => !Boolean(authoritativeHydratedSeed?.length)
  );
  /**
   * H2: visual latch that more content is expected. Not proof of an in-flight RPC.
   * Survives empty-display chain gaps where isLoadingMore briefly clears.
   */
  const [expectingPage, setExpectingPage] = useState(false);
  const expectingPageRef = useRef(false);
  /**
   * Empty-display chain budget spent while hasMore — show recoverable retry,
   * not an infinite skeleton or false "caught up".
   */
  const [noGrowthBlocked, setNoGrowthBlocked] = useState(false);
  const noGrowthBlockedRef = useRef(false);
  const [error, setError] = useState<unknown>(externalError);

  const setNoGrowthBlockedState = useCallback((next: boolean) => {
    noGrowthBlockedRef.current = next;
    setNoGrowthBlocked((prev) => (prev === next ? prev : next));
  }, []);

  /**
   * When false and items are empty (no error), we are still awaiting the first cache hydrate or
   * initial-load response for this mount. Prevents perpetual "loading" that blocked emptyMessage / black feed.
   */
  const [
    emptySurfaceAwaitingInitialResponse,
    setEmptySurfaceAwaitingInitialResponse,
  ] = useState(() => initialItemsArray.length === 0);

  // Refs
  const internalContainerRef = useRef<HTMLDivElement>(null);
  const containerRef = externalContainerRef || internalContainerRef;
  const sentinelRef = useRef<HTMLDivElement>(null);
  /**
   * Bumped when the pagination sentinel DOM node attaches (or is replaced).
   * Lets the IO effect re-run after bootstrap early-return trees that had no sentinel
   * even when hasMore/isVisible deps are unchanged.
   */
  const [sentinelEpoch, setSentinelEpoch] = useState(0);
  const loadingRef = useRef(false);
  /** S2R-C: generation that currently owns loadingRef / isLoadingMore. */
  const loadingLeaseRef = useRef(createFeedLoadingLease());
  const offsetRef = useRef(initialPublishedBootstrapOffset); // Backend offset excludes drafts on Created tab
  /** Offset of the RPC the active attempt is awaiting. Timeout cancel uses this. */
  const activeRequestOffsetRef = useRef(0);
  /** Hung replacements started after a deadline. Reset when a page delivers rows. */
  const consecutiveTimeoutsRef = useRef(0);
  const initialLoadCompleteRef = useRef(false); // Track if initial load has completed
  const initialLoadRunCountRef = useRef(0);
  const initialLoadGuardRef = useRef(false);
  const initialCancellationReplacementsRef = useRef(0);

  // [FIX] Track current items via ref for cache updates
  // This avoids calling setCachedItems inside setItems callback (causes infinite loops)
  const itemsRef = useRef<T[]>(initialItemsArray);

  /** Persist patched bootstrap rows (e.g. pending admin edit patch) into parent cache. */
  useLayoutEffect(() => {
    if (initialItemsArray.length > 0 && setCachedItems) {
      setCachedItems(initialItemsArray);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [STEP 1] New refs for visibility gating and deduplication
  // [FIX C] Track in-flight offsets with pageSize to prevent duplicate requests
  /** Dedupe key → request generation that owns the pin (Phase 2B). */
  const inFlightOffsetsRef = useRef(createInFlightOffsetOwners());
  // Stable instance id (also used by DEV __echoDebug registry).
  const logIdRef = useRef<string>(
    `PF-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const logId = logIdRef.current;
  const bindSentinelNode = useCallback(
    (el: HTMLDivElement | null) => {
      const prev = sentinelRef.current;
      sentinelRef.current = el;
      if (el && el !== prev) {
        setSentinelEpoch((n) => n + 1);
        echoDebugNote("sentinel_attached", { epochBump: true }, logId);
      }
    },
    [logId]
  );
  /** Bumped when a load starts so a superseded abort cannot paint an error. */
  const loadGenerationRef = useRef(0);
  const consumedRecoveryEpochRef = useRef(0);
  // [FIX B] Use refs for stable dependencies in loadMore
  const hasMoreRef = useRef(!Boolean(authoritativeHydratedSeed?.length));
  const hasMorePrevRef = useRef<boolean | null>(null);
  const setExpectingPageLatch = useCallback((next: boolean) => {
    expectingPageRef.current = next;
    setExpectingPage((prev) => (prev === next ? prev : next));
  }, []);

  const commitHasMore = useCallback(
    (next: boolean) => {
      hasMoreRef.current = next;
      setHasMore(next);
      if (!next) {
        expectingPageRef.current = false;
        setExpectingPage(false);
        setNoGrowthBlockedState(false);
      }
    },
    [setNoGrowthBlockedState]
  );

  const emitFeedStopDiag = useCallback(
    (
      nextHasMore: boolean,
      args: {
        requestedOffset: number;
        requestedLimit: number;
        postsLength: number;
        count: number | null | undefined;
        countIsAuthoritative?: boolean;
        consumedOffsetThisPage: number;
        nextOffset: number;
        __feedDiag?: OffsetAwareLoadResult<T>["__feedDiag"];
        personalizationInputCount?: number | null;
        personalizationOutputCount?: number | null;
      }
    ) => {
      const prev = hasMorePrevRef.current;
      echoLastPageConsumedRef.current = args.consumedOffsetThisPage;
      echoLastPageDeliveredRef.current = args.postsLength;
      echoLastBackendCountRef.current =
        typeof args.count === "number" ? args.count : null;
      echoLastBackendCountAuthRef.current =
        args.countIsAuthoritative ??
        (typeof args.count === "number" ? true : null);
      noteFeedHasMoreTransition(prev, nextHasMore, {
        requestedOffset: args.requestedOffset,
        requestedLimit: args.requestedLimit,
        postsLength: args.postsLength,
        count: args.count,
        countIsAuthoritative: args.countIsAuthoritative,
        countSource: args.__feedDiag?.countSource,
        consumedOffsetThisPage: args.consumedOffsetThisPage,
        nextOffset: args.nextOffset,
        inferredHasMore: nextHasMore,
        responseSource: args.__feedDiag?.responseSource ?? "unknown",
        rpcError: args.__feedDiag?.rpcError ?? null,
        elapsedMs: args.__feedDiag?.elapsedMs ?? null,
        personalizationInputCount:
          args.personalizationInputCount ??
          args.__feedDiag?.personalizationInputCount ??
          null,
        personalizationOutputCount:
          args.personalizationOutputCount ??
          args.__feedDiag?.personalizationOutputCount ??
          null,
      });
      if (prev === true && nextHasMore === false) {
        echoDebugNote(
          "exhaustion",
          {
            nextOffset: args.nextOffset,
            count: args.count ?? null,
            consumedOffsetThisPage: args.consumedOffsetThisPage,
            postsLength: args.postsLength,
          },
          logId
        );
      }
      hasMorePrevRef.current = nextHasMore;
    },
    [logId]
  );
  const isVisibleRef = useRef(isVisible ?? true);
  /**
   * N3a: nonessential work (IO pagination, soft refresh, staged pumps) may run
   * only when ready. Initial visible mount starts ready; hidden→visible waits
   * for a double-rAF gate so the retained shell can paint first.
   */
  const activationReadyRef = useRef(isVisible ?? true);
  const activationEpochRef = useRef(0);
  const cancelActivationGateRef = useRef<(() => void) | null>(null);
  /** Bumps when the activation gate opens so soft-refresh / resume effects re-check. */
  const [activationResumeEpoch, setActivationResumeEpoch] = useState(0);
  /** Engagement-only post:changed patches while Home tab is hidden (persistent tabs). */
  const hiddenEngagementPendingRef = useRef(createHiddenEngagementPendingMap());
  const hiddenEngagementSeqRef = useRef(0);
  const wasVisibleForEngagementRef = useRef(isVisible ?? true);
  const wasVisibleForMembershipRef = useRef(isVisible ?? true);
  const collectionMembershipRef = useRef(collectionMembership);
  collectionMembershipRef.current = collectionMembership;
  const settledEmptyCollectionRef = useRef(settledEmptyCollection);
  settledEmptyCollectionRef.current = settledEmptyCollection;
  const onCollectionReconciledRef = useRef(onCollectionReconciled);
  onCollectionReconciledRef.current = onCollectionReconciled;
  const onCollectionReconcileFailedRef = useRef(onCollectionReconcileFailed);
  onCollectionReconcileFailedRef.current = onCollectionReconcileFailed;
  // [FIX A] Store observer in ref for proper cleanup
  const observerRef = useRef<IntersectionObserver | null>(null);

  const [internalSoftEpoch, setInternalSoftEpoch] = useState(0);
  const mergedSoftRefreshEpoch = Math.max(
    softRefreshEpoch ?? 0,
    internalSoftEpoch
  );
  /** Latest epoch deemed satisfied by initial load / cache hydrate or a completed soft refresh */
  const softBaselineEpochRef = useRef<number>(0);
  const softBaselineCapturedRef = useRef(false);
  const softRefreshInFlightRef = useRef(false);
  /** Soft-refresh lease timeout — cleared on logical abandon so it cannot cancel offset-0. */
  const softTimeoutIdRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** DEV diagnostics — timestamps / last page (refs only; no render). */
  const echoLastObserverAtRef = useRef<number | null>(null);
  const echoLastRearmAtRef = useRef<number | null>(null);
  const echoLastPageConsumedRef = useRef<number | null>(null);
  const echoLastPageDeliveredRef = useRef<number | null>(null);
  const echoLastBackendCountRef = useRef<number | null>(null);
  const echoLastBackendCountAuthRef = useRef<boolean | null>(null);
  /**
   * DEV stall timeline: attemptId handed from IO / empty-chain into loadMore.
   * Observation only — never consulted by pagination guards.
   */
  const pendingLoadAttemptIdRef = useRef<string | null>(null);
  /**
   * Home staged presentation: in-flight client chunks after a full page accept.
   * Blocks IO/loadMore until complete; cancelled on hide / generation bump.
   */
  const stagedPresentingRef = useRef(false);
  const stagedSessionTokenRef = useRef(0);
  const stagedRafIdsRef = useRef<number[]>([]);
  /** DEV: FIFO pending react-commit attributions for staged chunks. */
  const stagedPendingCommitsRef = useRef<HomeFeedStagedPendingCommit[]>([]);
  const stagedLastCommitLengthRef = useRef(0);
  const stagedPageAcceptedAtRef = useRef(0);
  const stagedSessionBaseLengthRef = useRef(0);
  /**
   * Bumped only when the last chunk (or a one-shot page) is scheduled.
   * The layout effect settles when this epoch commits with the items.
   */
  const presentationEpochRef = useRef(0);
  const [presentationEpoch, setPresentationEpoch] = useState(0);
  const stagedSettlementRef = useRef<
    | (StagedPresentationSettlement & {
        loadGeneration: number;
        continuation: boolean;
        onSettled: (committed: T[]) => void;
      })
    | null
  >(null);

  const lastExternalPrependRevisionAppliedRef = useRef(0);
  const lastExternalReplaceRevisionAppliedRef = useRef(0);
  const lastExternalRemoveRevisionAppliedRef = useRef(0);
  const lastListReplaceRevisionAppliedRef = useRef(0);
  /** Phase 2B.2B: apply scroll compensation once after a front prune commits. */
  const pendingPruneScrollAdjustRef = useRef<{
    scrollY: number;
    clientHeight: number;
    scrollHeight: number;
    footerHeight: number;
    removedHeight: number;
    scroller: HTMLElement | null;
  } | null>(null);

  const captureSoftBaselineEpoch = () => {
    softBaselineEpochRef.current = mergedSoftRefreshEpoch;
    softBaselineCapturedRef.current = true;
  };

  const isDraftRow = useCallback((row: T) => isDraftLikeFeedRow(row), []);

  const itemPresentationKey = useCallback(
    (item: T) =>
      getHomeFeedItemPresentationKey(
        item as WithHomeFeedPresentationKey<T>
      ),
    []
  );

  const appendUniqueByPresentationKey = useCallback(
    (prev: T[], incoming: T[]): T[] => {
      const existingKeys = new Set(prev.map((p) => itemPresentationKey(p)));
      const toAppend = incoming.filter(
        (item) => !existingKeys.has(itemPresentationKey(item))
      );
      return [...prev, ...toAppend];
    },
    [itemPresentationKey]
  );

  const applyMountedPrune = useCallback(
    (merged: T[]): T[] => {
      if (!shouldPruneMounted) return merged;
      const { items: pruned, prunedCount } = pruneMountedHomeFeedItems(merged, {
        maxMounted: HOME_FEED_MAX_MOUNTED_ITEMS,
        pruneTo: HOME_FEED_PRUNE_TO_ITEMS,
      });
      if (prunedCount > 0 && typeof window !== "undefined") {
        const root = containerRef.current;
        const pane = root?.closest("[data-tab]");
        const scroller =
          pane instanceof HTMLElement &&
          (getComputedStyle(pane).overflowY === "auto" ||
            getComputedStyle(pane).overflowY === "scroll")
            ? pane
            : null;
        const nodes = root?.querySelectorAll(
          ".feed-item-container > .feed-item",
        );
        let removedHeight = 0;
        if (nodes) {
          const count = Math.min(prunedCount, nodes.length);
          for (let i = 0; i < count; i += 1) {
            const node = nodes[i];
            if (node instanceof HTMLElement) removedHeight += node.offsetHeight;
          }
        }
        const footer = root?.querySelector("[data-pf-pagination-footer]");
        const footerHeight =
          footer instanceof HTMLElement ? footer.offsetHeight : 0;
        pendingPruneScrollAdjustRef.current = scroller
          ? {
              scrollY: scroller.scrollTop,
              clientHeight: scroller.clientHeight,
              scrollHeight: scroller.scrollHeight,
              footerHeight,
              removedHeight,
              scroller,
            }
          : {
              scrollY: window.scrollY,
              clientHeight: window.innerHeight,
              scrollHeight: document.documentElement.scrollHeight,
              footerHeight,
              removedHeight,
              scroller: null,
            };
      }
      return pruned;
    },
    [shouldPruneMounted]
  );

  const authoritativeHydrationLayoutAppliedRef = useRef(false);

  // [CHAIN] Cap chained loads per completion to avoid infinite loops
  const PREFETCH_PX = PROGRESSIVE_FEED_PREFETCH_PX;
  const MAX_CHAINED_LOADS = 1; // One chain max after a page that displayed rows
  /** Scan through unseen-filtered empty display pages while the list already has cards. */
  const MAX_EMPTY_DISPLAY_CHAINS = 4;
  const chainCountRef = useRef(0);
  /** Consecutive zero-display pages (reset when rows append). Caps near-end resume. */
  const emptyDisplayStreakRef = useRef(0);

  const mountedRef = useRef(true);
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const rafsRef = useRef<number[]>([]);

  const scheduleTimeout = useCallback(
    (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
      const id = setTimeout(fn, ms);
      timeoutsRef.current.push(id);
      return id;
    },
    []
  );
  const scheduleRaf = useCallback((fn: () => void): number => {
    const id = requestAnimationFrame(fn);
    rafsRef.current.push(id);
    return id;
  }, []);

  const cancelActivationGate = useCallback(() => {
    cancelActivationGateRef.current?.();
    cancelActivationGateRef.current = null;
  }, []);

  const scheduleBackgroundRevalidate = useCallback(() => {
    if (!backgroundRevalidateOnMount) return;
    if (authoritativeHydratedSeed?.length) return;
    if (
      !isTabActivationWorkReady({
        visible: isVisibleRef.current,
        activationReady: activationReadyRef.current,
      })
    ) {
      return;
    }
    if (!softBaselineCapturedRef.current) {
      softBaselineEpochRef.current = 0;
      softBaselineCapturedRef.current = true;
    }
    scheduleRaf(() => {
      if (
        !isTabActivationWorkReady({
          visible: isVisibleRef.current,
          activationReady: activationReadyRef.current,
        })
      ) {
        return;
      }
      setInternalSoftEpoch((prev) => (prev === 0 ? 1 : prev));
    });
  }, [backgroundRevalidateOnMount, authoritativeHydratedSeed?.length, scheduleRaf]);

  // [CHAIN] Check if sentinel is within prefetch distance of viewport bottom
  const isSentinelNearBottom = useCallback((): boolean => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return false;
    const rect = sentinel.getBoundingClientRect();
    const scroller = progressiveFeedScrollRoot(scrollRootRef);
    if (scroller) {
      const rootRect = scroller.getBoundingClientRect();
      return isSentinelNearScrollViewport({
        sentinelTop: rect.top,
        sentinelBottom: rect.bottom,
        viewportTop: rootRect.top,
        viewportBottom: rootRect.bottom,
        lookaheadPx: PREFETCH_PX,
      });
    }
    return isSentinelNearScrollViewport({
      sentinelTop: rect.top,
      sentinelBottom: rect.bottom,
      viewportTop: 0,
      viewportBottom: window.innerHeight,
      lookaheadPx: PREFETCH_PX,
    });
  }, [scrollRootRef]);

  /**
   * Sticky IO recovery: when the sentinel stays intersecting after a page settle,
   * IntersectionObserver does not re-fire. Re-observe so near-end pagination resumes
   * without a window scroll listener.
   */
  const rearmNearEndObserver = useCallback(() => {
    scheduleRaf(() => {
      scheduleRaf(() => {
        // R1A.1: soft refresh must not block rearm — loadMore abandons soft.
        if (
          !canProgressiveFeedRearmNearEnd({
            mounted: mountedRef.current,
            isVisible: isVisibleRef.current,
            hasMore: hasMoreRef.current,
            loading: loadingRef.current,
            initialLoadComplete: initialLoadCompleteRef.current,
            noGrowthBlocked: noGrowthBlockedRef.current,
            itemsLength: itemsRef.current.length,
            emptyDisplayStreak: emptyDisplayStreakRef.current,
            maxEmptyDisplayChains: MAX_EMPTY_DISPLAY_CHAINS,
          })
        ) {
          return;
        }
        const near = isSentinelNearBottom();
        if (!near) return;
        const obs = observerRef.current;
        const el = sentinelRef.current;
        if (!obs || !el) return;
        obs.unobserve(el);
        obs.observe(el);
        echoLastRearmAtRef.current =
          typeof performance !== "undefined" && typeof performance.now === "function"
            ? performance.now()
            : Date.now();
        echoDebugNote(
          "observer_rearm",
          {
            nearEnd: near,
            offset: offsetRef.current,
            softRefresh: softRefreshInFlightRef.current,
          },
          logId
        );
      });
    });
  }, [isSentinelNearBottom, scheduleRaf, logId]);

  const cancelStagedPresentation = useCallback(
    (reason: string) => {
      const wasPresenting = stagedPresentingRef.current;
      stagedSessionTokenRef.current += 1;
      stagedPresentingRef.current = false;
      if (stagedSettlementRef.current) {
        stagedSettlementRef.current.settled = true;
      }
      stagedSettlementRef.current = null;
      for (const id of stagedRafIdsRef.current) {
        cancelAnimationFrame(id);
      }
      stagedRafIdsRef.current = [];
      stagedPendingCommitsRef.current = [];
      if (wasPresenting && import.meta.env.DEV) {
        echoDebugNote("presentation_cancelled", { reason }, logId);
      }
    },
    [logId]
  );

  const clearScheduled = useCallback(() => {
    timeoutsRef.current.forEach((id) => clearTimeout(id));
    timeoutsRef.current = [];
    rafsRef.current.forEach((id) => cancelAnimationFrame(id));
    rafsRef.current = [];
    // Drop pending presentation chunks with other scheduled work.
    cancelStagedPresentation("clear_scheduled");
  }, [cancelStagedPresentation]);

  const clearLoadingUi = useCallback(() => {
    loadingRef.current = false;
    setIsLoadingMore(false);
    // H2: do not clear expectingPage here — empty-chain gaps must keep the footer.
  }, []);

  /**
   * R1A: prefer visible pagination over optional soft refresh.
   * Invalidate soft by generation and clear its timeout — do NOT physically
   * cancel offset-0 (may be shared with discovery rails).
   */
  const abandonSoftRefreshForPagination = useCallback(() => {
    if (!softRefreshInFlightRef.current) return;
    loadGenerationRef.current += 1;
    softRefreshInFlightRef.current = false;
    if (softTimeoutIdRef.current != null) {
      clearTimeout(softTimeoutIdRef.current);
      softTimeoutIdRef.current = null;
    }
    echoDebugClearPageAppendPending(logId);
    echoDebugNote(
      "soft_refresh_abandon",
      { loadGeneration: loadGenerationRef.current },
      logId
    );
  }, [logId]);

  const releaseLoadingLease = useCallback(
    (generation: number) => {
      if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, generation)) {
        clearLoadingUi();
      }
    },
    [clearLoadingUi]
  );

  const beginLoadingLease = useCallback(
    (generation: number) => {
      claimFeedLoadingLease(loadingLeaseRef.current, generation);
      loadingRef.current = true;
      setIsLoadingMore(true);
      // Visual latch before/while network; cleared only on settle paths below.
      expectingPageRef.current = true;
      setExpectingPage(true);
      setNoGrowthBlockedState(false);
    },
    [setNoGrowthBlockedState]
  );

  useLayoutEffect(() => {
    if (!authoritativeSeedUsedRef.current) return;
    if (authoritativeHydrationLayoutAppliedRef.current) return;
    authoritativeHydrationLayoutAppliedRef.current = true;

    offsetRef.current = itemsRef.current.filter((r) => !isDraftLikeFeedRow(r))
      .length;
    clearFeedLoadingLease(loadingLeaseRef.current);
    clearLoadingUi();
    initialLoadGuardRef.current = false;
    initialLoadCompleteRef.current = true;
    setEmptySurfaceAwaitingInitialResponse(false);
    captureSoftBaselineEpoch();
    commitHasMore(false);

    // Publish-return hydrate: sync refs/state once — seed props may clear on parent re-render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [DEBUG] Toggle for console noise - [STEP 1] TEMP: Enable for repro
  const DEBUG_PF = false;

  // [FIX] Keep itemsRef in sync with items state
  // This allows us to read current items without using setItems callback
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  /**
   * Presentation completion is this commit, not the enqueue that scheduled it.
   * `items` here is the committed list; the passive itemsRef effect has not run.
   */
  useLayoutEffect(() => {
    const settlement = stagedSettlementRef.current;
    const committed = consumeStagedPresentationSettlement({
      settlement,
      activeToken: stagedSessionTokenRef.current,
      presentationEpoch,
    });
    if (!committed || !settlement) return;
    stagedPresentingRef.current = false;
    itemsRef.current = items;
    if (settlement.loadGeneration !== loadGenerationRef.current) return;
    if (!mountedRef.current) return;
    if (import.meta.env.DEV) {
      echoDebugNote(
        "presentation_complete",
        {
          signal: "react_commit",
          mountedRows: items.length,
          staged: true,
        },
        logId
      );
    }
    settlement.onSettled(items);
    const media = sampleMountedMedia(containerRef.current);
    noteFeedStability({
      feed: tabId,
      mounted: items.length,
      settled: true,
      images: media.images,
      videos: media.videos,
      players: media.players,
      eager: media.eager,
      deferred: media.deferred,
      nativeIos: media.nativeIos,
    });
    const populationRoot =
      tabId === "home" && typeof document !== "undefined"
        ? document.querySelector('[data-tab="home"]')
        : (containerRef.current ??
          (typeof document !== "undefined"
            ? document.querySelector(`[data-tab="${tabId}"]`)
            : null));
    noteFeedPopulationSnapshot(populationRoot, {
      feed: tabId,
      mounted: items.length,
      settled: true,
      source: settlement.continuation
        ? "continuation_commit"
        : "initial_commit",
    });
  }, [items, presentationEpoch, logId, tabId]);

  // Phase 3A (DEV): page append commit + paint opportunity after batch setItems.
  useLayoutEffect(() => {
    if (!import.meta.env.DEV) return;
    const committed = echoDebugNotePageAppendCommit(logId, {
      itemsLength: items.length,
      loadGeneration: loadGenerationRef.current,
    });
    if (!committed) return;
    let cancelled = false;
    const outer = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (cancelled) return;
        echoDebugNotePageAppendPaint(logId, {
          mountedRows: items.length,
          label: "double-rAF",
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(outer);
    };
  }, [items.length, logId]);

  /**
   * DEV staged presentation: react-commit attribution from layout (not setter),
   * then double-rAF paint-opportunity (not pixel proof).
   */
  useLayoutEffect(() => {
    if (!import.meta.env.DEV) return;
    if (stagedPendingCommitsRef.current.length === 0) return;

    const activeToken = stagedSessionTokenRef.current;
    const { ready, nextCommittedLength, remaining } =
      takeStagedCommitsReadyForReactCommit(
        stagedPendingCommitsRef.current,
        items.length,
        stagedLastCommitLengthRef.current,
        activeToken
      );
    stagedPendingCommitsRef.current = remaining;
    stagedLastCommitLengthRef.current = nextCommittedLength;

    for (const row of ready) {
      const now =
        typeof performance !== "undefined" &&
        typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      echoDebugNote(
        "presentation_chunk_react_commit",
        {
          attemptId: row.attemptId,
          chunkIndex: row.chunkIndex,
          chunkSize: row.chunkSize,
          totalChunks: row.totalChunks,
          mountedRows: items.length,
          acceptToCommitMs: Math.round(now - row.pageAcceptedAt),
          enqueueToCommitMs: Math.round(now - row.enqueuedAt),
          staged: true,
        },
        logId
      );

      const paintToken = row.token;
      const chunkIndex = row.chunkIndex;
      const chunkSize = row.chunkSize;
      const pageAcceptedAt = row.pageAcceptedAt;
      const totalChunks = row.totalChunks;
      const mountedAtCommit = items.length;
      scheduleAfterAnimationFrames(
        HOME_FEED_STAGED_FRAME_BOUNDARIES,
        () => {
          if (paintToken !== stagedSessionTokenRef.current) return;
          const paintedAt =
            typeof performance !== "undefined" &&
            typeof performance.now === "function"
              ? performance.now()
              : Date.now();
          echoDebugNote(
            "presentation_chunk_paint_opportunity",
            {
              attemptId: row.attemptId,
              chunkIndex,
              chunkSize,
              totalChunks,
              mountedRows: mountedAtCommit,
              acceptToPaintOpportunityMs: Math.round(
                paintedAt - pageAcceptedAt
              ),
              caveat: "double_rAF_not_pixel_proof",
              staged: true,
            },
            logId
          );
        },
        {
          onSchedule: (id) => {
            stagedRafIdsRef.current.push(id);
          },
        }
      );
    }
  }, [items.length, logId]);

  // Phase 3A (DEV): footer skeleton shown/hidden duration.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const showFooter = shouldShowProgressiveFeedPaginationFooter({
      hasMore: hasMoreRef.current,
      isVisible: isVisibleRef.current,
      loadMoreInFlight: loadingRef.current || isLoadingMore,
      expectingPage: expectingPageRef.current || expectingPage,
      noGrowthBlocked: noGrowthBlockedRef.current,
    });
    echoDebugNoteFooterSkeleton(
      logId,
      Boolean(showFooter && loadingComponent)
    );
  }, [
    expectingPage,
    isLoadingMore,
    hasMore,
    isVisible,
    noGrowthBlocked,
    loadingComponent,
    logId,
  ]);

  // Phase 3A (DEV): warm tab content visible when retained feed already has rows.
  useEffect(() => {
    if (!import.meta.env.DEV || !isVisible) return;
    if (items.length === 0) return;
    const dest: TabTransitionDest | null =
      tabId === "home"
        ? "home"
        : tabId === "profile"
          ? "profile"
          : null;
    if (!dest) return;
    tabTransitionNoteContentVisible(dest, {
      cachedContentAvailable: true,
    });
  }, [isVisible, items.length, tabId]);

  const initialResourceNotedRef = useRef(false);
  const [isolationReady, setIsolationReady] = useState(isolationModeReady);
  useEffect(() => onIsolationModeReady(() => setIsolationReady(true)), []);
  useLayoutEffect(() => {
    if (
      !IOS_STABILITY_DIAGNOSTICS_ENABLED ||
      !isolationReady ||
      items.length === 0 ||
      initialResourceNotedRef.current
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (initialResourceNotedRef.current) return;
      initialResourceNotedRef.current = true;
      const root =
        tabId === "home" && typeof document !== "undefined"
          ? document.querySelector('[data-tab="home"]')
          : (containerRef.current ??
            (typeof document !== "undefined"
              ? document.querySelector(`[data-tab="${tabId}"]`)
              : null));
      noteFeedPopulationSnapshot(root, {
        feed: tabId,
        mounted: items.length,
        settled: true,
        source: "initial_commit",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [items.length, tabId, isolationReady]);

  const decodedResourceNotedRef = useRef(false);
  useEffect(() => {
    if (
      !IOS_STABILITY_DIAGNOSTICS_ENABLED ||
      tabId !== "home" ||
      !isolationReady ||
      items.length === 0 ||
      decodedResourceNotedRef.current
    ) {
      return;
    }
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const capture = () => {
      if (decodedResourceNotedRef.current) return;
      const root =
        typeof document !== "undefined"
          ? document.querySelector('[data-tab="home"]')
          : containerRef.current;
      const media = sampleMountedMedia(root);
      attempts += 1;
      if (
        media.loaded === 0 &&
        !isMinimalMediaIsolationMode(getAppliedIsolationMode()) &&
        attempts < 8
      ) {
        timer = setTimeout(capture, 250);
        return;
      }
      decodedResourceNotedRef.current = true;
      noteFeedPopulationSnapshot(root, {
        feed: tabId,
        mounted: items.length,
        settled: true,
        source: "decoded_ready",
      });
    };
    timer = setTimeout(capture, 250);
    return () => {
      if (timer != null) clearTimeout(timer);
    };
  }, [items.length, tabId, isolationReady]);

  useEffect(() => {
    noteFeedStability({
      feed: tabId,
      mounted: itemsRef.current.length,
    });
    return () =>
      noteFeedStability({
        feed: tabId,
        mounted: 0,
      });
  }, [tabId]);

  // Front prune: stay with the pre-append boundary, including a reader who
  // was inside the loading footer. One write. Appended height is not added.
  useLayoutEffect(() => {
    const pending = pendingPruneScrollAdjustRef.current;
    if (!pending || typeof window === "undefined") return;
    pendingPruneScrollAdjustRef.current = null;
    const scroller = pending.scroller;
    const scrollYAfterCommit = scroller ? scroller.scrollTop : window.scrollY;
    const maxScrollAfterCommit = scroller
      ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      : Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
    const next = continuationScrollAdjustment({
      scrollY: pending.scrollY,
      removedHeight: pending.removedHeight,
      scrollYAfterCommit,
      maxScrollAfterCommit,
    });
    if (next == null) return;
    if (scroller) scroller.scrollTop = next;
    else window.scrollTo({ top: next, behavior: "auto" });
    const media = sampleMountedMedia(containerRef.current);
    noteFeedStability({
      feed: tabId,
      mounted: items.length,
      prune: true,
      scrollTopBefore: pending.scrollY,
      scrollTopAfter: next,
      paneHeight: pending.clientHeight,
      images: media.images,
      videos: media.videos,
      players: media.players,
      eager: media.eager,
      deferred: media.deferred,
      nativeIos: media.nativeIos,
    });
  }, [items, tabId]);

  // [POST EVENTS] Subscribe to post:changed and patch feed items (like/save/comment/follow).
  // When Home is hidden, coalesce engagement-only patches and skip setItems until visible.
  // Privacy/content patches and deletes/blocks stay immediate.
  useEffect(() => {
    const cleanup = onPostChanged((e) => {
      const { postId, patch } = e.detail;
      const seq = ++hiddenEngagementSeqRef.current;

      if (!isVisibleRef.current && isEngagementOnlyPostPatch(patch)) {
        const retained = new Set(itemsRef.current.map((item) => item.id));
        enqueueHiddenEngagementPatch(
          hiddenEngagementPendingRef.current,
          postId,
          patch,
          { nextSeq: seq, retainedPostIds: retained }
        );
        // Never setItems for engagement-only while hidden (incl. non-retained / stale seq).
        return;
      }

      setItems((prev) => {
        const next = prev.map((item) => {
          if (item.id !== postId) return item;
          return applyPostPatch(item as Record<string, unknown>, patch) as T;
        });
        debugRsvpMerged(next, "after-post-changed-patch");
        if (setCachedItems && next.some((n, i) => n !== prev[i])) {
          scheduleTimeout(() => {
            if (!mountedRef.current) return;
            setCachedItems(next);
          }, 0);
        }
        return next;
      });
    });
    return cleanup;
  }, [setCachedItems, scheduleTimeout]);

  // Patch embedded author when profile display name / username changes
  useEffect(() => {
    const cleanup = onProfileAuthorDisplayUpdated((profile) => {
      setItems((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          const patched = patchPostAuthorForProfileUpdate(
            item as Record<string, unknown>,
            profile
          );
          if (patched) {
            changed = true;
            return patched as T;
          }
          return item;
        });
        if (changed && setCachedItems) {
          scheduleTimeout(() => {
            if (!mountedRef.current) return;
            setCachedItems(next);
          }, 0);
        }
        return changed ? next : prev;
      });
    });
    return cleanup;
  }, [setCachedItems, scheduleTimeout]);

  // Remove deleted posts after a short exit animation, then sync cache (no refetch)
  useEffect(() => {
    const commitRemove = (postId: string) => {
      deleteExitTimersRef.current.delete(postId);
      setExitingPostIds((prev) => {
        if (!prev.has(postId)) return prev;
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
      setItems((prev) => {
        const next = prev.filter((item) => item.id !== postId);
        if (next.length === prev.length) return prev;
        if (setCachedItems) {
          scheduleTimeout(() => {
            if (!mountedRef.current) return;
            setCachedItems(next);
          }, 0);
        }
        return next;
      });
    };

    const cleanup = onPostDeleted((postId) => {
      deleteHiddenEngagementPendingPost(
        hiddenEngagementPendingRef.current,
        postId
      );
      if (!itemsRef.current.some((i) => i.id === postId)) return;
      if (deleteExitTimersRef.current.has(postId)) return;

      const durationMs = getPostDeleteExitDurationMs();
      if (durationMs === 0) {
        commitRemove(postId);
        return;
      }

      setExitingPostIds((prev) => {
        if (prev.has(postId)) return prev;
        const next = new Set(prev);
        next.add(postId);
        return next;
      });

      const t = scheduleTimeout(() => {
        if (!mountedRef.current) return;
        commitRemove(postId);
      }, durationMs);
      deleteExitTimersRef.current.set(postId, t as unknown as number);
    });
    return cleanup;
  }, [setCachedItems, scheduleTimeout]);

  // Remove blocked author's posts immediately (viewer-initiated block only)
  useEffect(() => {
    const removeByAuthor = (blockedUserId: string) => {
      deleteHiddenEngagementPendingByAuthor(
        hiddenEngagementPendingRef.current,
        blockedUserId,
        itemsRef.current
      );
      setItems((prev) => {
        const next = prev.filter((item) => item.author_id !== blockedUserId);
        if (next.length === prev.length) return prev;
        if (setCachedItems) {
          scheduleTimeout(() => {
            if (!mountedRef.current) return;
            setCachedItems(next);
          }, 0);
        }
        return next;
      });
    };

    return onBlockStatusChanged(({ blockedUserId, blocked }) => {
      if (!blocked) return;
      if (!itemsRef.current.some((i) => i.author_id === blockedUserId)) return;
      removeByAuthor(blockedUserId);
    });
  }, [setCachedItems, scheduleTimeout]);

  // Local prepend after publish (no loadItems); keeps existing rows, dedupes by id
  useEffect(() => {
    const rev = externalPrependRevision ?? 0;
    const rows = externalPrependItems;
    if (!rows?.length) return;
    if (rev <= 0 || rev <= lastExternalPrependRevisionAppliedRef.current) return;
    lastExternalPrependRevisionAppliedRef.current = rev;

    const headUnique = Array.from(
      new Map(rows.map((item) => [item.id, item])).values()
    );
    const prependIds = new Set(headUnique.map((h) => h.id));

    setItems((prev) => {
      const rest = prev.filter((p) => !prependIds.has(p.id));
      const merged = [...headUnique, ...rest];
      debugRsvpMerged(merged, "external-prepend");
      if (setCachedItems) {
        scheduleTimeout(() => {
          if (!mountedRef.current) return;
          setCachedItems(merged);
        }, 0);
      }
      return merged;
    });
  }, [
    externalPrependRevision,
    externalPrependItems,
    setCachedItems,
    scheduleTimeout,
  ]);

  /** Replace in place by id (silent canonical reconcile) */
  useEffect(() => {
    const rev = externalReplaceRevision ?? 0;
    const row = externalReplaceItem;
    if (
      !row ||
      rev <= 0 ||
      rev <= lastExternalReplaceRevisionAppliedRef.current
    ) {
      return;
    }
    lastExternalReplaceRevisionAppliedRef.current = rev;

    setItems((prev) => {
      const ix = prev.findIndex((p) => p.id === row.id);
      if (ix === -1) return prev;
      const next = [...prev];
      next[ix] = row as T;
      if (setCachedItems) {
        scheduleTimeout(() => {
          if (!mountedRef.current) return;
          setCachedItems(next);
        }, 0);
      }
      return next;
    });
  }, [
    externalReplaceRevision,
    externalReplaceItem,
    setCachedItems,
    scheduleTimeout,
  ]);

  /** Remove one row by id (ownership transfer off Created tab, etc.) */
  useEffect(() => {
    const rev = externalRemoveRevision ?? 0;
    const postId = externalRemovePostId;
    if (
      !postId ||
      rev <= 0 ||
      rev <= lastExternalRemoveRevisionAppliedRef.current
    ) {
      return;
    }
    lastExternalRemoveRevisionAppliedRef.current = rev;

    setItems((prev) => {
      const next = prev.filter((item) => item.id !== postId);
      if (next.length === prev.length) return prev;
      if (setCachedItems) {
        scheduleTimeout(() => {
          if (!mountedRef.current) return;
          setCachedItems(next);
        }, 0);
      }
      return next;
    });
  }, [
    externalRemoveRevision,
    externalRemovePostId,
    setCachedItems,
    scheduleTimeout,
  ]);

  /** Phase 2B.2A: replace the visible Home list with an unseen-first page. */
  useEffect(() => {
    const rev = listReplaceRevision ?? 0;
    const rows = listReplaceItems;
    if (!rows?.length) return;
    if (rev <= 0 || rev <= lastListReplaceRevisionAppliedRef.current) return;
    lastListReplaceRevisionAppliedRef.current = rev;
    cancelStagedPresentation("list_replace");

    const seen = new Set<string>();
    const unique: T[] = [];
    for (const item of rows) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      unique.push(item);
    }
    if (unique.length === 0) return;

    const backendOffset =
      typeof listReplaceBackendOffset === "number"
        ? listReplaceBackendOffset
        : unique.length;
    offsetRef.current = backendOffset;
    const nextHasMore = inferHasMoreAfterPage({
      consumedOffsetThisPage: pageSize,
      requestedLimit: pageSize,
      nextOffset: backendOffset,
      count: listReplaceCount,
      countIsAuthoritative: listReplaceCountIsAuthoritative,
    });
    commitHasMore(nextHasMore);
    initialLoadCompleteRef.current = true;
    setEmptySurfaceAwaitingInitialResponse(false);
    chainCountRef.current = 0;

    const idsNeedingActivities = unique
      .filter(
        (item: T & { activity_count?: number }) =>
          (item.activity_count ?? 0) > 0
      )
      .map((item) => item.id);
    if (idsNeedingActivities.length > 0) {
      batchFetchActivitiesForPosts(idsNeedingActivities);
    }

    setItems(unique);
    if (setCachedItems) {
      scheduleTimeout(() => {
        if (!mountedRef.current) return;
        setCachedItems(unique);
      }, 0);
    }
    captureSoftBaselineEpoch();
  }, [
    listReplaceRevision,
    listReplaceItems,
    listReplaceBackendOffset,
    listReplaceCount,
    listReplaceCountIsAuthoritative,
    pageSize,
    setCachedItems,
    scheduleTimeout,
    commitHasMore,
  ]);

  // [STEP 1] Keep refs in sync with state for stable dependencies
  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);
  useEffect(() => {
    isVisibleRef.current = isVisible ?? true;
  }, [isVisible]);

  /**
   * N3a: one-time hidden→visible activation gate.
   * Initial visible mount stays ready (no deferral). Continuous visibility is
   * unchanged. Hide cancels a pending gate so stale rAFs cannot open work.
   */
  useEffect(() => {
    const visible = isVisible ?? true;
    if (!visible) {
      cancelActivationGate();
      activationReadyRef.current = false;
      activationEpochRef.current += 1;
      return;
    }
    if (activationReadyRef.current) {
      return;
    }
    const epoch = ++activationEpochRef.current;
    cancelActivationGate();
    cancelActivationGateRef.current = scheduleAfterAnimationFrames(
      HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES,
      () => {
        if (epoch !== activationEpochRef.current) return;
        if (!mountedRef.current || !isVisibleRef.current) return;
        activationReadyRef.current = true;
        setActivationResumeEpoch((n) => n + 1);
      }
    );
    return () => {
      cancelActivationGate();
    };
  }, [isVisible, cancelActivationGate]);

  // Hidden → visible: flush coalesced engagement patches once (no full-feed refresh).
  useEffect(() => {
    const visible = isVisible ?? true;
    const wasVisible = wasVisibleForEngagementRef.current;
    wasVisibleForEngagementRef.current = visible;
    if (!visible || wasVisible) return;
    if (!hiddenEngagementPendingRef.current.size) return;

    setItems((prev) => {
      const next = flushHiddenEngagementPatchesToItems(
        prev as Array<T & Record<string, unknown>>,
        hiddenEngagementPendingRef.current
      ) as T[];
      if (next === prev) return prev;
      debugRsvpMerged(next, "after-hidden-engagement-flush");
      if (setCachedItems) {
        scheduleTimeout(() => {
          if (!mountedRef.current) return;
          setCachedItems(next);
        }, 0);
      }
      return next;
    });
  }, [isVisible, setCachedItems, scheduleTimeout]);

  // [PASS 2] Mount effect: set mountedRef, clear scheduled work on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
      cancelActivationGate();
      clearScheduled();
    };
  }, [clearScheduled, cancelActivationGate]);

  // [PASS 2] When isVisible becomes false, clear scheduled timers/RAF immediately
  useEffect(() => {
    if (!isVisible) {
      cancelActivationGate();
      clearScheduled();
    }
  }, [isVisible, clearScheduled, cancelActivationGate]);

  /**
   * Persistent tabs: when hidden, clear guard/loading. Use itemsRef (not items in deps) so
   * hidden feeds aren’t touched on every items update from other tabs / background completes.
   */
  useEffect(() => {
    echoDebugNote(
      "feed_visibility",
      { visible: Boolean(isVisible) },
      logId
    );
    if (isVisible) return;
    initialLoadGuardRef.current = false;
    clearFeedLoadingLease(loadingLeaseRef.current);
    clearLoadingUi();
    setExpectingPageLatch(false);
    if (import.meta.env.DEV) {
      echoDebugClearPageAppendPending(logId);
      echoDebugNoteFooterSkeleton(logId, false);
    }
    // P0: abandon hung RPCs + local in-flight registry so return can start fresh.
    // Timeout timers were cleared above; without this, inFlightOffsets can pin forever.
    if (softRefreshInFlightRef.current) {
      softRefreshInFlightRef.current = false;
      loadGenerationRef.current += 1;
      // Offset-0 dedupe key normalizes limit (max 20); pageSize is sufficient.
      cancelInFlightLoadItems?.(0, pageSize);
    }
    for (const key of Array.from(inFlightOffsetsRef.current.keys())) {
      const [offsetRaw, limitRaw] = key.split(":");
      const offset = Number(offsetRaw);
      const limit = Number(limitRaw);
      if (Number.isFinite(offset) && Number.isFinite(limit)) {
        cancelInFlightLoadItems?.(offset, limit);
      }
    }
    inFlightOffsetsRef.current.clear();
    // H2 fix: do NOT clear noGrowthBlocked or emptyDisplayStreak on hide —
    // tab switch must not silently bypass the empty-chain budget / anti-storm.
    // A confirmed empty page (nothing further to load) must stay empty when the
    // tab is hidden. Resetting it to "awaiting" with hasMore false never starts
    // another request, so the skeleton would remain after the next visit.
    if (itemsRef.current.length === 0 && hasMoreRef.current) {
      initialLoadCompleteRef.current = false;
      setEmptySurfaceAwaitingInitialResponse(true);
    }
  }, [
    isVisible,
    clearLoadingUi,
    setExpectingPageLatch,
    cancelInFlightLoadItems,
    pageSize,
    logId,
  ]);

  // Component mount tracking (removed excessive logs)
  useEffect(() => {
    if (!DEBUG_PF) return;
    console.log("[PF] mount", {
      logId,
      initialOffset,
      initialItemsLen: initialItemsArray.length,
    });
    return () => {
      console.log("[PF] unmount", { logId });
    };
  }, [logId, initialOffset, initialItemsArray.length, DEBUG_PF]);

  // DEV-only diagnostics registry (read-only snapshots; no behavior change).
  useEffect(() => {
    const unregister = registerEchoFeedDebug({
      id: logId,
      tabId,
      surface: tabId === "home" ? "home" : tabId,
      getIsVisible: () => isVisibleRef.current,
      getSnapshot: () => {
        const sentinel = sentinelRef.current;
        let bottomDistancePx: number | null = null;
        let sentinelNearEnd = false;
        if (sentinel) {
          try {
            const rect = sentinel.getBoundingClientRect();
            const scroller = progressiveFeedScrollRoot(scrollRootRef);
            if (scroller) {
              const rootRect = scroller.getBoundingClientRect();
              bottomDistancePx = Math.round(
                scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
              );
              sentinelNearEnd =
                rect.top < rootRect.bottom + 600 && rect.bottom > rootRect.top;
            } else {
              bottomDistancePx = Math.round(
                document.documentElement.scrollHeight -
                  (window.scrollY + window.innerHeight)
              );
              const viewportBottom = window.innerHeight;
              sentinelNearEnd =
                rect.top < viewportBottom + 600 && rect.bottom > 0;
            }
          } catch {
            bottomDistancePx = null;
          }
        }
        const visible = isVisibleRef.current;
        const footer = computeEchoFeedFooterState({
          hasMore: hasMoreRef.current,
          isVisible: visible,
          isLoadingMore: loadingRef.current,
          expectingPage: expectingPageRef.current,
          noGrowthBlocked: noGrowthBlockedRef.current,
          itemsLength: itemsRef.current.length,
        });
        echoDebugNoteFooter(logId, footer);
        return {
          feedId: logId,
          tabId,
          surface: tabId === "home" ? "home" : tabId,
          visible,
          hasMore: hasMoreRef.current,
          offset: offsetRef.current,
          loadGeneration: loadGenerationRef.current,
          softRefreshInFlight: softRefreshInFlightRef.current,
          inFlightOffsets: Array.from(inFlightOffsetsRef.current.keys()),
          inFlightOffsetCount: inFlightOffsetsRef.current.size,
          noGrowthBlocked: noGrowthBlockedRef.current,
          emptyDisplayStreak: emptyDisplayStreakRef.current,
          expectingPage: expectingPageRef.current,
          isLoadingMore: loadingRef.current,
          loadingLeaseOwnerGeneration: loadingLeaseRef.current.ownerGeneration,
          sentinelPresent: Boolean(sentinel),
          sentinelNearEnd,
          observerAttached: Boolean(observerRef.current),
          lastObserverEventAt: echoLastObserverAtRef.current,
          lastRearmAt: echoLastRearmAtRef.current,
          footer,
          bottomDistancePx,
          lastPageConsumedOffset: echoLastPageConsumedRef.current,
          lastPageDeliveredCount: echoLastPageDeliveredRef.current,
          lastBackendCount: echoLastBackendCountRef.current,
          lastBackendCountAuthoritative: echoLastBackendCountAuthRef.current,
          itemsLength: itemsRef.current.length,
        };
      },
    });
    return unregister;
  }, [logId, tabId]);

  // [PHASE 2.3] Connection-aware configuration
  const {
    pageSize: connectionAwarePageSize,
    bufferSize: connectionAwareBufferSize,
    shouldPause,
  } = useConnectionAware({
    basePageSize: pageSize,
    baseBufferSize: typeof bufferSize === "number" ? bufferSize : 3,
    enablePauseOnSlow: true,
  });

  // Adaptive buffer: scroll-speed tracking only when visible + virtualized.
  // Home uses enableVirtualScrolling={false}, so this avoids unused window
  // scroll → setScrollSpeed re-renders that compete with tab navigation.
  const { bufferSize: adaptiveBufferSize } = useAdaptiveBuffer({
    minBuffer: 1,
    maxBuffer: 3,
    enableConnectionAware: true,
    enableScrollSpeedAware:
      Boolean(isVisible) && enableVirtualScrolling,
    scrollElement: progressiveFeedScrollRoot(scrollRootRef),
  });

  // [PHASE 2.3] Determine actual pageSize (connection-aware + clamp)
  const MIN_PAGE_SIZE = 5; // Prevent collapse to 1 post on slow connections
  const actualPageSize = useMemo(() => {
    return Math.max(MIN_PAGE_SIZE, connectionAwarePageSize);
  }, [connectionAwarePageSize]);

  // Determine actual buffer size
  const actualBufferSize = useMemo(() => {
    if (bufferSize === "adaptive") {
      // [PHASE 2.3] Use connection-aware buffer size if available
      // Otherwise fall back to adaptive buffer from useAdaptiveBuffer
      return connectionAwareBufferSize > 0
        ? connectionAwareBufferSize
        : adaptiveBufferSize;
    }
    return bufferSize;
  }, [bufferSize, adaptiveBufferSize, connectionAwareBufferSize]);

  // Load more items (defined before hooks that use it)
  const loadMoreRef = useRef<
    | ((demand?: { userDemanded?: boolean }) => Promise<void>)
    | undefined
  >(undefined);

  /**
   * Commit an already-accepted page into the list.
   * Pagination (offset / hasMore / empty chains) must be applied by the caller
   * before this — presentation chunking never advances cursors.
   * Default: one-shot setItems. DEV Home flag: bounded staged chunks.
   */
  const commitAcceptedPageItems = useCallback(
    (opts: {
      pageItems: T[];
      loadGeneration: number;
      attemptId?: string;
      offset?: number;
      continuation?: boolean;
      releaseLease: () => void;
      onPresentationSettled?: (committedItems: T[]) => void;
    }) => {
      const {
        pageItems,
        loadGeneration,
        attemptId,
        offset,
        continuation = false,
        releaseLease,
        onPresentationSettled,
      } = opts;

      /**
       * Append presentation rows. When `sessionToken` is set (staged path),
       * re-check token + visibility at the setState boundary so a scheduled
       * startTransition cannot grow the list after hide.
       */
      const appendChunk = (
        chunk: T[],
        sessionToken?: number
      ): boolean => {
        if (sessionToken != null) {
          if (
            !shouldApplyStagedItemsAppend({
              sessionToken,
              activeToken: stagedSessionTokenRef.current,
              visible: isVisibleRef.current,
              mounted: mountedRef.current,
            })
          ) {
            return false;
          }
        }
        setItems((prev) => {
          if (sessionToken != null) {
            if (
              !shouldApplyStagedItemsAppend({
                sessionToken,
                activeToken: stagedSessionTokenRef.current,
                visible: isVisibleRef.current,
                mounted: mountedRef.current,
              })
            ) {
              return prev;
            }
          }
          const merged = applyMountedPrune(
            appendUniqueByPresentationKey(prev, chunk)
          );
          if (maxItems > 0 && merged.length >= maxItems) {
            commitHasMore(false);
          }
          return merged;
        });
        return true;
      };

      const armFinalCommit = (sessionToken: number) => {
        const epoch = presentationEpochRef.current + 1;
        presentationEpochRef.current = epoch;
        const settlement = stagedSettlementRef.current;
        if (settlement) {
          armStagedPresentationFinalEpoch(settlement, sessionToken, epoch);
        }
        setPresentationEpoch((current) => (epoch > current ? epoch : current));
      };

      const useStaged = shouldUseHomeFeedStagedPresentation({
        enabled: isHomeFeedStagedPresentationEnabled(),
        errorPresentation,
        tabId,
        pageItemCount: pageItems.length,
      });

      if (!useStaged) {
        cancelStagedPresentation("batch_page");
        appendChunk(pageItems);
        if (import.meta.env.DEV && pageItems.length > 0) {
          echoDebugNotePageAppendPending(logId, {
            delivered: pageItems.length,
            loadGeneration,
            offset: offset ?? 0,
            prevItemsLength: itemsRef.current.length,
            attemptId,
          });
        }
        releaseLease();
        if (onPresentationSettled) {
          const token = stagedSessionTokenRef.current;
          stagedSettlementRef.current = {
            ...beginStagedPresentationSettlement(token),
            loadGeneration,
            continuation,
            onSettled: onPresentationSettled,
          };
          armFinalCommit(token);
        }
        return;
      }

      const sizes =
        continuation &&
        isStagedAppendIsolationMode(getAppliedIsolationMode())
          ? planHomeFeedContinuationAppendChunks(pageItems.length)
          : planHomeFeedPresentationChunks(pageItems.length);
      const chunks = sliceItemsIntoPresentationChunks(pageItems, sizes);
      const token = ++stagedSessionTokenRef.current;
      stagedPresentingRef.current = true;
      const startedAt =
        typeof performance !== "undefined" &&
        typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      stagedPageAcceptedAtRef.current = startedAt;
      stagedSessionBaseLengthRef.current = itemsRef.current.length;
      stagedLastCommitLengthRef.current = itemsRef.current.length;
      stagedPendingCommitsRef.current = [];
      stagedSettlementRef.current = {
        ...beginStagedPresentationSettlement(token),
        loadGeneration,
        continuation,
        onSettled: (committed) => {
          onPresentationSettled?.(committed);
        },
      };

      const noteChunkEnqueued = (
        chunkIndex: number,
        chunk: T[],
        itemsLengthBefore: number
      ) => {
        const enqueuedAt =
          typeof performance !== "undefined" &&
          typeof performance.now === "function"
            ? performance.now()
            : Date.now();
        const detail = {
          attemptId,
          chunkIndex,
          chunkSize: chunk.length,
          totalChunks: chunks.length,
          remainingItems: chunks
            .slice(chunkIndex + 1)
            .reduce((n, c) => n + c.length, 0),
          acceptToEnqueueMs: Math.round(enqueuedAt - startedAt),
          signal: "state_enqueue_not_react_commit" as const,
          staged: true,
        };
        if (import.meta.env.DEV) {
          echoDebugNote("presentation_chunk_enqueued", detail, logId);
          // Compatibility alias — same enqueue signal, not a React commit.
          echoDebugNote("presentation_chunk_committed", detail, logId);
          stagedPendingCommitsRef.current.push({
            token,
            chunkIndex,
            chunkSize: chunk.length,
            itemsLengthBefore,
            pageAcceptedAt: startedAt,
            enqueuedAt,
            attemptId,
            totalChunks: chunks.length,
          });
        }
      };

      const first = chunks[0] ?? [];
      const prevLenBeforeFirst = itemsRef.current.length;
      if (!appendChunk(first, token)) {
        cancelStagedPresentation("visibility_or_unmount");
        releaseLease();
        return;
      }
      noteChunkEnqueued(0, first, prevLenBeforeFirst);
      if (import.meta.env.DEV && first.length > 0) {
        echoDebugNotePageAppendPending(logId, {
          delivered: first.length,
          loadGeneration,
          offset: offset ?? 0,
          prevItemsLength: prevLenBeforeFirst,
          attemptId,
        });
      }
      // Skeleton clears after first real rows; remaining chunks stay gated.
      releaseLease();

      if (chunks.length <= 1) {
        armFinalCommit(token);
        return;
      }

      let nextIndex = 1;
      /** Cumulative items length accounting for enqueued chunks (pre-commit). */
      let enqueuedLengthCursor = prevLenBeforeFirst + first.length;

      const pump = () => {
        // Two animation-frame boundaries before the next chunk enqueues.
        scheduleAfterAnimationFrames(
          HOME_FEED_STAGED_FRAME_BOUNDARIES,
          () => {
            if (token !== stagedSessionTokenRef.current) return;
            const run = () => {
              if (token !== stagedSessionTokenRef.current) return;
              if (!mountedRef.current || !isVisibleRef.current) {
                cancelStagedPresentation("visibility_or_unmount");
                return;
              }
              if (
                !isTabActivationWorkReady({
                  visible: isVisibleRef.current,
                  activationReady: activationReadyRef.current,
                })
              ) {
                // Tab reveal gate still closed — retry without advancing chunks.
                pump();
                return;
              }
              if (loadGeneration !== loadGenerationRef.current) {
                cancelStagedPresentation("generation_mismatch");
                return;
              }
              const chunk = chunks[nextIndex] ?? [];
              const before = enqueuedLengthCursor;
              if (!appendChunk(chunk, token)) {
                cancelStagedPresentation("visibility_or_unmount");
                return;
              }
              noteChunkEnqueued(nextIndex, chunk, before);
              enqueuedLengthCursor += chunk.length;
              nextIndex += 1;
              if (nextIndex >= chunks.length) {
                armFinalCommit(token);
                return;
              }
              pump();
            };
            startTransition(run);
          },
          {
            onSchedule: (id) => {
              stagedRafIdsRef.current.push(id);
            },
          }
        );
      };
      pump();
    },
    [
      appendUniqueByPresentationKey,
      applyMountedPrune,
      cancelStagedPresentation,
      commitHasMore,
      setPresentationEpoch,
      errorPresentation,
      logId,
      maxItems,
      tabId,
    ]
  );

  const loadMore = useCallback(async (demand?: { userDemanded?: boolean }) => {
    // [FIX 3] Declare dedupeKey at top for finally block access
    const currentOffset = offsetRef.current;
    const dedupeKey = `${currentOffset}:${actualPageSize}`;
    let didMarkInFlight = false;
    // DEV stall timeline: reuse IO/chain attemptId when present; else allocate.
    const attemptId =
      pendingLoadAttemptIdRef.current || allocateEchoFeedLoadAttemptId();
    pendingLoadAttemptIdRef.current = null;
    const visibleCount = itemsRef.current.length;
    let leaseExpiredForAttempt = false;
    let requestStartedAt: number | null = null;

    // Drop anticipatory latch if we cannot start a lease (avoid stuck skeletons).
    const clearExpectingIfIdle = () => {
      if (!loadingRef.current) setExpectingPageLatch(false);
    };

    const noteLease = (
      phase: "acquired" | "denied" | "expired" | "released",
      extra?: Record<string, unknown>
    ) => {
      echoDebugNote(
        "load_more_lease",
        {
          phase,
          attemptId,
          offset: currentOffset,
          dedupeKey,
          visibleCount,
          ...extra,
        },
        logId
      );
    };

    const noteBlocked = (
      reason: string,
      extra?: Record<string, unknown>
    ) => {
      echoDebugNote(
        "load_more_blocked",
        { reason, attemptId, offset: currentOffset, visibleCount, ...extra },
        logId
      );
      noteLease("denied", { reason, ...extra });
    };

    echoDebugNote(
      "load_more_requested",
      {
        attemptId,
        offset: currentOffset,
        dedupeKey,
        visibleCount,
        expecting: expectingPageRef.current,
      },
      logId
    );

    // [STEP 1] Guard: Check visibility first
    if (!isVisibleRef.current) {
      if (DEBUG_PF) {
        console.log("[PF] loadMore blocked: not visible", { logId });
      }
      noteBlocked("not_visible");
      clearExpectingIfIdle();
      return;
    }

    // N3a: defer IO/pagination until hidden→visible activation gate opens.
    if (
      !isTabActivationWorkReady({
        visible: isVisibleRef.current,
        activationReady: activationReadyRef.current,
      })
    ) {
      noteBlocked("activation_deferred", { keepExpecting: true });
      return;
    }

    // Home staged presentation still mounting accepted rows — do not overlap pages.
    if (stagedPresentingRef.current) {
      noteBlocked("staged_presenting", { keepExpecting: true });
      return;
    }

    // H2: empty-display budget spent — only user "Load more" clears the block.
    if (noGrowthBlockedRef.current) {
      if (DEBUG_PF) {
        console.log("[PF] loadMore blocked: noGrowthBlocked", { logId });
      }
      noteBlocked("no_growth_blocked");
      clearExpectingIfIdle();
      return;
    }

    if (DEBUG_PF) {
      console.log("[PF] loadMore enter", {
        logId,
        offset: offsetRef.current,
        itemsLen: itemsRef.current.length, // [FIX B] Use ref
        hasMore: hasMoreRef.current, // [FIX B] Use ref
        loadingRef: loadingRef.current,
      });
    }
    // Double-check: Ensure initial load is complete before allowing subsequent loads
    if (!initialLoadCompleteRef.current) {
      if (DEBUG_PF) {
        console.log("[PF] loadMore blocked: initial load not complete", {
          logId,
        });
      }
      noteBlocked("initial_load_incomplete");
      clearExpectingIfIdle();
      return; // Wait for initial load to complete
    }

    // Very slow connections skip 600px lookahead. A sentinel in the viewport
    // or an explicit Load more still paginates.
    const sentinel = sentinelRef.current;
    const sentinelRect = sentinel ? sentinel.getBoundingClientRect() : null;
    const sentinelTop = sentinelRect ? sentinelRect.top : null;
    const scroller = progressiveFeedScrollRoot(scrollRootRef);
    const viewportTop = scroller ? scroller.getBoundingClientRect().top : 0;
    const viewportBottom = scroller
      ? scroller.getBoundingClientRect().bottom
      : window.innerHeight;
    const userReachedSentinel =
      sentinelRect != null &&
      sentinelRect.top <= viewportBottom &&
      sentinelRect.bottom > viewportTop;
    if (
      shouldPauseFeedLookahead({
        pauseLookahead: shouldPause,
        sentinelTop,
        viewportBottom,
        userDemanded: Boolean(demand?.userDemanded) || userReachedSentinel,
      })
    ) {
      if (DEBUG_PF) {
        console.log("[PF] loadMore blocked: shouldPause", { logId });
      }
      noteBlocked("should_pause");
      clearExpectingIfIdle();
      return;
    }

    // S2R-C Issue B: only block the pre-initial offset-0 race. After
    // initialLoadComplete, offset 0 + existing items is a valid soft-refresh
    // recovery cursor (inFlightOffsets + presentation-key dedupe prevent dupes).
    if (
      shouldBlockOffsetZeroLoadMore({
        offset: offsetRef.current,
        itemsLength: itemsRef.current.length,
        initialLoadComplete: initialLoadCompleteRef.current,
      })
    ) {
      if (DEBUG_PF) {
        console.log("[PF] loadMore blocked: offset=0 before initial complete", {
          logId,
          offset: offsetRef.current,
          itemsLen: itemsRef.current.length,
        });
      }
      noteBlocked("offset_zero_pre_initial", {
        offset: offsetRef.current,
      });
      clearExpectingIfIdle();
      return;
    }

    // [FIX C] Check in-flight dedupe before proceeding
    if (inFlightOffsetsRef.current.has(dedupeKey)) {
      if (DEBUG_PF) {
        console.log("[PF] loadMore blocked: duplicate in-flight", {
          logId,
          dedupeKey,
        });
      }
      noteBlocked("duplicate_in_flight", {
        dedupeKey,
        keepExpecting: true,
      });
      // Another request owns this offset — keep latch if that owner is loading.
      return;
    }

    // Phase 2C: loadingRef is authoritative. Closed-over isLoadingMore can lag
    // after lease release and must not block (orphan expecting / skeleton).
    // In-flight dedupe above still prevents duplicate next-page requests.
    const loadingBlock = getProgressiveFeedLoadMoreLoadingBlock({
      loadingRef: loadingRef.current,
      hasMore: hasMoreRef.current,
    });
    if (loadingBlock) {
      if (DEBUG_PF) {
        console.log("[PF BLOCKED FLAGS] loadMore flags", {
          sentinelPresent: !!sentinelRef.current,
          initialLoadComplete: initialLoadCompleteRef.current,
          loadingRef: loadingRef.current,
          hasMoreRef: hasMoreRef.current,
          reason: loadingBlock.reason,
          offset: offsetRef.current,
          itemsLen: itemsRef.current.length,
        });
      }
      noteBlocked(loadingBlock.reason, {
        loadingRef: loadingRef.current,
        hasMore: hasMoreRef.current,
        clearExpecting: loadingBlock.clearExpecting,
      });
      if (loadingBlock.clearExpecting) {
        clearExpectingIfIdle();
      }
      return;
    }

    // R1A: optional soft refresh must not block next-page loading.
    // R1A.1: abandon only after hard guards pass so we never clear soft timeout
    // without starting a next-page lease (or an owned in-flight).
    if (softRefreshInFlightRef.current) {
      abandonSoftRefreshForPagination();
    }

    setError(null);
    // Phase 2B: generation owns the pin before lease — timeout can release safely.
    const loadGeneration = ++loadGenerationRef.current;
    claimInFlightOffset(
      inFlightOffsetsRef.current,
      dedupeKey,
      loadGeneration
    );
    didMarkInFlight = true;
    beginLoadingLease(loadGeneration);
    noteLease("acquired", { loadGeneration });
    if (currentOffset > 0) {
      noteFeedStability({
        feed: tabId,
        mounted: itemsRef.current.length,
        offset: currentOffset,
        continuation: "start",
        generation: loadGeneration,
      });
    }

    // [PWA FIX] Detect PWA context for longer timeout
    const isPWAValue = (() => {
      try {
        return isPWA();
      } catch {
        // Fallback if module not available
        return (
          window.matchMedia("(display-mode: standalone)").matches ||
          (window.navigator as any).standalone === true
        );
      }
    })();

    // S2R-C Issue C + Phase 2B: expire lease when current; always drop owned pin.
    // Duration unchanged (30s PWA / 25s web). Does not set hasMore=false.
    const timeout = isPWAValue ? 30000 : 25000;
    let timeoutId: ReturnType<typeof setTimeout> | null = scheduleTimeout(
      () => {
        timeoutId = null;
        const plan = planLoadMoreTimeoutCleanup({
          requestGeneration: loadGeneration,
          currentGeneration: loadGenerationRef.current,
          leaseOwnerGeneration: loadingLeaseRef.current.ownerGeneration,
          pinOwnerGeneration: inFlightOffsetsRef.current.get(dedupeKey),
          didMarkInFlight,
        });

        if (plan.releasePin) {
          if (
            releaseInFlightOffsetIfOwner(
              inFlightOffsetsRef.current,
              dedupeKey,
              loadGeneration
            )
          ) {
            didMarkInFlight = false;
          }
        }

        if (plan.releaseLease) {
          const expired = expireFeedLoadingLease({
            lease: loadingLeaseRef.current,
            requestGeneration: loadGeneration,
            currentGeneration: loadGenerationRef.current,
          });
          if (expired.released) {
            loadGenerationRef.current = expired.nextGeneration;
            clearLoadingUi();
            leaseExpiredForAttempt = true;
            noteLease("expired", {
              loadGeneration,
              timeoutMs: timeout,
              kind: plan.kind,
              nextGeneration: expired.nextGeneration,
            });
          }
        }

        // Cancel only while this timeout still owns the lease path (current).
        // Superseded timeouts skip cancel so shared/joined offset-0 consumers stay safe.
        if (plan.cancelRpc) {
          cancelInFlightLoadItems?.(
            activeRequestOffsetRef.current,
            actualPageSize
          );
        }

        console.warn(
          `[ProgressiveFeed] loadMore: TIMEOUT${
            isPWAValue ? " (PWA)" : ""
          } (${plan.kind}) after ${timeout}ms; late results will be ignored.`
        );
        if (plan.kind === "current") {
          consecutiveTimeoutsRef.current += 1;
        }
        if (
          (plan.kind === "current" || plan.kind === "superseded_pin_only") &&
          shouldReplaceTimedOutFeedLoad({
            consecutiveTimeouts: consecutiveTimeoutsRef.current,
          })
        ) {
          // Allow near-end pagination to resume after a hung request.
          rearmNearEndObserver();
        } else if (plan.kind === "current") {
          setNoGrowthBlockedState(true);
          echoDebugNote(
            "no_growth_entered",
            {
              attemptId,
              offset: activeRequestOffsetRef.current,
              consecutiveTimeouts: consecutiveTimeoutsRef.current,
            },
            logId
          );
        }
        echoDebugNote(
          "load_more_timeout",
          {
            attemptId,
            offset: currentOffset,
            timeoutMs: timeout,
            kind: plan.kind,
            reason: plan.reason,
            cancelRpc: plan.cancelRpc,
            releasePin: plan.releasePin,
            nextGeneration: plan.nextGeneration,
            loadGeneration,
            requestStarted: requestStartedAt != null,
          },
          logId
        );

        if (plan.kind === "current" || plan.kind === "superseded_pin_only") {
          if (!loadingRef.current) {
            setExpectingPageLatch(false);
          }
        }
      },
      timeout
    );

    try {
      // [PWA FIX] Add retry logic for PWA network issues
      const loadWithRetry = async (
        attempt = 1
      ): Promise<T[] | OffsetAwareLoadResult<T>> => {
        if (
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            mountedRef.current,
          ) ||
          !isVisibleRef.current
        ) {
          const retired = new Error("Retired feed load");
          retired.name = "AbortError";
          throw retired;
        }
        try {
          logFetchStart(
            "ProgressiveFeed",
            tabId,
            isVisibleRef.current,
            undefined
          );
          activeRequestOffsetRef.current = offsetRef.current;
          // [PHASE 2.3] Use connection-aware pageSize
          return await loadItems(offsetRef.current, actualPageSize);
        } catch (error) {
          if (
            shouldReplaceCancelledOwnedLoad({
              error,
              replacements: attempt,
              requestGeneration: loadGeneration,
              currentGeneration: loadGenerationRef.current,
              mounted: mountedRef.current,
              visible: isVisibleRef.current,
            })
          ) {
            return loadWithRetry(attempt + 1);
          }
          // Retry only while this generation still owns the attempt.
          if (attempt < 3) {
            if (shouldRetryOwnedFeedLoad({
              attempt,
              error,
              requestGeneration: loadGeneration,
              currentGeneration: loadGenerationRef.current,
              mounted: mountedRef.current,
              visible: isVisibleRef.current,
            })) {
            const delay = Math.pow(2, attempt) * 1000; // 2s, 4s, 8s
            console.warn(
              `[ProgressiveFeed] Load attempt ${attempt} failed, retrying in ${delay}ms:`,
              error
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
            return loadWithRetry(attempt + 1);
            }
          }
          throw error;
        }
      };

      requestStartedAt =
        typeof performance !== "undefined" &&
        typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      echoDebugNote(
        "feed_request_start",
        {
          attemptId,
          requestId: attemptId,
          offset: currentOffset,
          limit: actualPageSize,
          loadGeneration,
          dedupeKey,
          visibleCount,
        },
        logId
      );

      let loadResult: T[] | OffsetAwareLoadResult<T>;
      let requestOutcome: "success" | "error" = "success";
      let requestErrorName: string | null = null;
      try {
        loadResult = await loadWithRetry();
        if (
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            mountedRef.current,
          )
        ) {
          releaseLoadingLease(loadGeneration);
          return;
        }
      } catch (err) {
        requestOutcome = "error";
        requestErrorName =
          err instanceof Error ? err.name || "Error" : "unknown";
        const executionMs = Math.round(
          (typeof performance !== "undefined" &&
          typeof performance.now === "function"
            ? performance.now()
            : Date.now()) - (requestStartedAt ?? 0)
        );
        echoDebugNote(
          "feed_request_end",
          {
            attemptId,
            requestId: attemptId,
            offset: currentOffset,
            loadGeneration,
            executionMs,
            outcome: "error",
            errorName: requestErrorName,
            lateAfterLeaseExpiry: leaseExpiredForAttempt,
          },
          logId
        );
        throw err;
      }

      {
        const executionMs = Math.round(
          (typeof performance !== "undefined" &&
          typeof performance.now === "function"
            ? performance.now()
            : Date.now()) - (requestStartedAt ?? 0)
        );
        echoDebugNote(
          "feed_request_end",
          {
            attemptId,
            requestId: attemptId,
            offset: currentOffset,
            loadGeneration,
            executionMs,
            outcome: requestOutcome,
            lateAfterLeaseExpiry: leaseExpiredForAttempt,
          },
          logId
        );
      }

      if (
        !loadGenerationStillOwns(
          loadGeneration,
          loadGenerationRef.current,
          mountedRef.current,
        )
      ) {
        const discardDetail = {
          attemptId,
          reason: "generation_mismatch",
          loadGeneration,
          currentGeneration: loadGenerationRef.current,
          lateAfterLeaseExpiry: leaseExpiredForAttempt,
          visibleCount: itemsRef.current.length,
        };
        echoDebugNote("page_discarded", discardDetail, logId);
        echoDebugNote("page_rejected", discardDetail, logId);
        // S2R-C Issue A: release only our lease; never clear a newer owner's loading.
        if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
          clearLoadingUi();
          noteLease("released", {
            loadGeneration,
            reason: "generation_mismatch",
          });
        }
        return;
      }

      // [PAGINATION FIX] Normalize result - offset/hasMore use backend rows only, never client dedupe
      let {
        items: pageItems,
        consumedOffset,
        count,
        countIsAuthoritative,
        discoveryStale,
        discoveryClosed,
        __feedDiag,
      } = normalizeLoadResult(loadResult);
      if (discoveryStale) {
        if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
          clearLoadingUi();
        }
        return;
      }
      if (discoveryClosed) {
        offsetRef.current = 0;
        commitHasMore(false);
        clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
        setItems([]);
        itemsRef.current = [];
        setExpectingPageLatch(false);
        if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
          clearLoadingUi();
        }
        return;
      }

      debugRsvpFreshFetch(pageItems, "ProgressiveFeed.loadMore");

      const oldOffset = offsetRef.current;
      const requestedLimit = actualPageSize;

      // Rule 1 — Backend offset: advance by backend rows consumed (raw response length)
      let backendConsumed = consumedOffset;
      let nextOffset = oldOffset + backendConsumed;
      offsetRef.current = nextOffset;

      let nextHasMore = inferHasMoreAfterPage({
        consumedOffsetThisPage: backendConsumed,
        requestedLimit,
        nextOffset,
        count,
        countIsAuthoritative,
      });

      // Filtered-empty pages still consumed raw rows. Scan forward inside the
      // cycle cap before treating the feed as stuck. Ranking stays in loadItems.
      const homeFilteredScan = errorPresentation === "home";
      let scanPages = 1;
      while (
        shouldContinueFilteredEmptyScan({
          enabled: homeFilteredScan,
          pagesScanned: scanPages,
          maxScanPages: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
          deliveredCount: pageItems.length,
          consumedOffset: backendConsumed,
          hasMore: nextHasMore,
        })
      ) {
        if (
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            mountedRef.current,
          ) ||
          !isVisibleRef.current
        ) {
          return;
        }
        activeRequestOffsetRef.current = offsetRef.current;
        const continued = await loadItems(offsetRef.current, actualPageSize);
        if (
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            mountedRef.current,
          )
        ) {
          echoDebugNote(
            "page_discarded",
            {
              attemptId,
              reason: "generation_mismatch",
              loadGeneration,
              currentGeneration: loadGenerationRef.current,
            },
            logId
          );
          return;
        }
        const norm = normalizeLoadResult(continued);
        pageItems = norm.items;
        backendConsumed = norm.consumedOffset;
        count = norm.count;
        countIsAuthoritative = norm.countIsAuthoritative;
        __feedDiag = norm.__feedDiag ?? __feedDiag;
        const continuedFrom = offsetRef.current;
        nextOffset = continuedFrom + backendConsumed;
        offsetRef.current = nextOffset;
        nextHasMore = inferHasMoreAfterPage({
          consumedOffsetThisPage: backendConsumed,
          requestedLimit,
          nextOffset,
          count,
          countIsAuthoritative,
        });
        scanPages += 1;
        echoDebugNote(
          "empty_page_chain",
          {
            attemptId,
            pagesScanned: scanPages,
            offset: continuedFrom,
            consumed: backendConsumed,
            delivered: pageItems.length,
            nextOffset,
            hasMore: nextHasMore,
          },
          logId
        );
      }

      // Phase 2B.2B: on genuine exhaustion, wrap into the next cycle and append.
      if (
        !nextHasMore &&
        continuousCycling &&
        typeof onCycleWrap === "function"
      ) {
        let wraps = 0;
        while (wraps < HOME_FEED_CYCLE_MAX_WRAPS_PER_LOAD) {
          wraps += 1;
          const wrapRaw = await onCycleWrap(requestedLimit);
          if (!wrapRaw) break;
          const wrapNorm = normalizeLoadResult(wrapRaw);
          offsetRef.current = wrapNorm.consumedOffset;
          nextOffset = wrapNorm.consumedOffset;
          backendConsumed = wrapNorm.consumedOffset;
          count = wrapNorm.count;
          countIsAuthoritative = wrapNorm.countIsAuthoritative;
          __feedDiag = wrapNorm.__feedDiag ?? __feedDiag;
          nextHasMore = inferHasMoreAfterPage({
            consumedOffsetThisPage: wrapNorm.consumedOffset,
            requestedLimit,
            nextOffset,
            count,
            countIsAuthoritative,
          });
          if (wrapNorm.items.length === 0) {
            nextHasMore = false;
            break;
          }
          pageItems = [...pageItems, ...wrapNorm.items];
          // One successful wrap per loadMore; further pages via sentinel.
          break;
        }
      }

      const fetchedLen = pageItems.length;
      commitHasMore(nextHasMore);
      echoDebugNote(
        "page_accepted",
        {
          attemptId,
          offset: oldOffset,
          consumed: backendConsumed,
          delivered: fetchedLen,
          nextOffset,
          hasMore: nextHasMore,
          count: count ?? null,
          visibleCountBefore: visibleCount,
          visibleCountAfterEstimate: visibleCount + fetchedLen,
          lateAfterLeaseExpiry: leaseExpiredForAttempt,
        },
        logId
      );
      const media = sampleMountedMedia(containerRef.current);
      noteFeedStability({
        feed: tabId,
        mounted: itemsRef.current.length,
        offset: nextOffset,
        continuation: "complete",
        emptyDelivery: fetchedLen === 0,
        generation: loadGeneration,
        images: media.images,
        videos: media.videos,
        players: media.players,
        eager: media.eager,
        deferred: media.deferred,
        nativeIos: media.nativeIos,
      });
      if (import.meta.env.DEV && fetchedLen > 0) {
        echoDebugNotePageAppendPending(logId, {
          delivered: fetchedLen,
          loadGeneration,
          offset: oldOffset,
          prevItemsLength: itemsRef.current.length,
          attemptId,
        });
        const first = pageItems[0] as T & {
          has_images?: boolean | null;
          author_id?: string | null;
        };
        const hasImages = Boolean(first?.has_images);
        let publishedCacheHit: boolean | null = null;
        if (hasImages && first?.id) {
          try {
            publishedCacheHit = Boolean(
              getPublishedMediaCache(
                first.id,
                publishedMediaViewerKey(null)
              )?.items?.length
            );
          } catch {
            publishedCacheHit = null;
          }
        }
        echoDebugNotePageMediaSample(logId, {
          sample: "first_delivered",
          hasImages,
          publishedCacheHit,
          attemptId,
        });
      } else if (import.meta.env.DEV) {
        echoDebugClearPageAppendPending(logId, loadGeneration);
      }
      emitFeedStopDiag(nextHasMore, {
        requestedOffset: oldOffset,
        requestedLimit,
        postsLength: fetchedLen,
        count,
        countIsAuthoritative,
        consumedOffsetThisPage: backendConsumed,
        nextOffset,
        __feedDiag,
      });

      if (DEBUG_PF) {
        const ids = pageItems.map((i) => i.id);
        const first5 = ids.slice(0, 5).join(",");
        const last5 = ids.length > 5 ? ids.slice(-5).join(",") : "";
        const idsStr = ids.length <= 5 ? first5 : `${first5}...${last5}`;
        console.log(
          `[PF] page | requestedLimit=${requestedLimit} oldOffset=${oldOffset} fetchedLen=${fetchedLen} consumedOffset=${consumedOffset} nextOffset=${nextOffset} count=${
            count ?? "n/a"
          } hasMore=${nextHasMore} ids=${idsStr}`
        );
      }

      if (fetchedLen === 0) {
        emptyDisplayStreakRef.current += 1;
        if (
          filteredEmptyScanNeedsUserResume({
            enabled: homeFilteredScan,
            pagesScanned: scanPages,
            maxScanPages: HOME_FEED_CYCLE_MAX_SCAN_PAGES,
            deliveredCount: fetchedLen,
            hasMore: nextHasMore,
          })
        ) {
          if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
            clearLoadingUi();
          }
          setExpectingPageLatch(false);
          setNoGrowthBlockedState(true);
          echoDebugNote(
            "no_growth_entered",
            {
              attemptId,
              reason: "filtered_empty_scan_cap",
              pagesScanned: scanPages,
              offset: offsetRef.current,
              visibleCount: itemsRef.current.length,
            },
            logId
          );
          return;
        }
        if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
          clearLoadingUi();
          noteLease("released", {
            loadGeneration,
            reason: "empty_display_page",
          });
        }
        if (DEBUG_PF) {
          console.log("[PF] loadMore exit: displayed empty", {
            logId,
            nextOffset,
            hasMore: nextHasMore,
            emptyStreak: emptyDisplayStreakRef.current,
          });
        }
        if (nextHasMore) {
          const maxChains =
            itemsRef.current.length > 0
              ? MAX_EMPTY_DISPLAY_CHAINS
              : MAX_CHAINED_LOADS;
          // H2: keep expecting latch across chain gaps (lease already released).
          setExpectingPageLatch(true);
          scheduleRaf(() => {
            if (
              chainCountRef.current < maxChains &&
              hasMoreRef.current &&
              !loadingRef.current &&
              !softRefreshInFlightRef.current &&
              initialLoadCompleteRef.current
            ) {
              chainCountRef.current++;
              const childAttemptId = allocateEchoFeedLoadAttemptId();
              echoDebugNote(
                "empty_page_chain",
                {
                  attemptId: childAttemptId,
                  parentAttemptId: attemptId,
                  emptyStreak: emptyDisplayStreakRef.current,
                  offset: offsetRef.current,
                  chainCount: chainCountRef.current,
                  maxChains,
                  visibleCount: itemsRef.current.length,
                },
                logId
              );
              pendingLoadAttemptIdRef.current = childAttemptId;
              void loadMoreRef.current?.();
              // Phase 2C: orphan latch (expecting, no lease) → one sticky rearm.
              if (!loadingRef.current && expectingPageRef.current) {
                rearmNearEndObserver();
              }
            } else {
              chainCountRef.current = 0;
              // Stopped chaining with still-empty list — settle (no infinite skeleton).
              if (itemsRef.current.length === 0) {
                setEmptySurfaceAwaitingInitialResponse(false);
                setExpectingPageLatch(false);
              } else if (hasMoreRef.current) {
                // Budget spent: recoverable footer, not false exhaustion or auto-storm.
                setExpectingPageLatch(false);
                setNoGrowthBlockedState(true);
                echoDebugNote(
                  "no_growth_entered",
                  {
                    attemptId,
                    emptyStreak: emptyDisplayStreakRef.current,
                    offset: offsetRef.current,
                    visibleCount: itemsRef.current.length,
                  },
                  logId
                );
              } else {
                setExpectingPageLatch(false);
              }
            }
          });
        } else if (itemsRef.current.length === 0) {
          setEmptySurfaceAwaitingInitialResponse(false);
          setExpectingPageLatch(false);
        } else {
          setExpectingPageLatch(false);
        }
      } else {
        emptyDisplayStreakRef.current = 0;
        consecutiveTimeoutsRef.current = 0;
        setNoGrowthBlockedState(false);
        // Full page already accepted for offsets/hasMore — presentation may batch
        // or (DEV Home) stage into bounded chunks. UI dedupe does not affect offset.
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }

        // Kick off batch activities fetch BEFORE setItems (feed returns first_image_url only; batch gets full carousel)
        const idsNeedingActivities = pageItems
          .filter(
            (item: T & { activity_count?: number }) =>
              (item.activity_count ?? 0) > 0
          )
          .map((item) => item.id);
        if (idsNeedingActivities.length > 0) {
          batchFetchActivitiesForPosts(idsNeedingActivities);
        }

        setEmptySurfaceAwaitingInitialResponse(false);

        debugRsvpMerged(pageItems, "loadMore-append-merge", {
          prevHadDebugId: itemsRef.current.some(
            (p) => p.id === DEBUG_RSVP_POST_ID
          ),
          fetchHadDebugId: pageItems.some((p) => p.id === DEBUG_RSVP_POST_ID),
          appendedDebugId: pageItems.some((p) => p.id === DEBUG_RSVP_POST_ID),
        });

        // [CHAIN] If sentinel still near bottom, chain loadMore (cap 1) without requiring scroll
        const tryChain = () => {
          if (stagedPresentingRef.current) return;
          if (
            chainCountRef.current < MAX_CHAINED_LOADS &&
            hasMoreRef.current &&
            isSentinelNearBottom() &&
            !loadingRef.current &&
            !softRefreshInFlightRef.current &&
            initialLoadCompleteRef.current
          ) {
            // Keep visual latch between lease release and next beginLoadingLease.
            setExpectingPageLatch(true);
            chainCountRef.current++;
            void loadMoreRef.current?.();
            // Phase 2C: orphan latch (expecting, no lease) → one sticky rearm.
            if (!loadingRef.current && expectingPageRef.current) {
              rearmNearEndObserver();
            }
          } else {
            chainCountRef.current = 0;
            if (!hasMoreRef.current) {
              setExpectingPageLatch(false);
            } else if (isSentinelNearBottom()) {
              // Still near end with more pages — keep compact footer until IO/rearm loads.
              setExpectingPageLatch(false);
            } else {
              setExpectingPageLatch(false);
            }
            // Sticky IO: re-arm so a still-intersecting sentinel can fire again.
            rearmNearEndObserver();
          }
        };

        commitAcceptedPageItems({
          pageItems,
          loadGeneration,
          attemptId,
          offset: oldOffset,
          continuation: true,
          releaseLease: () => {
            if (
              releaseFeedLoadingLeaseIfOwner(
                loadingLeaseRef.current,
                loadGeneration
              )
            ) {
              clearLoadingUi();
              noteLease("released", {
                loadGeneration,
                reason: "page_appended",
              });
            }
          },
          onPresentationSettled: (committed) => {
            scheduleRaf(() => scheduleRaf(tryChain));
            if (!setCachedItems) return;
            if (!mountedRef.current || !isVisibleRef.current) return;
            if (loadGenerationRef.current !== loadGeneration) return;
            setCachedItems(committed);
          },
        });
      }

      // Rule 4 — No probe requests: end inferred from count/limit above
    } catch (err) {
      if (
        !loadGenerationStillOwns(
          loadGeneration,
          loadGenerationRef.current,
          mountedRef.current,
        )
      ) {
        if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
          clearLoadingUi();
          noteLease("released", {
            loadGeneration,
            reason: "error_generation_mismatch",
            lateAfterLeaseExpiry: leaseExpiredForAttempt,
          });
        }
        return;
      }
      if (
        shouldSurfaceFeedLoadError(err, {
          superseded: loadGeneration !== loadGenerationRef.current,
          cancelled: !mountedRef.current || !isVisibleRef.current,
        })
      ) {
        setError(err);
      }
      releaseLoadingLease(loadGeneration);
      console.error("[ProgressiveFeed] Failed to load items:", err);
      if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
        clearLoadingUi();
        noteLease("released", {
          loadGeneration,
          reason: "request_error",
          lateAfterLeaseExpiry: leaseExpiredForAttempt,
        });
      }
      setExpectingPageLatch(false);
      if (itemsRef.current.length === 0) {
        setEmptySurfaceAwaitingInitialResponse(false);
      }
    } finally {
      // Phase 2B: only drop the pin if this generation still owns it.
      if (didMarkInFlight) {
        releaseInFlightOffsetIfOwner(
          inFlightOffsetsRef.current,
          dedupeKey,
          loadGeneration
        );
        didMarkInFlight = false;
      }
      // Safety: never leave our lease held after the request settles.
      if (releaseFeedLoadingLeaseIfOwner(loadingLeaseRef.current, loadGeneration)) {
        clearLoadingUi();
        noteLease("released", {
          loadGeneration,
          reason: "finally",
          lateAfterLeaseExpiry: leaseExpiredForAttempt,
        });
      }

      // Clear timeout if it exists
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (DEBUG_PF) {
        console.log("[PF loadMore] finally", {
          offsetRef: offsetRef.current,
          inFlightOffsetsRef: Array.from(inFlightOffsetsRef.current.keys()),
          loadingRef: loadingRef.current,
        });
      }
      // [PASS 2 C] Post-load scheduling removed. Rely on IO + user scroll for more loads.
    }
  }, [
    loadItems,
    maxItems,
    setCachedItems,
    actualPageSize,
    shouldPause,
    scheduleTimeout,
    scheduleRaf,
    isSentinelNearBottom,
    rearmNearEndObserver,
    commitAcceptedPageItems,
    tabId,
    commitHasMore,
    beginLoadingLease,
    releaseLoadingLease,
    clearLoadingUi,
    emitFeedStopDiag,
    setExpectingPageLatch,
    setNoGrowthBlockedState,
    cancelInFlightLoadItems,
    abandonSoftRefreshForPagination,
    logId,
    errorPresentation,
  ]);

  // Store loadMore in ref for use in other hooks
  loadMoreRef.current = loadMore;

  /** H2: user-driven resume after empty-display chain budget (no auto RPC storm). */
  const retryAfterNoGrowth = useCallback(() => {
    if (!isVisibleRef.current || !hasMoreRef.current) return;
    emptyDisplayStreakRef.current = 0;
    chainCountRef.current = 0;
    consecutiveTimeoutsRef.current = 0;
    setNoGrowthBlockedState(false);
    setExpectingPageLatch(true);
    void loadMoreRef.current?.({ userDemanded: true });
  }, [setExpectingPageLatch, setNoGrowthBlockedState]);

  // home-recovery-retry: same path as manual Retry. One attempt per epoch.
  useEffect(() => {
    if (errorPresentation !== "home") return;
    if (!homeRecoveryEpoch) return;
    if (homeRecoveryEpoch === consumedRecoveryEpochRef.current) return;
    if (!isVisible) return;
    consumedRecoveryEpochRef.current = homeRecoveryEpoch;
    if (items.length === 0 && error) {
      noteFeedStability({
        feed: tabId,
        mounted: 0,
        recovery: "empty_error_retry",
      });
      setError(null);
      void loadMoreRef.current?.({ userDemanded: true });
      return;
    }
    // Resume eligible pagination once. Previously loaded posts stay put.
    if (items.length > 0 && hasMoreRef.current && !noGrowthBlockedRef.current) {
      rearmNearEndObserver();
    }
  }, [
    homeRecoveryEpoch,
    isVisible,
    items.length,
    error,
    errorPresentation,
    rearmNearEndObserver,
  ]);

  // Virtual scrolling
  const virtualScrolling = useVirtualScrolling({
    itemCount: items.length,
    itemHeight,
    container: containerRef.current || window,
    bufferSize: actualBufferSize,
    enabled: enableVirtualScrolling && items.length > 50,
  });

  // [STEP 2] useScrollStopDetection removed - it disconnected IO and caused "skeleton until scroll" behavior

  // [FIX] Disable SWR when using ProgressiveFeed - it conflicts with progressive loading
  // SWR was loading 1 item with offset 0, interfering with the main loading mechanism
  // ProgressiveFeed handles initial load via IntersectionObserver and loadMore
  const { data: swrData, isValidating } = useStaleWhileRevalidate({
    loadFresh: async () => {
      // Disabled - ProgressiveFeed handles loading
      return [];
    },
    getCached: getCachedItems,
    setCached: setCachedItems,
    revalidateOnMount: false,
    enabled: false, // Disable SWR - ProgressiveFeed handles all loading
  });

  // [REMOVED] SWR data update effect - SWR is disabled to prevent conflicts

  // Initial load: fill viewport if no initial items
  // [FIX] Check cache in useEffect, not during render
  // This prevents re-render loops when getCachedItems reference changes
  useEffect(() => {
    // Parent already merged cache + prepend + drafts into `authoritativeHydratedSeed`
    if (authoritativeSeedUsedRef.current) return;

    if (items.length > 0) {
      if (DEBUG_RSVP_POST_ID) {
        const row = items.find((i) => i.id === DEBUG_RSVP_POST_ID);
        if (row) {
          const r = row as Record<string, unknown>;
          console.log("RSVP DEBUG ProgressiveFeed mount effect", {
            branch: "skipped_cache_lookup_items_already_nonempty",
            itemsLen: items.length,
            id: row.id,
            rsvp_capacity: r.rsvp_capacity,
            typeof_rsvp_capacity: typeof r.rsvp_capacity,
          });
        }
      }
      return; // Already have items from initialItems prop
    }

    // Check cache ONCE on mount (not during render)
    // This prevents re-render loops when getCachedItems reference changes
    if (getCachedItems) {
      const cached = getCachedItems();
      if (cached && cached.length > 0) {
        // Deduplicate by ID
        const deduplicated = Array.from(
          new Map(cached.map((item) => [item.id, item])).values()
        );
        const patched = applyPendingPostPatchesToItems(
          deduplicated as Array<Record<string, unknown> & { id?: string }>
        ) as T[];
        if (DEBUG_RSVP_POST_ID) {
          const ch = deduplicated.find((i) => i.id === DEBUG_RSVP_POST_ID);
          if (ch) {
            const row = ch as Record<string, unknown>;
            console.log("RSVP DEBUG cache hydrate hit", {
              id: ch.id,
              rsvp_capacity: row.rsvp_capacity,
              typeof_rsvp_capacity: typeof row.rsvp_capacity,
            });
          }
          console.log("RSVP DEBUG ProgressiveFeed mount cache branch", {
            earlyReturnSkippedRpc: true,
            cacheLen: deduplicated.length,
            debugPostInCache: !!ch,
          });
        }
        setItems(patched);
        offsetRef.current = patched.length;
        debugRsvpMerged(patched, "after-cache-hydrate-setItems");
        if (setCachedItems) {
          setCachedItems(patched);
        }
        initialLoadCompleteRef.current = true;
        setEmptySurfaceAwaitingInitialResponse(false);
        if (backgroundRevalidateOnMount) {
          scheduleBackgroundRevalidate();
        } else {
          captureSoftBaselineEpoch();
        }
        return; // Cache loaded, don't proceed to API load
      }
    }
    // [FIX] Empty deps - only run on mount
    // This prevents re-running when getCachedItems reference changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Intentionally empty - only run once on mount

  useEffect(() => {
    if (!isVisible) return;

    if (settledEmptyCollectionRef.current) {
      initialLoadCompleteRef.current = true;
      setEmptySurfaceAwaitingInitialResponse(false);
      if (hasMoreRef.current) commitHasMore(false);
      return;
    }
    const membershipNow = collectionMembershipRef.current;
    if (
      membershipNow &&
      membershipNow.revision > membershipNow.reconciledRevision
    ) {
      return;
    }

    // A confirmed empty page has nothing further to load. Hiding the tab can
    // clear the completion flag while a late response sets hasMore false, and
    // the next visit must not stay on the skeleton.
    if (itemsRef.current.length === 0 && !hasMoreRef.current) {
      initialLoadCompleteRef.current = true;
      initialLoadGuardRef.current = false;
      setEmptySurfaceAwaitingInitialResponse(false);
      return;
    }

    if (items.length === 0 && initialLoadCompleteRef.current) {
      if (!hasMoreRef.current) {
        setEmptySurfaceAwaitingInitialResponse(false);
        return;
      }
      initialLoadCompleteRef.current = false;
      setEmptySurfaceAwaitingInitialResponse(true);
    }

    initialLoadRunCountRef.current += 1;

    // Guard: Prevent multiple simultaneous initial loads
    if (initialLoadGuardRef.current) {
      if (DEBUG_PF) {
        console.log("[PF] initialLoad blocked: guard set", { logId });
      }
      return;
    }

    // Only do initial load if we have no items and haven't started loading
    if (
      items.length === 0 &&
      hasMore &&
      !loadingRef.current &&
      !isLoadingMore &&
      !externalLoading &&
      !initialLoadCompleteRef.current // Prevent running if already completed
    ) {
      if (DEBUG_PF) {
        console.log("[PF] initialLoad start", { logId });
      }
      initialLoadGuardRef.current = true; // Set guard
      // PWA FIX: Add small delay for PWA to ensure DOM is ready
      const performInitialLoad = () => {
        const initialLoadSize = calculateInitialLoadSize();
        const loadGeneration = ++loadGenerationRef.current;
        beginLoadingLease(loadGeneration);
        let replaceInitial = false;

        logFetchStart("ProgressiveFeed", tabId, isVisible, undefined);
        loadItems(0, initialLoadSize)
          .then((loadResult) => {
            if (
              !loadGenerationStillOwns(
                loadGeneration,
                loadGenerationRef.current,
                mountedRef.current,
              )
            ) {
              releaseLoadingLease(loadGeneration);
              return;
            }
            initialCancellationReplacementsRef.current = 0;
            const {
              items: fetchedItems,
              consumedOffset,
              count,
              countIsAuthoritative,
              discoveryStale,
              discoveryClosed,
              __feedDiag,
            } = normalizeLoadResult(loadResult);
            if (discoveryStale) {
              releaseLoadingLease(loadGeneration);
              initialLoadGuardRef.current = false;
              if (itemsRef.current.length === 0) {
                initialLoadCompleteRef.current = false;
                setEmptySurfaceAwaitingInitialResponse(true);
                window.setTimeout(() => {
                  if (!mountedRef.current || itemsRef.current.length > 0) return;
                  if (initialLoadGuardRef.current || loadingRef.current) return;
                  performInitialLoad();
                }, 0);
              }
              return;
            }
            if (discoveryClosed) {
              releaseLoadingLease(loadGeneration);
              offsetRef.current = 0;
              commitHasMore(false);
              clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
              setItems([]);
              itemsRef.current = [];
              initialLoadCompleteRef.current = true;
              initialLoadGuardRef.current = false;
              setEmptySurfaceAwaitingInitialResponse(false);
              setExpectingPageLatch(false);
              return;
            }

            debugRsvpFreshFetch(fetchedItems, "ProgressiveFeed.initialLoad");

            const fetchedLen = fetchedItems.length;
            const requestedLimit = initialLoadSize;
            const oldOffset = 0;
            const nextOffset = consumedOffset;

            // Rule 1 — Backend offset: advance by backend rows consumed
            offsetRef.current = consumedOffset;

            const nextHasMore = inferHasMoreAfterPage({
              consumedOffsetThisPage: consumedOffset,
              requestedLimit,
              nextOffset,
              count,
              countIsAuthoritative,
            });
            commitHasMore(nextHasMore);
            echoDebugNote(
              "page_accepted",
              {
                offset: oldOffset,
                consumed: consumedOffset,
                delivered: fetchedLen,
                nextOffset,
                hasMore: nextHasMore,
                count: count ?? null,
                initial: true,
              },
              logId
            );
            emitFeedStopDiag(nextHasMore, {
              requestedOffset: oldOffset,
              requestedLimit,
              postsLength: fetchedLen,
              count,
              countIsAuthoritative,
              consumedOffsetThisPage: consumedOffset,
              nextOffset,
              __feedDiag,
            });

            if (DEBUG_PF) {
              const ids = fetchedItems.map((i) => i.id);
              const first5 = ids.slice(0, 5).join(",");
              const last5 = ids.length > 5 ? ids.slice(-5).join(",") : "";
              const idsStr = ids.length <= 5 ? first5 : `${first5}...${last5}`;
              console.log(
                `[PF] page | requestedLimit=${requestedLimit} oldOffset=${oldOffset} fetchedLen=${fetchedLen} consumedOffset=${consumedOffset} nextOffset=${nextOffset} count=${
                  count ?? "n/a"
                } hasMore=${nextHasMore} ids=${idsStr}`
              );
            }

            if (fetchedLen > 0) {
              if (import.meta.env.DEV) {
                echoDebugNotePageAppendPending(logId, {
                  delivered: fetchedLen,
                  loadGeneration,
                  offset: oldOffset,
                  prevItemsLength: itemsRef.current.length,
                });
                const first = fetchedItems[0] as T & {
                  has_images?: boolean | null;
                };
                const hasImages = Boolean(first?.has_images);
                let publishedCacheHit: boolean | null = null;
                if (hasImages && first?.id) {
                  try {
                    publishedCacheHit = Boolean(
                      getPublishedMediaCache(
                        first.id,
                        publishedMediaViewerKey(null)
                      )?.items?.length
                    );
                  } catch {
                    publishedCacheHit = null;
                  }
                }
                echoDebugNotePageMediaSample(logId, {
                  sample: "first_delivered_initial",
                  hasImages,
                  publishedCacheHit,
                });
              }
              initialLoadCompleteRef.current = true;
              setEmptySurfaceAwaitingInitialResponse(false);

              // Kick off batch activities fetch BEFORE setItems (feed returns first_image_url only; batch gets full carousel)
              const idsNeedingActivities = fetchedItems
                .filter(
                  (item: T & { activity_count?: number }) =>
                    (item.activity_count ?? 0) > 0
                )
                .map((item) => item.id);
              if (idsNeedingActivities.length > 0) {
                batchFetchActivitiesForPosts(idsNeedingActivities);
              }

              const tryChainInitial = () => {
                if (stagedPresentingRef.current) return;
                if (
                  chainCountRef.current < MAX_CHAINED_LOADS &&
                  hasMoreRef.current &&
                  isSentinelNearBottom() &&
                  !loadingRef.current &&
                  !softRefreshInFlightRef.current &&
                  initialLoadCompleteRef.current
                ) {
                  // Keep/renew expecting — a real follow-up loadMore is starting.
                  setExpectingPageLatch(true);
                  chainCountRef.current++;
                  loadMoreRef.current?.();
                } else {
                  chainCountRef.current = 0;
                  // P0: initial lease left expecting=true; clear when no next request owns it.
                  setExpectingPageLatch(false);
                  rearmNearEndObserver();
                }
              };

              debugRsvpMerged(fetchedItems, "initialLoad-append-merge", {
                prevHadDebugId: itemsRef.current.some(
                  (p) => p.id === DEBUG_RSVP_POST_ID
                ),
                fetchHadDebugId: fetchedItems.some(
                  (p) => p.id === DEBUG_RSVP_POST_ID
                ),
                appendedDebugId: fetchedItems.some(
                  (p) => p.id === DEBUG_RSVP_POST_ID
                ),
              });

              commitAcceptedPageItems({
                pageItems: fetchedItems,
                loadGeneration,
                offset: oldOffset,
                releaseLease: () => {
                  releaseLoadingLease(loadGeneration);
                  // Allow remount/retry even if later presentation chunks cancel.
                  initialLoadGuardRef.current = false;
                },
                onPresentationSettled: (committed) => {
                  scheduleRaf(() => scheduleRaf(tryChainInitial));
                  if (!setCachedItems) return;
                  if (!mountedRef.current || !isVisibleRef.current) return;
                  if (loadGenerationRef.current !== loadGeneration) return;
                  setCachedItems(committed);
                },
              });
            } else {
              releaseLoadingLease(loadGeneration);
              initialLoadCompleteRef.current = true;
              initialLoadGuardRef.current = false;
              if (DEBUG_PF) {
                console.log("[PF] initialLoad no displayed items", {
                  logId,
                  hasMore: nextHasMore,
                });
              }
              if (nextHasMore) {
                // Zero displayed rows with more backend pages (e.g. unseen-first
                // filtered the whole first page). Keep awaiting so we do not flash
                // emptyMessage before chained loadMore settles.
                scheduleRaf(() => scheduleRaf(() => {
                  if (
                    chainCountRef.current < MAX_CHAINED_LOADS &&
                    hasMoreRef.current &&
                    !loadingRef.current &&
                    !softRefreshInFlightRef.current &&
                    initialLoadCompleteRef.current
                  ) {
                    setExpectingPageLatch(true);
                    chainCountRef.current++;
                    loadMoreRef.current?.();
                  } else {
                    chainCountRef.current = 0;
                    setExpectingPageLatch(false);
                    if (itemsRef.current.length === 0) {
                      setEmptySurfaceAwaitingInitialResponse(false);
                    }
                  }
                }));
              } else {
                // Genuine successful empty first page.
                setEmptySurfaceAwaitingInitialResponse(false);
                setExpectingPageLatch(false);
              }
            }
          })
          .catch((err) => {
            if (
              !loadGenerationStillOwns(
                loadGeneration,
                loadGenerationRef.current,
                mountedRef.current,
              )
            ) {
              releaseLoadingLease(loadGeneration);
              setExpectingPageLatch(false);
              return;
            }
            const errorMessage =
              err instanceof Error ? err.message : String(err);

            if (itemsRef.current.length === 0 && getCachedItems) {
              const cached = getCachedItems();
              if (cached && cached.length > 0) {
                const deduplicated = Array.from(
                  new Map(cached.map((item) => [item.id, item])).values()
                );
                setItems(deduplicated);
                offsetRef.current = deduplicated.length;
                itemsRef.current = deduplicated;
                initialLoadCompleteRef.current = true;
                setEmptySurfaceAwaitingInitialResponse(false);
              }
            }

            if (
              itemsRef.current.length === 0 &&
              shouldReplaceCancelledOwnedLoad({
                error: err,
                replacements: initialCancellationReplacementsRef.current,
                requestGeneration: loadGeneration,
                currentGeneration: loadGenerationRef.current,
                mounted: mountedRef.current,
                visible: isVisibleRef.current,
              })
            ) {
              replaceInitial = true;
              initialCancellationReplacementsRef.current += 1;
              setError(null);
              setEmptySurfaceAwaitingInitialResponse(true);
              initialLoadCompleteRef.current = false;
              initialLoadGuardRef.current = false;
              releaseLoadingLease(loadGeneration);
              setExpectingPageLatch(false);
              scheduleTimeout(() => {
                if (!mountedRef.current || !isVisibleRef.current) return;
                initialLoadGuardRef.current = true;
                performInitialLoad();
              }, 0);
              return;
            }

            if (
              shouldSurfaceFeedLoadError(err, {
                superseded: loadGeneration !== loadGenerationRef.current,
                cancelled: !mountedRef.current,
              })
            ) {
              setError(err);
            }
            console.error("[ProgressiveFeed] Initial load failed:", err);
            releaseLoadingLease(loadGeneration);
            setExpectingPageLatch(false);
            initialLoadCompleteRef.current = true;
            initialLoadGuardRef.current = false; // [DIAGNOSTIC] Reset guard on error
            // Failures must not leave an indefinite skeleton; never mislabel as empty.
            setEmptySurfaceAwaitingInitialResponse(false);
            if (DEBUG_PF) {
              console.log("[PF] initialLoad error", {
                logId,
                error: errorMessage,
              });
            }
          })
          .finally(() => {
            captureSoftBaselineEpoch();
            // Do not clear emptySurfaceAwaitingInitialResponse here — a zero-display
            // first page with hasMore still pending chain must keep the skeleton.
            if (replaceInitial) return;
            if (itemsRef.current.length === 0) {
              initialLoadCompleteRef.current = true;
            }
          });
      };

      if (isPWAValue) {
        const timer = scheduleTimeout(performInitialLoad, 100);
        return () => {
          clearTimeout(timer);
          if (initialLoadGuardRef.current) initialLoadGuardRef.current = false;
        };
      } else {
        performInitialLoad();
      }
    } else if (
      items.length > 0 ||
      (Array.isArray(initialItems) && initialItems.length > 0)
    ) {
      // If we have items (from cache or non-empty initialItems), mark complete
      initialLoadCompleteRef.current = true;
      setEmptySurfaceAwaitingInitialResponse(false);
      if (backgroundRevalidateOnMount && !authoritativeHydratedSeed?.length) {
        scheduleBackgroundRevalidate();
      } else {
        captureSoftBaselineEpoch();
      }
    }

    // [FIX] Do NOT reset guard in cleanup - prevents StrictMode mount/unmount/mount from
    // clearing the guard and triggering a second initial-load RPC. Guard is still reset on error
    // so real failures can retry. On real unmount the ref is discarded.
    return () => {};
  }, [isVisible]);

  const removedMembershipSignature = (collectionMembership?.removedIds ?? []).join(
    ","
  );
  useEffect(() => {
    if (!removedMembershipSignature) return;
    const drop = new Set(removedMembershipSignature.split(","));
    setItems((prev) => {
      const next = prev.filter((item) => !drop.has(item.id));
      if (next.length === prev.length) return prev;
      if (offsetRef.current > next.length) offsetRef.current = next.length;
      return next;
    });
  }, [removedMembershipSignature]);

  // One authoritative window when saved membership is dirty and the list is visible.
  useEffect(() => {
    const visible = isVisible ?? true;
    const becameVisible = visible && !wasVisibleForMembershipRef.current;
    wasVisibleForMembershipRef.current = visible;
    const membership = collectionMembership;
    if (!membership) return;
    if (
      !shouldRequestCollectionReconcile({
        membership,
        visible,
        becameVisible,
      })
    ) {
      return;
    }

    const requestedRevision = membership.revision;
    const generation = getSessionGeneration();
    const limit = Math.max(
      actualPageSize,
      itemsRef.current.length || actualPageSize
    );
    let cancelled = false;
    const loadGeneration = ++loadGenerationRef.current;

    void (async () => {
      try {
        const loadResult = await loadItems(0, limit);
        if (
          cancelled ||
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            mountedRef.current
          ) ||
          !sessionStillOwns(generation)
        ) {
          return;
        }
        const normalized = normalizeLoadResult(loadResult);
        if (normalized.discoveryStale) return;
        if (normalized.discoveryClosed) {
          offsetRef.current = 0;
          commitHasMore(false);
          setItems([]);
          itemsRef.current = [];
          initialLoadCompleteRef.current = true;
          setEmptySurfaceAwaitingInitialResponse(false);
          return;
        }
        const loadedWindow = nextCollectionWindow(normalized.items, limit);
        offsetRef.current = loadedWindow.nextOffset;
        commitHasMore(loadedWindow.hasMore);
        clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
        setItems(loadedWindow.items);
        initialLoadCompleteRef.current = true;
        setEmptySurfaceAwaitingInitialResponse(false);
        onCollectionReconciledRef.current?.(requestedRevision, loadedWindow.items);
      } catch {
        if (cancelled || !mountedRef.current) return;
        onCollectionReconcileFailedRef.current?.(requestedRevision);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    collectionMembership,
    isVisible,
    actualPageSize,
    loadItems,
    commitHasMore,
  ]);

  // Refetch offset 0 in place when soft-refresh epoch bumps — keeps existing rows until fresh first page merges
  useEffect(() => {
    const target = mergedSoftRefreshEpoch;
    if (
      target <= 0 ||
      !softBaselineCapturedRef.current ||
      target <= softBaselineEpochRef.current
    ) {
      return;
    }
    if (!isVisible) return;
    if (
      !isTabActivationWorkReady({
        visible: true,
        activationReady: activationReadyRef.current,
      })
    ) {
      // Hidden→visible gate still closed — soft refresh retries via
      // activationResumeEpoch after double-rAF.
      return;
    }
    const ready =
      initialLoadCompleteRef.current || itemsRef.current.length > 0;
    if (!ready || softRefreshInFlightRef.current) return;
    if (skipOffsetZeroHeadReplace) {
      captureSoftBaselineEpoch();
      echoDebugNote(
        "soft_refresh_skipped",
        { reason: "skip_offset_zero_head_replace" },
        logId
      );
      return;
    }

    // R1A best-effort: skip optional mount soft refresh when already near end
    // so pagination is not deferred behind an offset-0 revalidate.
    if (isSentinelNearBottom()) {
      captureSoftBaselineEpoch();
      echoDebugNote(
        "soft_refresh_skipped",
        { reason: "near_end_defer" },
        logId
      );
      return;
    }

    let cancelled = false;
    softRefreshInFlightRef.current = true;
    echoDebugNote(
      "soft_refresh_start",
      { loadGeneration: loadGenerationRef.current + 1 },
      logId
    );
    noteFeedStability({
      feed: tabId,
      mounted: itemsRef.current.length,
      refresh: "soft_refresh_start",
    });
    // S2R-C Issue A: abandon any in-flight loadMore lease before bumping generation.
    cancelStagedPresentation("soft_refresh");
    clearFeedLoadingLease(loadingLeaseRef.current);
    clearLoadingUi();
    const loadGeneration = ++loadGenerationRef.current;
    setExpectingPageLatch(false);
    setNoGrowthBlockedState(false);

    const runLimit = calculateInitialLoadSize();

    // P0: soft refresh has no lease timeout today — bound it like loadMore so a
    // hung offset-0 RPC cannot block pagination indefinitely.
    const softIsPwa = (() => {
      try {
        return isPWA();
      } catch {
        return (
          window.matchMedia("(display-mode: standalone)").matches ||
          (window.navigator as { standalone?: boolean }).standalone === true
        );
      }
    })();
    const softTimeoutMs = softIsPwa ? 30000 : 25000;
    let softTimeoutId: ReturnType<typeof setTimeout> | null = scheduleTimeout(
      () => {
        softTimeoutId = null;
        softTimeoutIdRef.current = null;
        if (cancelled) return;
        if (loadGeneration !== loadGenerationRef.current) return;
        cancelInFlightLoadItems?.(0, runLimit);
        loadGenerationRef.current += 1;
        softRefreshInFlightRef.current = false;
        console.warn(
          `[ProgressiveFeed] softRefresh: TIMEOUT after ${softTimeoutMs}ms; pagination unblocked.`
        );
        echoDebugNote(
          "soft_refresh_timeout",
          { softTimeoutMs },
          logId
        );
        rearmNearEndObserver();
      },
      softTimeoutMs
    );
    softTimeoutIdRef.current = softTimeoutId;

    void (async () => {
      try {
        if (cancelled || !mountedRef.current) return;

        onSoftRefreshStart?.();
        logFetchStart(
          "ProgressiveFeed",
          tabId,
          isVisibleRef.current,
          undefined
        );

        const loadResult = await loadItems(0, runLimit);

        if (
          cancelled ||
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            mountedRef.current,
          )
        ) {
          return;
        }

        const normalized = normalizeLoadResult(loadResult);
        if (normalized.discoveryStale) return;
        if (normalized.discoveryClosed) {
          offsetRef.current = 0;
          commitHasMore(false);
          clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
          setItems([]);
          itemsRef.current = [];
          initialLoadCompleteRef.current = true;
          setEmptySurfaceAwaitingInitialResponse(false);
          setExpectingPageLatch(false);
          captureSoftBaselineEpoch();
          return;
        }
        const fetchedItems = normalized.items;
        const consumedOffset = normalized.consumedOffset;
        const count = normalized.count;
        const countIsAuthoritative = normalized.countIsAuthoritative;
        const __feedDiag = normalized.__feedDiag;

        debugRsvpFreshFetch(fetchedItems, "ProgressiveFeed.softRefresh");

        const fetchedLen = fetchedItems.length;
        const nextOffset = consumedOffset;
        const nextHasMore = inferHasMoreAfterPage({
          consumedOffsetThisPage: consumedOffset,
          requestedLimit: runLimit,
          nextOffset,
          count,
          countIsAuthoritative,
        });

        if (fetchedLen === 0 && !nextHasMore) {
          offsetRef.current = nextOffset;
          commitHasMore(false);
          emitFeedStopDiag(false, {
            requestedOffset: 0,
            requestedLimit: runLimit,
            postsLength: 0,
            count,
            countIsAuthoritative,
            consumedOffsetThisPage: consumedOffset,
            nextOffset,
            __feedDiag,
          });
          clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
          setItems([]);
          if (setCachedItems) {
            scheduleTimeout(() => {
              if (!mountedRef.current) return;
              setCachedItems([]);
            }, 0);
          }
          captureSoftBaselineEpoch();
          onSoftRefreshDone?.({
            returnedCount: 0,
            firstPostId: null,
          });
          return;
        }

        if (fetchedLen === 0 && nextHasMore) {
          offsetRef.current = nextOffset;
          commitHasMore(true);
          emitFeedStopDiag(true, {
            requestedOffset: 0,
            requestedLimit: runLimit,
            postsLength: 0,
            count,
            countIsAuthoritative,
            consumedOffsetThisPage: consumedOffset,
            nextOffset,
            __feedDiag,
          });
          captureSoftBaselineEpoch();
          chainCountRef.current = 0;
          scheduleRaf(() => scheduleRaf(() => {
            if (
              chainCountRef.current < MAX_CHAINED_LOADS &&
              hasMoreRef.current &&
              !loadingRef.current &&
              !softRefreshInFlightRef.current &&
              initialLoadCompleteRef.current
            ) {
              chainCountRef.current++;
              loadMoreRef.current?.();
            }
          }));
          onSoftRefreshDone?.({
            returnedCount: 0,
            firstPostId: null,
          });
          return;
        }

        const firstPublished = fetchedItems.find((it) => !isDraftRow(it));

        offsetRef.current = nextOffset;
        commitHasMore(nextHasMore);
        emitFeedStopDiag(nextHasMore, {
          requestedOffset: 0,
          requestedLimit: runLimit,
          postsLength: fetchedLen,
          count,
          countIsAuthoritative,
          consumedOffsetThisPage: consumedOffset,
          nextOffset,
          __feedDiag,
        });

        const idsNeedingActivities = fetchedItems
          .filter(
            (item: T & { activity_count?: number }) =>
              (item.activity_count ?? 0) > 0
          )
          .map((item) => item.id);
        if (idsNeedingActivities.length > 0) {
          batchFetchActivitiesForPosts(idsNeedingActivities);
        }

        const backendIdsInHead = new Set(
          fetchedItems.filter((it) => !isDraftRow(it)).map((it) => it.id)
        );

        // Soft-refresh head is server-fresh — drop pending so flush cannot overwrite it.
        dropHiddenEngagementPendingForIds(
          hiddenEngagementPendingRef.current,
          backendIdsInHead
        );

        setItems((prev) => {
          const seenFresh = new Set<string>();
          const prevById = new Map(prev.map((item) => [item.id, item]));
          const headUnique: T[] = [];
          for (const it of fetchedItems) {
            if (!seenFresh.has(it.id)) {
              seenFresh.add(it.id);
              const prevRow = prevById.get(it.id);
              headUnique.push(
                prevRow
                  ? (preserveViewerLocalFeedFields(
                      it as Record<string, unknown>,
                      prevRow as Record<string, unknown>
                    ) as T)
                  : it
              );
            }
          }

          const tailKeep = prev.filter(
            (i) => !isDraftRow(i) && !backendIdsInHead.has(i.id)
          );
          const merged = [...headUnique, ...tailKeep];

          if (maxItems > 0 && merged.length >= maxItems) {
            commitHasMore(false);
          }

          debugRsvpMerged(merged, "softRefresh-merge");

          if (setCachedItems) {
            scheduleTimeout(() => {
              if (!mountedRef.current) return;
              setCachedItems(merged);
            }, 0);
          }
          return merged;
        });

        captureSoftBaselineEpoch();
        echoDebugNote(
          "soft_refresh_done",
          { returnedCount: fetchedLen, hasMore: hasMoreRef.current },
          logId
        );
        noteFeedStability({
          feed: tabId,
          mounted: itemsRef.current.length,
          refresh: "soft_refresh_done",
        });

        chainCountRef.current = 0;
        const tryChainSoft = () => {
          if (
            chainCountRef.current < MAX_CHAINED_LOADS &&
            hasMoreRef.current &&
            isSentinelNearBottom() &&
            !loadingRef.current &&
            !softRefreshInFlightRef.current &&
            initialLoadCompleteRef.current
          ) {
            chainCountRef.current++;
            loadMoreRef.current?.();
          } else {
            chainCountRef.current = 0;
          }
        };
        scheduleRaf(() => scheduleRaf(tryChainSoft));

        onSoftRefreshDone?.({
          returnedCount: fetchedLen,
          firstPostId: firstPublished?.id ?? null,
        });
      } catch (e) {
        console.error("[ProgressiveFeed] Soft refresh failed:", e);
        if (
          itemsRef.current.length > 0 &&
          shouldSurfaceFeedLoadError(e, {
            superseded: loadGeneration !== loadGenerationRef.current,
            cancelled: cancelled || !mountedRef.current,
          })
        ) {
          setError(e);
        }
      } finally {
        const timedOutId = softTimeoutId;
        if (timedOutId != null) {
          clearTimeout(timedOutId);
          softTimeoutId = null;
        }
        // Only clear the shared ref if it still points at this soft's timeout.
        if (timedOutId != null && softTimeoutIdRef.current === timedOutId) {
          softTimeoutIdRef.current = null;
        }
        if (
          loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            true,
          )
        ) {
          softRefreshInFlightRef.current = false;
        }
      }
    })();

    return () => {
      cancelled = true;
      const timedOutId = softTimeoutId;
      if (timedOutId != null) {
        clearTimeout(timedOutId);
        softTimeoutId = null;
      }
      if (timedOutId != null && softTimeoutIdRef.current === timedOutId) {
        softTimeoutIdRef.current = null;
      }
    };
  }, [
    mergedSoftRefreshEpoch,
    isVisible,
    activationResumeEpoch,
    items.length,
    loadItems,
    calculateInitialLoadSize,
    setCachedItems,
    cancelInFlightLoadItems,
    rearmNearEndObserver,
    scheduleTimeout,
    tabId,
    onSoftRefreshStart,
    onSoftRefreshDone,
    maxItems,
    scheduleRaf,
    scheduleTimeout,
    isSentinelNearBottom,
    clearLoadingUi,
    isDraftRow,
    commitHasMore,
    emitFeedStopDiag,
    skipOffsetZeroHeadReplace,
    setExpectingPageLatch,
    setNoGrowthBlockedState,
    logId,
  ]);

  // N3a: after activation gate opens, rearm IO so an already-intersecting
  // sentinel can paginate without waiting for another scroll.
  useEffect(() => {
    if (activationResumeEpoch <= 0) return;
    if (
      !isTabActivationWorkReady({
        visible: isVisibleRef.current,
        activationReady: activationReadyRef.current,
      })
    ) {
      return;
    }
    rearmNearEndObserver();
  }, [activationResumeEpoch, rearmNearEndObserver]);

  // Safety check: Update offsetRef if initialItems prop changes after mount
  // This handles edge cases where initialItems changes without component remounting
  // (Normally components should remount with a new key when filters change)
  useEffect(() => {
    if (skipOffsetZeroHeadReplace) return;
    if (lastListReplaceRevisionAppliedRef.current > 0) return;
    if (initialItems && initialItems.length > 0) {
      const newLength = initialItems.length;
      // Only update if offsetRef doesn't match and we haven't loaded more items yet
      if (offsetRef.current !== newLength && items.length === newLength) {
        console.warn(
          `[ProgressiveFeed] initialItems prop changed. Updating offsetRef from ${offsetRef.current} to ${newLength}. Consider using a key prop to remount component instead.`
        );
        offsetRef.current = newLength;
      }
    }
  }, [initialItems, items.length, skipOffsetZeroHeadReplace]);

  // Intersection Observer for lazy loading.
  // sentinelEpoch re-runs attach when the sentinel DOM appears after bootstrap
  // (early-return loading tree had no sentinel while hasMore was already true).
  useEffect(() => {
    // [STEP 1] [FIX A] Guard: Don't set up observer if not visible
    if (!isVisible) {
      // [FIX A] Disconnect existing observer if it exists
      if (observerRef.current) {
        if (DEBUG_PF) {
          console.log("[PF] IO disconnect: not visible", { logId });
        }
        observerRef.current.disconnect();
        observerRef.current = null;
      }
      if (DEBUG_PF) {
        console.log("[PF] IO skip: not visible", { logId });
      }
      return;
    }

    if (!enableLazyLoading || !sentinelRef.current || !hasMore) {
      if (DEBUG_PF) {
        console.log("[PF] IO skip: base guards", {
          logId,
          enableLazyLoading,
          hasMore,
          hasSentinel: !!sentinelRef.current,
          sentinelEpoch,
        });
      }
      return;
    }
    // [STEP 2] Scroll-stop early return removed - it disconnected IO and caused "skeleton until scroll"

    // The initialLoadCompleteRef check is only inside the IO callback (canLoad)
    // so attach can succeed before initial load finishes; canLoad gates pagination.

    // [CHAIN] Bottom-prefetch only: trigger when sentinel within 600px of viewport bottom.
    // Very slow connections pause that lookahead and arm the sentinel at the viewport.
    const rootMargin = "0px 0px 600px 0px";
    const observerRootMargin = shouldPause ? "0px" : rootMargin;
    const threshold = 0;
    const observedEl = sentinelRef.current;

    const observer = new IntersectionObserver(
      (entries) => {
        if (DEBUG_PF) {
          console.log("[PF IO] callback", {
            isIntersecting: entries[0]?.isIntersecting,
            initialLoadCompleteRef: initialLoadCompleteRef.current,
            loadingRef: loadingRef.current,
            isLoadingMore,
            isVisibleRef: isVisibleRef.current,
            hasMoreRef: hasMoreRef.current,
          });
        }
        const intersecting = Boolean(entries[0]?.isIntersecting);
        echoLastObserverAtRef.current =
          typeof performance !== "undefined" &&
          typeof performance.now === "function"
            ? performance.now()
            : Date.now();
        // Use loadingRef only — isLoadingMore state in this closure can go stale
        // because the IO effect does not re-subscribe on loading UI updates.
        // noGrowthBlocked: user must tap Load more (anti-storm after empty budget).
        // R1A.1: soft refresh must not block canLoad — loadMore abandons soft.
        const softRefresh = softRefreshInFlightRef.current;
        const activationReady = isTabActivationWorkReady({
          visible: isVisibleRef.current,
          activationReady: activationReadyRef.current,
        });
        const canLoad =
          activationReady &&
          !stagedPresentingRef.current &&
          canProgressiveFeedObserverLoadMore({
            intersecting,
            loading: loadingRef.current,
            hasMore: hasMoreRef.current,
            noGrowthBlocked: noGrowthBlockedRef.current,
            initialLoadComplete: initialLoadCompleteRef.current,
            hasLoadMoreFn: Boolean(loadMoreRef.current),
            isVisible: isVisibleRef.current,
          });

        const observerAttemptId = canLoad
          ? allocateEchoFeedLoadAttemptId()
          : "";
        echoDebugNote(
          "observer_fire",
          {
            intersecting,
            canLoad: Boolean(canLoad),
            softRefresh,
            loading: loadingRef.current,
            hasMore: hasMoreRef.current,
            noGrowth: noGrowthBlockedRef.current,
            expecting: expectingPageRef.current,
            visibleCount: itemsRef.current.length,
            offset: offsetRef.current,
            ...(observerAttemptId ? { attemptId: observerAttemptId } : {}),
          },
          logId
        );

        if (canLoad && loadMoreRef.current) {
          if (DEBUG_PF) {
            console.log("[PF] IO trigger: loading more", { logId });
            console.log("[ProgressiveFeed] 📥 Loading more items...");
          }
          chainCountRef.current = 0; // Reset on user-triggered load
          // Latch pending UI before loadMore guards/lease (same turn as IO).
          setExpectingPageLatch(true);
          if (observerAttemptId) {
            pendingLoadAttemptIdRef.current = observerAttemptId;
          }
          void loadMoreRef.current();
          // Phase 2C: orphan latch (expecting, no lease) → one sticky rearm.
          if (!loadingRef.current && expectingPageRef.current) {
            rearmNearEndObserver();
          }
        } else {
          if (DEBUG_PF) {
            console.log("[PF BLOCKED FLAGS] IO visible but blocked", {
              isIntersecting: intersecting,
              sentinelPresent: !!sentinelRef.current,
              initialLoadComplete: initialLoadCompleteRef.current,
              loadingRef: loadingRef.current,
              hasMoreRef: hasMoreRef.current,
              noGrowthBlocked: noGrowthBlockedRef.current,
              offset: offsetRef.current,
              itemsLen: itemsRef.current.length,
            });
          }
        }
      },
      {
        // Viewport root when no scroller is provided. Home passes the retained pane.
        root:
          progressiveFeedScrollRoot(scrollRootRef) ??
          externalContainerRef?.current ??
          null,
        rootMargin: observerRootMargin,
        threshold,
      }
    );

    // [FIX A] Store observer in ref
    observerRef.current = observer;
    observer.observe(observedEl);

    if (DEBUG_PF) {
      console.log("[PF] IO attach", { logId, sentinelEpoch });
    }

    return () => {
      // [FIX A] Proper cleanup: disconnect and null ref
      if (observerRef.current) {
        if (DEBUG_PF) {
          console.log("[PF] IO disconnect: cleanup", { logId });
        }
        observerRef.current.disconnect();
        observerRef.current = null;
      }
    };
  }, [
    enableLazyLoading,
    hasMore,
    isVisible,
    externalContainerRef,
    scrollRootRef,
    scrollRootToken,
    sentinelEpoch,
    logId,
    shouldPause,
  ]);

  // rootMargin does not extend lookahead inside a pane that already fills the
  // viewport. When Home passes its pane, prefetch from the pane's own remaining
  // distance. Feeds without a scroll root keep the observer only.
  useEffect(() => {
    const scroller = progressiveFeedScrollRoot(scrollRootRef);
    if (!enableLazyLoading || !scroller) return;
    let requestedOffset = -1;
    const consider = () => {
      if (!isVisibleRef.current || !hasMoreRef.current || loadingRef.current) return;
      if (!initialLoadCompleteRef.current || noGrowthBlockedRef.current) return;
      if (stagedPresentingRef.current) return;
      if (!loadMoreRef.current) return;
      const lookahead = shouldPause ? 0 : PREFETCH_PX;
      if (!isPaneNearScrollEnd(scroller, lookahead)) {
        requestedOffset = -1;
        return;
      }
      if (requestedOffset === offsetRef.current) return;
      requestedOffset = offsetRef.current;
      setExpectingPageLatch(true);
      void loadMoreRef.current();
    };
    scroller.addEventListener("scroll", consider, { passive: true });
    consider();
    return () => scroller.removeEventListener("scroll", consider);
  }, [enableLazyLoading, scrollRootRef, scrollRootToken, sentinelEpoch, shouldPause, setExpectingPageLatch, isVisible]);

  const feedItemShellClass = useCallback(
    (id: string) =>
      listItemPresentationClass({
        exiting: exitingPostIds.has(id),
        restingTransform: listWrapperUsesRestingTransform(
          getAppliedIsolationMode(),
        ),
        extra: "feed-item",
      }),
    [exitingPostIds]
  );

  // Get items to render (virtual scrolling or all)
  const itemsToRender = useMemo(() => {
    if (enableVirtualScrolling && items.length > 50) {
      return items.slice(
        virtualScrolling.startIndex,
        virtualScrolling.endIndex + 1
      );
    }
    return items;
  }, [
    items,
    enableVirtualScrolling,
    virtualScrolling.startIndex,
    virtualScrolling.endIndex,
  ]);

  const virtualPresentationMode =
    Boolean(enableVirtualScrolling) && items.length > 50;

  /**
   * Phase 3B.3B: memoize mapped row presentation so visibility-only parent
   * updates (isVisible / footer / IO) do not rebuild every Post node.
   * Intentionally excludes isVisible — keep footer/sentinel outside this tree.
   */
  const presentedItemNodes = useMemo(() => {
    if (virtualPresentationMode) {
      return (
        <div
          style={{
            height: virtualScrolling.totalHeight,
            position: "relative",
          }}
        >
          {itemsToRender.map((item, index) => {
            const actualIndex = virtualScrolling.startIndex + index;
            const rowKey = itemPresentationKey(item);
            return (
              <div
                key={rowKey}
                className={feedItemShellClass(item.id)}
                style={{
                  position: "absolute",
                  top: virtualScrolling.getOffsetTop(actualIndex),
                  width: "100%",
                }}
              >
                {renderItem(item, actualIndex)}
              </div>
            );
          })}
        </div>
      );
    }
    return (
      <div className="feed-item-container">
        {itemsToRender.map((item, index) => {
          const rowKey = itemPresentationKey(item);
          return (
            <div key={rowKey} className={feedItemShellClass(item.id)}>
              {renderItem(item, index)}
            </div>
          );
        })}
      </div>
    );
  }, [
    virtualPresentationMode,
    itemsToRender,
    renderItem,
    feedItemShellClass,
    itemPresentationKey,
    virtualScrolling.startIndex,
    virtualScrolling.totalHeight,
    virtualScrolling.getOffsetTop,
  ]);

  useLayoutEffect(() => {
    return observeFeedItemIntrinsicHeights(containerRef.current);
  }, [presentedItemNodes, items.length]);

  // Loading state (emptyMessage path requires !isLoading with zero items — see Phase C0)
  const emptyAwaitingBootstrap =
    items.length === 0 &&
    !error &&
    emptySurfaceAwaitingInitialResponse &&
    !externalLoading &&
    !isValidating;
  const isLoading =
    externalLoading || isValidating || emptyAwaitingBootstrap;

  // Error display (copy only — loading/cache/retry mechanics unchanged)
  if (error && items.length === 0) {
    const emptyErrorCopy = getProgressiveFeedErrorCopy({
      hasItems: false,
      isOffline: isBrowserOffline(),
      error,
      surface: errorPresentation === "home" ? "home" : "default",
    });
    return (
      <FeedLoadErrorState
        title={emptyErrorCopy.title}
        body={emptyErrorCopy.body}
        onRetry={() => {
          setError(null);
          loadMore();
        }}
      />
    );
  }

  // Unresolved bootstrap / initial load: reuse existing skeleton (never false empty).
  if (isLoading && items.length === 0 && loadingComponent) {
    return (
      <div className="w-full" aria-busy="true" aria-live="polite">
        {loadingComponent}
        {loadingComponent}
        {loadingComponent}
      </div>
    );
  }

  // Empty state — only after a settled successful empty (awaiting cleared).
  if (!isLoading && items.length === 0) {
    if (emptySurface) {
      return <>{emptySurface}</>;
    }
    return (
      <div className="w-full py-8 text-center">
        <p className="text-sm text-[var(--text)]/70">{emptyMessage}</p>
      </div>
    );
  }

  const itemsErrorCopy =
    error && items.length > 0
      ? getProgressiveFeedErrorCopy({
          hasItems: true,
          isOffline: isBrowserOffline(),
        })
      : null;

  return (
    <div
      ref={containerRef as React.RefObject<HTMLDivElement>}
      className="w-full"
      data-progressive-feed="true"
    >
      {itemsErrorCopy ? (
        <FeedLoadErrorState
          compact
          title={itemsErrorCopy.title}
          body={itemsErrorCopy.body}
          onRetry={() => {
            setError(null);
            loadMore();
          }}
        />
      ) : null}

      {/* Items — presentation memoized above; footer/sentinel stay outside */}
      {presentedItemNodes}

      {/* H2: pending footer — PostSkeleton only while expecting/in-flight; never bare near-end stub */}
      {(() => {
        const feedVisible = isVisible !== false;
        const showPaginationFooter = shouldShowProgressiveFeedPaginationFooter({
          hasMore,
          isVisible: feedVisible,
          loadMoreInFlight: isLoadingMore,
          expectingPage,
          noGrowthBlocked,
        });
        const showPendingSkeletons = shouldShowProgressiveFeedPendingSkeletons({
          showFooter: showPaginationFooter,
        });
        const showNoGrowthRetry = shouldShowProgressiveFeedNoGrowthRetryFooter({
          hasMore,
          isVisible: feedVisible,
          noGrowthBlocked,
          itemsLength: items.length,
        });
        if (showNoGrowthRetry) {
          return (
            <div
              className="w-full px-4 py-8 text-center"
              data-pf-pagination-footer="no-growth-retry"
              style={{
                minHeight: PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX,
                overflowAnchor: "none",
              }}
            >
              <p className="text-sm text-[var(--text)]/70">
                More posts may be available.
              </p>
              <button
                type="button"
                className="mt-4 inline-flex min-h-11 min-w-[10rem] items-center justify-center rounded-full bg-[var(--brand)] px-5 text-sm font-semibold text-[var(--brand-fg,var(--bg))]"
                onClick={retryAfterNoGrowth}
              >
                Load more
              </button>
            </div>
          );
        }
        if (!showPendingSkeletons || !loadingComponent) return null;
        return (
          <div
            className="w-full"
            aria-busy="true"
            aria-live="polite"
            data-pf-pagination-footer={
              isLoadingMore ? "in-flight" : "expecting"
            }
            style={{
              minHeight: PROGRESSIVE_FEED_PENDING_FOOTER_MIN_PX,
              overflowAnchor: "none",
            }}
          >
            <ContinuationFooterWindow>
              <div style={{ overflowAnchor: "none" }}>{loadingComponent}</div>
              <div style={{ overflowAnchor: "none" }}>{loadingComponent}</div>
            </ContinuationFooterWindow>
          </div>
        );
      })()}

      {/* "No more posts" — only when hasMore is false (filtered end, or wrap failed empty) */}
      {caughtUpFooterVisible({
        hasMore,
        itemCount: items.length,
        closedScope: internationalClosed,
      }) && (
        exhaustedSurface ? (
          exhaustedSurface
        ) : (
          <div className="w-full py-8 text-center">
            <p className="text-sm text-[var(--text)]/70">
              You're all caught up! No more posts to show.
            </p>
          </div>
        )
      )}

      {/* Sentinel for intersection observer */}
      {enableLazyLoading && hasMore && (
        <div
          ref={bindSentinelNode}
          data-pf-sentinel="1"
          style={{ height: "1px", width: "100%", overflowAnchor: "none" }}
        />
      )}
    </div>
  );
}
