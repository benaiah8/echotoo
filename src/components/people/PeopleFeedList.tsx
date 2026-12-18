/**
 * Vertical People feed list — scroll, near-end loadMore, viewport seen marking.
 * Renders already-fetched ordered rows; does not own fetch/rank logic.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { APP_SAFE_BOTTOM_SYNC_EVENT } from "../../lib/appSafeAreaBottom";
import {
  PEOPLE_DECK_PREFETCH_REMAINING,
  PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX,
  PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS,
  nextDiscoverNoGrowthRetryCount,
  remainingFeedScrollPx,
  shouldClearDiscoverBlockedLengthOnSettle,
  shouldPrefetchDiscoverByScrollDistance,
  shouldShowDiscoverPaginationSkeleton,
} from "../../lib/people/matchDeckNavigation";
import {
  PEOPLE_DISCOVER_FEED_ROW_DIVIDER_HIDE_CLASS,
  peopleFeedContentBottomPad,
  peopleFeedCssVars,
} from "../../lib/people/peopleFeedLayout";
import {
  rememberPeopleFeedScroll,
  restorePeopleFeedScroll,
} from "../../lib/people/peopleFeedScrollMemory";
import {
  peopleFeedListBottomChromePx,
  resolvePeopleFeedFocusId,
  shouldUpdatePeopleFeedFocusId,
} from "../../lib/people/peopleDiscoverAppearanceFocus";
import PeopleDiscoverFeedSkeleton from "./PeopleDiscoverFeedSkeleton";
import PeoplePlansGroupsFeedSkeleton from "./PeoplePlansGroupsFeedSkeleton";
import { noteDiscoverBrowseScrollFromScroller } from "../../lib/peoplePhotoBrowseGate";

export type PeopleFeedListProps = {
  children: ReactNode;
  /** Opportunity ids in render order (same as visible rows). */
  orderedIds: string[];
  hasMore: boolean;
  loadMoreInFlight?: boolean;
  onLoadMore: () => void;
  /**
   * Mark seen when a row crosses the visible threshold.
   * Parent must not mark merely because data was prefetched.
   */
  onRowVisible?: (opportunityId: string) => void;
  /** Which row is the interaction focus (photo cycle, etc.). */
  focusedId: string | null;
  onFocusedIdChange?: (opportunityId: string) => void;
  className?: string;
  style?: CSSProperties;
  /**
   * Top clearance applied on the scrolling root (not a parent pane), so cards
   * can pass under the fixed People top nav as the list scrolls.
   * Prefer {@link peopleFeedContentTopPad} (+ Groups toggle clearance).
   */
  topChromePad?: string;
  /** Opportunity id to scroll to when a restore is requested. */
  scrollToId?: string | null;
  /**
   * When set, alignment runs only when this token changes.
   * Group uses it once per mount. Omit it so focus changes do not scroll.
   */
  scrollRestoreToken?: string | number | null;
  /**
   * Saves and restores this list's scrollTop across unmount and hidden tabs.
   * A hidden list (no layout box) does not overwrite the saved offset.
   */
  scrollMemoryKey?: string | null;
  /**
   * When this identity changes after the first value, the list returns to the top.
   * The same identity keeps the restored offset.
   */
  scrollResetKey?: string | null;
  empty?: ReactNode;
  /**
   * Pagination chrome + prefetch policy:
   * - discover: Discover two-row skeleton + viewport-distance prefetch
   * - plans / groups: Plans/Groups two-row skeleton + row-count threshold
   * - text: legacy "Loading…" (avoid for new surfaces; Phase 3B)
   */
  loadMorePlaceholder?: "text" | "discover" | "plans" | "groups";
  /**
   * When true, near-end measurement must not call onLoadMore (e.g. DEV staging
   * still revealing an accepted page). Skeleton chrome can still show via
   * {@link presentationPending}.
   */
  paginationSuspended?: boolean;
  /**
   * DEV staging: more accepted rows exist than are mounted. Shows pagination
   * skeleton without claiming server hasMore.
   */
  presentationPending?: boolean;
  /**
   * Date-filtered end copy. Mounted only after this list is non-empty and
   * its own pagination chrome is idle. Parents omit it while the filter is
   * off, resetting, refreshing, or in error.
   */
  exhaustedFooter?: ReactNode;
  /** Viewer id for Discover browsing photo requirement (Events list). */
  browsePhotoGateUserId?: string | null;
  /** When false, scroll still syncs position but does not accumulate browse gate. */
  browsePhotoGateAllow?: boolean;
}

