import {
  PiChatCircle,
  PiChatCircleFill,
  PiHouse,
  PiHouseFill,
  PiPlusBold,
  PiPlusSquareFill,
  PiSignOut,
  PiUserCircle,
  PiUserCircleFill,
  PiUsers,
  PiUsersFill,
} from "react-icons/pi";
import { useNavigate, useLocation } from "react-router-dom";
import { Paths, isMessagesConversationPath } from "../router/Paths";
import { appHomePath, isAppHomePath } from "../lib/webAppRouting";
import AuthModal from "./modal/AuthModal";
import { useDispatch, useSelector } from "react-redux";
import { setAuthModal } from "../reducers/modalReducer";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  getPeopleTabSuccessPulseEpoch,
  subscribePeopleTabSuccessPulse,
} from "../lib/peopleTabSuccessPulseStore";
import Avatar from "./ui/Avatar";
import {
  avatarDisplayUrl,
  isLoadableUploadedAvatar,
  resolvePrimaryProfileFaceUrl,
} from "../lib/avatarDisplayUrl";
import {
  clearLegacyViewerPresentationKeys,
  publishVerifiedViewerFace,
  readViewerScopedCachedAvatar,
} from "../lib/viewerAvatarPresentation";
import { supabase } from "../lib/supabaseClient";
import { getSessionGeneration, sessionStillOwns } from "../lib/sessionOwnership";
import { dbg } from "../lib/authDebug";
import { discardAllDrafts, discardOwnerPublishedEditLocalState } from "../lib/drafts";
import ConfirmDialog from "./ui/ConfirmDialog";
import {
  HOME_TAB_REFRESH_EVENT,
  PROFILE_TAB_REFRESH_EVENT,
  PEOPLE_TAB_REFRESH_EVENT,
  MESSAGES_TAB_REFRESH_EVENT,
} from "../lib/homeRefreshEvents";
import { useCreateChooser } from "../context/CreateChooserContext";
import {
  CREATE_FLOW_LEAVE_DIALOG_DISMISS_EVENT,
  CREATE_FLOW_REQUEST_LEAVE_EVENT,
  dispatchCreateFlowLeaveDialogDismiss,
  dispatchCreateFlowPublishRequest,
  setCreateFlowIntentionalLeaveBypass,
  setCreateFlowLeaveDialogOpen,
  type CreateFlowRequestLeaveDetail,
} from "../lib/createFlowLeaveRequest";
import { shouldConfirmCreateFlowLeave, cleanupEmptyFreshCreateDraftIfNeeded } from "../lib/createFlowLeaveGuard";
import { EDIT_POST_DATA_KEY } from "../lib/editPostBootstrap";
import { isCreateFlowResumedLocalDraft } from "../lib/draftEntryGate";
import BottomTabPeekOwl from "./BottomTabPeekOwl";
import {
  HOME_SEARCH_TAB_CHROME_EVENT,
  getHomeSearchTabChromeHidden,
  type HomeSearchTabChromeDetail,
} from "../lib/homeSearchTabChrome";
import { blurFocusedDescendant } from "../lib/blurFocusedDescendant";
import {
  isAndroid,
  isIOS,
  isNativeApp,
} from "../lib/storage/utils/capacitorDetection";
import { useHasUnreadMessages } from "../lib/messagesUnreadStore";
import { useHasRequestAttention } from "../lib/requestsAttentionStore";
import { useHasNewActivities } from "../lib/messagesActivitiesAttentionStore";
import {
  BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS,
  scheduleBottomTabNavPaintAck,
} from "../lib/bottomTabNavTransition";
import {
  type BottomTabPressOrigin,
  quietWindowScrollMomentum,
  shouldCommitBottomTabPointerUp,
  shouldIgnoreClickAfterPointerNav,
} from "../lib/bottomTabFirstTapNav";
import {
  tabTransitionNoteNavigate,
  tabTransitionNotePointerTap,
} from "../lib/tabTransitionDebug";
import {
  getTabGestureProgress,
  getTabSlide,
  registerTabChromePainter,
  subscribeTabSlide,
} from "../lib/tabSlideSession";
import {
  scrollRetainedPaneToTop,
  tabSwipeCreateImmersion,
  tabSwipeFilledOpacity,
  tabSwipeIconClip,
  tabSwipeIndicatorBox,
  tabSwipeSettledPillChrome,
} from "../lib/tabSwipe";
import { clearOwnProfileTabScrollPosition } from "../lib/ownProfileTabScrollPosition";

/**
 * When true, the bottom tab follows window scroll: hides on scroll-down, shows on scroll-up.
 * When false, the tab stays visible (pinned); scroll listener is not attached.
 * Transition classes below still apply whenever `hidden` is true (e.g. if extended later).
 */
const BOTTOM_TAB_SCROLL_LINKED_VISIBILITY = false;
/** People success pill full animation (must match CSS keyframe duration). */
const PEOPLE_TAB_SUCCESS_PULSE_MS = 1500;
/** Brief static acknowledgement when prefers-reduced-motion. */
const PEOPLE_TAB_SUCCESS_PULSE_REDUCED_MS = 420;
const GUEST_PROMPT_DELAY_MS = 20_000;

function isGuestPromptEligiblePath(pathname: string): boolean {
  if (isAppHomePath(pathname)) return true;
  if (pathname.startsWith("/experience/")) return true;
  if (pathname.startsWith("/hangout/")) return true;
  if (pathname.startsWith("/u/") && pathname !== "/u/me") return true;
  return false;
}

function TabIconPair({
  filled,
  fill,
  outline,
}: {
  filled: boolean;
  fill: ReactNode;
  outline: ReactNode;
}) {
  return (
    <>
      <span
        data-tab-variant="outline"
        data-rest-opacity={filled ? "0" : "1"}
        className="pointer-events-none relative flex items-center justify-center"
        style={{ opacity: filled ? 0 : 1 }}
      >
        {outline}
      </span>
      <span
        data-tab-variant="fill"
        data-rest-opacity={filled ? "1" : "0"}
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
        style={{ opacity: filled ? 1 : 0 }}
      >
        {fill}
      </span>
    </>
  );
}

