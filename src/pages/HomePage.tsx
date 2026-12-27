import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  useSyncExternalStore,
} from "react";
import { useSelector, useDispatch } from "react-redux";
import useScrollDirection, {
  type UseScrollDirectionOptions,
} from "../hooks/useScrollDirection";
import PrimaryPageContainer from "../components/container/PrimaryPageContainer";
import HomeTopBar from "../components/HomeTopBar";
import { HomeSearchLayer } from "../components/home/HomeSearchDock";
import ProfileSearchResults from "../components/profile/ProfileSearchResults";
import HomeHangoutSection from "../sections/home/HomeHangoutSection";
import HomePostsSection from "../sections/home/HomePostsSection";
import {
  cancelPublicFeedOptimizedInFlight,
  getPublicFeed,
  getPublicFeedOptimized,
  getPublicFeedOptimizedWithCount,
  type FeedItem,
} from "../api/queries/getPublicFeed";
import { supabase } from "../lib/supabaseClient";
import { getViewerId } from "../api/services/follows";
import { getSessionSnapshot } from "../lib/sessionOwnership";
import { readBoundViewerProfileId } from "../lib/viewerIdentity";
import {
  getAppliedIsolationMode,
  noteHomeReturnResources,
  noteHomeScrollSample,
  noteHomeSubsystemAdmission,
  noteStability,
  readLastFeedSummary,
} from "../lib/iosStabilityDiagnostics";
import { captureStructuralGeometry } from "../lib/structuralScrollControl";
import {
  HomeMinimalPresentationProvider,
  useHomeDiagnosticIsolation,
} from "../lib/homeMinimalPresentation";
import HomeEventRailPlaceholder from "../sections/home/HomeEventRailPlaceholder";
import HomeRouteInertFeed from "../sections/home/HomeRouteInertFeed";
import { Paths } from "../router/Paths";
import {
  useTabActive,
  useTabShellVisible,
} from "../router/PersistentTabContainer.new";
import WelcomeModal from "../components/ui/WelcomeModal";
import HomeTour from "../components/homeTour/HomeTour";
import { dataCache } from "../lib/dataCache";
import {
  discoveryRequestScope,
  getInternationalReleaseEpoch,
  subscribeInternationalDiscoveryClosed,
} from "../lib/discoveryRequest";
import {
  readHomeFeedHydrationSnapshot,
  writeHomeFeedDisplaySnapshot,
} from "../lib/homeFeedListCache";
import { seedSocialActionsFromFeedItems } from "../lib/seedSocialActionsFromFeed";
import { seedPublishedMediaFromFeedItems } from "../lib/publishedMedia";
import { applyPendingPostPatchesToItems } from "../lib/pendingPostPatches";
import {
  sortDiscoveryHangoutsBySocialSignal,
  takeDiscoveryHangouts,
} from "../lib/horizontalRailFilters";
import { filterRailsItems, filterExpiredHangouts } from "../lib/feedExpiryFilters";
import { HOME_EVENT_TIMEZONE, HOME_FEED_FIRST_PAGE } from "../lib/homeFeedConstants";
import {
  applyHomeFeedCycleState,
  buildUnseenHomeReplacementPage,
  filterUnseenCycleItems,
  getHomeFeedCycle,
  homeFeedCycleViewerKey,
  isHomeFeedCycleExhausted,
  applyRefreshEventNudge,
  recordHomeFeedCycleDelivery,
  resetHomeFeedCycle,
  stampHomeFeedPresentationKeys,
  startNextHomeFeedCycle,
} from "../lib/homeFeedCycle";
import type { FeedItemWithDates } from "../lib/feedSorting";
import { preloadImages } from "../lib/imageOptimization";
import { personalizeFeedBatch } from "../lib/feedPersonalization";
import { RootState } from "../app/store";
import { setAuthModal } from "../reducers/modalReducer";
import type { WelcomeModalCloseSource } from "../components/ui/WelcomeModal";
import Modal from "../components/modal/Modal";
import { handleError, getErrorMessage } from "../lib/errorHandling";
import { registerDiscoveryLocationFiltersCloser } from "../lib/discoveryLocationSheet";
import {
  HOME_TAB_REFRESH_EVENT,
  type HomeTabRefreshDetail,
} from "../lib/homeRefreshEvents";
import {
  applyHomeBrowseScrollRestore,
  getHomeBrowseScrollPosition,
  isDocumentReloadNavigation,
  isHomeBrowseReloadScrollInitActive,
  isStaleHomeBrowseScrollRestore,
  planHomeBrowseReloadInitFeedKeyScroll,
  planHomeFilterScrollToTop,
  resolveHomeBrowseScrollYForLeave,
  resolveHomeBrowseScrollYForRestore,
  saveHomeBrowseScrollPosition,
  shouldCompleteHomeBrowseReloadScrollInit,
  shouldRestoreHomeBrowseScrollFromStorageOnMount,
  shouldTrackHomeBrowseWindowScroll,
} from "../lib/homeBrowseScrollPosition";
import {
  isHomeReloadScrollDebugEnabled,
  noteHomeBrowseFeedKeyChange,
  noteHomeBrowseScrollTo,
  noteHomeReloadScrollGate,
  noteHomeStoredScrollRestoreAttempt,
  startHomeReloadScrollDebug,
} from "../lib/homeBrowseScrollReloadDebug";
import { useHomePullToRefresh } from "../hooks/useHomePullToRefresh";
import {
  homeVerticalScrollElement,
  retainedPaneElement,
  retainedPaneScrollTop,
  writeRetainedPaneScrollTop,
} from "../lib/tabSwipe";
import { useOverlayBackgroundScrollLock } from "../hooks/useOverlayBackgroundScrollLock";
import { dispatchBottomTabPeek } from "../lib/bottomTabPeek";
import { setHomeSearchTabChromeHidden } from "../lib/homeSearchTabChrome";
import { moveFocusOutOfHomeSearchHiddenTrees } from "../lib/moveFocusOutOfHomeSearchHiddenTrees";
import { subscribeAndroidHardwareBack } from "../lib/androidPostDetailModalBack";
import { isNativeApp } from "../lib/storage/utils/capacitorDetection";
import {
  createHomeRecoveryState,
  reduceHomeRecovery,
  type HomeRecoveryPublish,
} from "../lib/homeFeedRecovery";
import { isPostDetailRoutePath } from "../lib/inviteOverlayHistory";
import { usePostDetailRouteOpen } from "../lib/retainedTabRoute";
import { tabTransitionNoteRetainedRender } from "../lib/tabTransitionDebug";
import {
  applyHomeFilterTransition,
  buildHomeVerticalFilterContext,
  buildHomeVerticalFirstPageFeedKeyOptions,
  buildRailDiscoveryCacheKeyOptions,
  buildRailDiscoveryFeedOptions,
  buildVerticalFeedOptionsProp,
  buildVerticalLoadFeedOptions,
  getFeedSearchQ,
  hasActiveHomeFilters,
  hasExplicitHomeContentFilters,
  INITIAL_HOME_CUSTOM_OCCURS_ON,
  INITIAL_HOME_DATE_FILTER,
  INITIAL_HOME_TYPE_FILTER,
  isTrueDefaultAllVerticalFeed,
  shouldPersonalizeHomeVerticalFeed,
  shouldShowHomeDiscoveryRails,
  type HomeDateFilter,
  type HomeDateFilterChip,
  type HomeFilterAction,
  type HomeVerticalFilterContext,
} from "../lib/homeVerticalFilters";
import { getMyInterestPreferences } from "../api/services/interestPreferences";
import {
  clearInterestPreferencesSnapshot,
  readInterestPreferencesSnapshot,
  rememberInterestPreferencesSnapshot,
} from "../lib/homeInterestPrefsSnapshot";
import type { InterestPreferences } from "../lib/interestPreferences";
import { isHomeInterestPrefsBackendEnabled } from "../lib/homeInterestPrefsGate";
import {
  echoDebugNoteAppListener,
  echoDebugNoteFilterGesture,
  echoDebugNoteFilterOverlay,
  echoDebugSetFilterContext,
  sanitizeEchoFilterIdentity,
} from "../lib/echoFeedDebug";
import { clearHomeFiltersOpenGesture } from "../lib/homeFiltersOpenGesture";
import {
  homeFeedInterestOptionsFromCommitted,
  inactiveHomeInterestPreferences,
} from "../lib/homeInterestPrefsIntegration";
import { onInterestPreferencesCommitted } from "../lib/interestPreferencesEvents";

/** Synthetic history marker while Home search shell is open (browser / iOS swipe back). */
const HOME_SEARCH_HISTORY_MARKER = "homeSearchShell";

/** Cumulative scroll intent for Home chrome (stricter than default `useScrollDirection`). */
const HOME_SCROLL_CHROME_OPTS: UseScrollDirectionOptions = {
  hideAfterDownPx: 80,
  showAfterUpPx: 18,
  minScrollYToHide: 100,
  noisePx: 2,
  maxDeltaPerEvent: 22,
};

// Feature flag: Enable optimized PostgreSQL function
// Set to false to use the original getPublicFeed function
const USE_OPTIMIZED_FEED = true;

// Defer work until the browser is idle (fallback to timeout)
const onIdle = (cb: () => void, timeout = 600) => {
  const anyWin = window as any;
  if (anyWin.requestIdleCallback) {
    anyWin.requestIdleCallback(cb, { timeout });
  } else {
    setTimeout(cb, timeout);
  }
};