export default function PeopleFeedList({
  children,
  orderedIds,
  hasMore,
  loadMoreInFlight = false,
  onLoadMore,
  onRowVisible,
  focusedId,
  onFocusedIdChange,
  className = "",
  style,
  topChromePad,
  scrollToId = null,
  scrollRestoreToken = undefined,
  scrollMemoryKey = null,
  scrollResetKey = null,
  empty = null,
  loadMorePlaceholder = "text",
  paginationSuspended = false,
  presentationPending = false,
  exhaustedFooter = null,
  browsePhotoGateUserId = null,
  browsePhotoGateAllow = false,
}: PeopleFeedListProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastBrowseScrollTopRef = useRef(0);
  const browsePhotoGateUserIdRef = useRef(browsePhotoGateUserId);
  browsePhotoGateUserIdRef.current = browsePhotoGateUserId;
  const browsePhotoGateAllowRef = useRef(browsePhotoGateAllow);
  browsePhotoGateAllowRef.current = browsePhotoGateAllow;
  const seenMarkedRef = useRef<Set<string>>(new Set());
  const paginationSuspendedRef = useRef(paginationSuspended);
  paginationSuspendedRef.current = paginationSuspended;
  const presentationPendingRef = useRef(presentationPending);
  presentationPendingRef.current = presentationPending;
  const loadMoreLockRef = useRef(false);
  const measureFeedRef = useRef<() => void>(() => {});
  const orderedLenRef = useRef(0);
  /** Length captured when the 400ms lock started. */
  const lengthAtLockRef = useRef<number | null>(null);
  /**
   * Blocks another fetch for the same rendered length after the lock-end
   * remeasure. Cleared by scroll, length growth, hidden→visible, or a bounded
   * Discover settle retry while still near-end + hasMore.
   */
  const blockedLengthRef = useRef<number | null>(null);
  /** Discover: settle retries used for the current no-growth length. */
  const discoverNoGrowthRetriesRef = useRef(0);
  const discoverSettleRetryRafRef = useRef(0);
  /** True once this loadMore cycle observed parent loadMoreInFlight. */
  const discoverSawFlightRef = useRef(false);
  const prevOrderedLenForGrowthRef = useRef(orderedIds.length);
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  /**
   * Discover: retry budget spent at unchanged length — suppress near-end-only
   * skeleton until scroll / growth / visibility clears the block.
   */
  const [discoverNoGrowthBlockedUi, setDiscoverNoGrowthBlockedUi] =
    useState(false);
  const lockTimerRef = useRef<number | null>(null);
  orderedLenRef.current = orderedIds.length;

  const syncDiscoverNoGrowthBlockedUi = useCallback(() => {
    if (!isDiscoverFeedRef.current) {
      setDiscoverNoGrowthBlockedUi(false);
      return;
    }
    const blocked =
      blockedLengthRef.current != null &&
      blockedLengthRef.current === orderedLenRef.current &&
      discoverNoGrowthRetriesRef.current >= PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX &&
      !loadMoreInFlightRef.current;
    setDiscoverNoGrowthBlockedUi(blocked);
  }, []);
  const lastRestoreTokenRef = useRef<string | number | null>(null);
  const hiddenFeedRef = useRef(true);
  const pendingScrollRestoreRef = useRef(false);
  const applyingScrollRestoreRef = useRef(false);
  const scrollResetSeenRef = useRef<string | null>(null);
  const useTokenRestore = scrollRestoreToken !== undefined;
  const isDiscoverFeed = loadMorePlaceholder === "discover";
  const plansGroupsSurface =
    loadMorePlaceholder === "plans" || loadMorePlaceholder === "groups"
      ? loadMorePlaceholder
      : null;
  /** Discover-only: drives end skeleton without waiting for in-flight. */
  const [discoverNearEnd, setDiscoverNearEnd] = useState(false);
  const discoverNearEndRef = useRef(false);
  /**
   * Discover-only: anticipatory pagination skeleton. Set when tryLoadMore is
   * accepted (before parent loadMoreInFlight), kept while in-flight, cleared
   * one frame after settle or on bounded no-op recovery — never when exhausted.
   */
  const [discoverExpectingPage, setDiscoverExpectingPage] = useState(false);
  /** Bumps when Discover latches expectingPage so stale settle RAFs cannot clear it. */
  const discoverExpectingGenRef = useRef(0);
  /** Avoid rebinding scroll/ResizeObserver when only focusedId changes. */
  const focusedIdRef = useRef(focusedId);
  focusedIdRef.current = focusedId;
  const onFocusedIdChangeRef = useRef(onFocusedIdChange);
  onFocusedIdChangeRef.current = onFocusedIdChange;
  const onRowVisibleRef = useRef(onRowVisible);
  onRowVisibleRef.current = onRowVisible;
  const loadMoreInFlightRef = useRef(loadMoreInFlight);
  loadMoreInFlightRef.current = loadMoreInFlight;
  const isDiscoverFeedRef = useRef(isDiscoverFeed);
  isDiscoverFeedRef.current = isDiscoverFeed;
  const orderedIdsKey = orderedIds.join("|");

  useEffect(() => {
    seenMarkedRef.current = new Set();
  }, [orderedIdsKey]);

  useEffect(() => {
    if (!isDiscoverFeed || !hasMore) {
      discoverNearEndRef.current = false;
      setDiscoverNearEnd(false);
      discoverExpectingGenRef.current += 1;
      setDiscoverExpectingPage(false);
      discoverNoGrowthRetriesRef.current = 0;
      blockedLengthRef.current = null;
      discoverSawFlightRef.current = false;
      setDiscoverNoGrowthBlockedUi(false);
    }
  }, [hasMore, isDiscoverFeed]);

  const scheduleDiscoverNoGrowthSettleRetry = useCallback(() => {
    if (!isDiscoverFeedRef.current) return;
    // Visibility no-ops never flip in-flight — do not burn retry budget.
    if (!discoverSawFlightRef.current) {
      syncDiscoverNoGrowthBlockedUi();
      return;
    }
    if (
      !shouldClearDiscoverBlockedLengthOnSettle({
        hasMore: hasMoreRef.current,
        loadMoreInFlight: loadMoreInFlightRef.current,
        nearEnd: discoverNearEndRef.current,
        blockedLength: blockedLengthRef.current,
        orderedLength: orderedLenRef.current,
        noGrowthRetries: discoverNoGrowthRetriesRef.current,
        maxRetries: PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX,
      })
    ) {
      syncDiscoverNoGrowthBlockedUi();
      return;
    }
    discoverSawFlightRef.current = false;
    discoverNoGrowthRetriesRef.current = nextDiscoverNoGrowthRetryCount({
      previousRetries: discoverNoGrowthRetriesRef.current,
      lengthGrew: false,
      userScrolled: false,
    });
    blockedLengthRef.current = null;
    setDiscoverNoGrowthBlockedUi(false);
    if (discoverSettleRetryRafRef.current !== 0) {
      window.cancelAnimationFrame(discoverSettleRetryRafRef.current);
    }
    discoverSettleRetryRafRef.current = window.requestAnimationFrame(() => {
      discoverSettleRetryRafRef.current = 0;
      measureFeedRef.current();
    });
  }, [syncDiscoverNoGrowthBlockedUi]);

  useEffect(() => {
    if (!isDiscoverFeed) return;
    if (loadMoreInFlight) {
      discoverSawFlightRef.current = true;
      discoverExpectingGenRef.current += 1;
      setDiscoverExpectingPage(true);
      return;
    }
    // Flight ended: drop latch next frame so scroll near-end can win first.
    const gen = discoverExpectingGenRef.current;
    const raf = window.requestAnimationFrame(() => {
      if (discoverExpectingGenRef.current !== gen) return;
      setDiscoverExpectingPage(false);
    });
    // Bounded recovery after a real in-flight settle (cursor may have advanced
    // with zero new displayed rows).
    scheduleDiscoverNoGrowthSettleRetry();
    return () => window.cancelAnimationFrame(raf);
  }, [isDiscoverFeed, loadMoreInFlight, scheduleDiscoverNoGrowthSettleRetry]);

  // Length growth clears Discover no-growth retry budget.
  useEffect(() => {
    if (!isDiscoverFeed) {
      prevOrderedLenForGrowthRef.current = orderedIds.length;
      return;
    }
    if (orderedIds.length !== prevOrderedLenForGrowthRef.current) {
      if (orderedIds.length > prevOrderedLenForGrowthRef.current) {
        discoverNoGrowthRetriesRef.current = nextDiscoverNoGrowthRetryCount({
          previousRetries: discoverNoGrowthRetriesRef.current,
          lengthGrew: true,
          userScrolled: false,
        });
        blockedLengthRef.current = null;
        discoverSawFlightRef.current = false;
        setDiscoverNoGrowthBlockedUi(false);
      }
      prevOrderedLenForGrowthRef.current = orderedIds.length;
    }
  }, [isDiscoverFeed, orderedIds.length]);

  /**
   * Session restore only (Plans/Groups pass scrollToId without a token).
   * Token mode: optional intentional deep-link restore; Discover does not use it
   * (normal Discover entry always starts at scrollTop 0).
   * Legacy mode (Plans/Groups): scroll when scrollToId changes; keep center.
   */
  useEffect(() => {
    if (!scrollToId || !rootRef.current) return;
    if (useTokenRestore) {
      if (scrollRestoreToken == null || scrollRestoreToken === "") return;
      if (lastRestoreTokenRef.current === scrollRestoreToken) return;
      lastRestoreTokenRef.current = scrollRestoreToken;
    }
    const root = rootRef.current;
    const el = root.querySelector(
      `[data-people-feed-opportunity="${CSS.escape(scrollToId)}"]`
    );
    if (!(el instanceof HTMLElement)) return;

    if (useTokenRestore) {
      /* Feed-relative top align under chrome pad — avoids center clipping on Android. */
      const rootRect = root.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const padTop = parseFloat(getComputedStyle(root).paddingTop) || 0;
      const delta = elRect.top - rootRect.top - padTop;
      if (Math.abs(delta) > 1) {
        root.scrollTop += delta;
      }
      return;
    }

    el.scrollIntoView({ block: "center", behavior: "auto" });
  }, [scrollToId, scrollRestoreToken, useTokenRestore]);

  useLayoutEffect(() => {
    if (scrollResetKey == null) return;
    if (scrollResetSeenRef.current === null) {
      scrollResetSeenRef.current = scrollResetKey;
      return;
    }
    if (scrollResetSeenRef.current === scrollResetKey) return;
    scrollResetSeenRef.current = scrollResetKey;
    discoverExpectingGenRef.current += 1;
    setDiscoverExpectingPage(false);
    discoverNoGrowthRetriesRef.current = 0;
    blockedLengthRef.current = null;
    discoverSawFlightRef.current = false;
    setDiscoverNoGrowthBlockedUi(false);
    const root = rootRef.current;
    if (!root || root.clientHeight <= 0) return;
    pendingScrollRestoreRef.current = false;
    hiddenFeedRef.current = false;
    root.scrollTop = 0;
    if (scrollMemoryKey) rememberPeopleFeedScroll(scrollMemoryKey, root);
  }, [scrollMemoryKey, scrollResetKey]);

  useEffect(() => {
    return () => {
      if (lockTimerRef.current != null) {
        window.clearTimeout(lockTimerRef.current);
      }
      if (discoverSettleRetryRafRef.current !== 0) {
        window.cancelAnimationFrame(discoverSettleRetryRafRef.current);
        discoverSettleRetryRafRef.current = 0;
      }
    };
  }, []);

  const tryLoadMore = useCallback(() => {
    if (paginationSuspendedRef.current) return;
    if (!hasMore || loadMoreInFlight || loadMoreLockRef.current) return;
    if (blockedLengthRef.current === orderedLenRef.current) return;
    loadMoreLockRef.current = true;
    lengthAtLockRef.current = orderedLenRef.current;
    // Latch before parent callback so skeleton paints without waiting for
    // loadMoreInFlight. Parent visibility no-ops clear via the lock timeout.
    if (isDiscoverFeed) {
      discoverSawFlightRef.current = false;
      discoverExpectingGenRef.current += 1;
      setDiscoverExpectingPage(true);
    }
    onLoadMore();
    if (lockTimerRef.current != null) {
      window.clearTimeout(lockTimerRef.current);
    }
    const lockGen = discoverExpectingGenRef.current;
    lockTimerRef.current = window.setTimeout(() => {
      lockTimerRef.current = null;
      loadMoreLockRef.current = false;
      if (orderedLenRef.current === lengthAtLockRef.current) {
        blockedLengthRef.current = orderedLenRef.current;
      } else {
        blockedLengthRef.current = null;
      }
      if (
        isDiscoverFeedRef.current &&
        !loadMoreInFlightRef.current &&
        discoverExpectingGenRef.current === lockGen
      ) {
        setDiscoverExpectingPage(false);
      }
      measureFeedRef.current();
      // Flight may have settled before the 400ms lock; retry once budget allows.
      scheduleDiscoverNoGrowthSettleRetry();
      syncDiscoverNoGrowthBlockedUi();
    }, 400);
  }, [
    hasMore,
    isDiscoverFeed,
    loadMoreInFlight,
    onLoadMore,
    scheduleDiscoverNoGrowthSettleRetry,
    syncDiscoverNoGrowthBlockedUi,
  ]);

  const measureFeed = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    if (root.clientHeight <= 0) {
      hiddenFeedRef.current = true;
      pendingScrollRestoreRef.current = true;
      return;
    }
    // Hidden → visible: clear Discover no-growth block so pagination can resume
    // after a visibility-gated onLoadMore no-op while the tab was away.
    if (hiddenFeedRef.current) {
      if (isDiscoverFeed) {
        blockedLengthRef.current = null;
        discoverNoGrowthRetriesRef.current = nextDiscoverNoGrowthRetryCount({
          previousRetries: discoverNoGrowthRetriesRef.current,
          lengthGrew: false,
          userScrolled: true,
        });
        discoverSawFlightRef.current = false;
        setDiscoverNoGrowthBlockedUi(false);
      } else if (orderedLenRef.current === 0) {
        // A hidden empty list cannot remeasure. One retry when it is shown again.
        blockedLengthRef.current = null;
      }
    }
    if (
      scrollMemoryKey &&
      (hiddenFeedRef.current || pendingScrollRestoreRef.current)
    ) {
      applyingScrollRestoreRef.current = true;
      const restored = restorePeopleFeedScroll(scrollMemoryKey, root);
      applyingScrollRestoreRef.current = false;
      pendingScrollRestoreRef.current = !restored && hasMore;
    }
    hiddenFeedRef.current = false;

    const remainingPx = remainingFeedScrollPx(root);
    const nearEnd = isDiscoverFeed
      ? shouldPrefetchDiscoverByScrollDistance({
          remainingPx,
          viewportHeight: root.clientHeight,
          viewports: PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS,
        })
      : (() => {
          const approxRow = Math.max(root.clientHeight / 3, 120);
          const remainingRows = remainingPx / approxRow;
          return remainingRows <= PEOPLE_DECK_PREFETCH_REMAINING;
        })();

    if (nearEnd && hasMore && !loadMoreInFlight) {
      tryLoadMore();
    }

    if (isDiscoverFeed) {
      if (nearEnd !== discoverNearEndRef.current) {
        discoverNearEndRef.current = nearEnd;
        setDiscoverNearEnd(nearEnd);
      }
    }
  }, [
    hasMore,
    isDiscoverFeed,
    loadMoreInFlight,
    scrollMemoryKey,
    tryLoadMore,
  ]);
  measureFeedRef.current = measureFeed;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let scrollRaf = 0;
    const runScrollFrame = () => {
      scrollRaf = 0;
      if (!applyingScrollRestoreRef.current) {
        blockedLengthRef.current = null;
        if (isDiscoverFeedRef.current) {
          setDiscoverNoGrowthBlockedUi(false);
        }
      }
      if (
        scrollMemoryKey &&
        root.clientHeight > 0 &&
        !applyingScrollRestoreRef.current
      ) {
        pendingScrollRestoreRef.current = false;
        hiddenFeedRef.current = false;
        rememberPeopleFeedScroll(scrollMemoryKey, root);
        noteDiscoverBrowseScrollFromScroller({
          userId: browsePhotoGateUserIdRef.current,
          scroller: root,
          lastScrollTopRef: lastBrowseScrollTopRef,
          allow: browsePhotoGateAllowRef.current,
        });
      } else {
        lastBrowseScrollTopRef.current = root.scrollTop;
      }
      measureFeed();

      /* Focus: shared Discover mid-line helper (appearances or opportunity rows). */
      const focusCb = onFocusedIdChangeRef.current;
      if (!focusCb) return;
      const nextFocus = resolvePeopleFeedFocusId({
        root,
        previousFocus: focusedIdRef.current,
      });
      if (shouldUpdatePeopleFeedFocusId(focusedIdRef.current, nextFocus)) {
        focusCb(nextFocus!);
      }
    };

    const onScroll = () => {
      if (scrollRaf !== 0) return;
      scrollRaf = window.requestAnimationFrame(runScrollFrame);
      if (isDiscoverFeedRef.current) {
        discoverNoGrowthRetriesRef.current = nextDiscoverNoGrowthRetryCount({
          previousRetries: discoverNoGrowthRetriesRef.current,
          lengthGrew: false,
          userScrolled: true,
        });
      }
    };

    root.addEventListener("scroll", onScroll, { passive: true });
    const resizeObserver = new ResizeObserver(() => {
      measureFeed();
    });
    resizeObserver.observe(root);
    measureFeed();
    return () => {
      if (scrollRaf !== 0) {
        window.cancelAnimationFrame(scrollRaf);
      }
      if (scrollMemoryKey && root.clientHeight > 0) {
        rememberPeopleFeedScroll(scrollMemoryKey, root);
      }
      resizeObserver.disconnect();
      root.removeEventListener("scroll", onScroll);
    };
  }, [isDiscoverFeed, measureFeed, orderedIds.length, scrollMemoryKey]);

  const syncObservedRowsRef = useRef<() => void>(() => {});

  /**
   * IntersectionObserver: recreate only when rootMargin must change (resize /
   * safe-bottom) or when onRowVisible appears/disappears. Sync observed nodes
   * from opportunity ids — never reconnect solely because React `children`
   * identity changed on a parent re-render.
   */
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !onRowVisible) {
      syncObservedRowsRef.current = () => {};
      return;
    }

    let io: IntersectionObserver | null = null;
    const observedById = new Map<string, Element>();

    const syncObservedRows = () => {
      if (!io) return;
      const next = new Map<string, Element>();
      root.querySelectorAll("[data-people-feed-opportunity]").forEach((row) => {
        const id = (row as HTMLElement).dataset.peopleFeedOpportunity;
        if (!id) return;
        next.set(id, row);
      });
      for (const [id, el] of observedById) {
        if (next.get(id) !== el) {
          io.unobserve(el);
          observedById.delete(id);
        }
      }
      for (const [id, el] of next) {
        if (observedById.get(id) === el) continue;
        io.observe(el);
        observedById.set(id, el);
      }
    };
    syncObservedRowsRef.current = syncObservedRows;

    const connect = () => {
      io?.disconnect();
      observedById.clear();
      const bottomPx = Math.round(peopleFeedListBottomChromePx(root));
      io = new IntersectionObserver(
        (entries) => {
          const mark = onRowVisibleRef.current;
          if (!mark) return;
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.55) continue;
            const id = (entry.target as HTMLElement).dataset
              .peopleFeedOpportunity;
            if (!id || seenMarkedRef.current.has(id)) continue;
            seenMarkedRef.current.add(id);
            mark(id);
          }
        },
        {
          root,
          threshold: [0.55],
          /* Shrink the root by the tab band so a card fully under BottomTab is not seen. */
          rootMargin: bottomPx > 0 ? `0px 0px -${bottomPx}px 0px` : "0px",
        }
      );
      syncObservedRows();
    };

    connect();
    window.addEventListener("resize", connect);
    window.addEventListener(APP_SAFE_BOTTOM_SYNC_EVENT, connect);
    return () => {
      syncObservedRowsRef.current = () => {};
      io?.disconnect();
      observedById.clear();
      window.removeEventListener("resize", connect);
      window.removeEventListener(APP_SAFE_BOTTOM_SYNC_EVENT, connect);
    };
  }, [onRowVisible]);

  useLayoutEffect(() => {
    if (!onRowVisible) return;
    // After candidate add/remove/segment paint: observe new nodes, drop stale.
    syncObservedRowsRef.current();
  }, [onRowVisible, orderedIdsKey]);

  if (orderedIds.length === 0 && empty) {
    return <>{empty}</>;
  }

  const chromePad =
    typeof topChromePad === "string" && topChromePad.trim()
      ? topChromePad.trim()
      : undefined;

  const showDiscoverSkeleton =
    isDiscoverFeed &&
    shouldShowDiscoverPaginationSkeleton({
      hasMore,
      loadMoreInFlight,
      nearEnd: discoverNearEnd,
      expectingPage: discoverExpectingPage,
      noGrowthBlocked: discoverNoGrowthBlockedUi,
      presentationPending,
    });
  const showPlansGroupsSkeleton =
    plansGroupsSurface != null &&
    shouldShowDiscoverPaginationSkeleton({
      hasMore,
      loadMoreInFlight,
      expectingPage: false,
      presentationPending: false,
    });
  const showTextLoading =
    loadMorePlaceholder === "text" && hasMore && loadMoreInFlight;
  // Phase 3B: mount chrome only when a real pending placeholder shows —
  // empty hasMore wrappers changed scroll geometry without signaling load.
  const showPaginationChrome =
    showDiscoverSkeleton || showPlansGroupsSkeleton || showTextLoading;
  const showFilteredEnd =
    exhaustedFooter != null &&
    orderedIds.length > 0 &&
    !hasMore &&
    !loadMoreInFlight &&
    !presentationPending &&
    !showPaginationChrome;

  return (
    <div
      ref={rootRef}
      className={[
        "people-feed-list min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain",
        "[scrollbar-width:thin]",
        className,
      ].join(" ")}
      style={{
        ...peopleFeedCssVars(),
        ...style,
        ...(chromePad ? { paddingTop: chromePad } : null),
        paddingBottom: peopleFeedContentBottomPad(),
      }}
      data-people-feed-list="true"
      data-people-feed-list-top-chrome={chromePad ? "true" : undefined}
      data-people-feed-list-bottom-chrome="true"
      data-people-feed-focused={focusedId ?? ""}
      data-people-feed-discover-near-end={
        isDiscoverFeed && discoverNearEnd ? "true" : undefined
      }
      data-people-feed-pagination-suspended={
        paginationSuspended ? "true" : undefined
      }
      data-people-feed-presentation-pending={
        presentationPending ? "true" : undefined
      }
    >
      <div
        className={`mx-auto w-full ${PEOPLE_DISCOVER_FEED_ROW_DIVIDER_HIDE_CLASS}`}
        style={{
          maxWidth: "var(--people-feed-max-w, 640px)",
          paddingLeft: "var(--people-feed-gutter, var(--gutter))",
          paddingRight: "var(--people-feed-gutter, var(--gutter))",
        }}
        data-people-feed-list-inner="true"
      >
        {children}
        {showPaginationChrome ? (
          <div
            className={
              showDiscoverSkeleton || showPlansGroupsSkeleton
                ? "w-full"
                : "flex justify-center py-4 text-[13px] text-[var(--text)]/45"
            }
            data-people-feed-load-more-sentinel="true"
            data-people-feed-pagination-skeleton={
              showDiscoverSkeleton ? "true" : undefined
            }
          >
            {showDiscoverSkeleton ? (
              <PeopleDiscoverFeedSkeleton variant="pagination" />
            ) : showPlansGroupsSkeleton && plansGroupsSurface ? (
              <PeoplePlansGroupsFeedSkeleton
                variant="pagination"
                surface={plansGroupsSurface}
              />
            ) : showTextLoading ? (
              "Loading…"
            ) : null}
          </div>
        ) : null}
        {showFilteredEnd ? exhaustedFooter : null}
      </div>
    </div>
  );
}