function BottomTab() {
  const dispatch = useDispatch();
  const navigate = useNavigate(); // [TAB ARCHITECTURE] Handles all navigation via URL changes
  const location = useLocation();

  const [myHandle, setMyHandle] = useState<string>(
    localStorage.getItem("my_username") || ""
  );
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const navTargetRef = useRef<null | (() => void)>(null);
  const {
    isOpen: createChooserOpen,
    closeChooser,
    enterCreateAsDefaultPost,
    draftEntryGateOpen,
  } = useCreateChooser();
  /**
   * Create (+) entry pending: shown after auth while draft/auth resolve runs,
   * before `/create` route or draft dialog. Not used for login-modal wait.
   */
  const [createEntryPending, setCreateEntryPending] = useState(false);
  const createEntryInFlightRef = useRef(false);
  const createEntryFailsafeRef = useRef<number | null>(null);
  /** Pathname when Create entry pending began — leave clears if user navigates away. */
  const createEntryPendingPathRef = useRef<string | null>(null);
  // [PHASE 1.2] Guard to prevent infinite loop in requireAuth
  const requireAuthCallCountRef = useRef(0);
  const requireAuthLastPathRef = useRef<string | null>(null);
  const guestPromptTimerRef = useRef<number | null>(null);
  const guestPromptDismissedRef = useRef(false);
  const prevAuthModalRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      const h = localStorage.getItem("my_username") || "";
      setMyHandle(h);
    };
    // update when profile is saved
    const onUpdated = () => sync();
    const onVisibilityChange = () => {
      if (!document.hidden) sync();
    };
    window.addEventListener("profile:updated", onUpdated);

    // also refresh when tab becomes active again (coming back to the app)
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("profile:updated", onUpdated);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Whether Redux currently knows about a signed-in user
  const isAuthed = useSelector((s: any) => !!s.auth?.user);
  const hasUnreadMessages = useHasUnreadMessages();
  const hasNewActivities = useHasNewActivities();
  const hasRequestAttention = useHasRequestAttention();
  const showMessagesAttention =
    hasUnreadMessages || hasNewActivities || hasRequestAttention;

  // Modal state for AuthModal
  const { authModal } = useSelector((s: any) => s.modal);

  // Supabase session fallback (so gating works even before Redux hydrates)
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    const capturedGeneration = getSessionGeneration();

    supabase.auth.getSession().then(({ data }) => {
      if (!on || !sessionStillOwns(capturedGeneration)) return;
      setSessionUserId(data.session?.user?.id ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => {
      if (on) setSessionUserId(sess?.user?.id ?? null);
    });

    return () => {
      on = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Single source of truth for auth in this component
  const authedId =
    (useSelector((s: any) => s.auth?.user?.id) as string | undefined) ??
    sessionUserId;
  const isAuthedFinal = !!authedId;

  const inCreate = location.pathname.startsWith("/create");

  dbg("BottomTab:authState", {
    reduxUserId:
      (useSelector((s: any) => s.auth?.user?.id) as string | undefined) ?? null,
    sessionUserId,
    isAuthedFinal,
  });

  // Logged-out variant: protected tabs only open AuthModal, never navigate to protected routes
  const isLoggedOut = !isAuthedFinal;
  const onProtectedTabClickLoggedOut = () => {
    dispatch(setAuthModal(true));
  };

  // If not authed (and not suppressed), show modal and keep user on feed
  const requireAuth = (nav: () => void) => {
    // [PHASE 1.2] Guard against infinite loop - reset counter if path changed
    if (requireAuthLastPathRef.current !== location.pathname) {
      requireAuthCallCountRef.current = 0;
      requireAuthLastPathRef.current = location.pathname;
    }

    requireAuthCallCountRef.current++;

    // [PHASE 1.2] Prevent infinite loop - if called more than 5 times in a row, stop
    if (requireAuthCallCountRef.current > 5) {
      console.error(
        "[CRITICAL] requireAuth called",
        requireAuthCallCountRef.current,
        "times in a row! Preventing infinite loop. Path:",
        location.pathname
      );
      return; // Prevent infinite loop
    }

    // [PHASE 1.1] Silenced to reduce console noise - uncomment for debugging
    // console.log(
    //   "🟡 [NAV DEBUG] requireAuth called - isAuthedFinal:",
    //   isAuthedFinal,
    //   "suppressed:",
    //   suppressed,
    //   "current path:",
    //   location.pathname
    // );
    if (isAuthedFinal) {
      // [PHASE 1.1] Silenced to reduce console noise - uncomment for debugging
      // console.log(
      //   "🟡 [NAV DEBUG] requireAuth - PASSED, executing nav callback"
      // );
      requireAuthCallCountRef.current = 0; // Reset counter on success
      nav();
      return;
    }
    // [PHASE 1.1] Silenced to reduce console noise - uncomment for debugging
    // console.log(
    //   "🟡 [NAV DEBUG] requireAuth - FAILED, showing auth modal"
    // );
    dispatch(setAuthModal(true));
  };

  // Track close events so the timer prompt only appears once per page session.
  useEffect(() => {
    if (prevAuthModalRef.current && !authModal && !isAuthedFinal) {
      guestPromptDismissedRef.current = true;
    }
    prevAuthModalRef.current = authModal;
  }, [authModal, isAuthedFinal]);

  // Guest prompt timer: give logged-out users a short exploration window on public browse routes.
  useEffect(() => {
    if (guestPromptTimerRef.current) {
      window.clearTimeout(guestPromptTimerRef.current);
      guestPromptTimerRef.current = null;
    }

    if (isAuthedFinal) {
      guestPromptDismissedRef.current = false;
      return;
    }

    if (authModal || guestPromptDismissedRef.current) return;
    if (!isGuestPromptEligiblePath(location.pathname)) return;
    if (document.hidden) return;

    guestPromptTimerRef.current = window.setTimeout(() => {
      if (!document.hidden && !guestPromptDismissedRef.current) {
        dispatch(setAuthModal(true));
      }
    }, GUEST_PROMPT_DELAY_MS);

    return () => {
      if (guestPromptTimerRef.current) {
        window.clearTimeout(guestPromptTimerRef.current);
        guestPromptTimerRef.current = null;
      }
    };
  }, [authModal, dispatch, isAuthedFinal, location.pathname]);

  // Redux auth today = { id: string; email: string|null } | null
  const authUser = useSelector((s: any) => s.auth?.user || null);

  // Bottom tab avatar + display_name — user-scoped cache only (never unscoped my_avatar_url).
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() =>
    readViewerScopedCachedAvatar(authUser?.id ?? null),
  );
  const [echoPreset, setEchoPreset] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const viewerFaceGenerationRef = useRef(getSessionGeneration());
  const prevAuthedIdForAvatarRef = useRef<string | null | undefined>(undefined);

  /** Apply primary face from profile fields already in hand (no extra fetch). */
  const applyViewerFaceFromProfile = useCallback(
    (
      profile: {
        user_id?: string | null;
        avatar_url?: string | null;
        profile_photos?: string[] | null;
        echo_preset?: string | null;
        display_name?: string | null;
      },
      options?: { capturedGeneration?: number; expectedUserId?: string | null },
    ) => {
      const expectedUserId = options?.expectedUserId ?? authedId;
      if (!expectedUserId) return;
      if (
        options?.capturedGeneration != null &&
        !sessionStillOwns(options.capturedGeneration)
      ) {
        return;
      }
      if (profile.user_id && profile.user_id !== expectedUserId) return;

      const face = resolvePrimaryProfileFaceUrl({
        avatar_url: profile.avatar_url,
        profile_photos: profile.profile_photos,
        echo_preset: profile.echo_preset,
      });
      const uploadFace =
        face && isLoadableUploadedAvatar(face) ? face : null;
      const name = profile.display_name ?? null;
      const echo = profile.echo_preset ?? null;

      setAvatarUrl(uploadFace);
      setEchoPreset(echo);
      setDisplayName(name);

      publishVerifiedViewerFace({
        userId: expectedUserId,
        face: uploadFace,
        echoOrPresetFace: uploadFace ? null : face ?? null,
        displayName: name,
      });
    },
    [authedId],
  );

  // Invalidate prior-account presentation before paint on genuine account change.
  useLayoutEffect(() => {
    const prev = prevAuthedIdForAvatarRef.current;
    const next = authedId ?? null;
    prevAuthedIdForAvatarRef.current = next;
    viewerFaceGenerationRef.current = getSessionGeneration();

    if (prev === undefined) {
      // Mount: scoped cache only (initial useState already did the same).
      if (next) {
        setAvatarUrl(readViewerScopedCachedAvatar(next));
      } else {
        setAvatarUrl(null);
        setEchoPreset(null);
        setDisplayName(null);
      }
      return;
    }

    if (prev === next) return;

    clearLegacyViewerPresentationKeys();
    setEchoPreset(null);
    setDisplayName(null);
    if (!next) {
      setAvatarUrl(null);
      return;
    }
    setAvatarUrl(readViewerScopedCachedAvatar(next));
  }, [authedId]);

  // Helper to determine if user should see Avatar (immediate + accurate check)
  // [AVATAR FIX] Check authedId first to ensure avatar hides immediately on logout
  const shouldShowAvatar = !!authedId;

  const [hidden, setHidden] = useState(false);
  const [hideHomeSearchNav, setHideHomeSearchNav] = useState(
    getHomeSearchTabChromeHidden
  );
  /**
   * Immediate touch feedback index. Distinct from route/chooser ACTIVE —
   * clears on up/cancel/leave/blur. Navigation commits on pointer-up (N1a),
   * not on pointer-down.
   */
  const [pressedIndex, setPressedIndex] = useState<number | null>(null);
  const pressOriginRef = useRef<BottomTabPressOrigin | null>(null);
  /** performance.now() of last pointer-up navigation — suppresses duplicate click. */
  const lastPointerNavAtRef = useRef(0);
  const clearPressed = useCallback(() => {
    setPressedIndex((prev) => (prev == null ? prev : null));
  }, []);
  const clearPressTracking = useCallback(() => {
    pressOriginRef.current = null;
    clearPressed();
  }, [clearPressed]);
  /**
   * TRANSITIONING: destination highlight after a genuine navigate request,
   * held past finger-up until the destination tab has a paint opportunity
   * (or failsafe / cancel). Distinct from PRESSED and route ACTIVE.
   */
  const [transitionIndex, setTransitionIndex] = useState<number | null>(null);
  const transitionGenRef = useRef(0);
  const transitionFailsafeRef = useRef<number | null>(null);
  const clearTabTransition = useCallback(() => {
    transitionGenRef.current += 1;
    if (transitionFailsafeRef.current != null) {
      window.clearTimeout(transitionFailsafeRef.current);
      transitionFailsafeRef.current = null;
    }
    setTransitionIndex((prev) => (prev == null ? prev : null));
  }, []);
  const beginTabTransition = useCallback((index: number) => {
    transitionGenRef.current += 1;
    const gen = transitionGenRef.current;
    setTransitionIndex(index);
    if (transitionFailsafeRef.current != null) {
      window.clearTimeout(transitionFailsafeRef.current);
    }
    transitionFailsafeRef.current = window.setTimeout(() => {
      if (transitionGenRef.current !== gen) return;
      transitionFailsafeRef.current = null;
      setTransitionIndex(null);
    }, BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS);
  }, []);

  /**
   * One-shot People success pill (Duo / Group / Open Plan create).
   * Success-only overlay — does not touch selection, transitionIndex, or geometry.
   */
  const peopleSuccessPulseEpoch = useSyncExternalStore(
    subscribePeopleTabSuccessPulse,
    getPeopleTabSuccessPulseEpoch,
    getPeopleTabSuccessPulseEpoch
  );
  const [peopleSuccessPulseActive, setPeopleSuccessPulseActive] =
    useState(false);
  const peopleSuccessPulseSeenEpochRef = useRef<number | null>(null);
  const peopleSuccessPulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (peopleSuccessPulseSeenEpochRef.current === null) {
      // Capture current epoch on mount — never replay a stale pulse.
      peopleSuccessPulseSeenEpochRef.current = peopleSuccessPulseEpoch;
      return;
    }
    if (peopleSuccessPulseEpoch === peopleSuccessPulseSeenEpochRef.current) {
      return;
    }
    peopleSuccessPulseSeenEpochRef.current = peopleSuccessPulseEpoch;
    if (peopleSuccessPulseEpoch <= 0) return;

    setPeopleSuccessPulseActive(true);
    if (peopleSuccessPulseTimerRef.current != null) {
      window.clearTimeout(peopleSuccessPulseTimerRef.current);
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pulseMs = reducedMotion
      ? PEOPLE_TAB_SUCCESS_PULSE_REDUCED_MS
      : PEOPLE_TAB_SUCCESS_PULSE_MS;
    peopleSuccessPulseTimerRef.current = window.setTimeout(() => {
      peopleSuccessPulseTimerRef.current = null;
      setPeopleSuccessPulseActive(false);
    }, pulseMs);

    return () => {
      if (peopleSuccessPulseTimerRef.current != null) {
        window.clearTimeout(peopleSuccessPulseTimerRef.current);
        peopleSuccessPulseTimerRef.current = null;
      }
    };
  }, [peopleSuccessPulseEpoch]);

  const clearCreateEntryPending = useCallback(() => {
    createEntryInFlightRef.current = false;
    createEntryPendingPathRef.current = null;
    if (createEntryFailsafeRef.current != null) {
      window.clearTimeout(createEntryFailsafeRef.current);
      createEntryFailsafeRef.current = null;
    }
    setCreateEntryPending((prev) => (prev ? false : prev));
  }, []);

  /** Sync pending + single-flight before async draft/auth entry work. */
  const beginCreateEntryPending = useCallback(() => {
    createEntryInFlightRef.current = true;
    createEntryPendingPathRef.current = location.pathname;
    setCreateEntryPending(true);
    if (createEntryFailsafeRef.current != null) {
      window.clearTimeout(createEntryFailsafeRef.current);
    }
    createEntryFailsafeRef.current = window.setTimeout(() => {
      createEntryFailsafeRef.current = null;
      clearCreateEntryPending();
    }, BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS);
  }, [clearCreateEntryPending, location.pathname]);

  /** Root that receives aria-hidden when tab chrome is hidden (People / Home search). */
  const tabChromeHideRootRef = useRef<HTMLDivElement | null>(null);
  const lastY = useRef<number>(
    typeof window !== "undefined" ? window.scrollY : 0
  );
  const ticking = useRef(false);

  useEffect(() => {
    let on = true;
    const expectedUserId = authedId;
    const capturedGeneration = getSessionGeneration();
    viewerFaceGenerationRef.current = capturedGeneration;

    (async () => {
      if (!expectedUserId) return;

      const { getProfileByUserId } = await import("../api/services/follows");
      let profile;
      try {
        profile = await getProfileByUserId(expectedUserId);
      } catch {
        return;
      }

      if (!on || !profile) return;
      applyViewerFaceFromProfile(profile, {
        capturedGeneration,
        expectedUserId,
      });
    })();

    return () => {
      on = false;
    };
  }, [authedId, applyViewerFaceFromProfile]);

  // React to profile edits: prefer event detail (no extra fetch); else cache reload.
  useEffect(() => {
    const reload = async (capturedGeneration: number, expectedUserId: string) => {
      const { getProfileByUserId } = await import("../api/services/follows");
      let profile;
      try {
        profile = await getProfileByUserId(expectedUserId);
      } catch {
        return;
      }

      if (!profile) return;
      applyViewerFaceFromProfile(profile, {
        capturedGeneration,
        expectedUserId,
      });
    };

    const onUpdated = (event: Event) => {
      if (!authedId) return;
      const capturedGeneration = getSessionGeneration();
      const expectedUserId = authedId;
      const detail = (event as CustomEvent<{
        id?: string;
        user_id?: string;
        profile?: {
          user_id?: string;
          avatar_url?: string | null;
          profile_photos?: string[] | null;
          echo_preset?: string | null;
          display_name?: string | null;
        };
      }>).detail;
      const profile = detail?.profile;
      const ownerId = detail?.user_id ?? profile?.user_id;
      if (profile && ownerId && ownerId === expectedUserId) {
        applyViewerFaceFromProfile(profile, {
          capturedGeneration,
          expectedUserId,
        });
        return;
      }
      // Unscoped/foreign events: reload only for the current viewer generation.
      if (ownerId && ownerId !== expectedUserId) return;
      void reload(capturedGeneration, expectedUserId);
    };
    window.addEventListener("profile:updated", onUpdated);
    return () => window.removeEventListener("profile:updated", onUpdated);
  }, [authedId, applyViewerFaceFromProfile]);

  useEffect(() => {
    const onChrome = (e: Event) => {
      const ce = e as CustomEvent<HomeSearchTabChromeDetail>;
      if (!ce.detail) return;
      setHideHomeSearchNav(ce.detail.hidden);
    };
    window.addEventListener(
      HOME_SEARCH_TAB_CHROME_EVENT,
      onChrome as EventListener
    );
    setHideHomeSearchNav(getHomeSearchTabChromeHidden());
    return () =>
      window.removeEventListener(
        HOME_SEARCH_TAB_CHROME_EVENT,
        onChrome as EventListener
      );
  }, []);

  useEffect(() => {
    if (!BOTTOM_TAB_SCROLL_LINKED_VISIBILITY) {
      setHidden(false);
      return;
    }

    const onScroll = () => {
      const current = window.scrollY;

      if (!ticking.current) {
        window.requestAnimationFrame(() => {
          const delta = current - lastY.current;

          // Low threshold (4px) for instant response
          if (Math.abs(delta) > 4) {
            if (delta > 0 && current > 40) {
              // scrolling down → hide (instant)
              setHidden(true);
            } else {
              // scrolling up (or near top) → show
              setHidden(false);
            }
            lastY.current = current;
          }

          ticking.current = false;
        });
        ticking.current = true;
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Hide: instant (75ms) with scale-down. Show: smooth ease-out (300ms)
  const transitionClass = hidden
    ? "duration-75 ease-out"
    : "duration-300 ease-[cubic-bezier(0.33,1,0.68,1)]";
  const transformClass = hidden
    ? "translate-y-full scale-95 origin-bottom"
    : "translate-y-0 scale-100 origin-bottom";

  const goProfile = () => {
    beginTabTransition(4);
    tabTransitionNoteNavigate("profile", Paths.profileMe);
    navigate(Paths.profileMe);
  };

  // [FROSTED GLASS] Determine which icon is active based on current route (Games tab removed)
  const getActiveIconIndex = (): number | null => {
    const path = location.pathname;

    // Home icon (index 0) — native `/`; web `/app`
    if (isAppHomePath(path) || path === Paths.games) return 0;

    // People icon (index 1)
    if (path === Paths.people || path.startsWith("/people")) return 1;

    // Create icon (index 2)
    if (path.startsWith("/create")) return 2;

    // Messages icon (index 3) — inbox and conversation overlay
    if (path === Paths.messages || isMessagesConversationPath(path)) return 3;

    // Profile icon (index 4)
    if (
      path === Paths.profile ||
      path === Paths.profileMe ||
      path === "/u/me" ||
      path.startsWith("/u/")
    )
      return 4;

    // Notifications stays routed but is not on the bar
    return null;
  };

  /** When the create chooser overlay is open (still on e.g. Home), highlight Create — not Home + Create both “active”. */
  const activeIconIndex = createChooserOpen ? 2 : getActiveIconIndex();
  const tabGesture = useSyncExternalStore(subscribeTabSlide, getTabSlide, getTabSlide);
  const hadGestureRef = useRef(false);
  const suppressSettledFaceTransition =
    hadGestureRef.current && tabGesture == null;
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabPillRef = useRef<HTMLSpanElement | null>(null);
  const tabFaceRef = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const tabFaceBoxRef = useRef<{
    id: number;
    faces: Record<string, { left: number; width: number }>;
  } | null>(null);
  const tabChromeNodesRef = useRef<{ id: number; nodes: HTMLElement[] } | null>(
    null,
  );

  const placeTabPill = useCallback((progress: number, animate: boolean) => {
    const current = getTabSlide();
    const pill = tabPillRef.current;
    const bar = tabBarRef.current;
    if (!current || !pill || !bar) return;
    if (tabFaceBoxRef.current?.id !== current.id) {
      const fromEl = tabFaceRef.current[current.from];
      const toEl = tabFaceRef.current[current.to];
      if (!fromEl || !toEl) return;
      const origin = bar.getBoundingClientRect();
      const faces: Record<string, { left: number; width: number }> = {};
      for (const [id, el] of Object.entries(tabFaceRef.current)) {
        if (!el) continue;
        const box = el.getBoundingClientRect();
        faces[id] = { left: box.left - origin.left, width: box.width };
      }
      tabFaceBoxRef.current = { id: current.id, faces };
    }
    const from = tabFaceBoxRef.current.faces[current.from];
    const to = tabFaceBoxRef.current.faces[current.to];
    if (!from || !to) return;
    const box = tabSwipeIndicatorBox(from, to, progress);
    pill.style.transition = animate
      ? "transform 220ms cubic-bezier(0.33, 1, 0.68, 1), width 220ms cubic-bezier(0.33, 1, 0.68, 1)"
      : "none";
    pill.style.width = `${box.width}px`;
    pill.style.transform = `translate3d(${box.left}px, 0, 0)`;
    const settledChrome =
      current.phase === "commit" ? tabSwipeSettledPillChrome(current.to) : null;
    pill.style.backgroundColor = settledChrome?.background ?? "";
    pill.style.borderColor = settledChrome?.borderColor ?? "";
    pill.style.boxShadow = settledChrome?.boxShadow ?? "";
    const clipTransition = animate
      ? "clip-path 220ms cubic-bezier(0.33, 1, 0.68, 1)"
      : "none";
    for (const [id, face] of Object.entries(tabFaceBoxRef.current.faces)) {
      const ink = tabFaceRef.current[id]?.querySelector(
        "[data-tab-glyph-ink]",
      ) as HTMLElement | null;
      if (!ink) continue;
      const clip = tabSwipeIconClip(face, box);
      ink.style.transition = clipTransition;
      ink.style.clipPath = `inset(0 ${clip.right}% 0 ${clip.left}%)`;
    }
    const opacityTransition = animate
      ? "opacity 220ms cubic-bezier(0.33, 1, 0.68, 1)"
      : "none";
    for (const [id, el] of Object.entries(tabFaceRef.current)) {
      if (!el || el.querySelector("[data-tab-avatar]")) continue;
      const filled = tabSwipeFilledOpacity(id, current.from, current.to, progress);
      el.querySelectorAll<HTMLElement>("[data-tab-variant]").forEach((node) => {
        node.style.transition = opacityTransition;
        node.style.opacity =
          node.getAttribute("data-tab-variant") === "fill"
            ? String(filled)
            : String(1 - filled);
      });
    }
    const chromeNodes = document.querySelectorAll<HTMLElement>(
      "[data-bottom-tab-chrome]",
    );
    if (
      tabChromeNodesRef.current?.id !== current.id ||
      tabChromeNodesRef.current.nodes.length !== chromeNodes.length
    ) {
      tabChromeNodesRef.current = {
        id: current.id,
        nodes: Array.from(chromeNodes),
      };
    }
    const immersion = tabSwipeCreateImmersion(current.from, current.to, progress);
    const chromeTransition = animate
      ? "transform 220ms cubic-bezier(0.33, 1, 0.68, 1), opacity 220ms cubic-bezier(0.33, 1, 0.68, 1)"
      : "none";
    for (const node of tabChromeNodesRef.current.nodes) {
      node.style.transition = chromeTransition;
      node.style.transform = `translateY(${immersion * 110}%)`;
      node.style.opacity = String(1 - immersion);
      if (immersion >= 0.99) node.setAttribute("inert", "");
      else node.removeAttribute("inert");
    }
  }, []);

  useEffect(() => {
    return registerTabChromePainter(placeTabPill);
  }, [placeTabPill]);

  useLayoutEffect(() => {
    hadGestureRef.current = tabGesture != null;
    if (!tabGesture) {
      tabFaceBoxRef.current = null;
      const pill = tabPillRef.current;
      if (pill) {
        pill.style.backgroundColor = "";
        pill.style.borderColor = "";
        pill.style.boxShadow = "";
      }
      for (const el of Object.values(tabFaceRef.current)) {
        const ink = el?.querySelector("[data-tab-glyph-ink]") as HTMLElement | null;
        if (ink) {
          ink.style.transition = "none";
          ink.style.clipPath = "inset(0 100% 0 0)";
        }
        el?.querySelectorAll<HTMLElement>("[data-tab-variant]").forEach((node) => {
          node.style.transition = "none";
          node.style.opacity = node.getAttribute("data-rest-opacity") ?? "";
        });
      }
      for (const node of tabChromeNodesRef.current?.nodes ?? []) {
        node.style.transition = "none";
        node.style.transform = "";
        node.style.opacity = "";
        node.removeAttribute("inert");
      }
      tabChromeNodesRef.current = null;
      return;
    }
    placeTabPill(getTabGestureProgress(), tabGesture.phase === "settle");
  }, [tabGesture, placeTabPill]);

  // Clear TRANSITIONING after destination route ACTIVE matches and a paint opportunity.
  useEffect(() => {
    if (transitionIndex == null) return;
    if (activeIconIndex !== transitionIndex) return;

    const gen = transitionGenRef.current;
    const cancelPaintAck = scheduleBottomTabNavPaintAck(() => {
      if (transitionGenRef.current !== gen) return;
      if (transitionFailsafeRef.current != null) {
        window.clearTimeout(transitionFailsafeRef.current);
        transitionFailsafeRef.current = null;
      }
      setTransitionIndex(null);
    });

    return cancelPaintAck;
  }, [transitionIndex, activeIconIndex, location.pathname]);

  // Create entry pending → clear when Create route mounts or draft dialog opens.
  useEffect(() => {
    if (!createEntryPending) return;
    if (inCreate || draftEntryGateOpen) {
      clearCreateEntryPending();
    }
  }, [
    createEntryPending,
    inCreate,
    draftEntryGateOpen,
    clearCreateEntryPending,
  ]);

  // User left the origin path before Create opened — drop pending (entry may still finish).
  useEffect(() => {
    if (!createEntryPending) return;
    if (inCreate || draftEntryGateOpen) return;
    const startedOn = createEntryPendingPathRef.current;
    if (startedOn != null && location.pathname !== startedOn) {
      clearCreateEntryPending();
    }
  }, [
    location.pathname,
    createEntryPending,
    inCreate,
    draftEntryGateOpen,
    clearCreateEntryPending,
  ]);

  useEffect(() => {
    return () => {
      if (createEntryFailsafeRef.current != null) {
        window.clearTimeout(createEntryFailsafeRef.current);
        createEntryFailsafeRef.current = null;
      }
    };
  }, []);

  // Browser/system Back (and any history pop) must not leave a stuck highlight.
  useEffect(() => {
    const onPopState = () => {
      clearTabTransition();
      clearCreateEntryPending();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [clearTabTransition, clearCreateEntryPending]);

  useEffect(() => {
    return () => {
      if (transitionFailsafeRef.current != null) {
        window.clearTimeout(transitionFailsafeRef.current);
        transitionFailsafeRef.current = null;
      }
      transitionGenRef.current += 1;
    };
  }, []);

  const leaveGenerationRef = useRef(0);

  const tryNavigateAwayFromCreate = useCallback(
    (go: () => void) => {
      const inCreate = location.pathname.startsWith("/create");
      leaveGenerationRef.current = getSessionGeneration();

      if (inCreate && shouldConfirmCreateFlowLeave()) {
        setIsEditMode(localStorage.getItem(EDIT_POST_DATA_KEY) !== null);
        navTargetRef.current = go;
        setLeaveOpen(true);
        return;
      }
      if (inCreate) {
        cleanupEmptyFreshCreateDraftIfNeeded();
      }
      go();
    },
    [location.pathname]
  );

  const runStashedLeaveNavigation = useCallback(() => {
    if (!sessionStillOwns(leaveGenerationRef.current)) {
      navTargetRef.current = null;
      return;
    }
    setCreateFlowIntentionalLeaveBypass(true);
    const go = navTargetRef.current;
    navTargetRef.current = null;
    go?.();
  }, []);

  useEffect(() => {
    setCreateFlowLeaveDialogOpen(leaveOpen);
  }, [leaveOpen]);

  useEffect(() => {
    const onDismissDialog = () => {
      setLeaveOpen(false);
      navTargetRef.current = null;
      // Leave cancelled — never leave a transition highlight stuck.
      clearTabTransition();
    };
    window.addEventListener(
      CREATE_FLOW_LEAVE_DIALOG_DISMISS_EVENT,
      onDismissDialog
    );
    return () =>
      window.removeEventListener(
        CREATE_FLOW_LEAVE_DIALOG_DISMISS_EVENT,
        onDismissDialog
      );
  }, [clearTabTransition]);

  useEffect(() => {
    const onRequestLeave = (e: Event) => {
      const ce = e as CustomEvent<CreateFlowRequestLeaveDetail>;
      const go = ce.detail?.go;
      if (typeof go !== "function") return;
      tryNavigateAwayFromCreate(go);
    };
    window.addEventListener(
      CREATE_FLOW_REQUEST_LEAVE_EVENT,
      onRequestLeave as EventListener
    );
    return () =>
      window.removeEventListener(
        CREATE_FLOW_REQUEST_LEAVE_EVENT,
        onRequestLeave as EventListener
      );
  }, [tryNavigateAwayFromCreate]);

  // Logged-out: show auth modal instead of navigating (don't navigate to protected routes)
  const handleProtectedClick = (nav: () => void) => {
    if (isLoggedOut) {
      onProtectedTabClickLoggedOut();
      return;
    }
    nav();
  };

  const menu = [
    {
      icon: <PiHouseFill />,
      onClick: () => {
        closeChooser();
        tryNavigateAwayFromCreate(() => {
          const p = location.pathname;
          const homePath = appHomePath();
          const onHome = isAppHomePath(p) || p === Paths.games;
          if (onHome) {
            scrollRetainedPaneToTop("home");
            window.dispatchEvent(
              new CustomEvent(HOME_TAB_REFRESH_EVENT, {
                detail: { source: "home-tab" as const },
              })
            );
            return;
          }
          beginTabTransition(0);
          tabTransitionNoteNavigate("home", homePath);
          navigate(homePath);
        });
      },
    },
    {
      icon: activeIconIndex === 1 ? <PiUsersFill /> : <PiUsers />,
      onClick: () =>
        handleProtectedClick(() =>
          tryNavigateAwayFromCreate(() =>
            requireAuth(() => {
              closeChooser();
              const p = location.pathname;
              const onPeople = p === Paths.people || p.startsWith("/people");
              if (onPeople) {
                scrollRetainedPaneToTop("people");
                window.scrollTo({ top: 0, behavior: "smooth" });
                window.dispatchEvent(
                  new CustomEvent(PEOPLE_TAB_REFRESH_EVENT)
                );
                return;
              }
              // Blur tab focus before route makes this tree aria-hidden.
              blurFocusedDescendant(tabChromeHideRootRef.current);
              beginTabTransition(1);
              tabTransitionNoteNavigate("people", Paths.people);
              navigate(Paths.people);
            })
          )
        ),
    },
    {
      // Rendered specially in tab map: inactive = square+plus, active = plus on inverted pill
      icon: <PiPlusSquareFill />,
      onClick: () =>
        handleProtectedClick(() =>
          requireAuth(() =>
            tryNavigateAwayFromCreate(() => {
              if (createChooserOpen) {
                closeChooser();
                return;
              }
              // Single-flight: ignore overlapping + taps during async entry.
              if (createEntryInFlightRef.current) return;
              // Pending only after auth — never while login modal is up.
              beginCreateEntryPending();
              enterCreateAsDefaultPost();
            })
          )
        ),
    },
    {
      icon:
        activeIconIndex === 3 ? <PiChatCircleFill /> : <PiChatCircle />,
      onClick: () =>
        handleProtectedClick(() =>
          tryNavigateAwayFromCreate(() =>
            requireAuth(() => {
              closeChooser();
              const p = location.pathname;
              if (p === Paths.messages) {
                scrollRetainedPaneToTop("messages");
                window.scrollTo({ top: 0, behavior: "smooth" });
                window.dispatchEvent(
                  new CustomEvent(MESSAGES_TAB_REFRESH_EVENT)
                );
                return;
              }
              beginTabTransition(3);
              tabTransitionNoteNavigate("messages", Paths.messages);
              navigate(Paths.messages);
            })
          )
        ),
    },
    {
      icon: shouldShowAvatar ? (
        <Avatar
          url={avatarUrl || undefined}
          echoPreset={echoPreset}
          name={displayName || " "}
          size={34}
          userId={authedId || null}
          persistUrlToCache={false}
        />
      ) : (
        <PiUserCircleFill />
      ),
      onClick: () =>
        handleProtectedClick(() =>
          tryNavigateAwayFromCreate(() =>
            requireAuth(() => {
              closeChooser();
              const p = location.pathname;
              const onOwnProfile =
                p === Paths.profileMe ||
                p === Paths.profile ||
                p === "/u/me" ||
                p === Paths.me;
              // Only "already on my profile" matches home-tab behavior (scroll + refresh).
              // Other /u/:username routes must still navigate to /u/me via goProfile().
              if (onOwnProfile) {
                clearOwnProfileTabScrollPosition();
                scrollRetainedPaneToTop("profile");
                window.scrollTo({ top: 0, behavior: "smooth" });
                window.dispatchEvent(
                  new CustomEvent(PROFILE_TAB_REFRESH_EVENT)
                );
                return;
              }
              goProfile();
            })
          )
        ),
    },
  ];

  const avatarTabDisplayUrl = avatarDisplayUrl(avatarUrl);

  /**
   * Pill `bottom` offset (visual gap above the viewport edge).
   * Native Android: position the pill **above** the full `--safe-area-bottom-layout`
   * (env + extras from `appSafeAreaBottom` for 3-button nav) plus a small gap —
   * additive, not subtractive from the inset, so the tab clears system buttons.
   * iOS: unchanged (layout minus fixed gap). Web / non-shell Android: `8px`.
   * Gradients/scrim below still use `--safe-area-bottom-layout` only.
   */
  const bottomTabBottomOffset =
    isNativeApp() && isAndroid()
      ? "max(14px, calc(var(--safe-area-bottom-layout, 0px) + 6px))"
      : isIOS()
        ? "max(5px, min(22px, calc(var(--safe-area-bottom-layout, 0px) - 14px)))"
        : "8px";

  /**
   * People vertical feed uses the global BottomTab (same as Home).
   * Immersive People dock was removed — do not hide chrome on /people.
   */
  const hidePeopleNav = false;
  /** Settled Create is immersive. A gesture drives the same chrome with progress. */
  const createImmersive = inCreate && tabGesture == null;
  const hideTabChrome = hidePeopleNav || hideHomeSearchNav;

  /**
   * Before paint: if tab chrome is (or becomes) aria-hidden, clear focus that
   * still sits inside it (e.g. People tab button after tap → route change).
   * No-op when chrome stays visible or focus is elsewhere.
   */
  useLayoutEffect(() => {
    if (!hideTabChrome && !createImmersive) return;
    blurFocusedDescendant(tabChromeHideRootRef.current);
  }, [createImmersive, hideTabChrome]);

  /**
   * People entry glitch: BottomTab uses `transition-all` (show ease ~300ms).
   * Applying only `invisible` lets visibility lag, so the global tab briefly
   * paints over People chrome (same z-40). Instant opacity + no transition
   * when hiding for People; Home search keeps prior hide class.
   */
  const composerNavHideClass = hideTabChrome
    ? hidePeopleNav
      ? "invisible pointer-events-none opacity-0 !transition-none"
      : "invisible pointer-events-none"
    : "";

  return (
    <>
      <AuthModal />
      {hideTabChrome ? null : (
        <BottomTabPeekOwl
          location={location}
          activeIconIndex={activeIconIndex}
          createChooserOpen={createChooserOpen}
          gestureTucked={tabGesture != null}
          immersed={createImmersive}
        />
      )}
      {/* Gradient: flush with physical screen bottom (1px overlap to eliminate subpixel gap) */}
      <div
        data-bottom-tab-chrome=""
        className={[
          "fixed left-0 right-0 z-[35] pointer-events-none",
          createImmersive ? "translate-y-full opacity-0 !transition-none" : "",
          `transition-all ${transitionClass}`,
          transformClass,
          composerNavHideClass,
        ].join(" ")}
        style={{
          bottom: "calc(-1px + -1 * var(--safe-area-bottom-layout))",
          height: "calc(66px + var(--safe-area-bottom-layout))",
          width: "100%",
          background: "var(--gradient-from-bottom)",
        }}
      />
      {/* System nav / home-indicator strip: theme fade so content does not read through buttons */}
      <div
        data-bottom-tab-chrome=""
        className={[
          "fixed left-0 right-0 z-[37] pointer-events-none",
          createImmersive ? "translate-y-full opacity-0 !transition-none" : "",
          `transition-all ${transitionClass}`,
          transformClass,
          composerNavHideClass,
        ].join(" ")}
        style={{
          bottom: 0,
          height: "var(--safe-area-bottom-layout)",
          background: "var(--gradient-bottom-system-scrim)",
        }}
        aria-hidden
      />
      {/* Wrapper: tab pill only. Hide: instant + scale. Show: smooth ease-out. */}
      <div
        ref={tabChromeHideRootRef}
        className={[
          "fixed left-0 right-0 bottom-0 z-40 min-h-[80px] pointer-events-none flex flex-col justify-end",
          createImmersive ? "translate-y-full opacity-0 !transition-none" : "",
          `transition-all ${transitionClass}`,
          transformClass,
          composerNavHideClass,
        ].join(" ")}
        data-bottom-tab-chrome=""
        aria-hidden={hideTabChrome || createImmersive}
      >
        {/* Tab pill: content-sized, full rounded pill, visible outline */}
        <div
          id="bottom-tab"
          data-bottomtab
          className={[
            "absolute left-1/2 -translate-x-1/2 z-40",
            hideTabChrome || createImmersive
              ? "pointer-events-none"
              : "pointer-events-auto",
            "rounded-full",
            "bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)]",
            /* Transparent 1px border keeps inner layout identical to before; ring is outside via shadow */
            "border border-transparent",
            "shadow-[0_0_0_2px_var(--bottom-tab-pill-ring)]",
          ].join(" ")}
          style={{
            bottom: bottomTabBottomOffset,
          }}
        >
          <div
            ref={tabBarRef}
            className="relative py-[5px] px-[5px] flex items-center justify-center gap-2"
          >
            <span
              ref={tabPillRef}
              aria-hidden
              data-tab-pill=""
              className="pointer-events-none absolute top-[5px] left-0 z-0 box-border h-10 rounded-full border border-solid border-[var(--bottom-tab-feed-notif-active-border)] bg-[var(--bottom-tab-feed-notif-active-bg)] shadow-[var(--bottom-tab-feed-notif-active-shadow)]"
              style={{
                width: 0,
                opacity: tabGesture ? 1 : 0,
                transform: "translate3d(0, 0, 0)",
              }}
            />
            {menu.map((item, index) => {
              const slot = (["home", "people", "create", "messages", "profile"] as const)[index];
              const isActive = activeIconIndex === index;
              const faceActive = isActive && tabGesture == null;
              const isPressed = pressedIndex === index;
              const isTransitioning = transitionIndex === index;
              const isCreateEntryPending = index === 2 && createEntryPending;
              /** True create flow route: inverted white pill. Overlay-only: same frosted pill as Home/Notifs. */
              const createRouteActive = inCreate && !createChooserOpen;
              /**
               * PRESSED: soft fill / opacity only — never feed-notif white ACTIVE chrome.
               * TRANSITIONING: brand ring/pulse overlay (CSS) — not ACTIVE chrome.
               * ACTIVE styles win for route selection; press adds a light overlay cue.
               * Create entry pending: same white create-active pill + subtle pulse (keeps +).
               */
              const pressedInactiveClass =
                "bg-[color-mix(in_oklab,var(--text)_12%,transparent)] border border-transparent";
              const pressedActiveCueClass = "opacity-90";
              const transitioningInactiveClass =
                "bg-[color-mix(in_oklab,var(--brand)_14%,transparent)] border border-transparent";
              const createActiveFaceClass =
                "bg-[var(--bottom-tab-create-active-bg)] border border-[var(--bottom-tab-create-active-bg)] shadow-[var(--glass-active-shadow)]";
              /**
               * Active Create color and scale belong to the resting face.
               * During a gesture the shared ink clip carries that foreground,
               * the same way Home, People, and Messages do.
               */
              const createRestingRoute =
                index === 2 &&
                (isCreateEntryPending || (faceActive && createRouteActive));
              const createRestingOverlay =
                index === 2 && faceActive && !createRestingRoute;
              const createScaleClass = createRestingRoute
                ? "scale-[1.07]"
                : createRestingOverlay
                  ? "scale-[1.05]"
                  : index === 2
                    ? "scale-[0.93]"
                    : "";

              let faceClass: string;
              if (isCreateEntryPending) {
                faceClass = createActiveFaceClass;
              } else if (index === 1 && peopleSuccessPulseActive) {
                // Pulse chrome is the yellow success pill behind this face —
                // keep face transparent so yellow + brand-ink icon stay visible
                // even when People is the route-active tab (selection unchanged).
                faceClass = "bg-transparent border border-transparent";
              } else if (faceActive) {
                const activeFace =
                  index === 2 && createRouteActive
                    ? createActiveFaceClass
                    : index === 2 && !createRouteActive
                      ? "bg-[var(--bottom-tab-active-bg)] shadow-[var(--glass-active-shadow)] border border-[var(--glass-active-border)]"
                      : index === 0 || index === 1 || index === 3
                        ? "bg-[var(--bottom-tab-feed-notif-active-bg)] shadow-[var(--bottom-tab-feed-notif-active-shadow)] border border-[var(--bottom-tab-feed-notif-active-border)]"
                        : index === 4 && avatarTabDisplayUrl
                          ? "shadow-[var(--glass-active-shadow)] border border-[var(--glass-active-border)]"
                          : "bg-[var(--bottom-tab-active-bg)] shadow-[var(--glass-active-shadow)] border border-[var(--glass-active-border)]";
                faceClass = isPressed
                  ? `${activeFace} ${pressedActiveCueClass}`
                  : activeFace;
              } else if (isPressed) {
                faceClass = pressedInactiveClass;
              } else if (isTransitioning) {
                faceClass = transitioningInactiveClass;
              } else {
                faceClass =
                  "bg-transparent border border-transparent hover:bg-[rgba(255,255,255,0.08)]";
              }

              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    // Keyboard / AT activate via click; ignore synthetic click after pointer-up nav.
                    if (
                      shouldIgnoreClickAfterPointerNav(
                        performance.now(),
                        lastPointerNavAtRef.current
                      )
                    ) {
                      return;
                    }
                    item.onClick();
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    setPressedIndex(index);
                    pressOriginRef.current = {
                      index,
                      x: e.clientX,
                      y: e.clientY,
                      pointerId: e.pointerId,
                    };
                    // Quiet Home window momentum so the completed tap is not eaten.
                    quietWindowScrollMomentum();
                  }}
                  onPointerUp={(e) => {
                    const origin = pressOriginRef.current;
                    pressOriginRef.current = null;
                    clearPressed();
                    if (
                      !shouldCommitBottomTabPointerUp({
                        button: e.button,
                        origin,
                        tabIndex: index,
                        clientX: e.clientX,
                        clientY: e.clientY,
                        pointerId: e.pointerId,
                      })
                    ) {
                      return;
                    }
                    lastPointerNavAtRef.current = performance.now();
                    // N1c: TAP before onClick (navigate notes correlate by dest).
                    tabTransitionNotePointerTap(index);
                    item.onClick();
                  }}
                  onPointerCancel={clearPressTracking}
                  onPointerLeave={clearPressTracking}
                  onBlur={clearPressed}
                  data-tab-slot={slot}
                  className={`relative z-[1] text-[var(--text)] transition-all flex items-center justify-center shrink-0 ${
                    index === 4 ? "bottom-tab-profile-btn" : ""
                  }`}
                  aria-label={`tab-${index}`}
                  aria-busy={
                    isTransitioning || isCreateEntryPending ? true : undefined
                  }
                  data-nav-target={
                    index === 1 ? "people" : index === 2 ? "create" : undefined
                  }
                  data-bottom-tab-pressed={isPressed ? "true" : undefined}
                  data-bottom-tab-transitioning={
                    isTransitioning ? "true" : undefined
                  }
                  data-create-entry-pending={
                    isCreateEntryPending ? "true" : undefined
                  }
                >
                  {/* People success-only pill: sibling outside overflow-hidden face so transform growth is not clipped. */}
                  {index === 1 && peopleSuccessPulseActive ? (
                    <span
                      className="people-tab-success-pill people-tab-success-pill--pulse"
                      data-people-tab-success-pulse="active"
                      aria-hidden
                    />
                  ) : null}
                  {/* Same pill size for active and inactive - no shifting when switching tabs */}
                  <div
                    ref={(node) => {
                      tabFaceRef.current[slot] = node;
                    }}
                    className={`flex items-center justify-center h-10 min-w-[52px] px-3 rounded-full relative ${
                      index === 1 ? "z-[1]" : ""
                    } ${
                      index === 2 || index === 3
                        ? "overflow-visible"
                        : "overflow-hidden"
                    } ${
                      index === 2 || suppressSettledFaceTransition
                        ? "transition-none"
                        : "transition-colors"
                    } ${faceClass}${
                      isCreateEntryPending
                        ? " bottom-tab-create-entry-pending"
                        : ""
                    }`}
                  >
                    {isTransitioning && !isCreateEntryPending ? (
                      <span
                        className="bottom-tab-nav-transition"
                        aria-hidden
                      />
                    ) : null}
                    {/* Profile tab active: blurred avatar as faint "mirror" background. Same URL as Avatar img = browser cache reuse, no extra egress */}
                    {faceActive && index === 4 && avatarTabDisplayUrl && (
                      <div
                        className="absolute inset-0 rounded-full"
                        style={{
                          backgroundImage: `url(${avatarTabDisplayUrl})`,
                          backgroundSize: "250%",
                          backgroundPosition: "center",
                          filter: "blur(4px)",
                          opacity: 0.88,
                        }}
                        aria-hidden
                      />
                    )}
                    {/* Profile tab active but no avatar: fallback to solid pill */}
                    {faceActive && index === 4 && !avatarTabDisplayUrl && (
                      <div
                        className="absolute inset-0 rounded-full bg-[var(--bottom-tab-active-bg)]"
                        aria-hidden
                      />
                    )}
                    <div
                      data-tab-glyph=""
                      className="relative z-10 flex items-center justify-center w-full h-full"
                    >
                      {index === 4 && shouldShowAvatar ? (
                        <div
                          data-tab-avatar=""
                          className="bottom-tab-avatar-wrapper bottom-tab-profile-avatar flex items-center justify-center w-full h-full"
                        >
                          {item.icon}
                        </div>
                      ) : index === 1 && peopleSuccessPulseActive ? (
                        <div className="flex items-center justify-center text-[var(--brand-ink)] [&_svg]:h-[28px] [&_svg]:w-[28px] [&_svg]:shrink-0">
                          <span
                            className="people-tab-success-icon people-tab-success-icon--pulse inline-flex items-center justify-center"
                            aria-hidden
                          >
                            <PiUsersFill />
                          </span>
                        </div>
                      ) : (
                        <div
                          className={[
                            "relative flex h-full w-full items-center justify-center [&_svg]:h-[28px] [&_svg]:w-[28px] [&_svg]:shrink-0",
                            index === 2 ? "[&_svg]:origin-center" : "",
                            index === 2 && tabGesture == null
                              ? "transition-transform duration-200 ease-out"
                              : "",
                            createScaleClass,
                            createRestingRoute
                              ? "text-[var(--bottom-tab-create-active-fg)]"
                              : index === 2
                                ? "text-[var(--text)]"
                                : "",
                            index !== 2 && faceActive
                              ? "text-[var(--bottom-tab-feed-notif-active-fg)]"
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <TabIconPair
                            filled={
                              index === 2
                                ? isCreateEntryPending || isActive
                                : isActive
                            }
                            fill={
                              index === 0 ? (
                                <PiHouseFill />
                              ) : index === 1 ? (
                                <PiUsersFill />
                              ) : index === 2 ? (
                                <PiPlusBold />
                              ) : index === 3 ? (
                                <PiChatCircleFill />
                              ) : (
                                <PiUserCircleFill />
                              )
                            }
                            outline={
                              index === 0 ? (
                                <PiHouse />
                              ) : index === 1 ? (
                                <PiUsers />
                              ) : index === 2 ? (
                                <PiPlusSquareFill />
                              ) : index === 3 ? (
                                <PiChatCircle />
                              ) : (
                                <PiUserCircle />
                              )
                            }
                          />
                        </div>
                      )}
                    </div>
                    {index === 4 && shouldShowAvatar ? null : (
                      <div
                        data-tab-glyph-ink=""
                        aria-hidden
                        className={[
                          "pointer-events-none absolute inset-0 z-20 flex items-center justify-center [&_svg]:h-[28px] [&_svg]:w-[28px] [&_svg]:shrink-0 [&_svg]:origin-center",
                          createScaleClass,
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        style={{
                          color:
                            index === 2
                              ? "var(--bottom-tab-create-active-fg)"
                              : "var(--bottom-tab-feed-notif-active-fg)",
                          clipPath: "inset(0 100% 0 0)",
                        }}
                      >
                        {index === 1 && peopleSuccessPulseActive ? (
                          <PiUsersFill />
                        ) : (
                          <TabIconPair
                            filled={
                              index === 2
                                ? isCreateEntryPending || isActive
                                : isActive
                            }
                            fill={
                              index === 0 ? (
                                <PiHouseFill />
                              ) : index === 1 ? (
                                <PiUsersFill />
                              ) : index === 2 ? (
                                <PiPlusBold />
                              ) : index === 3 ? (
                                <PiChatCircleFill />
                              ) : (
                                <PiUserCircleFill />
                              )
                            }
                            outline={
                              index === 0 ? (
                                <PiHouse />
                              ) : index === 1 ? (
                                <PiUsers />
                              ) : index === 2 ? (
                                <PiPlusSquareFill />
                              ) : index === 3 ? (
                                <PiChatCircle />
                              ) : (
                                <PiUserCircle />
                              )
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>
                  {index === 3 && isAuthedFinal && showMessagesAttention ? (
                    <span
                      className="pointer-events-none absolute top-[3px] right-[8px] z-20 h-2 w-2 rounded-full bg-[var(--brand)] shadow-[0_0_0_1.5px_var(--bg)]"
                      aria-hidden
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={leaveOpen}
        onClose={() => {
          setLeaveOpen(false);
          navTargetRef.current = null;
          dispatchCreateFlowLeaveDialogDismiss();
        }}
        title={
          isEditMode
            ? "Discard edits?"
            : isCreateFlowResumedLocalDraft()
            ? "Keep draft?"
            : "Leave create?"
        }
        message={
          isEditMode
            ? "You have unsaved changes to this post. If you leave now, your edits will be lost."
            : isCreateFlowResumedLocalDraft()
            ? "Your draft is saved on this device. You can leave and keep it, discard it, or stay to keep editing."
            : "Your progress is saved on this device. Leave and keep your draft, discard it, or stay to keep editing."
        }
        cancelLabel="Stay"
        pillButtons={isEditMode}
        {...(isEditMode
          ? {
              secondaryLabel: "Republish",
              onSecondary: () => {
                setLeaveOpen(false);
                navTargetRef.current = null;
                dispatchCreateFlowPublishRequest();
                dispatchCreateFlowLeaveDialogDismiss();
              },
              secondaryVariant: "primary" as const,
              confirmLabel: (
                <span
                  className="inline-flex items-center justify-center gap-1"
                  title="Discard and exit"
                >
                  <span>Exit</span>
                  <PiSignOut className="h-4 w-4 shrink-0" aria-hidden />
                </span>
              ),
              confirmVariant: "orange" as const,
              onConfirm: () => {
                discardOwnerPublishedEditLocalState();
                setLeaveOpen(false);
                runStashedLeaveNavigation();
              },
            }
          : {
              secondaryLabel: "Save draft",
              onSecondary: () => {
                setLeaveOpen(false);
                runStashedLeaveNavigation();
              },
              secondaryVariant: "primary" as const,
              confirmLabel: "Discard",
              confirmVariant: "dangerSoft" as const,
              onConfirm: () => {
                discardAllDrafts();
                setLeaveOpen(false);
                runStashedLeaveNavigation();
              },
            })}
      />
    </>
  );
}

export default BottomTab;
