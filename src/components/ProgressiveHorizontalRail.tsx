/**
 * [OPTIMIZATION: Phase 2 - Progressive Rendering]
 *
 * Progressive Horizontal Rail Component
 *
 * Progressive loading for horizontal scrolling rails (hangouts).
 * Loads visible + buffer items initially, then loads more as user scrolls horizontally.
 *
 * Features:
 * - Shows first 3-4 visible items + 2-3 buffer items immediately
 * - Loads more as user scrolls horizontally
 * - Stops loading when horizontal scroll stops
 * - If fast enough, loads new items; if not, shows last 1-2 from previous rail first
 */

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import { useScrollStopDetection } from "../hooks/useScrollStopDetection";
import { useAdaptiveBuffer } from "../hooks/useAdaptiveBuffer";
import { onPostChanged, onPostDeleted } from "../lib/postEvents";
import { onBlockStatusChanged } from "../lib/blockStatusCache";
import { applyPostPatch } from "../lib/applyPostPatch";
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
import FeedLoadErrorState from "./ui/FeedLoadErrorState";
import {
  getProgressiveFeedErrorCopy,
  isBrowserOffline,
  shouldSurfaceFeedLoadError,
} from "../lib/progressiveFeedErrorCopy";
import { loadGenerationStillOwns } from "../lib/homeFeedRecovery";
import { useHomeFeedHostVisible } from "../lib/homeFeedHostVisible";
import {
  RAIL_MEDIA_FALLBACK_STRIDE_PX,
  RAIL_MEDIA_VERTICAL_ROOT_MARGIN_PX,
  railMediaHorizontalWindow,
  type RailMediaWindow,
} from "../lib/railMediaAdmission";
import {
  RailCardIndexProvider,
  RailMediaAdmissionProvider,
} from "../lib/railMediaAdmissionContext";
import { getAppliedIsolationMode } from "../lib/iosStabilityDiagnostics";
import {
  listItemPresentationClass,
  listWrapperUsesRestingTransform,
} from "../lib/listItemPresentationClass";

export interface ProgressiveHorizontalRailProps<T> {
  // Data loading
  loadItems: (offset: number, limit: number) => Promise<T[]>;
  renderItem: (item: T, index: number) => React.ReactNode;

  // Initial data (for immediate display)
  initialItems?: T[];

  // Caching
  getCachedItems?: () => T[] | null;
  setCachedItems?: (items: T[]) => void;

  // Loading states
  loading?: boolean;
  error?: string | null;

  // Loading skeleton component
  loadingComponent?: React.ReactNode;

  // Empty state
  emptyComponent?: React.ReactNode; // Component to show when items.length === 0 and not loading

  // Filter metadata (for separator and visual distinction)
  filteredCount?: number; // Number of filtered items (items at index < filteredCount are filtered)
  hasActiveFilters?: boolean; // Whether filters are active (for conditional rendering)

  // Container ref (the horizontal scroll container)
  containerRef?: React.RefObject<HTMLElement>;

  // Options
  visibleItems?: number; // Items visible without scrolling (default: 3)
  bufferSize?: number | "adaptive"; // Buffer items to load (default: 2)
  pageSize?: number; // Items to load per page (default: 4)
  maxItems?: number; // Maximum items to load (0 = unlimited)
  loadMoreThreshold?: number; // Pixels from right edge to trigger load (default: 200px)
  /** When false (e.g. Home tab hidden on /u/me), initial-load effect does not run */
  isVisible?: boolean;
  /** Home empty-error recovery cycle. Omitted outside Home. */
  homeRecoveryEpoch?: number;
  /** [DEBUG] Tab id for visibility logging */
  tabId?: string;
  /** When true, skip prepending emptyComponent for filteredCount === 0 (e.g. transient inline banner elsewhere). */
  suppressFilteredEmptyCard?: boolean;
}

/**
 * Progressive Horizontal Rail Component
 *
 * @example
 * ```tsx
 * <ProgressiveHorizontalRail
 *   loadItems={(offset, limit) => getHangouts({ offset, limit })}
 *   renderItem={(hangout, index) => <Hangout key={hangout.id} {...hangout} />}
 *   initialItems={cachedHangouts}
 *   previousRailItems={lastRailItems}
 *   visibleItems={3}
 *   bufferSize={2}
 * />
 * ```
 */