function HomePage() {
  useEffect(() => {
    noteStability("home_mount", { tab: "home", feed: "home" });
    return () => noteStability("home_unmount", { tab: "home", feed: "home" });
  }, []);
  tabTransitionNoteRetainedRender("home");
  const postDetailSignal = usePostDetailRouteOpen();
  const postDetailRouteOpen =
    postDetailSignal &&
    isPostDetailRoutePath(
      typeof window !== "undefined" ? window.location.pathname : ""
    );
  // [FIX] Use parent tab active status from PersistentTabContainer - single source of truth
  // Stops background fetches when Home tab is display:none (e.g. on Notifications)
  const isHomeTabActive = useTabActive("home");
  const isHomeVisible = isHomeTabActive;
  const homeDiagnosticIsolation = useHomeDiagnosticIsolation();
  useEffect(() => {
    if (!__ECHOTOO_IOS_STABILITY_DIAGNOSTICS__) return;
    if (!homeDiagnosticIsolation.ready) return;
    noteHomeSubsystemAdmission(retainedPaneElement("home"), "mode_ready");
  }, [homeDiagnosticIsolation.ready, homeDiagnosticIsolation.mode]);
  /** Visual Home panel (CSS display). Create cover hides it with the URL tab. */
  const isHomeShellVisible = useTabShellVisible("home");
  const homeScrollRootRef = useRef<HTMLElement | null>(null);
  const [homeScrollRootToken, setHomeScrollRootToken] = useState(0);
  useLayoutEffect(() => {
    const syncHomeScrollRoot = () => {
      const pane = homeVerticalScrollElement();
      if (homeScrollRootRef.current === pane) return false;
      homeScrollRootRef.current = pane;
      return true;
    };
    if (syncHomeScrollRoot()) {
      setHomeScrollRootToken((token) => token + 1);
    }
    const raf = requestAnimationFrame(() => {
      if (syncHomeScrollRoot()) {
        setHomeScrollRootToken((token) => token + 1);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [
    homeDiagnosticIsolation.innerScroll,
    homeDiagnosticIsolation.ready,
    homeDiagnosticIsolation.mode,
  ]);

  // At top: main bar is full-width flush; scrolled: pill shape. Hysteresis prevents flicker at boundary.
  // Suspend while Home tab is display:none keep-alive so scroll work does not compete with other tabs.
  const [isAtTop, setIsAtTop] = useState(true);
  const atTopRef = useRef(true);
  useEffect(() => {
    if (!isHomeTabActive || homeDiagnosticIsolation.topBarOff) return;

    const check = () => {
      const y = retainedPaneScrollTop("home");
      const cur = atTopRef.current;
      if (cur && y > 12) {
        atTopRef.current = false;
        setIsAtTop(false);
      } else if (!cur && y < 8) {
        atTopRef.current = true;
        setIsAtTop(true);
      }
    };
    // Remeasure immediately on reactivation (post scroll restore / leave).
    check();
    const pane = homeVerticalScrollElement();
    const target: HTMLElement | Window = pane ?? window;
    target.addEventListener("scroll", check, { passive: true });
    return () => target.removeEventListener("scroll", check);
  }, [isHomeTabActive, homeDiagnosticIsolation.topBarOff]);

  const [viewMode, setViewMode] = useState<"all" | "hangouts" | "experiences">(
    "all"
  );

  // filters
  const [search, setSearch] = useState("");
  const [searchMode, setSearchMode] = useState<"posts" | "users">("posts");
  const [debouncedUserSearchQuery, setDebouncedUserSearchQuery] =
    useState("");
  /** Settled zero posts in search overlay — drives Search users ripple. */
  const [searchPostsEmptyActive, setSearchPostsEmptyActive] = useState(false);
  /** Session-only Category filter (OR) — never overwrites saved preferences. */
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [committedInterestPrefs, setCommittedInterestPrefs] =
    useState<InterestPreferences>(() => inactiveHomeInterestPreferences());
  /**
   * Preference loading must not withhold ordinary Home discovery.
   * A same-account snapshot may personalize immediately; otherwise ordinary
   * discovery stays available until a successful load arrives.
   */
  const [interestPrefsReady, setInterestPrefsReady] = useState(true);
  const [dateFilter, setDateFilter] = useState<HomeDateFilter>(
    INITIAL_HOME_DATE_FILTER
  );
  const [customOccursOn, setCustomOccursOn] = useState<string | null>(
    INITIAL_HOME_CUSTOM_OCCURS_ON
  );
  const [friendsFilter, setFriendsFilter] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const homeTopBarRef = useRef<HTMLDivElement>(null);
  /** Browse feed shell — gets aria-hidden/inert while Home search is active. */
  const homeBrowseRef = useRef<HTMLDivElement>(null);
  const scheduleScrollHomeFeedToTopRef = useRef<() => void>(() => {});
  const [forceRevealHeader, setForceRevealHeader] = useState(false);
  /** Input focus (keyboard) only — blur must not exit search shell. */
  const [homeSearchFocused, setHomeSearchFocused] = useState(false);
  /** Search shell stays open until X, back, or full reset; survives blur / keyboard dismiss. */
  const [homeSearchShellOpen, setHomeSearchShellOpen] = useState(false);
  const homeSearchHistoryPushedRef = useRef(false);
  const homeSearchSkipPopstateRef = useRef(false);
  /** Ignore WebView/history focus restoration so exit cannot immediately reopen search. */
  const homeSearchIgnoreFocusRef = useRef(false);
  /** Browse window Y captured once when search activates. */
  const preSearchScrollYRef = useRef(0);
  /** Search-only inner scroll layer (keyboard open — avoids window scroll + fixed header drift). */
  const homeSearchScrollRef = useRef<HTMLDivElement>(null);

  // [REFACTOR] Removed items/loading state - ProgressiveFeed is now the single source of truth
  // This eliminates race conditions between HomePage's SWR and ProgressiveFeed's loading
  const [error, setError] = useState<string | null>(null);

  // [PHASE 1-4] Removed batchedData state - PostgreSQL function provides all data in FeedItem
  // [OPTIMIZATION: Phase 1.2 - Horizontal Rail] Removed hangouts/hangoutsLoading state
  // ProgressiveHorizontalRail now manages its own state

  // "other things you might like" (only when searching)
  const [fallbackItems, setFallbackItems] = useState<FeedItem[]>([]);
  const [fallbackLoading, setFallbackLoading] = useState(false);

  // fallback posts when tag filters return no results
  const [tagFallbackItems, setTagFallbackItems] = useState<FeedItem[]>([]);
  const [tagFallbackLoading, setTagFallbackLoading] = useState(false);
  const [showTagFallback, setShowTagFallback] = useState(false);

  /** Post feed `q` only in posts mode; users mode does not send text as post `q`. */
  const feedSearchQ = useMemo(
    () => getFeedSearchQ(searchMode, search),
    [searchMode, search]
  );

  /** Dedicated Home search shell: explicit open or non-empty query. */
  const homePostSearchActive =
    homeSearchShellOpen || search.trim().length > 0;

  const prevHomePostSearchActiveRef = useRef(false);
  useLayoutEffect(() => {
    if (homePostSearchActive && !prevHomePostSearchActiveRef.current) {
      setSearchMode("posts");
      // Safety net: if focus was left in browse/tab when search activated, park it on the field.
      moveFocusOutOfHomeSearchHiddenTrees({
        browseRoot: homeBrowseRef.current,
        searchInputHost: homeTopBarRef.current,
      });
    }
    prevHomePostSearchActiveRef.current = homePostSearchActive;
  }, [homePostSearchActive]);

  const handleHomeSearchModeChange = useCallback((mode: "posts" | "users") => {
    if (mode === "users") {
      clearHomeFiltersOpenGesture();
      echoDebugNoteFilterGesture({
        phase: "close_intent",
        reason: "search",
      });
      setFiltersOpen(false);
    }
    setSearchMode(mode);
    if (homeSearchScrollRef.current) {
      homeSearchScrollRef.current.scrollTop = 0;
    }
  }, []);

  useEffect(() => {
    if (!homePostSearchActive || searchMode !== "users") {
      setDebouncedUserSearchQuery("");
      return;
    }
    const id = window.setTimeout(() => {
      setDebouncedUserSearchQuery(search);
    }, 300);
    return () => window.clearTimeout(id);
  }, [search, searchMode, homePostSearchActive]);

  const blurHomeSearchInput = useCallback(() => {
    const input = homeTopBarRef.current?.querySelector<HTMLInputElement>(
      "[data-home-search-input]"
    );
    input?.blur();
  }, []);

  const handleHomeSearchFocusChange = useCallback((focused: boolean) => {
    if (focused && homeSearchIgnoreFocusRef.current) {
      blurHomeSearchInput();
      return;
    }
    setHomeSearchFocused(focused);
    if (focused) setHomeSearchShellOpen(true);
  }, [blurHomeSearchInput]);

  const handleHomeSearchInputPointerDown = useCallback(() => {
    homeSearchIgnoreFocusRef.current = false;
  }, []);

  /** Exit Home search shell — clears query, posts mode, closes filters, blurs field. */
  const exitHomePostSearchMode = useCallback(() => {
    homeSearchIgnoreFocusRef.current = true;
    blurHomeSearchInput();
    setHomeSearchShellOpen(false);
    setSearch("");
    setSearchMode("posts");
    clearHomeFiltersOpenGesture();
    echoDebugNoteFilterGesture({
      phase: "close_intent",
      reason: "search",
    });
    setFiltersOpen(false);
    setHomeSearchFocused(false);
  }, [blurHomeSearchInput]);

  const exitHomePostSearchModeRef = useRef(exitHomePostSearchMode);
  exitHomePostSearchModeRef.current = exitHomePostSearchMode;

  const filtersOpenRef = useRef(filtersOpen);
  filtersOpenRef.current = filtersOpen;

  const handleHomeSearchBackAction = useCallback(() => {
    if (filtersOpenRef.current) {
      clearHomeFiltersOpenGesture();
      echoDebugNoteFilterGesture({
        phase: "close_intent",
        reason: "search",
      });
      setFiltersOpen(false);
      return;
    }
    exitHomePostSearchModeRef.current();
  }, []);

  const engageHomeSearchBack =
    isHomeTabActive &&
    homeSearchShellOpen &&
    !postDetailRouteOpen;

  /** One synthetic history entry while search is open. Listeners removed before any cleanup pop. */
  useEffect(() => {
    if (!engageHomeSearchBack) {
      if (homeSearchHistoryPushedRef.current) {
        const st = window.history.state as Record<string, boolean> | null;
        if (st && st[HOME_SEARCH_HISTORY_MARKER] === true) {
          window.history.back();
        }
        homeSearchHistoryPushedRef.current = false;
      }
      homeSearchSkipPopstateRef.current = false;
      return;
    }

    if (!homeSearchHistoryPushedRef.current) {
      window.history.pushState(
        { [HOME_SEARCH_HISTORY_MARKER]: true } as Record<string, boolean>,
        "",
        window.location.href
      );
      homeSearchHistoryPushedRef.current = true;
    }

    const onPopState = () => {
      if (homeSearchSkipPopstateRef.current) {
        homeSearchSkipPopstateRef.current = false;
        return;
      }
      exitHomePostSearchModeRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleHomeSearchBackAction();
      }
    };

    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onKeyDown);
    const unsubAndroid = subscribeAndroidHardwareBack(() => {
      handleHomeSearchBackAction();
    });

    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onKeyDown);
      unsubAndroid();
    };
  }, [engageHomeSearchBack, handleHomeSearchBackAction]);

  const scrollDir = useScrollDirection({
    ...HOME_SCROLL_CHROME_OPTS,
    enabled: isHomeTabActive && !homeDiagnosticIsolation.topBarOff,
    scrollElement: () => homeVerticalScrollElement(),
  });
  const isHidden = scrollDir === "down";

  const pinHomeTopBar =
    homePostSearchActive ||
    filtersOpen;
  /** Never slide chrome off-screen while the Home search shell is open (focused or typed query), even if scroll/pin state ever diverges. */
  const effectiveHomeTopHidden =
    !homeDiagnosticIsolation.topBarOff &&
    !homePostSearchActive &&
    isHidden &&
    !pinHomeTopBar;
  /** Bar width/pill shape follows scroll in browse mode only; frozen full-width while search shell is open. */
  const effectiveHomeAtTop = homePostSearchActive ? true : isAtTop;

  useEffect(() => {
    if (effectiveHomeTopHidden && !forceRevealHeader) {
      if (filtersOpenRef.current) {
        clearHomeFiltersOpenGesture();
        echoDebugNoteFilterGesture({
          phase: "close_intent",
          reason: "chrome_hidden",
        });
      }
      setFiltersOpen(false);
    }
  }, [effectiveHomeTopHidden, forceRevealHeader]);

  useEffect(() => {
    if (!isHomeTabActive || homeDiagnosticIsolation.topBarOff) return;
    dispatchBottomTabPeek("home", effectiveHomeTopHidden);
  }, [effectiveHomeTopHidden, homeDiagnosticIsolation.topBarOff, isHomeTabActive]);

  useEffect(() => {
    const hide = isHomeTabActive && homePostSearchActive;
    if (hide) {
      // BottomTab applies aria-hidden on the next paint after this store write —
      // clear tab focus first so the tab chrome hide does not warn.
      moveFocusOutOfHomeSearchHiddenTrees({
        browseRoot: homeBrowseRef.current,
        searchInputHost: homeTopBarRef.current,
      });
    }
    setHomeSearchTabChromeHidden(hide);
    return () => {
      setHomeSearchTabChromeHidden(false);
    };
  }, [isHomeTabActive, homePostSearchActive]);

  // auth state for feed personalization
  const dispatch = useDispatch();
  const authState = useSelector((state: RootState) => state.auth);
  const isAuthenticated = !!authState?.user;
  const currentUserId = authState?.user?.id;
  const [showInfoModal, setShowInfoModal] = useState(false);
  const pendingAuthAfterWelcomeCloseRef = useRef(false);

  // Viewer profile id (profile.id) for cache scoping; different from auth user id
  // Keep stable during session; fetched once
  const [viewerProfileId, setViewerProfileId] = useState<string | null>(() => {
    try {
      return readBoundViewerProfileId(getSessionSnapshot().userId);
    } catch {
      return null;
    }
  });
  const viewerProfileIdRef = useRef<string | null>(null);
  const homeReturnSeenRef = useRef(false);
  useEffect(() => {
    if (!isHomeVisible) return;
    if (!homeReturnSeenRef.current) {
      homeReturnSeenRef.current = true;
      return;
    }
    const pane = retainedPaneElement("home");
    const mounted = Number(readLastFeedSummary().split(":")[1] || 0);
    noteHomeReturnResources(pane, Number.isFinite(mounted) ? mounted : 0);
    noteHomeSubsystemAdmission(pane, "home_return");
  }, [isHomeVisible]);

  useEffect(() => {
    if (!isHomeVisible) return;
    let cancelled = false;
    (async () => {
      try {
        const pid = await getViewerId();
        if (!cancelled) {
          viewerProfileIdRef.current = pid || null;
          setViewerProfileId(pid || null);
        }
      } catch {
        if (!cancelled) {
          viewerProfileIdRef.current = null;
          setViewerProfileId(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isHomeVisible]);

  // Phase 3B/3N — load committed prefs once per authenticated viewer when gate ON.
  useEffect(() => {
    if (!isHomeInterestPrefsBackendEnabled()) {
      setCommittedInterestPrefs(inactiveHomeInterestPreferences());
      setInterestPrefsReady(true);
      return;
    }
    if (!viewerProfileId) {
      clearInterestPreferencesSnapshot();
      setCommittedInterestPrefs(inactiveHomeInterestPreferences());
      setInterestPrefsReady(true);
      return;
    }
    const cached = readInterestPreferencesSnapshot(viewerProfileId);
    if (cached) {
      setCommittedInterestPrefs(cached);
    } else {
      setCommittedInterestPrefs(inactiveHomeInterestPreferences());
    }
    setInterestPrefsReady(true);
    let cancelled = false;
    const viewerAtStart = viewerProfileId;
    (async () => {
      try {
        const prefs = await getMyInterestPreferences();
        if (cancelled || viewerProfileIdRef.current !== viewerAtStart) return;
        rememberInterestPreferencesSnapshot(viewerAtStart, prefs);
        setCommittedInterestPrefs(prefs);
        setInterestPrefsReady(true);
      } catch (err) {
        if (cancelled || viewerProfileIdRef.current !== viewerAtStart) return;
        handleError(err, "HomeInterestPreferencesLoad", false);
        const fallback = readInterestPreferencesSnapshot(viewerAtStart);
        setCommittedInterestPrefs(fallback ?? inactiveHomeInterestPreferences());
        setInterestPrefsReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewerProfileId]);

  const interestFeedFields = useMemo(() => {
    const opts = homeFeedInterestOptionsFromCommitted(committedInterestPrefs);
    if (!opts) return {};
    return {
      interestedTags: opts.interestedTags ?? undefined,
      excludeTags: opts.excludeTags ?? undefined,
      includeUntagged:
        opts.includeUntagged === undefined ? undefined : opts.includeUntagged,
    };
  }, [committedInterestPrefs, interestPrefsReady]);

  const browseFilterCtx = useMemo(
    () =>
      buildHomeVerticalFilterContext({
        viewMode,
        dateFilter,
        customOccursOn,
        selectedTags,
        viewerProfileId,
        friendsFilter,
        ...interestFeedFields,
      }),
    [
      viewMode,
      dateFilter,
      customOccursOn,
      selectedTags,
      viewerProfileId,
      friendsFilter,
      interestFeedFields,
    ]
  );

  const searchFilterCtx = useMemo(
    () =>
      buildHomeVerticalFilterContext({
        viewMode,
        dateFilter,
        customOccursOn,
        feedSearchQ,
        selectedTags,
        viewerProfileId,
        friendsFilter,
        ...interestFeedFields,
      }),
    [
      viewMode,
      dateFilter,
      customOccursOn,
      feedSearchQ,
      selectedTags,
      viewerProfileId,
      friendsFilter,
      interestFeedFields,
    ]
  );

  // tweak these if your actual header/footer heights differ (floating top bar + quick chips + gradient)
  const HEADER_HEIGHT = 96;
  const FOOTER_HEIGHT = 80;
  /** Inner search scroll shell — header row only (tabs live in the bottom dock). */
  const HOME_SEARCH_SCROLL_TOP = "calc(58px + var(--safe-area-top-layout))";

  // Track and persist scroll position per feed key to restore when navigating back
  const latestScrollRef = useRef(0);
  /** Skip the next key/tab restore after an intentional top reset (PTR / filter / re-tap). */
  const skipBrowseScrollRestoreRef = useRef(false);
  /**
   * Document reload detection is fixed for this JS lifetime (once per full load).
   * Tab returns must not re-run reload-to-top.
   */
  const homeDocumentIsReloadRef = useRef<boolean | null>(null);
  if (homeDocumentIsReloadRef.current === null) {
    homeDocumentIsReloadRef.current = isDocumentReloadNavigation();
  }
  /** True after reload-to-top has pinned at least once this document load. */
  const homeReloadTopAppliedRef = useRef(false);
  /**
   * Document-reload scroll init: stays active across interest/filter feed-key
   * hydration. Released once by shouldCompleteHomeBrowseReloadScrollInit —
   * not on the first mount/key pass alone (N3b gap).
   */
  const homeReloadScrollInitCompleteRef = useRef(
    !Boolean(homeDocumentIsReloadRef.current)
  );
  /**
   * Block mount/key storage restore while reload init is active (and briefly
   * after pin-to-top). Cleared when reload init completes — not on first skip.
   */
  const blockStoredMountRestoreOnceRef = useRef(
    Boolean(homeDocumentIsReloadRef.current)
  );
  /** Tracks shell visibility (not URL lifecycle) for leave/restore edges. */
  const wasHomeShellVisibleForScrollRef = useRef(isHomeShellVisible);
  const homePostSearchActiveRef = useRef(homePostSearchActive);
  homePostSearchActiveRef.current = homePostSearchActive;
  const isHomeShellVisibleRef = useRef(isHomeShellVisible);
  isHomeShellVisibleRef.current = isHomeShellVisible;

  /** Browse first-page cache key — never includes search `q`. */
  const browseVerticalFirstPageFeedKeyOptions = useMemo(
    () => buildHomeVerticalFirstPageFeedKeyOptions(browseFilterCtx),
    [browseFilterCtx]
  );

  const [discoveryScope, setDiscoveryScope] = useState(discoveryRequestScope);
  const browseFeedCacheKey = useMemo(
    () => dataCache.generateFeedKey(browseVerticalFirstPageFeedKeyOptions),
    [browseVerticalFirstPageFeedKeyOptions, discoveryScope]
  );
  const browseFeedCacheKeyRef = useRef(browseFeedCacheKey);
  browseFeedCacheKeyRef.current = browseFeedCacheKey;
  /** Bumped synchronously on filter-to-top so older restore callbacks cannot win. */
  const browseScrollRestoreGenRef = useRef(0);

  const searchVerticalFirstPageFeedKeyOptions = useMemo(
    () => buildHomeVerticalFirstPageFeedKeyOptions(searchFilterCtx),
    [searchFilterCtx]
  );

  const searchFeedCacheKey = useMemo(
    () => dataCache.generateFeedKey(searchVerticalFirstPageFeedKeyOptions),
    [searchVerticalFirstPageFeedKeyOptions, discoveryScope]
  );

  const saveScrollPosition = useCallback((key: string, value: number) => {
    saveHomeBrowseScrollPosition(key, value);
  }, []);

  const getSavedScrollPosition = useCallback((key: string): number => {
    return getHomeBrowseScrollPosition(key);
  }, []);

  const browseCacheKeyFor = useCallback(
    (state: {
      viewMode: "all" | "hangouts" | "experiences";
      dateFilter: HomeDateFilter;
      customOccursOn: string | null;
      friendsFilter: boolean;
      selectedTags: string[];
      interestFields?: {
        interestedTags?: string[] | null;
        excludeTags?: string[] | null;
        includeUntagged?: boolean | null;
      };
    }) => {
      const ctx = buildHomeVerticalFilterContext({
        viewMode: state.viewMode,
        dateFilter: state.dateFilter,
        customOccursOn: state.customOccursOn,
        selectedTags: state.selectedTags,
        viewerProfileId,
        friendsFilter: state.friendsFilter,
        ...state.interestFields,
      });
      return dataCache.generateFeedKey(
        buildHomeVerticalFirstPageFeedKeyOptions(ctx)
      );
    },
    [viewerProfileId]
  );

  /**
   * F3: register filter-to-top before the feed key updates.
   * Zeros the incoming key, bumps the restore generation, and scrolls now
   * so a later key-restore cannot replay a deep Y onto the new feed.
   */
  const commitFilterScrollToTop = useCallback(
    (nextKey: string, forceEvenIfUnchanged = false) => {
      if (
        !planHomeFilterScrollToTop({
          currentKey: browseFeedCacheKeyRef.current,
          nextKey,
          forceEvenIfUnchanged,
        })
      ) {
        return;
      }
      browseScrollRestoreGenRef.current += 1;
      latestScrollRef.current = 0;
      skipBrowseScrollRestoreRef.current = true;
      saveScrollPosition(nextKey, 0);
      if (homeSearchScrollRef.current) {
        homeSearchScrollRef.current.scrollTop = 0;
      }
      writeRetainedPaneScrollTop("home", 0);
    },
    [saveScrollPosition]
  );

  const scrollHomeFeedToTop = useCallback(() => {
    if (homeSearchScrollRef.current) {
      homeSearchScrollRef.current.scrollTop = 0;
    }
    writeRetainedPaneScrollTop("home", 0);
    latestScrollRef.current = 0;
    skipBrowseScrollRestoreRef.current = true;
    saveScrollPosition(browseFeedCacheKey, 0);
  }, [browseFeedCacheKey, saveScrollPosition]);

  const scheduleScrollHomeFeedToTop = useCallback(() => {
    requestAnimationFrame(scrollHomeFeedToTop);
  }, [scrollHomeFeedToTop]);

  useEffect(() => {
    scheduleScrollHomeFeedToTopRef.current = scheduleScrollHomeFeedToTop;
  }, [scheduleScrollHomeFeedToTop]);

  const prevSearchActiveForScrollRef = useRef(false);
  useLayoutEffect(() => {
    if (homePostSearchActive && !prevSearchActiveForScrollRef.current) {
      const y = retainedPaneScrollTop("home");
      preSearchScrollYRef.current = y;
      latestScrollRef.current = y;
      saveScrollPosition(browseFeedCacheKey, y);
    }
    prevSearchActiveForScrollRef.current = homePostSearchActive;
  }, [homePostSearchActive, browseFeedCacheKey, saveScrollPosition]);

  /**
   * Search mode: nested-safe document freeze. Browse Y is captured in the
   * layout effect above (and persisted for feed restore); the canonical lock
   * snapshots/restores window scroll itself — no second HomePage scrollTo.
   */
  useOverlayBackgroundScrollLock(homePostSearchActive && isHomeTabActive);

  const readWarmFeedItems = useCallback((cacheKey: string): FeedItem[] | undefined => {
    const snapshot = readHomeFeedHydrationSnapshot(cacheKey, (key) =>
      dataCache.get<FeedItem[]>(key)
    );
    if (!snapshot?.items?.length) return undefined;
    const patched = applyPendingPostPatchesToItems(snapshot.items);
    seedPublishedMediaFromFeedItems({
      items: patched,
      viewerUserId: currentUserId ?? null,
      source: snapshot.source === "persist" ? "persist" : "warm",
      snapshotTs: snapshot.snapshotTs,
    });
    return patched;
  }, [currentUserId]);

  const browseVerticalWarmInitialItems = useMemo(
    (): FeedItem[] | undefined => readWarmFeedItems(browseFeedCacheKey),
    [browseFeedCacheKey, readWarmFeedItems]
  );

  const searchVerticalWarmInitialItems = useMemo(
    (): FeedItem[] | undefined => readWarmFeedItems(searchFeedCacheKey),
    [searchFeedCacheKey, readWarmFeedItems]
  );

  useLayoutEffect(() => {
    seedSocialActionsFromFeedItems(browseVerticalWarmInitialItems);
    seedSocialActionsFromFeedItems(searchVerticalWarmInitialItems);
  }, [browseVerticalWarmInitialItems, searchVerticalWarmInitialItems]);

  const homeFilterStateRef = useRef({
    dateFilter,
    customOccursOn,
    viewMode,
    friendsFilter,
  });
  homeFilterStateRef.current = {
    dateFilter,
    customOccursOn,
    viewMode,
    friendsFilter,
  };

  const applyHomeFilterAction = useCallback(
    (action: HomeFilterAction) => {
      const next = applyHomeFilterTransition(homeFilterStateRef.current, action);
      const nextKey = browseCacheKeyFor({
        ...next,
        selectedTags,
        interestFields: interestFeedFields,
      });
      commitFilterScrollToTop(nextKey);
      setDateFilter(next.dateFilter);
      setCustomOccursOn(next.customOccursOn);
      setViewMode(next.viewMode);
      setFriendsFilter(next.friendsFilter);
      echoDebugSetFilterContext(
        sanitizeEchoFilterIdentity({
          surface: "home",
          type: next.viewMode,
          dateMode: next.dateFilter,
          occursOnPresent: Boolean(next.customOccursOn),
          friendsOnly: Boolean(next.friendsFilter),
          tagCount: selectedTags.length,
          interestKeyPresent: Boolean(interestFeedFields),
        })
      );
      // Keep full-screen filters open so users can combine multiple filters.
    },
    [browseCacheKeyFor, commitFilterScrollToTop, interestFeedFields, selectedTags]
  );

  const handleCloseHomeFilters = useCallback(() => {
    // Overlay already emitted close_intent with a specific dismiss reason.
    clearHomeFiltersOpenGesture();
    setFiltersOpen(false);
  }, []);

  useEffect(
    () => registerDiscoveryLocationFiltersCloser(handleCloseHomeFilters),
    [handleCloseHomeFilters]
  );

  const clearAllHomeFilters = useCallback(() => {
    homeSearchIgnoreFocusRef.current = true;
    const cleared = applyHomeFilterTransition(
      homeFilterStateRef.current,
      { type: "clearAll" }
    );
    setDateFilter(cleared.dateFilter);
    setCustomOccursOn(cleared.customOccursOn);
    setViewMode(cleared.viewMode);
    setFriendsFilter(cleared.friendsFilter);
    setSelectedTags([]);
    setHomeSearchShellOpen(false);
    setSearch("");
    setSearchMode("posts");
    // Keep filters overlay open so Clear resets without dismissing (Done closes).
    blurHomeSearchInput();
    setHomeSearchFocused(false);
    const nextKey = browseCacheKeyFor({
      ...cleared,
      selectedTags: [],
      interestFields: interestFeedFields,
    });
    // Clear already returns Home to the top, including a no-op clear.
    commitFilterScrollToTop(nextKey, true);
  }, [browseCacheKeyFor, blurHomeSearchInput, commitFilterScrollToTop, interestFeedFields]);

  const handleApplyTemporaryTags = useCallback((tags: string[]) => {
    const nextTags = [...tags];
    const nextKey = browseCacheKeyFor({
      ...homeFilterStateRef.current,
      selectedTags: nextTags,
      interestFields: interestFeedFields,
    });
    commitFilterScrollToTop(nextKey);
    setSelectedTags(nextTags);
  }, [browseCacheKeyFor, commitFilterScrollToTop, interestFeedFields]);

  const handleCommittedInterestPreferencesChange = useCallback(
    (prefs: InterestPreferences) => {
      const opts = homeFeedInterestOptionsFromCommitted(prefs);
      const nextKey = browseCacheKeyFor({
        ...homeFilterStateRef.current,
        selectedTags,
        interestFields: opts
          ? {
              interestedTags: opts.interestedTags ?? undefined,
              excludeTags: opts.excludeTags ?? undefined,
              includeUntagged:
                opts.includeUntagged === undefined
                  ? undefined
                  : opts.includeUntagged,
            }
          : undefined,
      });
      commitFilterScrollToTop(nextKey);
      if (viewerProfileIdRef.current) {
        rememberInterestPreferencesSnapshot(viewerProfileIdRef.current, prefs);
      }
      setCommittedInterestPrefs(prefs);
      setInterestPrefsReady(true);
      setError(null);
    },
    [browseCacheKeyFor, commitFilterScrollToTop, selectedTags]
  );

  // Post-menu interest overlay save → refresh committed prefs / cache identity.
  useEffect(() => {
    return onInterestPreferencesCommitted((prefs) => {
      handleCommittedInterestPreferencesChange(prefs);
    });
  }, [handleCommittedInterestPreferencesChange]);

  const handleToggleDateFilter = useCallback(
    (target: HomeDateFilterChip) => {
      applyHomeFilterAction({ type: "toggleDate", target });
    },
    [applyHomeFilterAction]
  );

  const handleSelectCustomDate = useCallback(
    (occursOn: string) => {
      applyHomeFilterAction({ type: "selectCustomDate", occursOn });
    },
    [applyHomeFilterAction]
  );

  const handleToggleCustomDate = useCallback(
    (occursOn: string) => {
      applyHomeFilterAction({ type: "toggleCustomDate", occursOn });
    },
    [applyHomeFilterAction]
  );

  const handleToggleTypeFilter = useCallback(
    (target: "hangouts" | "experiences") => {
      applyHomeFilterAction(
        target === "hangouts" ? { type: "toggleEvents" } : { type: "togglePlaces" }
      );
    },
    [applyHomeFilterAction]
  );

  const handleToggleFriends = useCallback(() => {
    applyHomeFilterAction({ type: "toggleFriends" });
  }, [applyHomeFilterAction]);

  const handleSearchChange = useCallback(
    (q: string) => {
      const trimmed = q.trim();
      // Before browse/tab get aria-hidden, move focus out of those trees.
      if (!homePostSearchActive && trimmed.length > 0) {
        moveFocusOutOfHomeSearchHiddenTrees({
          browseRoot: homeBrowseRef.current,
          searchInputHost: homeTopBarRef.current,
        });
      }
      if (trimmed.length > 0) setHomeSearchShellOpen(true);
      setSearch(q);
      if (q === "" && homeSearchScrollRef.current) {
        homeSearchScrollRef.current.scrollTop = 0;
      }
    },
    [homePostSearchActive]
  );

  /** Bumps when user taps Home while already on home — remounts rail; default-All posts replace in place */
  const [homeRefreshEpoch, setHomeRefreshEpoch] = useState(0);
  const beginHomeRefreshIndicatorRef = useRef<() => boolean>(() => false);
  const homeTabRefreshActiveRef = useRef(false);
  /** In-place Home feed soft refresh (filtered resume past the display TTL) */
  const [homeFeedSoftRefreshEpoch, setHomeFeedSoftRefreshEpoch] = useState(1);
  /** Empty-error automatic recovery. Manual Retry does not use this. */
  const [homeRecoveryEpoch, setHomeRecoveryEpoch] = useState(0);
  const [homeListReplaceRevision, setHomeListReplaceRevision] = useState(0);
  const [homeListReplaceItems, setHomeListReplaceItems] = useState<
    FeedItem[] | null
  >(null);
  const [homeListReplaceBackendOffset, setHomeListReplaceBackendOffset] =
    useState<number | undefined>(undefined);
  const [homeListReplaceCount, setHomeListReplaceCount] = useState<
    number | undefined
  >(undefined);
  const [homeListReplaceCountIsAuthoritative, setHomeListReplaceCountIsAuthoritative] =
    useState<boolean | undefined>(undefined);
  const [homeCycleTick, setHomeCycleTick] = useState(0);
  const homeReplaceInFlightRef = useRef(false);
  const prevCycleViewerKeyRef = useRef<string | null>(null);
  const isHomeTabActiveRef = useRef(isHomeTabActive);
  isHomeTabActiveRef.current = isHomeTabActive;
  const discoveryRefreshPendingRef = useRef(false);

  useEffect(() => {
    const onIdentity = () => {
      setDiscoveryScope(discoveryRequestScope());
      if (!isHomeTabActiveRef.current) {
        discoveryRefreshPendingRef.current = true;
        return;
      }
      setHomeRefreshEpoch((n) => n + 1);
    };
    window.addEventListener("echotoo:discovery-identity", onIdentity);
    return () => window.removeEventListener("echotoo:discovery-identity", onIdentity);
  }, []);

  useEffect(() => {
    if (!isHomeTabActive || !discoveryRefreshPendingRef.current) return;
    discoveryRefreshPendingRef.current = false;
    setHomeRefreshEpoch((n) => n + 1);
  }, [isHomeTabActive]);

  const releaseEpoch = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    getInternationalReleaseEpoch,
    () => 0
  );
  const seenReleaseEpochRef = useRef(releaseEpoch);
  useEffect(() => {
    if (seenReleaseEpochRef.current === releaseEpoch) return;
    seenReleaseEpochRef.current = releaseEpoch;
    if (!isHomeTabActiveRef.current) {
      discoveryRefreshPendingRef.current = true;
      return;
    }
    setHomeRefreshEpoch((n) => n + 1);
  }, [releaseEpoch]);

  const browseIsTrueDefaultAll = isTrueDefaultAllVerticalFeed(browseFilterCtx);
  const browseIsTrueDefaultAllRef = useRef(browseIsTrueDefaultAll);
  browseIsTrueDefaultAllRef.current = browseIsTrueDefaultAll;
  const recoveryRef = useRef(
    createHomeRecoveryState(
      typeof navigator === "undefined" ? true : navigator.onLine,
    ),
  );
  const cycleViewerKey = homeFeedCycleViewerKey(viewerProfileId);
  const homeCycleReplacedThisCycle = useMemo(
    () => getHomeFeedCycle(cycleViewerKey).replacedThisCycle,
    [cycleViewerKey, homeCycleTick]
  );

  const browseVerticalWarmInitialItemsStamped = useMemo(():
    | FeedItem[]
    | undefined => {
    if (!browseVerticalWarmInitialItems?.length) {
      return browseVerticalWarmInitialItems;
    }
    if (!browseIsTrueDefaultAll) return browseVerticalWarmInitialItems;
    const cycleId = getHomeFeedCycle(cycleViewerKey).cycleId;
    return stampHomeFeedPresentationKeys(
      browseVerticalWarmInitialItems,
      cycleId
    );
  }, [
    browseVerticalWarmInitialItems,
    browseIsTrueDefaultAll,
    cycleViewerKey,
    homeCycleTick,
  ]);

  useEffect(() => {
    if (
      prevCycleViewerKeyRef.current &&
      prevCycleViewerKeyRef.current !== cycleViewerKey
    ) {
      resetHomeFeedCycle(prevCycleViewerKeyRef.current);
    }
    prevCycleViewerKeyRef.current = cycleViewerKey;
  }, [cycleViewerKey]);

  useEffect(() => {
    if (!browseIsTrueDefaultAll) return;
    const seeded = browseVerticalWarmInitialItems;
    if (!seeded?.length) return;
    const viewerKey = homeFeedCycleViewerKey(viewerProfileId);
    const cycle = getHomeFeedCycle(viewerKey);
    applyHomeFeedCycleState(
      viewerKey,
      recordHomeFeedCycleDelivery(cycle, {
        deliveredItems: seeded,
        requestOffset: cycle.cursorOffset,
        consumedOffset: 0,
      })
    );
  }, [
    browseIsTrueDefaultAll,
    browseVerticalWarmInitialItems,
    viewerProfileId,
  ]);

  const runUnseenHomeReplacement = useCallback(async () => {
    if (homeReplaceInFlightRef.current) return;
    homeReplaceInFlightRef.current = true;
    try {
      const viewerKey = homeFeedCycleViewerKey(viewerProfileIdRef.current);
      const state = getHomeFeedCycle(viewerKey);
      const defaultAllCtx = buildHomeVerticalFilterContext({
        viewMode: "all",
        dateFilter: "none",
        selectedTags: [],
        viewerProfileId: viewerProfileIdRef.current,
        friendsFilter: false,
        ...interestFeedFields,
      });
      const result = await buildUnseenHomeReplacementPage({
        pageSize: HOME_FEED_FIRST_PAGE,
        state,
        peekOffset0: async () => {
          const page = await getPublicFeedOptimizedWithCount({
            ...buildVerticalLoadFeedOptions(defaultAllCtx, {
              offset: 0,
              limit: HOME_FEED_FIRST_PAGE,
            }),
            skipMemoryCache: true,
          });
          if (page.discoveryStale) throw new Error("discovery-superseded");
          return {
            items: page.items,
            consumedOffset: page.consumedOffset ?? page.items.length,
            count: page.count,
            countIsAuthoritative: page.countIsAuthoritative,
          };
        },
        fetchAtOffset: async (offset, limit) => {
          const page = await getPublicFeedOptimizedWithCount(
            buildVerticalLoadFeedOptions(defaultAllCtx, { offset, limit })
          );
          if (page.discoveryStale) throw new Error("discovery-superseded");
          return {
            items: page.items,
            consumedOffset: page.consumedOffset ?? page.items.length,
            count: page.count,
            countIsAuthoritative: page.countIsAuthoritative,
          };
        },
      });
      if (!result.ok) return;
      applyHomeFeedCycleState(viewerKey, result.nextState);
      // Phase 2B.2C: soft Event front-nudge on explicit refresh page only.
      const refreshedItems = applyRefreshEventNudge(result.items, {
        frontWindow: 6,
        desiredUpcomingEvents: 2,
        maxPromotions: 2,
        timeZone: HOME_EVENT_TIMEZONE,
      });
      seedSocialActionsFromFeedItems(refreshedItems);
      seedPublishedMediaFromFeedItems({
        items: refreshedItems,
        viewerUserId: currentUserId ?? null,
        source: "feed",
      });
      setHomeListReplaceItems(refreshedItems);
      setHomeListReplaceBackendOffset(result.nextState.cursorOffset);
      setHomeListReplaceCount(
        result.nextState.authoritativeCount ?? undefined
      );
      setHomeListReplaceCountIsAuthoritative(
        result.nextState.authoritativeCount != null
      );
      setHomeListReplaceRevision((n) => n + 1);
      setHomeCycleTick((n) => n + 1);
    } catch (error) {
      if (error instanceof Error && error.message === "discovery-superseded") return;
      throw error;
    } finally {
      homeReplaceInFlightRef.current = false;
    }
  }, [currentUserId, interestFeedFields]);

  useEffect(() => {
    const onRefreshRequest = (e: Event) => {
      if (!isHomeTabActive) {
        if (import.meta.env.DEV) {
          console.debug(
            `[${HOME_TAB_REFRESH_EVENT}] ignored (home tab not visible)`
          );
        }
        return;
      }
      const detail = (e as CustomEvent<HomeTabRefreshDetail>).detail;
      if (
        detail?.source === "home-tab" &&
        (homeTabRefreshActiveRef.current || homeReplaceInFlightRef.current)
      ) {
        return;
      }
      const currentlyDefaultAll = isTrueDefaultAllVerticalFeed(
        browseFilterCtx
      );
      if (detail?.source === "home-tab") {
        clearAllHomeFilters();
        homeTabRefreshActiveRef.current = true;
        beginHomeRefreshIndicatorRef.current();
      }
      const rotateUnseen =
        detail?.source === "home-tab" || currentlyDefaultAll;
      if (import.meta.env.DEV) {
        console.debug(
          `[${HOME_TAB_REFRESH_EVENT}] ${
            rotateUnseen
              ? "unseen-first replacement"
              : "remount (keeping feed/rail caches until fresh load)"
          }`
        );
      }
      /** Do not purge in-memory caches here — remount uses initialItems/getCachedItems; ProgressiveFeed/setCachedItems + RPC cache overwrite after success */
      noteStability("feed_refresh", {
        feed: "home",
        reason: detail?.source === "home-tab" ? "home_tab" : "refresh",
      });
      setHomeRefreshEpoch((n) => n + 1);
      if (rotateUnseen) {
        void runUnseenHomeReplacement().finally(() => {
          homeTabRefreshActiveRef.current = false;
        });
      } else {
        homeTabRefreshActiveRef.current = false;
      }
    };
    window.addEventListener(HOME_TAB_REFRESH_EVENT, onRefreshRequest);
    return () => {
      window.removeEventListener(HOME_TAB_REFRESH_EVENT, onRefreshRequest);
    };
  }, [
    isHomeTabActive,
    clearAllHomeFilters,
    browseFilterCtx,
    runUnseenHomeReplacement,
  ]);

  useEffect(() => {
    const commit = (publish: HomeRecoveryPublish | null) => {
      if (!publish || !isHomeTabActiveRef.current) {
        return { filteredSoftRefresh: false };
      }
      if (publish.emptyErrorRetry || publish.resumePagination) {
        noteStability("feed_recovery", {
          feed: "home",
          reason: publish.emptyErrorRetry
            ? "empty_error_retry"
            : "resume_pagination",
        });
        setHomeRecoveryEpoch(publish.epoch);
      }
      return {
        filteredSoftRefresh:
          publish.filteredSoftRefresh && !browseIsTrueDefaultAllRef.current,
      };
    };

    const onOffline = () => {
      recoveryRef.current = reduceHomeRecovery(recoveryRef.current, {
        type: "offline",
      }).state;
    };
    const onOnline = () => {
      const step = reduceHomeRecovery(recoveryRef.current, {
        type: "online",
        now: Date.now(),
        homeVisible: isHomeTabActiveRef.current,
      });
      recoveryRef.current = step.state;
      if (commit(step.publish).filteredSoftRefresh) {
        setHomeFeedSoftRefreshEpoch((n) => n + 1);
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        recoveryRef.current = reduceHomeRecovery(recoveryRef.current, {
          type: "background-start",
          now: Date.now(),
        }).state;
        return;
      }
      if (isNativeApp()) return;
      const step = reduceHomeRecovery(recoveryRef.current, {
        type: "foreground",
        now: Date.now(),
        homeVisible: isHomeTabActiveRef.current,
      });
      recoveryRef.current = step.state;
      if (commit(step.publish).filteredSoftRefresh) {
        setHomeFeedSoftRefreshEpoch((n) => n + 1);
      }
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    let cancelled = false;
    let removeResume: (() => void) | undefined;
    let removeAppState: (() => void) | undefined;

    if (isNativeApp()) {
      void (async () => {
        try {
          const { App } = await import("@capacitor/app");
          const handle = await App.addListener("resume", () => {
            const step = reduceHomeRecovery(recoveryRef.current, { type: "foreground", now: Date.now(), homeVisible: isHomeTabActiveRef.current });
            recoveryRef.current = step.state;
            if (commit(step.publish).filteredSoftRefresh) setHomeFeedSoftRefreshEpoch((n) => n + 1);
          });
          echoDebugNoteAppListener("home_resume");
          const appState = await App.addListener(
            "appStateChange",
            ({ isActive }) => {
              if (isActive) return;
              recoveryRef.current = reduceHomeRecovery(recoveryRef.current, {
                type: "background-start",
                now: Date.now(),
              }).state;
            },
          );
          echoDebugNoteAppListener("home_appStateChange");
          if (!cancelled) {
            removeResume = () => {
              void handle.remove();
            };
            removeAppState = () => {
              void appState.remove();
            };
          } else {
            void handle.remove();
            void appState.remove();
          }
        } catch {
          /* noop */
        }
      })();
    }

    return () => {
      cancelled = true;
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      removeResume?.();
      removeAppState?.();
    };
  }, []);

  useEffect(() => {
    if (!isHomeTabActive) return;
    const step = reduceHomeRecovery(recoveryRef.current, {
      type: "home-visible",
      now: Date.now(),
    });
    recoveryRef.current = step.state;
    if (!step.publish) return;
    if (step.publish.emptyErrorRetry || step.publish.resumePagination) {
      noteStability("feed_recovery", {
        feed: "home",
        reason: step.publish.emptyErrorRetry
          ? "empty_error_retry"
          : "resume_pagination",
      });
      setHomeRecoveryEpoch(step.publish.epoch);
    }
    if (
      step.publish.filteredSoftRefresh &&
      !browseIsTrueDefaultAllRef.current
    ) {
      setHomeFeedSoftRefreshEpoch((n) => n + 1);
    }
  }, [isHomeTabActive]);

  const {
    pullPx,
    pullProgress,
    isRefreshing: ptrRefreshing,
    beginExternalRefresh: beginHomeRefreshIndicator,
  } = useHomePullToRefresh({
    enabled:
      isHomeTabActive &&
      !homePostSearchActive &&
      !postDetailRouteOpen &&
      !showInfoModal,
    onCommit: () => {
      window.dispatchEvent(
        new CustomEvent(HOME_TAB_REFRESH_EVENT, {
          detail: { source: "pull" as const },
        })
      );
    },
    refreshEpoch: homeRefreshEpoch,
    getScrollTop: () => retainedPaneScrollTop("home"),
  });
  beginHomeRefreshIndicatorRef.current = beginHomeRefreshIndicator;

  /**
   * DEV-only: start Home reload-scroll ownership observation (no behavior change).
   * Flag: localStorage DBG_HOME_RELOAD_SCROLL=1
   */
  useLayoutEffect(() => {
    if (!isHomeReloadScrollDebugEnabled()) return;
    startHomeReloadScrollDebug({
      pathname:
        typeof window !== "undefined" ? window.location.pathname : "/",
      isReload: Boolean(homeDocumentIsReloadRef.current),
      feedKey: browseFeedCacheKey,
    });
    noteHomeBrowseFeedKeyChange(browseFeedCacheKey);
  }, [browseFeedCacheKey, postDetailRouteOpen]);

  /**
   * Cold document reload: pin Home to top for the current browse key while
   * reload scroll init is active (covers interest/filter key hydration).
   * Zeros only the current key — not a sweep of all home_scroll entries.
   * Does not re-run after init completes (Profile↔Home / tab return safe).
   */
  useLayoutEffect(() => {
    const reloadInitActive = isHomeBrowseReloadScrollInitActive({
      isDocumentReload: Boolean(homeDocumentIsReloadRef.current),
      initComplete: homeReloadScrollInitCompleteRef.current,
    });
    if (!reloadInitActive) return;
    if (homePostSearchActive || !isHomeShellVisible) {
      noteHomeReloadScrollGate({
        applied: false,
        reason: homePostSearchActive ? "search_active" : "shell_hidden",
        feedKey: browseFeedCacheKey,
        shellVisible: isHomeShellVisible,
        searchActive: homePostSearchActive,
      });
      return;
    }
    const plan = planHomeBrowseReloadInitFeedKeyScroll({ reloadInitActive });
    if (!plan.pinCurrentKeyToTop) return;
    homeReloadTopAppliedRef.current = true;
    blockStoredMountRestoreOnceRef.current = plan.blockStorageRestore;
    browseScrollRestoreGenRef.current += 1;
    latestScrollRef.current = 0;
    skipBrowseScrollRestoreRef.current = true;
    saveScrollPosition(browseFeedCacheKey, 0);
    noteHomeReloadScrollGate({
      applied: true,
      reason: "reload_to_top",
      feedKey: browseFeedCacheKey,
      shellVisible: isHomeShellVisible,
      searchActive: homePostSearchActive,
    });
    noteHomeStoredScrollRestoreAttempt({
      source: "reload_gate",
      targetY: 0,
      feedKey: browseFeedCacheKey,
      applied: true,
    });
    noteHomeBrowseScrollTo({
      source: "reload_gate",
      targetY: 0,
      feedKey: browseFeedCacheKey,
    });
    if (homeSearchScrollRef.current) {
      homeSearchScrollRef.current.scrollTop = 0;
    }
    writeRetainedPaneScrollTop("home", 0);
  }, [
    browseFeedCacheKey,
    homePostSearchActive,
    isHomeShellVisible,
    interestPrefsReady,
    saveScrollPosition,
  ]);

  /**
   * Save browse Y when Home leaves the shell; restore when it becomes shell-visible.
   * Shell visibility follows the shown tab, including while Create covers the shell.
   * Uses latestScrollRef (captured while visible) so collapsed window.scrollY≈0
   * after display:none cannot overwrite a valid position.
   */
  useLayoutEffect(() => {
    const wasVisible = wasHomeShellVisibleForScrollRef.current;
    const nowVisible = isHomeShellVisible;
    const reloadInitActive = isHomeBrowseReloadScrollInitActive({
      isDocumentReload: Boolean(homeDocumentIsReloadRef.current),
      initComplete: homeReloadScrollInitCompleteRef.current,
    });

    if (wasVisible && !nowVisible) {
      // Invalidate in-flight restore rAFs from a prior shell reveal (supersede).
      browseScrollRestoreGenRef.current += 1;
      const homePane = retainedPaneElement("home");
      if (homePane && homePane.style.display !== "none") {
        latestScrollRef.current = retainedPaneScrollTop("home");
      }
      if (!homePostSearchActiveRef.current) {
        const y = resolveHomeBrowseScrollYForLeave({
          latestY: latestScrollRef.current,
          windowY: window.scrollY,
        });
        latestScrollRef.current = y;
        saveScrollPosition(browseFeedCacheKey, y);
      }
    }

    const homeOwner = homeVerticalScrollElement();
    const homePaneOwnsScroll =
      homeOwner != null && getComputedStyle(homeOwner).overflowY === "auto";

    if (!wasVisible && nowVisible && !homePaneOwnsScroll) {
      if (reloadInitActive) {
        noteHomeStoredScrollRestoreAttempt({
          source: "shell",
          targetY: 0,
          feedKey: browseFeedCacheKey,
          blocked: true,
          applied: false,
        });
        // Keep skip until mount/reload gate consume during init — do not open
        // a warm restore edge mid reload-init.
      } else if (
        !homePostSearchActiveRef.current &&
        !skipBrowseScrollRestoreRef.current
      ) {
        const target = resolveHomeBrowseScrollYForRestore({
          latestY: latestScrollRef.current,
          storedY: getSavedScrollPosition(browseFeedCacheKey),
        });
        noteHomeStoredScrollRestoreAttempt({
          source: "shell",
          targetY: target,
          feedKey: browseFeedCacheKey,
          blocked: false,
          applied: target > 0,
        });
        if (target > 0) {
          const generation = browseScrollRestoreGenRef.current;
          const apply = () => {
            if (
              isStaleHomeBrowseScrollRestore({
                scheduledGeneration: generation,
                currentGeneration: browseScrollRestoreGenRef.current,
              }) ||
              skipBrowseScrollRestoreRef.current
            ) {
              return -1;
            }
            noteHomeBrowseScrollTo({
              source: "shell_restore",
              targetY: target,
              feedKey: browseFeedCacheKey,
            });
            const applied = applyHomeBrowseScrollRestore(target);
            if (applied >= 0) {
              latestScrollRef.current = applied;
            }
            return applied;
          };
          // Layout may not have full feed height yet after display:block.
          apply();
          requestAnimationFrame(() => {
            apply();
            requestAnimationFrame(apply);
          });
        }
      } else {
        noteHomeStoredScrollRestoreAttempt({
          source: "shell",
          targetY: 0,
          feedKey: browseFeedCacheKey,
          blocked: true,
          applied: false,
        });
      }
      if (!reloadInitActive) {
        skipBrowseScrollRestoreRef.current = false;
      }
    }

    wasHomeShellVisibleForScrollRef.current = nowVisible;
  }, [
    isHomeShellVisible,
    browseFeedCacheKey,
    getSavedScrollPosition,
    saveScrollPosition,
  ]);

  // Restore scroll on mount / browse-key change — never while search or shell-hidden.
  // Filter-to-top is applied here before paint so the new feed does not mount deep.
  // Document reload init: storage restore stays suppressed across key hydration.
  useLayoutEffect(() => {
    if (homePostSearchActive || !isHomeShellVisible) return;
    noteHomeBrowseFeedKeyChange(browseFeedCacheKey);
    const generation = browseScrollRestoreGenRef.current;
    const reloadInitActive = isHomeBrowseReloadScrollInitActive({
      isDocumentReload: Boolean(homeDocumentIsReloadRef.current),
      initComplete: homeReloadScrollInitCompleteRef.current,
    });
    const reloadPlan = planHomeBrowseReloadInitFeedKeyScroll({
      reloadInitActive,
    });
    if (reloadPlan.blockStorageRestore) {
      blockStoredMountRestoreOnceRef.current = true;
    }

    if (skipBrowseScrollRestoreRef.current || reloadPlan.pinCurrentKeyToTop) {
      noteHomeStoredScrollRestoreAttempt({
        source: "skip_top",
        targetY: 0,
        feedKey: browseFeedCacheKey,
        applied: true,
      });
      noteHomeBrowseScrollTo({
        source: "mount_skip_top",
        targetY: 0,
        feedKey: browseFeedCacheKey,
      });
      if (homeSearchScrollRef.current) {
        homeSearchScrollRef.current.scrollTop = 0;
      }
      writeRetainedPaneScrollTop("home", 0);
      latestScrollRef.current = 0;
      saveScrollPosition(browseFeedCacheKey, 0);
      skipBrowseScrollRestoreRef.current = false;
      // Keep storage block for the whole reload-init window (N3b).
      if (!reloadInitActive) {
        blockStoredMountRestoreOnceRef.current = false;
      }
      return;
    }
    if (
      !shouldRestoreHomeBrowseScrollFromStorageOnMount({
        blockStoredRestore: blockStoredMountRestoreOnceRef.current,
      })
    ) {
      noteHomeStoredScrollRestoreAttempt({
        source: "mount",
        targetY: getSavedScrollPosition(browseFeedCacheKey),
        feedKey: browseFeedCacheKey,
        blocked: true,
        applied: false,
      });
      if (!reloadInitActive) {
        blockStoredMountRestoreOnceRef.current = false;
      }
      return;
    }
    blockStoredMountRestoreOnceRef.current = false;
    const savedY = getSavedScrollPosition(browseFeedCacheKey);
    noteHomeStoredScrollRestoreAttempt({
      source: "mount",
      targetY: savedY,
      feedKey: browseFeedCacheKey,
      blocked: false,
      applied: savedY > 0,
    });
    if (savedY > 0) {
      requestAnimationFrame(() => {
        if (
          isStaleHomeBrowseScrollRestore({
            scheduledGeneration: generation,
            currentGeneration: browseScrollRestoreGenRef.current,
          }) ||
          skipBrowseScrollRestoreRef.current ||
          isHomeBrowseReloadScrollInitActive({
            isDocumentReload: Boolean(homeDocumentIsReloadRef.current),
            initComplete: homeReloadScrollInitCompleteRef.current,
          })
        ) {
          noteHomeStoredScrollRestoreAttempt({
            source: "mount",
            targetY: savedY,
            feedKey: browseFeedCacheKey,
            blocked: true,
            applied: false,
          });
          return;
        }
        noteHomeBrowseScrollTo({
          source: "mount_stored_restore",
          targetY: savedY,
          feedKey: browseFeedCacheKey,
        });
        const applied = applyHomeBrowseScrollRestore(savedY);
        if (applied >= 0) {
          latestScrollRef.current = applied;
        }
      });
    }
  }, [
    browseFeedCacheKey,
    getSavedScrollPosition,
    homePostSearchActive,
    interestPrefsReady,
    isHomeShellVisible,
    saveScrollPosition,
  ]);

  /**
   * End reload scroll init once interest prefs are ready and Home browse is
   * shell-visible (no timer). Runs after mount/key pin so the same layout pass
   * cannot restore a deep stored Y. After release, warm tab-return / normal key
   * restore use the usual paths; reload forcing does not resume.
   */
  useLayoutEffect(() => {
    if (!homeDocumentIsReloadRef.current) return;
    if (homeReloadScrollInitCompleteRef.current) return;
    if (
      !shouldCompleteHomeBrowseReloadScrollInit({
        interestPrefsReady,
        homeShellVisible: isHomeShellVisible,
        homePostSearchActive,
      })
    ) {
      return;
    }
    if (!homeReloadTopAppliedRef.current) return;
    // Final pin for the settled key before releasing ownership.
    latestScrollRef.current = 0;
    saveScrollPosition(browseFeedCacheKey, 0);
    if (homeSearchScrollRef.current) {
      homeSearchScrollRef.current.scrollTop = 0;
    }
    writeRetainedPaneScrollTop("home", 0);
    homeReloadScrollInitCompleteRef.current = true;
    blockStoredMountRestoreOnceRef.current = false;
    skipBrowseScrollRestoreRef.current = false;
  }, [
    browseFeedCacheKey,
    homePostSearchActive,
    interestPrefsReady,
    isHomeShellVisible,
    saveScrollPosition,
  ]);

  // Track scroll while Home browse is shell-visible; ignore shared window scroll when hidden.
  useEffect(() => {
    const onScroll = () => {
      if (
        !shouldTrackHomeBrowseWindowScroll({
          isHomeTabActive: isHomeShellVisibleRef.current,
          homePostSearchActive: homePostSearchActiveRef.current,
        })
      ) {
        return;
      }
      latestScrollRef.current = retainedPaneScrollTop("home");
      noteHomeScrollSample(latestScrollRef.current);
    };
    const pane = homeVerticalScrollElement();
    const target: HTMLElement | Window = pane ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    if (__ECHOTOO_IOS_STABILITY_DIAGNOSTICS__) {
      const mode = getAppliedIsolationMode();
      captureStructuralGeometry({
        root: retainedPaneElement("home"),
        scroller: pane,
        control: mode,
        chrome: homeDiagnosticIsolation.innerScroll
          ? "inner-scroll"
          : homeDiagnosticIsolation.topBarOff
            ? "top-bar-off"
            : pane
              ? "fixed-in-pane"
              : "document",
        retainedPanes: 5,
        placeholders: 0,
        feedScheduling: !homeDiagnosticIsolation.routeInert,
        boundary: "init",
      });
      noteHomeSubsystemAdmission(retainedPaneElement("home"), "init");
    }
    return () => {
      target.removeEventListener("scroll", onScroll);
      if (
        shouldTrackHomeBrowseWindowScroll({
          isHomeTabActive: isHomeShellVisibleRef.current,
          homePostSearchActive: homePostSearchActiveRef.current,
        })
      ) {
        saveScrollPosition(browseFeedCacheKey, latestScrollRef.current);
      }
    };
  }, [
    browseFeedCacheKey,
    saveScrollPosition,
    homeDiagnosticIsolation.innerScroll,
    homeDiagnosticIsolation.ready,
    homeDiagnosticIsolation.routeInert,
  ]);

  // [REFACTOR] Removed hydrate/SWR/trim functions - ProgressiveFeed handles all loading
  // This eliminates race conditions and duplicate API calls

  // when filters change, clear fallback
  useEffect(() => {
    setShowTagFallback(false);
    setTagFallbackItems([]);
  }, [viewMode, search, selectedTags]);

  // [REFACTOR] Removed entire legacy loading effect - ProgressiveFeed handles all loading
  // This eliminates ~300 lines of competing logic that caused race conditions
  // [OPTIMIZATION: Phase 1.2 - Horizontal Rail] Removed old horizontal rail useEffect
  // ProgressiveHorizontalRail now handles all loading with client-side filtering

  // [REFACTOR] Removed fallback and infinite scroll logic - ProgressiveFeed handles this

  useEffect(() => {
    if (!filtersOpen) setForceRevealHeader(false);
    echoDebugNoteFilterOverlay(filtersOpen);
  }, [filtersOpen]);

  // Full-screen filters dismiss via header close / Escape / Android back (HomeFiltersOverlay).

  // [OPTIMIZATION: Phase 6.2 - React] Memoize callbacks to prevent unnecessary re-renders
  // Why: These callbacks are passed as props, memoization prevents child re-renders
  const handleFilterClick = useCallback(() => {
    if (homePostSearchActive && searchMode === "users") return;
    if (effectiveHomeTopHidden) {
      echoDebugNoteFilterGesture({
        phase: "open_intent",
        reason: "force_open",
        chromeHidden: true,
      });
      setForceRevealHeader(true);
      setFiltersOpen(true);
      // F1: instant nudge (no smooth) so header can snap fully visible with the overlay.
      writeRetainedPaneScrollTop(
        "home",
        retainedPaneScrollTop("home") - (HEADER_HEIGHT + 8)
      );
      return;
    }
    // F4: explicit open/close (no functional toggle race with delayed click).
    if (filtersOpen) {
      clearHomeFiltersOpenGesture();
      echoDebugNoteFilterGesture({
        phase: "close_intent",
        reason: "filters_control",
      });
      setFiltersOpen(false);
    } else {
      echoDebugNoteFilterGesture({
        phase: "open_intent",
        reason: "open",
        chromeHidden: false,
      });
      setFiltersOpen(true);
    }
  }, [
    effectiveHomeTopHidden,
    filtersOpen,
    homePostSearchActive,
    searchMode,
  ]);

  /** Home Tour: open filter UI only — never toggle chips / search / viewMode. */
  const onOpenTourFilters = useCallback(() => {
    if (homePostSearchActive && searchMode === "users") return;
    echoDebugNoteFilterGesture({
      phase: "open_intent",
      reason: "programmatic",
    });
    setForceRevealHeader(true);
    setFiltersOpen(true);
  }, [homePostSearchActive, searchMode]);

  const onCloseTourFilters = useCallback(() => {
    clearHomeFiltersOpenGesture();
    echoDebugNoteFilterGesture({
      phase: "close_intent",
      reason: "programmatic",
    });
    setFiltersOpen(false);
  }, []);

  /** One-shot Home top + chrome reveal before tour scroll lock. */
  const onPrepareTourStart = useCallback(() => {
    setForceRevealHeader(true);
    scrollHomeFeedToTop();
  }, [scrollHomeFeedToTop]);

  // Logo opens brand/about info; logged-out X close may open auth (see handleWelcomeClose)
  const handleLogoClick = useCallback(() => {
    pendingAuthAfterWelcomeCloseRef.current = !isAuthenticated;
    setShowInfoModal(true);
  }, [isAuthenticated]);

  const handleWelcomeClose = useCallback(
    (source: WelcomeModalCloseSource) => {
      const pendingAuth = pendingAuthAfterWelcomeCloseRef.current;
      pendingAuthAfterWelcomeCloseRef.current = false;
      setShowInfoModal(false);

      if (source !== "x" || !pendingAuth || authState?.user) {
        return;
      }

      requestAnimationFrame(() => {
        dispatch(setAuthModal(true));
      });
    },
    [authState?.user, dispatch]
  );

  // [OPTIMIZATION: Phase 6.2 - React] Memoize computed values
  // Why: Prevents recalculation on every render
  const hasActiveFilters = useMemo(
    () =>
      hasActiveHomeFilters({
        dateFilter,
        customOccursOn,
        typeFilter: viewMode,
        friendsFilter,
        search,
        selectedTags,
      }),
    [dateFilter, customOccursOn, viewMode, friendsFilter, search, selectedTags]
  );

  const browseHasActiveFilters = useMemo(
    () =>
      hasActiveHomeFilters({
        dateFilter,
        customOccursOn,
        typeFilter: viewMode,
        friendsFilter,
        search: "",
        selectedTags,
      }),
    [dateFilter, customOccursOn, viewMode, friendsFilter, selectedTags]
  );

  const explicitContentFilters = useMemo(
    () =>
      hasExplicitHomeContentFilters({
        dateFilter,
        customOccursOn,
        viewMode,
        friendsFilter,
      }),
    [dateFilter, customOccursOn, viewMode, friendsFilter]
  );

  const showHomeDiscoveryRails = useMemo(
    () =>
      shouldShowHomeDiscoveryRails({
        dateFilter,
        customOccursOn,
        viewMode,
        friendsFilter,
      }),
    [dateFilter, customOccursOn, viewMode, friendsFilter]
  );

  // [FIX: Phase 1.2 - Horizontal Rail] Fixed discovery fetch for injected rails
  const railLoadItems = useCallback(
    async (offset: number, limit: number) => {
      const feedOptions = buildRailDiscoveryFeedOptions({
        viewerProfileId,
        offset,
        limit: limit * 2,
      });

      const fetchedItems = USE_OPTIMIZED_FEED
        ? await getPublicFeedOptimized(feedOptions)
        : await getPublicFeed(feedOptions);

      const railsFilteredItems = filterRailsItems(
        fetchedItems,
        new Date(),
        HOME_EVENT_TIMEZONE
      );
      // All hangouts from this page, social-signal sort, then cap for the rail window.
      const events = takeDiscoveryHangouts(
        railsFilteredItems,
        railsFilteredItems.length
      );
      return sortDiscoveryHangoutsBySocialSignal(events).slice(0, limit);
    },
    [viewerProfileId]
  );

  const railGetCachedItems = useCallback(
    (offset: number = 0) => {
      const cacheKey = dataCache.generateFeedKey(
        buildRailDiscoveryCacheKeyOptions({
          viewerProfileId,
          offset,
          limit: 20,
        }),
        discoveryScope
      );
      const cached = dataCache.get<FeedItem[]>(cacheKey);
      if (!Array.isArray(cached)) return null;
      // Harden against pre–Event-only mixed cache; re-apply social sort.
      const eventsOnly = sortDiscoveryHangoutsBySocialSignal(
        takeDiscoveryHangouts(cached, cached.length)
      );
      return eventsOnly.length > 0 ? eventsOnly : null;
    },
    [viewerProfileId, discoveryScope]
  );

  const railSetCachedItems = useCallback(
    (items: FeedItem[], offset: number = 0) => {
      const cacheKey = dataCache.generateFeedKey(
        buildRailDiscoveryCacheKeyOptions({
          viewerProfileId,
          offset,
          limit: 20,
        }),
        discoveryScope
      );
      dataCache.set(cacheKey, items, 10 * 60 * 1000);
    },
    [viewerProfileId, discoveryScope]
  );

  // Top horizontal rail — fixed discovery; must be unconditional hooks; see HomeHangoutSection JSX.
  const topRailLoadItems = useCallback(
    async (offset: number, limit: number) => {
      const feedOptions = buildRailDiscoveryFeedOptions({
        viewerProfileId,
        offset,
        limit: limit * 2,
      });

      const fetchedItems = USE_OPTIMIZED_FEED
        ? await getPublicFeedOptimized(feedOptions)
        : await getPublicFeed(feedOptions);

      const railsFilteredItems = filterRailsItems(
        fetchedItems,
        new Date(),
        HOME_EVENT_TIMEZONE
      );
      const events = takeDiscoveryHangouts(
        railsFilteredItems,
        railsFilteredItems.length
      );
      return sortDiscoveryHangoutsBySocialSignal(events).slice(0, limit);
    },
    [viewerProfileId]
  );

  const topRailGetCachedItems = useCallback(() => {
    const cacheKey = dataCache.generateFeedKey(
      buildRailDiscoveryCacheKeyOptions({
        viewerProfileId,
        offset: 0,
        limit: 20,
      }),
      discoveryScope
    );
    const cached = dataCache.get<FeedItem[]>(cacheKey);
    if (!Array.isArray(cached)) return null;
    const eventsOnly = sortDiscoveryHangoutsBySocialSignal(
      takeDiscoveryHangouts(cached, cached.length)
    );
    return eventsOnly.length > 0 ? eventsOnly : null;
  }, [viewerProfileId, discoveryScope]);

  const topRailSetCachedItems = useCallback(
    (items: FeedItem[]) => {
      const cacheKey = dataCache.generateFeedKey(
        buildRailDiscoveryCacheKeyOptions({
          viewerProfileId,
          offset: 0,
          limit: 20,
        }),
        discoveryScope
      );
      dataCache.set(cacheKey, items, 10 * 60 * 1000);
    },
    [viewerProfileId, discoveryScope]
  );

  const searchFieldPlaceholder = homePostSearchActive
    ? searchMode === "users"
      ? "Search users"
      : "Search posts"
    : "Where To?";

  const loadVerticalHomePosts = useCallback(
    async (
      ctx: HomeVerticalFilterContext,
      personalizeQ: string | undefined,
      offset: number,
      limit: number
    ) => {
      const feedOptions = buildVerticalLoadFeedOptions(ctx, {
        offset,
        limit,
      });
      if (USE_OPTIMIZED_FEED) {
        const {
          items,
          consumedOffset,
          count,
          countIsAuthoritative,
          discoveryStale,
          discoveryClosed,
          __feedDiag,
        } = await getPublicFeedOptimizedWithCount(feedOptions);
        if (discoveryStale) {
          return {
            items: [],
            consumedOffset: 0,
            count: 0,
            countIsAuthoritative: false,
            discoveryStale: true,
          };
        }
        if (discoveryClosed) {
          return {
            items: [],
            consumedOffset: 0,
            count: 0,
            countIsAuthoritative: false,
            discoveryClosed: true,
          };
        }

        const shouldPersonalize = shouldPersonalizeHomeVerticalFeed({
          feedSearchQ: personalizeQ,
          selectedTags,
          viewMode,
          friendsFilter,
          dateFilter,
        });

        const personalizedItemsRaw = shouldPersonalize
          ? personalizeFeedBatch(items)
          : items;

        const personalizedItems =
          shouldPersonalize &&
          personalizedItemsRaw.length !== items.length
            ? items
            : personalizedItemsRaw;

        let deliveredItems = personalizedItems;
        const rawConsumed = consumedOffset ?? items.length;
        if (isTrueDefaultAllVerticalFeed(ctx)) {
          const viewerKey = homeFeedCycleViewerKey(ctx.viewerProfileId);
          const cycle = getHomeFeedCycle(viewerKey);
          deliveredItems = filterUnseenCycleItems(
            personalizedItems,
            cycle.cycleSeenIds
          );
          const next = recordHomeFeedCycleDelivery(cycle, {
            deliveredItems,
            requestOffset: offset,
            consumedOffset: rawConsumed,
            count,
            countIsAuthoritative,
          });
          applyHomeFeedCycleState(viewerKey, next);
          deliveredItems = stampHomeFeedPresentationKeys(
            deliveredItems,
            next.cycleId
          );
        }

        if (import.meta.env.DEV) {
          console.log("[FeedPipeline] HomePage loadItems", {
            offset,
            limit,
            itemsFromRpc: items.length,
            afterPersonalization: personalizedItems.length,
            deliveredItems: deliveredItems.length,
            consumedOffset: rawConsumed,
            count,
            countIsAuthoritative: countIsAuthoritative ?? true,
            responseSource: __feedDiag?.responseSource ?? "unknown",
            elapsedMs: __feedDiag?.elapsedMs ?? null,
            friendsFilter,
          });
        }

        return {
          items: deliveredItems,
          consumedOffset: rawConsumed,
          count,
          countIsAuthoritative,
          __feedDiag: {
            ...(__feedDiag ?? {}),
            personalizationInputCount: items.length,
            personalizationOutputCount: personalizedItems.length,
          },
        };
      }

      const items = await getPublicFeed(feedOptions);
      const shouldPersonalize = shouldPersonalizeHomeVerticalFeed({
        feedSearchQ: personalizeQ,
        selectedTags,
        viewMode,
        friendsFilter,
        dateFilter,
      });

      const personalizedItemsRaw = shouldPersonalize
        ? personalizeFeedBatch(items)
        : items;

      const personalizedItems =
        shouldPersonalize &&
        personalizedItemsRaw.length !== items.length
          ? items
          : personalizedItemsRaw;

      let deliveredItems = personalizedItems;
      if (isTrueDefaultAllVerticalFeed(ctx)) {
        const viewerKey = homeFeedCycleViewerKey(ctx.viewerProfileId);
        const cycle = getHomeFeedCycle(viewerKey);
        deliveredItems = filterUnseenCycleItems(
          personalizedItems,
          cycle.cycleSeenIds
        );
        const next = recordHomeFeedCycleDelivery(cycle, {
          deliveredItems,
          requestOffset: offset,
          consumedOffset: personalizedItems.length,
          count: personalizedItems.length,
          countIsAuthoritative: false,
        });
        applyHomeFeedCycleState(viewerKey, next);
        deliveredItems = stampHomeFeedPresentationKeys(
          deliveredItems,
          next.cycleId
        );
      }

      return {
        items: deliveredItems,
        consumedOffset: personalizedItems.length,
        count: personalizedItems.length,
      };
    },
    [selectedTags, viewMode, friendsFilter, dateFilter]
  );

  const browsePostsLoadItems = useCallback(
    (offset: number, limit: number) =>
      loadVerticalHomePosts(browseFilterCtx, undefined, offset, limit),
    [loadVerticalHomePosts, browseFilterCtx]
  );

  /** P0: abort hung browse RPC so ProgressiveFeed retries do not rejoin it. */
  const cancelBrowsePostsInFlight = useCallback(
    (offset: number, limit: number) => {
      cancelPublicFeedOptimizedInFlight(
        buildVerticalLoadFeedOptions(browseFilterCtx, { offset, limit })
      );
    },
    [browseFilterCtx]
  );

  const wrapTrueDefaultAllCycle = useCallback(
    async (limit: number) => {
      if (!isTrueDefaultAllVerticalFeed(browseFilterCtx)) return null;
      const viewerKey = homeFeedCycleViewerKey(viewerProfileIdRef.current);
      const cycle = getHomeFeedCycle(viewerKey);
      if (!isHomeFeedCycleExhausted(cycle, { exhaustedByPage: true })) {
        // ProgressiveFeed only calls this after inferHasMore=false; still wrap.
      }
      const nextCycle = startNextHomeFeedCycle(cycle);
      applyHomeFeedCycleState(viewerKey, nextCycle);
      setHomeCycleTick((n) => n + 1);

      const defaultAllCtx = buildHomeVerticalFilterContext({
        viewMode: "all",
        dateFilter: "none",
        selectedTags: [],
        viewerProfileId: viewerProfileIdRef.current,
        friendsFilter: false,
        ...interestFeedFields,
      });

      try {
        const page = await getPublicFeedOptimizedWithCount(
          buildVerticalLoadFeedOptions(defaultAllCtx, {
            offset: 0,
            limit,
          })
        );
        if (page.discoveryStale) return null;
        const rawConsumed = page.consumedOffset ?? page.items.length;
        let delivered = filterUnseenCycleItems(
          page.items,
          getHomeFeedCycle(viewerKey).cycleSeenIds
        );
        const recorded = recordHomeFeedCycleDelivery(
          getHomeFeedCycle(viewerKey),
          {
            deliveredItems: delivered,
            requestOffset: 0,
            consumedOffset: rawConsumed,
            count: page.count,
            countIsAuthoritative: page.countIsAuthoritative,
          }
        );
        applyHomeFeedCycleState(viewerKey, recorded);
        delivered = stampHomeFeedPresentationKeys(
          delivered,
          recorded.cycleId
        );
        if (delivered.length === 0) {
          return {
            items: [],
            consumedOffset: rawConsumed,
            count: page.count,
            countIsAuthoritative: page.countIsAuthoritative,
          };
        }
        seedSocialActionsFromFeedItems(delivered);
        seedPublishedMediaFromFeedItems({
          items: delivered,
          viewerUserId: currentUserId ?? null,
          source: "feed",
        });
        return {
          items: delivered,
          consumedOffset: rawConsumed,
          count: page.count,
          countIsAuthoritative: page.countIsAuthoritative,
        };
      } catch {
        // Restore prior cycle on failure so we do not clear seen incorrectly.
        applyHomeFeedCycleState(viewerKey, cycle);
        setHomeCycleTick((n) => n + 1);
        return null;
      }
    },
    [browseFilterCtx, currentUserId]
  );

  const searchPostsLoadItems = useCallback(
    (offset: number, limit: number) =>
      loadVerticalHomePosts(searchFilterCtx, feedSearchQ, offset, limit),
    [loadVerticalHomePosts, searchFilterCtx, feedSearchQ]
  );

  const cancelSearchPostsInFlight = useCallback(
    (offset: number, limit: number) => {
      cancelPublicFeedOptimizedInFlight(
        buildVerticalLoadFeedOptions(searchFilterCtx, { offset, limit })
      );
    },
    [searchFilterCtx]
  );

  const getCachedHomePosts = useCallback((cacheKey: string) => {
    const sanitize = (items: FeedItem[]) =>
      filterExpiredHangouts(
        items as FeedItemWithDates[],
        new Date(),
        HOME_EVENT_TIMEZONE
      ) as FeedItem[];

    const snapshot = readHomeFeedHydrationSnapshot(cacheKey, (key) =>
      dataCache.get<FeedItem[]>(key)
    );
    if (!snapshot?.items?.length) return null;
    const items = sanitize(applyPendingPostPatchesToItems(snapshot.items));
    seedPublishedMediaFromFeedItems({
      items,
      viewerUserId: currentUserId ?? null,
      source: snapshot.source === "persist" ? "persist" : "warm",
      snapshotTs: snapshot.snapshotTs,
    });
    return items;
  }, [currentUserId]);

  const browsePostsGetCachedItems = useCallback(() => {
    const items = getCachedHomePosts(browseFeedCacheKey);
    if (!items?.length || !browseIsTrueDefaultAll) return items;
    return stampHomeFeedPresentationKeys(
      items,
      getHomeFeedCycle(cycleViewerKey).cycleId
    );
  }, [
    getCachedHomePosts,
    browseFeedCacheKey,
    browseIsTrueDefaultAll,
    cycleViewerKey,
    homeCycleTick,
  ]);

  const searchPostsGetCachedItems = useCallback(
    () => getCachedHomePosts(searchFeedCacheKey),
    [getCachedHomePosts, searchFeedCacheKey]
  );

  const setCachedHomePosts = useCallback((cacheKey: string, items: FeedItem[]) => {
    writeHomeFeedDisplaySnapshot(cacheKey, items, (key, value, ttlMs) => {
      dataCache.set(key, value, ttlMs);
    });
  }, []);

  const browsePostsSetCachedItems = useCallback(
    (items: FeedItem[]) => setCachedHomePosts(browseFeedCacheKey, items),
    [setCachedHomePosts, browseFeedCacheKey]
  );

  const searchPostsSetCachedItems = useCallback(
    (items: FeedItem[]) => setCachedHomePosts(searchFeedCacheKey, items),
    [setCachedHomePosts, searchFeedCacheKey]
  );

  const handleSearchPostsEmptyActiveChange = useCallback((active: boolean) => {
    setSearchPostsEmptyActive(active);
  }, []);

  useEffect(() => {
    if (
      !homePostSearchActive ||
      searchMode !== "posts" ||
      search.trim().length === 0
    ) {
      setSearchPostsEmptyActive(false);
    }
  }, [homePostSearchActive, searchMode, search]);

  const hintUsersSearch =
    homePostSearchActive &&
    searchMode === "posts" &&
    search.trim().length > 0 &&
    searchPostsEmptyActive;

  const homeSearchResultsContent = (
    <>
      {searchMode === "users" ? (
        <div className="w-full max-w-[640px] mx-auto px-[var(--gutter)] pt-1 pb-1">
          {debouncedUserSearchQuery.trim().length < 2 ? (
            <p className="text-[11px] text-[var(--text)]/75 px-2 py-2 leading-snug">
              Type at least 2 characters to search users.
            </p>
          ) : (
            <ProfileSearchResults
              query={debouncedUserSearchQuery}
              viewerId={viewerProfileId}
              layout="inline"
              pageSize={10}
              enableLoadMore
            />
          )}
        </div>
      ) : null}

      {searchMode === "posts" ? (
        <div className="w-full max-w-[640px] mx-auto px-[var(--gutter)] [&>div]:!mt-0">
          {!interestPrefsReady ? (
            <div
              className="flex justify-center py-8"
              role="status"
              aria-live="polite"
            >
              {error ? (
                <p className="px-4 text-center text-sm text-[var(--text)]/80">
                  {error}
                </p>
              ) : (
                <span
                  className="inline-block h-7 w-7 rounded-full border-2 border-[#F7D047]/30 border-t-[#F7D047] animate-spin"
                  aria-hidden
                />
              )}
            </div>
          ) : homeDiagnosticIsolation.routeInert ? (
              <HomeRouteInertFeed />
            ) : (
            <HomePostsSection
              key={`home-posts-search-${searchFeedCacheKey}-e${homeRefreshEpoch}`}
              suppressBrowseRails
              viewMode={viewMode}
              hasActiveFilters={hasActiveFilters}
              tagFallbackItems={tagFallbackItems}
              tagFallbackLoading={tagFallbackLoading}
              showTagFallback={showTagFallback}
              selectedTags={selectedTags}
              isVisible={isHomeVisible}
              tabId="home"
              useProgressiveFeed={true}
              scrollRootRef={homeScrollRootRef}
              scrollRootToken={homeScrollRootToken}
              loadItems={searchPostsLoadItems}
              cancelInFlightLoadItems={cancelSearchPostsInFlight}
              initialItems={searchVerticalWarmInitialItems}
              getCachedItems={searchPostsGetCachedItems}
              setCachedItems={searchPostsSetCachedItems}
              feedOptions={buildVerticalFeedOptionsProp(searchFilterCtx)}
              backgroundRevalidateOnMount
              enableMountedPrune
              softRefreshEpoch={homeFeedSoftRefreshEpoch}
              dateFilter={dateFilter}
              customOccursOn={customOccursOn}
              explicitContentFilters={explicitContentFilters}
              onHomeFilterAction={applyHomeFilterAction}
              onBackToFeed={clearAllHomeFilters}
              searchQuery={search}
              onSearchPostsEmptyActiveChange={handleSearchPostsEmptyActiveChange}
              railLoadItems={railLoadItems}
              railGetCachedItems={railGetCachedItems}
              railSetCachedItems={railSetCachedItems}
            />
          )}
        </div>
      ) : null}
    </>
  );

  const homeRouteTree = (
    <>
      {isHomeTabActive &&
      !homePostSearchActive &&
      (pullPx > 2 || ptrRefreshing) ? (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pullProgress * 100)}
          aria-label={ptrRefreshing ? "Refreshing feed" : "Pull to refresh"}
          className="pointer-events-none fixed left-0 right-0 z-[35] flex justify-center"
          style={{
            top: "calc(88px + var(--safe-area-top-layout))",
            opacity: ptrRefreshing
              ? 1
              : Math.min(1, 0.12 + pullProgress * 0.88),
            transition: ptrRefreshing ? undefined : "opacity 80ms ease-out",
          }}
        >
          <span
            className={`inline-block h-7 w-7 rounded-full border-2 border-[#F7D047]/30 border-t-[#F7D047] ${
              ptrRefreshing ? "animate-spin" : ""
            }`}
            aria-hidden
          />
        </div>
      ) : null}
      <PrimaryPageContainer hideUI={effectiveHomeTopHidden} capacitorNotchScrim>
        {/* Top bar: floating pill + gradient + quick chips */}
        {homeDiagnosticIsolation.topBarOff ? (
          <div
            data-home-top-bar="excluded"
            aria-hidden
            className="pointer-events-none"
          />
        ) : (
          <HomeTopBar
            containerRef={homeTopBarRef}
            isHidden={effectiveHomeTopHidden}
            atTop={effectiveHomeAtTop}
            onToggleFilters={handleFilterClick}
            onCloseFilters={handleCloseHomeFilters}
            onLogoClick={handleLogoClick}
            onSearch={handleSearchChange}
            search={search}
            searchMode={searchMode}
            onSearchModeChange={handleHomeSearchModeChange}
            showSearchKindToggle={false}
            homePostSearchActive={homePostSearchActive}
            searchFieldPlaceholder={searchFieldPlaceholder}
            onSearchFocusChange={handleHomeSearchFocusChange}
            onSearchInputPointerDown={handleHomeSearchInputPointerDown}
            hasActiveFilters={hasActiveFilters}
            filtersOpen={filtersOpen}
            viewMode={viewMode}
            dateFilter={dateFilter}
            customOccursOn={customOccursOn}
            onToggleDateFilter={handleToggleDateFilter}
            onSelectCustomDate={handleSelectCustomDate}
            onToggleCustomDate={handleToggleCustomDate}
            onToggleTypeFilter={handleToggleTypeFilter}
            friendsFilter={friendsFilter}
            onToggleFriends={handleToggleFriends}
            onClearAllFilters={clearAllHomeFilters}
            homeRefreshEpoch={homeRefreshEpoch}
            selectedTags={selectedTags}
            committedInterestPreferences={committedInterestPrefs}
            onApplyTemporaryTags={handleApplyTemporaryTags}
            onCommittedInterestPreferencesChange={
              handleCommittedInterestPreferencesChange
            }
            preferencesCanPersist={Boolean(viewerProfileId)}
          />
        )}

        {/* Browse stays mounted; search is an opaque overlay. */}
        <div
          ref={homeBrowseRef}
          aria-hidden={homePostSearchActive || undefined}
          inert={homePostSearchActive ? true : undefined}
          className={homePostSearchActive ? "pointer-events-none" : undefined}
          style={{
            paddingTop: "calc(90px + var(--safe-area-top-layout))",
            paddingBottom: FOOTER_HEIGHT,
          }}
        >
          {showHomeDiscoveryRails ? (
          <div className="w-full max-w-[640px] mx-auto px-0">
            <HomeMinimalPresentationProvider>
            {homeDiagnosticIsolation.railsOff ? (
              <HomeEventRailPlaceholder variant="top" />
            ) : (
            <HomeHangoutSection
              key={`rail-top-${viewerProfileId ?? "guest"}-e${homeRefreshEpoch}${discoveryScope}`}
              items={[]}
              loading={false}
              batchedData={null}
              useProgressiveLoading={true}
              isVisible={isHomeVisible}
              homeRecoveryEpoch={homePostSearchActive ? 0 : homeRecoveryEpoch}
              tabId="home"
              hasActiveFilters={false}
              loadItems={topRailLoadItems}
              getCachedItems={topRailGetCachedItems}
              setCachedItems={topRailSetCachedItems}
            />
            )}
            </HomeMinimalPresentationProvider>
          </div>
          ) : null}

          <div className="w-full max-w-[640px] mx-auto px-0">
            {!interestPrefsReady ? (
              <div
                className="flex justify-center py-10"
                role="status"
                aria-live="polite"
                aria-label={
                  error
                    ? "Interest preferences failed to load"
                    : "Loading interest preferences"
                }
              >
                {error ? (
                  <p className="px-4 text-center text-sm text-[var(--text)]/80">
                    {error}
                  </p>
                ) : (
                  <span
                    className="inline-block h-7 w-7 rounded-full border-2 border-[#F7D047]/30 border-t-[#F7D047] animate-spin"
                    aria-hidden
                  />
                )}
              </div>
            ) : homeDiagnosticIsolation.routeInert ? (
              <HomeRouteInertFeed
                initialCount={browseVerticalWarmInitialItemsStamped?.length}
              />
            ) : (
              <HomePostsSection
                key={
                  browseIsTrueDefaultAll
                    ? `home-posts-${browseFeedCacheKey}`
                    : `home-posts-${browseFeedCacheKey}-e${homeRefreshEpoch}`
                }
                suppressBrowseRails={explicitContentFilters}
                viewMode={viewMode}
                hasActiveFilters={browseHasActiveFilters}
                tagFallbackItems={tagFallbackItems}
                tagFallbackLoading={tagFallbackLoading}
                showTagFallback={showTagFallback}
                selectedTags={selectedTags}
                isVisible={isHomeVisible && !homePostSearchActive}
                tabId="home"
                useProgressiveFeed={true}
                scrollRootRef={homeScrollRootRef}
              scrollRootToken={homeScrollRootToken}
                loadItems={browsePostsLoadItems}
                cancelInFlightLoadItems={cancelBrowsePostsInFlight}
                initialItems={browseVerticalWarmInitialItemsStamped}
                getCachedItems={browsePostsGetCachedItems}
                setCachedItems={browsePostsSetCachedItems}
                feedOptions={buildVerticalFeedOptionsProp(browseFilterCtx)}
                backgroundRevalidateOnMount={!browseIsTrueDefaultAll}
                skipOffsetZeroHeadReplace={browseIsTrueDefaultAll}
                continuousCycling={browseIsTrueDefaultAll}
                // P3B: bound DOM for filtered browse too; cycle wrap stays default-All only.
                enableMountedPrune
                onCycleWrap={
                  browseIsTrueDefaultAll ? wrapTrueDefaultAllCycle : undefined
                }
                listReplaceRevision={
                  browseIsTrueDefaultAll ? homeListReplaceRevision : 0
                }
                listReplaceItems={
                  browseIsTrueDefaultAll
                    ? homeListReplaceItems ?? undefined
                    : undefined
                }
                listReplaceBackendOffset={
                  browseIsTrueDefaultAll
                    ? homeListReplaceBackendOffset
                    : undefined
                }
                listReplaceCount={
                  browseIsTrueDefaultAll ? homeListReplaceCount : undefined
                }
                listReplaceCountIsAuthoritative={
                  browseIsTrueDefaultAll
                    ? homeListReplaceCountIsAuthoritative
                    : undefined
                }
                softRefreshEpoch={homeFeedSoftRefreshEpoch}
                homeRecoveryEpoch={homePostSearchActive ? 0 : homeRecoveryEpoch}
                dateFilter={dateFilter}
                customOccursOn={customOccursOn}
                explicitContentFilters={explicitContentFilters}
                onHomeFilterAction={applyHomeFilterAction}
                onBackToFeed={clearAllHomeFilters}
                railLoadItems={railLoadItems}
                railGetCachedItems={railGetCachedItems}
                railSetCachedItems={railSetCachedItems}
              />
            )}
          </div>
        </div>

        {homePostSearchActive ? (
          <HomeSearchLayer
            scrollRef={homeSearchScrollRef}
            scrollTop={HOME_SEARCH_SCROLL_TOP}
            searchMode={searchMode}
            onSearchModeChange={handleHomeSearchModeChange}
            onBack={exitHomePostSearchMode}
            hintUsersSearch={hintUsersSearch}
          >
            {homeSearchResultsContent}
          </HomeSearchLayer>
        ) : null}
      </PrimaryPageContainer>
    </>
  );

  return (
    <>
      {homeDiagnosticIsolation.innerScroll ? (
        <div
          data-home-inner-scroll="true"
          data-vertical-scroll="true"
          style={{
            height: "100%",
            overflowX: "hidden",
            overflowY: "auto",
            overscrollBehavior: "contain",
            WebkitOverflowScrolling: "touch",
            touchAction: "pan-y",
          }}
        >
          {homeRouteTree}
        </div>
      ) : (
        homeRouteTree
      )}
      <WelcomeModal
        isOpen={showInfoModal}
        onClose={handleWelcomeClose}
      />
      <HomeTour
        isHomeVisible={isHomeVisible}
        homePostSearchActive={homePostSearchActive}
        welcomeModalOpen={showInfoModal}
        onOpenTourFilters={onOpenTourFilters}
        onCloseTourFilters={onCloseTourFilters}
        onPrepareTourStart={onPrepareTourStart}
      />
    </>
  );
}

export default React.memo(HomePage);