export default function ProgressiveHorizontalRail<T extends { id: string; author_id?: string | null }>({
  loadItems,
  renderItem,
  initialItems,
  getCachedItems,
  setCachedItems,
  loading: externalLoading = false,
  error: externalError = null,
  loadingComponent,
  emptyComponent,
  filteredCount,
  hasActiveFilters = false,
  containerRef: externalContainerRef,
  visibleItems = 3,
  bufferSize = "adaptive",
  pageSize = 4,
  maxItems = 0,
  loadMoreThreshold = 200,
  isVisible = true,
  homeRecoveryEpoch = 0,
  tabId = "unknown",
  suppressFilteredEmptyCard = false,
}: ProgressiveHorizontalRailProps<T>) {
  // Phase 3B.3B: Feed-scoped Home visibility wins when provider is present so
  // injected rails suspend/rearm even if parent Post presentation is memoized.
  const feedHostVisible = useHomeFeedHostVisible();
  const effectiveVisible =
    feedHostVisible !== null ? feedHostVisible : isVisible;
  const [railNearViewport, setRailNearViewport] = useState(true);
  const [mediaWindow, setMediaWindow] = useState<RailMediaWindow>({
    start: 0,
    end: 8,
  });

  // [FIX] Only use initialItems prop for initial state
  // Do NOT call getCachedItems() during render - it causes re-render loops
  // getCachedItems() is created with useCallback and gets new reference on every render
  // Calling it during render causes component to re-render when cache populates
  const initialItemsArray = useMemo(() => {
    if (initialItems && initialItems.length > 0) {
      // Deduplicate by ID to prevent duplicate keys
      return Array.from(
        new Map(initialItems.map((item) => [item.id, item])).values()
      );
    }
    return [];
  }, []); // Empty deps - only run on mount, ignore initialItems changes

  const initialOffset = initialItemsArray.length;

  // Internal state
  const [items, setItems] = useState<T[]>(initialItemsArray);
  const [exitingPostIds, setExitingPostIds] = useState(() => new Set<string>());
  const deleteExitTimersRef = useRef<Map<string, number>>(new Map());
  const itemsRef = useRef<T[]>(initialItemsArray);
  /** Engagement-only post:changed patches while Home tab is hidden (persistent tabs). */
  const hiddenEngagementPendingRef = useRef(createHiddenEngagementPendingMap());
  const hiddenEngagementSeqRef = useRef(0);
  const wasVisibleForEngagementRef = useRef(effectiveVisible);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // [POST EVENTS] Patch rail items on save/like/follow.
  // When Home is hidden, coalesce engagement-only patches and skip setItems until visible.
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
        return;
      }

      setItems((prev) => {
        const next = prev.map((item) =>
          item.id !== postId
            ? item
            : (applyPostPatch(item as Record<string, unknown>, patch) as T)
        );
        if (setCachedItems && next.some((n, i) => n !== prev[i])) {
          setTimeout(() => {
            if (aliveRef.current) setCachedItems(next);
          }, 0);
        }
        return next;
      });
    });
    return cleanup;
  }, [setCachedItems]);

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
          setTimeout(() => {
            if (aliveRef.current) setCachedItems(next);
          }, 0);
        }
        return changed ? next : prev;
      });
    });
    return cleanup;
  }, [setCachedItems]);

  // [FIX] Initialize isLoadingMore to true if we have no initial items
  // This ensures skeleton shows immediately instead of blank screen
  const [isLoadingMore, setIsLoadingMore] = useState(
    initialItemsArray.length === 0
  );
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<unknown>(externalError);
  const loadGenerationRef = useRef(0);
  const consumedRecoveryEpochRef = useRef(0);

  // Refs
  const internalContainerRef = useRef<HTMLDivElement>(null);
  const containerRef = externalContainerRef || internalContainerRef;

  const updateMediaWindow = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const firstShell = container.querySelector(
      "[data-hangout-rail-card-shell]",
    ) as HTMLElement | null;
    const stride =
      firstShell?.parentElement?.offsetWidth || RAIL_MEDIA_FALLBACK_STRIDE_PX;
    const next = railMediaHorizontalWindow({
      scrollLeft: container.scrollLeft,
      containerWidth: container.clientWidth,
      stridePx: stride + 12,
      itemCount: itemsRef.current.length,
    });
    setMediaWindow((prev) =>
      prev.start === next.start && prev.end === next.end ? prev : next,
    );
  }, [containerRef]);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);
  const offsetRef = useRef(initialOffset); // Initialize with calculated offset
  const shouldLoadRef = useRef(true);
  /** False after unmount — in-flight loads must not write cache/state (stale vs home refresh purge). */
  const aliveRef = useRef(true);
  const isVisibleRef = useRef(effectiveVisible);
  isVisibleRef.current = effectiveVisible;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const updateNear = () => {
      const rect = container.getBoundingClientRect();
      const margin = RAIL_MEDIA_VERTICAL_ROOT_MARGIN_PX;
      const near =
        rect.bottom >= -margin &&
        rect.top <= (window.innerHeight || 0) + margin;
      setRailNearViewport((prev) => (prev === near ? prev : near));
    };
    updateNear();
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setRailNearViewport(entry.isIntersecting);
      },
      {
        root: null,
        rootMargin: `${RAIL_MEDIA_VERTICAL_ROOT_MARGIN_PX}px 0px`,
        threshold: 0,
      },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, items.length, isLoadingMore]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    updateMediaWindow();
    const onScroll = () => updateMediaWindow();
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [containerRef, items.length, updateMediaWindow]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearHiddenEngagementPending(hiddenEngagementPendingRef.current);
    };
  }, []);

  // Hidden → visible: flush coalesced engagement patches once (no full rail reload).
  useEffect(() => {
    const visible = effectiveVisible;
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
      if (setCachedItems) {
        setTimeout(() => {
          if (aliveRef.current) setCachedItems(next);
        }, 0);
      }
      return next;
    });
  }, [effectiveVisible, setCachedItems]);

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
          setTimeout(() => {
            if (aliveRef.current) setCachedItems(next);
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

      const t = window.setTimeout(() => {
        if (!aliveRef.current) return;
        commitRemove(postId);
      }, durationMs);
      deleteExitTimersRef.current.set(postId, t);
    });
    return cleanup;
  }, [setCachedItems]);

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
          setTimeout(() => {
            if (!aliveRef.current) return;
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
  }, [setCachedItems]);

  const railItemShellClass = useCallback(
    (id: string) =>
      listItemPresentationClass({
        exiting: exitingPostIds.has(id),
        restingTransform: listWrapperUsesRestingTransform(
          getAppliedIsolationMode(),
        ),
      }),
    [exitingPostIds]
  );

  // Adaptive buffer
  const { bufferSize: adaptiveBufferSize, isWiFi } = useAdaptiveBuffer({
    minBuffer: 2,
    maxBuffer: 3,
    enableConnectionAware: true,
    enableScrollSpeedAware: false, // Don't adjust based on scroll speed for horizontal
  });

  // Determine actual buffer size
  const actualBufferSize = useMemo(() => {
    if (bufferSize === "adaptive") {
      return adaptiveBufferSize;
    }
    return bufferSize;
  }, [bufferSize, adaptiveBufferSize]);

  // Initial load size (visible + buffer)
  const initialLoadSize = visibleItems + actualBufferSize;

  // Horizontal scroll stop detection
  // Note: We need to wait for containerRef to be set
  const containerElement = containerRef.current;
  const { isStopped } = useScrollStopDetection({
    container: containerElement || null,
    delay: 1500, // Shorter delay for horizontal (1.5s)
    enabled: !!containerElement,
    onScrollStop: () => {
      shouldLoadRef.current = false;
    },
    onScrollResume: () => {
      shouldLoadRef.current = true;
      // Resume loading if we have more items
      if (hasMore && !loadingRef.current && loadMoreRef.current) {
        loadMoreRef.current();
      }
    },
  });

  // Load more items (defined before hooks that use it)
  const loadMoreRef = useRef<(() => Promise<void>) | undefined>(undefined);

  const loadMore = useCallback(async () => {
    if (!effectiveVisible) return;
    if (loadingRef.current || !hasMore || !shouldLoadRef.current) return;
    if (maxItems > 0 && items.length >= maxItems) {
      setHasMore(false);
      return;
    }

    loadingRef.current = true;
    setIsLoadingMore(true);
    setError(null);
    const loadGeneration = ++loadGenerationRef.current;

    try {
      logFetchStart(
        "ProgressiveHorizontalRail",
        tabId,
        effectiveVisible,
        undefined
      );
      const newItems = await loadItems(offsetRef.current, pageSize);

      if (
        !loadGenerationStillOwns(
          loadGeneration,
          loadGenerationRef.current,
          aliveRef.current,
        ) ||
        !isVisibleRef.current
      ) {
        return;
      }

      if (newItems.length === 0) {
        setHasMore(false);
      } else {
        // Network rows are fresher — drop pending so flush cannot overwrite them.
        dropHiddenEngagementPendingForIds(
          hiddenEngagementPendingRef.current,
          newItems.map((item) => item.id)
        );
        setItems((prev) => {
          // Avoid duplicates - use Map to ensure uniqueness
          const itemsMap = new Map<string, T>();
          // Add existing items
          prev.forEach((item) => {
            itemsMap.set(item.id, item);
          });
          // Add new items (will overwrite duplicates if any)
          newItems.forEach((item) => {
            itemsMap.set(item.id, item);
          });
          return Array.from(itemsMap.values());
        });
        offsetRef.current += newItems.length;

        // Update cache with deduplicated items
        if (setCachedItems && aliveRef.current) {
          const cachedItems = getCachedItems?.() || [];
          const itemsMap = new Map<string, T>();
          // Add previous cached items
          cachedItems.forEach((item) => itemsMap.set(item.id, item));
          // Add new items (will overwrite duplicates)
          newItems.forEach((item) => itemsMap.set(item.id, item));
          setCachedItems(Array.from(itemsMap.values()));
        }

        // Check if we've reached max items
        if (maxItems > 0 && items.length + newItems.length >= maxItems) {
          setHasMore(false);
        } else if (newItems.length < pageSize) {
          setHasMore(false);
        }
      }
    } catch (err) {
      if (
        !loadGenerationStillOwns(
          loadGeneration,
          loadGenerationRef.current,
          aliveRef.current,
        )
      ) {
        return;
      }
      if (
        shouldSurfaceFeedLoadError(err, {
          superseded: loadGeneration !== loadGenerationRef.current,
          cancelled: !aliveRef.current,
        })
      ) {
        setError(err);
      }
      console.error("[ProgressiveHorizontalRail] Failed to load items:", err);
    } finally {
      loadingRef.current = false;
      if (aliveRef.current) setIsLoadingMore(false);
    }
  }, [
    hasMore,
    items,
    loadItems,
    pageSize,
    maxItems,
    setCachedItems,
    getCachedItems,
    effectiveVisible,
    tabId,
  ]);

  // Store loadMore in ref for use in other hooks
  loadMoreRef.current = loadMore;

  // home-recovery-retry: after the vertical feed's synchronous retry, not the same turn.
  useEffect(() => {
    if (!homeRecoveryEpoch) return;
    if (homeRecoveryEpoch === consumedRecoveryEpochRef.current) return;
    if (!effectiveVisible) return;
    if (items.length > 0 || !error) return;
    const timer = window.setTimeout(() => {
      if (!aliveRef.current || !isVisibleRef.current) return;
      if (itemsRef.current.length > 0) return;
      if (homeRecoveryEpoch === consumedRecoveryEpochRef.current) return;
      consumedRecoveryEpochRef.current = homeRecoveryEpoch;
      setError(null);
      shouldLoadRef.current = true;
      void loadMoreRef.current?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [homeRecoveryEpoch, effectiveVisible, items.length, error]);

  // [FIX] Initial load - check cache ONCE on mount (or when effectiveVisible turns true), not during render
  // When hidden (e.g. Home tab on /u/me), skip to avoid duplicate get_feed_with_related_data
  useEffect(() => {
    if (!effectiveVisible) return;
    if (items.length > 0) return; // Already have items from initialItems prop

    let cancelled = false;

    const loadInitial = async () => {
      const loadGeneration = ++loadGenerationRef.current;
      loadingRef.current = true;
      setIsLoadingMore(true);

      try {
        // Step 1: Check cache ONCE on mount (not during render)
        // This prevents re-render loops when getCachedItems reference changes
        if (getCachedItems) {
          const cached = getCachedItems();
          if (cancelled || !aliveRef.current) return;
          if (cached && cached.length > 0) {
            // Deduplicate by ID
            const deduplicated = Array.from(
              new Map(cached.map((item) => [item.id, item])).values()
            );
            if (cancelled || !aliveRef.current) return;
            dropHiddenEngagementPendingForIds(
              hiddenEngagementPendingRef.current,
              deduplicated.map((item) => item.id)
            );
            setItems(deduplicated);
            offsetRef.current = deduplicated.length;
            if (setCachedItems && aliveRef.current) {
              setCachedItems(deduplicated);
            }
            loadingRef.current = false;
            if (aliveRef.current) setIsLoadingMore(false);
            return;
          }
        }

        // Step 2: Use initialItems if provided (shouldn't happen, already checked)
        if (initialItems && initialItems.length > 0) {
          const deduplicated = Array.from(
            new Map(initialItems.map((item) => [item.id, item])).values()
          );
          if (cancelled || !aliveRef.current) return;
          dropHiddenEngagementPendingForIds(
            hiddenEngagementPendingRef.current,
            deduplicated.map((item) => item.id)
          );
          setItems(deduplicated);
          offsetRef.current = deduplicated.length;
          loadingRef.current = false;
          if (aliveRef.current) setIsLoadingMore(false);
          return;
        }

        // Step 3: No cache, load from API
        logFetchStart(
          "ProgressiveHorizontalRail",
          tabId,
          effectiveVisible,
          undefined
        );
        const loadedItems = await loadItems(0, initialLoadSize);
        if (
          cancelled ||
          !loadGenerationStillOwns(
            loadGeneration,
            loadGenerationRef.current,
            aliveRef.current,
          )
        ) {
          return;
        }
        offsetRef.current = loadedItems.length;

        // Deduplicate by ID
        const deduplicated = Array.from(
          new Map(loadedItems.map((item) => [item.id, item])).values()
        );
        dropHiddenEngagementPendingForIds(
          hiddenEngagementPendingRef.current,
          deduplicated.map((item) => item.id)
        );
        setItems(deduplicated);

        // Update cache
        if (setCachedItems && aliveRef.current) {
          setCachedItems(deduplicated);
        }

        // Check if we have more items
        if (deduplicated.length < initialLoadSize) {
          setHasMore(false);
        }
      } catch (err) {
        if (
          !cancelled &&
          aliveRef.current &&
          shouldSurfaceFeedLoadError(err, {
            superseded: loadGeneration !== loadGenerationRef.current,
            cancelled,
          })
        ) {
          setError(err);
          console.error(
            "[ProgressiveHorizontalRail] Failed to load initial items:",
            err
          );
        }
      } finally {
        loadingRef.current = false;
        if (!cancelled && aliveRef.current) setIsLoadingMore(false);
      }
    };

    loadInitial();
    // Re-run when effectiveVisible turns true (e.g. user navigates to Home) so we load then
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      cancelled = true;
    };
  }, [effectiveVisible]);

  // Intersection Observer for horizontal lazy loading
  useEffect(() => {
    const container = containerRef.current;
    if (!effectiveVisible) return;
    if (!sentinelRef.current || !hasMore || !container) return;
    if (isStopped) return; // Don't load if scroll stopped

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          shouldLoadRef.current &&
          loadMoreRef.current
        ) {
          loadMoreRef.current();
        }
      },
      {
        root: container,
        rootMargin: `0px ${loadMoreThreshold}px 0px 0px`, // Trigger when near right edge
        threshold: 0.1,
      }
    );

    observer.observe(sentinelRef.current);

    // Check if sentinel is already visible and trigger load if needed
    // This handles the case where initialItems are loaded and sentinel is already in viewport
    const checkInitialVisibility = () => {
      if (sentinelRef.current && container) {
        const rect = sentinelRef.current.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        // Check if sentinel is visible (within container bounds + threshold)
        const isVisible =
          rect.left < containerRect.right + loadMoreThreshold &&
          rect.right > containerRect.left &&
          rect.top < containerRect.bottom &&
          rect.bottom > containerRect.top;

        if (
          isVisible &&
          shouldLoadRef.current &&
          hasMore &&
          !loadingRef.current &&
          loadMoreRef.current
        ) {
          // Use requestAnimationFrame for better timing
          requestAnimationFrame(() => {
            if (
              shouldLoadRef.current &&
              hasMore &&
              !loadingRef.current &&
              loadMoreRef.current
            ) {
              loadMoreRef.current();
            }
          });
        }
      }
    };

    // Check after DOM is ready using requestAnimationFrame
    requestAnimationFrame(() => {
      requestAnimationFrame(checkInitialVisibility); // Double RAF ensures layout is complete
    });

    return () => {
      observer.disconnect();
    };
  }, [
    effectiveVisible,
    hasMore,
    isStopped,
    loadMoreThreshold,
    containerRef,
    items.length,
  ]); // items.length: re-check when items change

  // Loading state
  const isLoading = externalLoading || (items.length === 0 && !error);

  // Error display
  if (error && items.length === 0) {
    const railErrorCopy = getProgressiveFeedErrorCopy({
      hasItems: false,
      isOffline: isBrowserOffline(),
      error,
      surface: "events",
    });
    return (
      <FeedLoadErrorState
        compact
        title={railErrorCopy.title}
        body={railErrorCopy.body}
        onRetry={() => {
          setError(null);
          shouldLoadRef.current = true;
          loadMore();
        }}
      />
    );
  }

  // Empty state: Only show if completely empty AND no filters (or filters returned nothing AND no fallback)
  // If filteredCount === 0, we show empty card + unfiltered items, so don't return early
  if (
    !isLoading &&
    items.length === 0 &&
    emptyComponent &&
    filteredCount !== 0
  ) {
    return (
      <div
        ref={containerRef as React.RefObject<HTMLDivElement>}
      className="overflow-x-auto scroll-hide pt-2 pb-4"
      data-home-event-rail="true"
      data-rail-media-near={railNearViewport ? "true" : "false"}
    >
      <div className="flex gap-3 w-max rail-pad">{emptyComponent}</div>
    </div>
  );
}

  return (
    <div
      ref={containerRef as React.RefObject<HTMLDivElement>}
      className="overflow-x-auto scroll-hide pt-2 pb-4"
      data-home-event-rail="true"
      data-rail-media-near={railNearViewport ? "true" : "false"}
    >
      <RailMediaAdmissionProvider
        value={{
          hostVisible: effectiveVisible,
          railNearViewport,
          window: mediaWindow,
        }}
      >
      <div className="flex gap-3 w-max rail-pad">
        {/* [ENHANCEMENT: Empty State] Show empty card as first item when filteredCount === 0 */}
        {filteredCount === 0 &&
          emptyComponent &&
          !suppressFilteredEmptyCard && (
            <div className="shrink-0">{emptyComponent}</div>
          )}

        {/* Render all items - renderItem should return elements with keys */}
        {items.map((item, index) => {
          const rendered = renderItem(item, index);
          // renderItem should return ReactNode with key already set
          // If it's a Fragment or element, it should have a key

          // Render separator after last filtered item (if we have both filtered and unfiltered)
          const shouldShowSeparator =
            hasActiveFilters &&
            filteredCount !== undefined &&
            filteredCount > 0 &&
            index === filteredCount - 1 &&
            filteredCount < items.length;

          return (
            <React.Fragment key={item.id}>
              <div className={`shrink-0 ${railItemShellClass(item.id)}`}>
                <RailCardIndexProvider index={index}>
                  {rendered}
                </RailCardIndexProvider>
              </div>
              {shouldShowSeparator && (
                <div
                  className="w-px h-full bg-blue-500/50 mx-2 shrink-0"
                  aria-hidden="true"
                  style={{ minHeight: "208px" }} // Match Hangout card height (date strip + author + caption + footer)
                />
              )}
            </React.Fragment>
          );
        })}

        {/* Loading skeleton for next item */}
        {(isLoadingMore || (hasMore && !isStopped)) && loadingComponent && (
          <div className="shrink-0">{loadingComponent}</div>
        )}

        {/* Sentinel for intersection observer (invisible element at the end) */}
        {hasMore && (
          <div
            ref={sentinelRef}
            style={{ width: "1px", height: "1px", flexShrink: 0 }}
            aria-hidden="true"
          />
        )}
      </div>
      </RailMediaAdmissionProvider>
    </div>
  );
}
