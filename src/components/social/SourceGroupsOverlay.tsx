import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import { PiCompassBold, PiPlusBold, PiUsersThreeBold, PiX } from "react-icons/pi";
import BottomDrawer, {
  BOTTOM_DRAWER_CLOSE_UNMOUNT_MS,
} from "../ui/BottomDrawer";
import SourceGroupsRail, {
  SourceGroupsRailSkeleton,
} from "./SourceGroupsRail";
import GroupUpRequestNoteComposer, {
  emitGroupUpComposerToast,
  groupUpHeartIntent,
  groupUpRequestComposerStillValid,
  openGroupUpRequestComposer,
  trimGroupUpRequestNote,
  type GroupUpRequestComposerContext,
  type GroupUpRequestComposerState,
} from "../people/GroupUpRequestNoteComposer";
import {
  OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS,
  useOverlayContentSwipeDismiss,
} from "../../hooks/useOverlayContentSwipeDismiss";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import {
  closeSourceGroupsOverlay,
  getSourceGroupsOverlayState,
  isSourceGroupsOverlayOpen,
  setSourceGroupsOverlayView,
  subscribeSourceGroupsOverlay,
} from "../../lib/sourceGroupsOverlayStore";
import {
  getGroupUpDiscoverableCount,
  subscribeGroupUpCount,
} from "../../lib/groupUpCountStore";
import {
  sourceGroupsBrowseEntryCopy,
  sourceGroupsEntryCopy,
} from "../../lib/social/sourceGroupsEntryCopy";
import { GROUP_ACTIVE_MEMBER_CAP } from "../../lib/groupActiveMemberCap";
import {
  getGroupUpSourceListEntry,
  markGroupUpSourceListError,
  markGroupUpSourceListLoading,
  setGroupUpSourceListPage,
  subscribeGroupUpSourceList,
} from "../../lib/groupUpSourceListCache";
import {
  getGroupUpOwnStatus,
  subscribeGroupUpOwnState,
} from "../../lib/groupUpOwnStore";
import {
  getGroupUpActiveOverlayState,
  openGroupUpCreate,
  openGroupUpManage,
  subscribeGroupUpActiveOverlay,
} from "../../lib/groupUpActiveOverlayStore";
import { listGroupUpsForSource } from "../../api/services/groupUpSourceBrowse";
import {
  markGroupUpCountStale,
  requestGroupUpCount,
  setGroupUpCount,
} from "../../lib/groupUpCountStore";
import {
  mergeSourceGroupPagePreservingInFlight,
  shouldZeroDiscoverableCountFromRefreshPage,
} from "../../lib/sourceGroupsManualRefresh";
import { socialUiCopy } from "../../lib/social/socialUiCopy";
import type { SourceGroupRow } from "../../lib/social/sourceGroupTypes";
import { formatSocialOccursSchedule } from "../../lib/openPlanSchedule";
import {
  messagesConversationPath,
  Paths,
  profileByUsername,
} from "../../router/Paths";
import { resolvePhotoPromptOffer } from "../../lib/peoplePhotoPromptPolicy";
import {
  isPairUpPhotoPromptOpen,
  openPairUpPhotoPrompt,
  subscribePairUpPhotoPrompt,
} from "../../lib/pairUpPhotoPromptStore";
import {
  getSourceGroupRequestFlightsEpoch,
  isSourceGroupRequestBusy,
  runSourceGroupRequest,
  runSourceGroupWithdraw,
  subscribeSourceGroupRequestFlights,
} from "../../lib/sourceGroupRequestActions";
import { requestPeopleGroupsOpen } from "../../lib/peopleGroupsOpenIntentStore";
import { resolveGroupHostProfileOpenKey } from "../../lib/people/resolveGroupHostProfileOpenKey";
import {
  SOCIAL_OVERLAY_LAYER,
  SOCIAL_TOAST_BOTTOM_CSS_VAR,
  SOURCE_GROUPS_SOCIAL_TOAST_BOTTOM,
} from "../../lib/socialOverlayLayers";
import type { RootState } from "../../app/store";
import useAuthActionGate from "../../hooks/useAuthActionGate";
import type { ProfileIdentityMediaSource } from "../../lib/profileIdentityMedia";

/**
 * BottomDrawer transparentSheet pads the sheet by this amount (inside max 100dvh).
 * Filling 100dvh + negative margin overflows the sheet border box and clips the footer.
 * Panel height must leave that pad for the drawer; footer padding stays modest.
 */
const SHEET_BOTTOM_PAD =
  "max(0.75rem, calc(0.5rem + var(--safe-area-bottom-layout)))";

/**
 * Content-swipe exclusions for this full-bleed list.
 * Do NOT blanket-exclude `button` / `[role="button"]`: People cards turn the
 * large source caption into a see-post button, which made swipe-right feel broken
 * on most of the scroll surface. Keep true controls excluded (footer, heart rail,
 * avatar, see-post chip) so taps still win there.
 */
const SOURCE_GROUPS_CONTENT_SWIPE_EXCLUDE_SELECTOR = [
  "[data-source-groups-footer]",
  "[data-people-feed-action-rail]",
  "[data-people-group-up-creator-avatar-btn]",
  "[data-people-group-up-see-post]",
  "a[href]",
  "input",
  "textarea",
  "select",
  '[contenteditable="true"]',
  "[data-no-overlay-swipe]",
].join(", ");

/**
 * Content panel stays transparent so BottomDrawer `backdropVariant="strong"`
 * is the single full-viewport frosted surface (header/body/footer/safe-area).
 * Do NOT paint an opaque --bg / near-black wash here — that was hiding the frost.
 */

/** Soft status-bar protect only — low opacity, no solid band. */
const headerStatusWashStyle: CSSProperties = {
  background:
    "linear-gradient(to bottom, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.08) 55%, transparent 100%)",
};

function occursLabelFor(row: SourceGroupRow): string | null {
  if (!row.occurs_at) return null;
  return formatSocialOccursSchedule(
    row.occurs_at,
    row.occurs_time_explicit !== false
  );
}

function identitySourceFor(row: SourceGroupRow): ProfileIdentityMediaSource {
  return {
    profile_photos: [],
    echo_preset: row.organizer_echo_preset,
    avatar_url: row.organizer_avatar_url,
    display_name: null,
    username: null,
  };
}

/** Privacy-safe composer snapshot — never includes a host display name. */
function composerContextFromRow(
  row: SourceGroupRow,
  overlayCaption: string | null
): GroupUpRequestComposerContext {
  const caption =
    row.group_title?.trim() ||
    overlayCaption?.trim() ||
    null;
  return {
    identitySource: identitySourceFor(row),
    caption,
    scheduleLabel: occursLabelFor(row),
    scheduleLabelKind: null,
    feedNeutralEchoSeed: row.opportunity_id,
  };
}

export default function SourceGroupsOverlay() {
  const overlay = useSyncExternalStore(
    subscribeSourceGroupsOverlay,
    getSourceGroupsOverlayState
  );
  const open = isSourceGroupsOverlayOpen(overlay);
  const sourcePostId = overlay.sourcePostId;
  const sourceCaption = overlay.sourceCaption?.trim() || null;
  const panelView = overlay.view;
  const sourcePostType =
    overlay.sourcePostType ??
    (overlay.sourceSchedule?.postType === "hangout" ||
    overlay.sourceSchedule?.postType === "experience"
      ? overlay.sourceSchedule.postType
      : null);
  const entryCopy = sourceGroupsEntryCopy(sourcePostType);

  const listEntry = useSyncExternalStore(subscribeGroupUpSourceList, () =>
    sourcePostId ? getGroupUpSourceListEntry(sourcePostId) : undefined
  );

  const ownStatus = useSyncExternalStore(subscribeGroupUpOwnState, () =>
    sourcePostId ? getGroupUpOwnStatus(sourcePostId) : "idle"
  );
  const ownsActive = ownStatus === "active";

  const createUnderneath = useSyncExternalStore(
    subscribeGroupUpActiveOverlay,
    () => {
      const s = getGroupUpActiveOverlayState();
      return Boolean(
        sourcePostId && s.postId === sourcePostId && s.mode === "create"
      );
    }
  );
  const manageUnderneath = useSyncExternalStore(
    subscribeGroupUpActiveOverlay,
    () => {
      const s = getGroupUpActiveOverlayState();
      return Boolean(
        sourcePostId && s.postId === sourcePostId && s.mode === "manage"
      );
    }
  );
  const socialSheetUnderneath = createUnderneath || manageUnderneath;

  const photoPromptOpen = useSyncExternalStore(
    subscribePairUpPhotoPrompt,
    isPairUpPhotoPromptOpen
  );

  const navigate = useNavigate();
  const location = useLocation();
  const { ensureAuthed } = useAuthActionGate();
  const authUserId = useSelector(
    (state: RootState) => state.auth?.user?.id ?? null
  );

  const loadingMoreRef = useRef(false);
  const fetchedKeyRef = useRef<string | null>(null);
  const refreshingRef = useRef(false);
  /** Clean-swipe exit: keep hook `active` until BD unmounts. */
  const [swipeExitHold, setSwipeExitHold] = useState(false);
  /**
   * Hold video obscuring through BottomDrawer exit unmount (same lifetime as
   * CreateChooser `visible`) — store `open` clears before the frost is gone.
   */
  const [obscureHold, setObscureHold] = useState(false);
  const swipeExitGenerationRef = useRef(0);
  const swipeExitCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const swipeExitLingerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const swipeExitResetTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (open || swipeExitHold) {
      setObscureHold(true);
      return;
    }
    const timer = setTimeout(() => {
      setObscureHold(false);
    }, BOTTOM_DRAWER_CLOSE_UNMOUNT_MS);
    return () => clearTimeout(timer);
  }, [open, swipeExitHold]);

  usePublishedVideoObscuringOverlay(obscureHold, "source-groups-overlay");

  const discoverableCount = useSyncExternalStore(subscribeGroupUpCount, () =>
    sourcePostId ? (getGroupUpDiscoverableCount(sourcePostId) ?? 0) : 0
  );
  const browseEnabled = discoverableCount > 0;

  const [composer, setComposer] = useState<GroupUpRequestComposerState | null>(
    null
  );
  const submitFlightRef = useRef(false);

  useSyncExternalStore(
    subscribeSourceGroupRequestFlights,
    getSourceGroupRequestFlightsEpoch,
    getSourceGroupRequestFlightsEpoch
  );

  useEffect(() => {
    if (!open) return;
    document.documentElement.style.setProperty(
      SOCIAL_TOAST_BOTTOM_CSS_VAR,
      SOURCE_GROUPS_SOCIAL_TOAST_BOTTOM
    );
    return () => {
      document.documentElement.style.removeProperty(SOCIAL_TOAST_BOTTOM_CSS_VAR);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setComposer(null);
      submitFlightRef.current = false;
    }
  }, [open]);

  const loadFirstPage = useCallback(async (id: string, force = false) => {
    if (!force && getGroupUpSourceListEntry(id)?.rows.length) return;
    markGroupUpSourceListLoading(id);
    try {
      const page = await listGroupUpsForSource({
        sourcePostId: id,
        limit: 20,
      });
      setGroupUpSourceListPage(id, page);
      if (shouldZeroDiscoverableCountFromRefreshPage(page)) {
        setGroupUpCount(id, 0);
      }
    } catch {
      markGroupUpSourceListError(id, socialUiCopy.sourceGroupsError);
      toast.error(socialUiCopy.sourceGroupsError);
    }
  }, []);

  useEffect(() => {
    if (!open || !sourcePostId || panelView !== "list") {
      if (!open) fetchedKeyRef.current = null;
      return;
    }
    if (fetchedKeyRef.current === sourcePostId) return;
    fetchedKeyRef.current = sourcePostId;
    void loadFirstPage(sourcePostId);
  }, [open, sourcePostId, panelView, loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (!sourcePostId || loadingMoreRef.current) return;
    const entry = getGroupUpSourceListEntry(sourcePostId);
    if (!entry?.hasMore || !entry.nextCursor) return;
    loadingMoreRef.current = true;
    try {
      const page = await listGroupUpsForSource({
        sourcePostId,
        limit: 20,
        cursor: entry.nextCursor,
      });
      setGroupUpSourceListPage(sourcePostId, page, { append: true });
    } catch {
      /* keep existing rows */
    } finally {
      loadingMoreRef.current = false;
    }
  }, [sourcePostId]);

  const handleClose = useCallback(() => {
    closeSourceGroupsOverlay();
  }, []);
  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  const composerOpen = composer != null;
  const nestedBlocking =
    socialSheetUnderneath || photoPromptOpen || composerOpen;
  const nestedBlockingRef = useRef(nestedBlocking);
  nestedBlockingRef.current = nestedBlocking;

  const clearSwipeExitTimers = useCallback(() => {
    if (swipeExitCloseTimerRef.current) {
      clearTimeout(swipeExitCloseTimerRef.current);
      swipeExitCloseTimerRef.current = null;
    }
    if (swipeExitLingerTimerRef.current) {
      clearTimeout(swipeExitLingerTimerRef.current);
      swipeExitLingerTimerRef.current = null;
    }
  }, []);

  const abortSwipeExitHold = useCallback(() => {
    swipeExitGenerationRef.current += 1;
    clearSwipeExitTimers();
    swipeExitResetTokenRef.current = null;
    setSwipeExitHold(false);
  }, [clearSwipeExitTimers]);

  // Reopen / remount: drop any stale exit hold so transform starts clean.
  useEffect(() => {
    if (!open) return;
    abortSwipeExitHold();
  }, [open, abortSwipeExitHold]);

  // Nested overlay opened mid-exit — abort hold so we do not close underneath it.
  useEffect(() => {
    if (!nestedBlocking || !swipeExitHold) return;
    abortSwipeExitHold();
  }, [nestedBlocking, swipeExitHold, abortSwipeExitHold]);

  useEffect(() => {
    return () => {
      swipeExitGenerationRef.current += 1;
      clearSwipeExitTimers();
    };
  }, [clearSwipeExitTimers]);

  const swipeBlocked = nestedBlocking || swipeExitHold;

  const handleSwipeCommit = useCallback(() => {
    if (nestedBlockingRef.current) return;
    if (swipeExitHold) return;
    // Keep portal exit transform alive through commit animation + BD delayed unmount.
    const generation = swipeExitGenerationRef.current + 1;
    swipeExitGenerationRef.current = generation;
    swipeExitResetTokenRef.current = sourcePostId ?? "none";
    setSwipeExitHold(true);
    clearSwipeExitTimers();
    swipeExitCloseTimerRef.current = setTimeout(() => {
      swipeExitCloseTimerRef.current = null;
      if (swipeExitGenerationRef.current !== generation) return;
      if (nestedBlockingRef.current) {
        swipeExitResetTokenRef.current = null;
        setSwipeExitHold(false);
        return;
      }
      handleCloseRef.current();
      swipeExitLingerTimerRef.current = setTimeout(() => {
        swipeExitLingerTimerRef.current = null;
        if (swipeExitGenerationRef.current !== generation) return;
        swipeExitResetTokenRef.current = null;
        setSwipeExitHold(false);
      }, BOTTOM_DRAWER_CLOSE_UNMOUNT_MS);
    }, OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS);
  }, [clearSwipeExitTimers, sourcePostId, swipeExitHold]);

  const swipeHookActive = open || swipeExitHold;
  const swipeResetToken = swipeExitHold
    ? swipeExitResetTokenRef.current
    : sourcePostId;

  const { panelSwipeProps, contentSwipeMotionStyle } =
    useOverlayContentSwipeDismiss({
      active: swipeHookActive,
      engageSwipe: open && !swipeBlocked,
      gestureDisabled: swipeBlocked,
      startZoneMaxXVw: 1,
      startZoneMaxPx: 10000,
      leftInsetPx: 0,
      excludeSelector: SOURCE_GROUPS_CONTENT_SWIPE_EXCLUDE_SELECTOR,
      allowButtonTargets: false,
      commitThresholdPx: 48,
      horizontalLockPx: 12,
      onSwipeCommit: handleSwipeCommit,
      // Frozen while exit hold is active so store clear does not reset transform.
      resetToken: swipeResetToken,
    });

  const overlaySwipeStyle: CSSProperties = {
    touchAction: "pan-y",
    userSelect: "none",
    WebkitUserSelect: "none",
    ...(contentSwipeMotionStyle ?? {}),
  };

  const onOverlayPointerDownCapture = (
    e: ReactPointerEvent<HTMLDivElement>
  ) => {
    // Same portal-root capture path as Group Up create / requesters.
    panelSwipeProps.onPointerDownCapture(e);
  };

  const handleCreate = () => {
    if (!sourcePostId || ownsActive) return;
    const alreadyOpen = createUnderneath;
    // Claim Create first so Groups→Create never briefly drops all obscuring claims.
    if (!alreadyOpen) {
      openGroupUpCreate(
        sourcePostId,
        overlay.sourceCaption,
        overlay.sourceSchedule
      );
    }
    closeSourceGroupsOverlay();
  };

  const handleMyGroup = () => {
    if (!sourcePostId) return;
    const alreadyOpen = manageUnderneath;
    if (!alreadyOpen) {
      openGroupUpManage(
        sourcePostId,
        overlay.sourceCaption,
        overlay.sourceSchedule
      );
    }
    closeSourceGroupsOverlay();
  };

  const handleBrowseGroups = () => {
    if (!browseEnabled || swipeExitHold) return;
    setSourceGroupsOverlayView("list");
  };

  const handleDiscover = () => {
    if (swipeExitHold) return;
    closeSourceGroupsOverlay();
    requestPeopleGroupsOpen();
    navigate(Paths.people);
  };

  const proceedRequest = useCallback(
    async (row: SourceGroupRow, draftNote?: string) => {
      if (!sourcePostId) return;
      const note = trimGroupUpRequestNote(draftNote ?? "");
      await runSourceGroupRequest({
        sourcePostId,
        row,
        note,
        reloadSourceList: (id) => {
          void loadFirstPage(id, true);
        },
      });
    },
    [sourcePostId, loadFirstPage]
  );

  const proceedWithdraw = useCallback(
    async (row: SourceGroupRow) => {
      if (!sourcePostId) return;
      await runSourceGroupWithdraw({
        sourcePostId,
        opportunityId: row.opportunity_id,
        prevRequestId: row.request_id,
        showRemovedToast: true,
      });
    },
    [sourcePostId]
  );

  const openRequestComposer = useCallback(
    (row: SourceGroupRow) => {
      if (submitFlightRef.current) return;
      if (row.viewer_state !== "none") return;
      if (row.member_count >= GROUP_ACTIVE_MEMBER_CAP) return;
      if (isSourceGroupRequestBusy(row.opportunity_id)) return;
      const context = composerContextFromRow(row, sourceCaption);
      setComposer((prev) =>
        openGroupUpRequestComposer(prev, row.opportunity_id, context)
      );
    },
    [sourceCaption]
  );

  const submitGroupUpRequest = useCallback(
    async (opportunityId: string, draft: string) => {
      if (submitFlightRef.current || !sourcePostId) return;
      const row =
        (listEntry?.rows ?? []).find((r) => r.opportunity_id === opportunityId) ??
        null;
      if (!row || row.viewer_state !== "none") return;
      submitFlightRef.current = true;
      try {
        await proceedRequest(row, draft);
        setComposer(null);
      } finally {
        submitFlightRef.current = false;
      }
    },
    [listEntry?.rows, proceedRequest, sourcePostId]
  );

  const handlePrimary = useCallback(
    async (row: SourceGroupRow) => {
      if (!ensureAuthed()) return;
      const intent = groupUpHeartIntent(row.viewer_state);

      if (intent === "open") {
        try {
          closeSourceGroupsOverlay();
          navigate(messagesConversationPath(row.conversation_id), {
            state: { from: location.pathname },
          });
        } catch {
          toast.error(socialUiCopy.sourceGroupsOpenError);
        }
        return;
      }

      if (intent === "withdraw") {
        if (photoPromptOpen || composerOpen) return;
        if (isSourceGroupRequestBusy(row.opportunity_id)) return;
        await proceedWithdraw(row);
        return;
      }

      if (row.viewer_state !== "none") return;
      if (row.member_count >= GROUP_ACTIVE_MEMBER_CAP) return;
      if (isSourceGroupRequestBusy(row.opportunity_id) || photoPromptOpen) return;
      if (composerOpen) return;

      const userId = authUserId;
      if (!userId) return;

      const profile = resolvePhotoPromptOffer(userId, "group_up_request", false);
      if (profile) {
        openPairUpPhotoPrompt({
          intentKey: `group-req:${row.opportunity_id}`,
          profileId: profile.profileId,
          userId: profile.userId,
          photos: profile.photos,
          onContinue: () => {
            openRequestComposer(row);
          },
        });
        return;
      }
      openRequestComposer(row);
    },
    [
      ensureAuthed,
      navigate,
      location.pathname,
      photoPromptOpen,
      composerOpen,
      authUserId,
      openRequestComposer,
      proceedWithdraw,
    ]
  );

  const rows = listEntry?.rows ?? [];
  const loading = Boolean(listEntry?.loading && rows.length === 0);
  const error = listEntry?.error;

  useEffect(() => {
    if (!composer) return;
    if (
      !groupUpRequestComposerStillValid(
        composer,
        rows.map((r) => ({
          opportunity_id: r.opportunity_id,
          viewer_state: r.viewer_state,
        }))
      )
    ) {
      setComposer(null);
    }
  }, [composer, rows]);

  const primaryFooterLabel = ownsActive
    ? socialUiCopy.groupMyGroup
    : socialUiCopy.groupCreate;
  const primaryFooterAction = ownsActive ? handleMyGroup : handleCreate;
  const isEntry = panelView === "entry";
  const browseCopy = sourceGroupsBrowseEntryCopy(
    sourcePostType,
    discoverableCount
  );

  /** One understated outer panel; raised inverse buttons carry the actions. */
  const entryPanelClass = [
    "mx-auto w-full max-w-[min(100%,19rem)] overflow-hidden rounded-[1.35rem]",
    "border border-black/[0.10]",
    "bg-[color-mix(in_oklab,white_86%,var(--surface))]",
    "shadow-[0_4px_18px_rgba(0,0,0,0.10)]",
    "[@supports(backdrop-filter:blur(0))]:bg-[color-mix(in_oklab,white_70%,transparent)]",
    "[@supports(backdrop-filter:blur(0))]:backdrop-blur-md",
    "app-dark:border-white/14",
    "app-dark:bg-[color-mix(in_oklab,#16161a_92%,#3f3f46)]",
    "app-dark:shadow-[0_8px_24px_rgba(0,0,0,0.42)]",
    "app-dark:[@supports(backdrop-filter:blur(0))]:bg-[color-mix(in_oklab,#121214_58%,transparent)]",
    "app-dark:[@supports(backdrop-filter:blur(0))]:backdrop-blur-md",
  ].join(" ");

  const entrySectionClass =
    "flex flex-col items-center gap-2.5 px-4 pb-4 pt-4 text-center font-[inherit]";

  const entryDescClass =
    "max-w-[16.5rem] text-[12.5px] font-medium leading-snug text-[color-mix(in_oklab,var(--text)_66%,transparent)] app-dark:text-white/65";

  const entryIconClass = "h-6 w-6 shrink-0 text-[var(--brand)]";

  const entryRaisedBtnClass = [
    "inline-flex h-11 w-full max-w-[15.5rem] items-center justify-center rounded-full px-4",
    "text-[15px] font-bold leading-none tracking-tight font-[inherit]",
    "border border-black/15",
    "bg-[#111114] text-white",
    "shadow-[0_3px_0_rgba(0,0,0,0.22),0_6px_14px_rgba(0,0,0,0.18)]",
    "outline-none transition-[transform,box-shadow,filter] duration-150",
    "hover:brightness-110",
    "motion-safe:active:translate-y-[1px]",
    "motion-safe:active:shadow-[0_1px_0_rgba(0,0,0,0.22),0_3px_8px_rgba(0,0,0,0.16)]",
    "focus-visible:ring-2 focus-visible:ring-[var(--brand)] focus-visible:ring-offset-2",
    "focus-visible:ring-offset-transparent",
    "app-dark:border-white/25",
    "app-dark:bg-[#f7f7f8] app-dark:text-neutral-950",
    "app-dark:shadow-[0_3px_0_rgba(0,0,0,0.35),0_8px_16px_rgba(0,0,0,0.35)]",
    "disabled:cursor-not-allowed",
    "disabled:hover:brightness-100",
    "disabled:motion-safe:active:translate-y-0",
    "disabled:border-black/10",
    "disabled:bg-[#2a2a2e] disabled:text-white/88",
    "disabled:shadow-[0_1px_0_rgba(0,0,0,0.18),0_2px_6px_rgba(0,0,0,0.12)]",
    "app-dark:disabled:border-white/12",
    "app-dark:disabled:bg-[#2e2e32] app-dark:disabled:text-white/86",
    "app-dark:disabled:shadow-[0_1px_0_rgba(0,0,0,0.4),0_2px_8px_rgba(0,0,0,0.28)]",
  ].join(" ");

  return (
    <>
    <BottomDrawer
      open={open}
      onClose={() => {
        if (swipeExitHold || composerOpen) return;
        handleClose();
      }}
      overlayStyle={overlaySwipeStyle}
      onOverlayPointerDownCapture={onOverlayPointerDownCapture}
      maxHeight="100dvh"
      portalClassName={SOCIAL_OVERLAY_LAYER.browseOrNote}
      transparentSheet
      backdropVariant="strong"
      bodyScrollable={false}
      showCloseButton={false}
      disableBodyScrollLock={socialSheetUnderneath || composerOpen}
      contentClassName="p-0"
    >
      {/*
        Transparent chrome over BottomDrawer strong backdrop = one continuous frost.
        Height accounts for drawer bottom pad so the floating capsule is never clipped.
      */}
      <div
        className="relative flex w-full flex-col overflow-hidden bg-transparent"
        style={{
          height: `calc(100dvh - (${SHEET_BOTTOM_PAD}))`,
          maxHeight: `calc(100dvh - (${SHEET_BOTTOM_PAD}))`,
        }}
        onPointerDown={(e) => e.stopPropagation()}
        data-source-groups-overlay="v7-unified-frost"
        data-source-groups-frost-surface="drawer-backdrop"
        data-source-groups-clip-fix="sheet-pad-aware-height"
        data-source-groups-swipe-panel
        data-source-groups-panel-view={panelView}
      >
        {/* Status / notch protect only — must not form an opaque band */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[min(18vh,6.5rem)]"
          style={headerStatusWashStyle}
          aria-hidden
          data-source-groups-top-gradient
        />

        {!isEntry ? (
          <header
            className="relative z-[2] mx-auto w-full max-w-lg shrink-0 px-3 pb-1"
            style={{
              paddingTop:
                "max(0.5rem, calc(var(--safe-area-top-layout) + 0.35rem))",
            }}
          >
            <div className="flex min-h-8 w-full items-center justify-center">
              <p className="text-center text-[13px] font-semibold tracking-tight text-white/90">
                {entryCopy.listTitle}
              </p>
            </div>
          </header>
        ) : null}

        <div className="relative z-0 min-h-0 w-full flex-1 bg-transparent">
          {isEntry ? (
            <div
              className={[
                "absolute inset-0 flex flex-col items-center justify-end",
                "overflow-x-hidden overflow-y-auto overscroll-contain bg-transparent px-4",
                /* Sit above the centered X footer — thumb-friendly, not mid-screen. */
                "pb-3 pt-[max(1rem,calc(var(--safe-area-top-layout)+0.5rem))]",
              ].join(" ")}
              data-source-groups-entry
              data-source-groups-entry-anchor="above-close"
            >
              <div
                className={entryPanelClass}
                data-source-groups-entry-panel
                data-source-groups-entry-stack
              >
                <section
                  className={entrySectionClass}
                  data-source-groups-entry-section="create"
                >
                  <PiPlusBold className={entryIconClass} aria-hidden />
                  <p className={entryDescClass}>
                    {entryCopy.createDescription}
                  </p>
                  <button
                    type="button"
                    onClick={handleCreate}
                    disabled={ownsActive || swipeExitHold}
                    className={entryRaisedBtnClass}
                    data-source-groups-entry-create
                    data-source-groups-entry-btn="create"
                  >
                    {entryCopy.createTitle}
                  </button>
                </section>

                <div
                  className="mx-4 h-px bg-black/[0.08] app-dark:bg-white/10"
                  aria-hidden
                  data-source-groups-entry-divider
                />

                <section
                  className={entrySectionClass}
                  data-source-groups-entry-section="browse"
                >
                  <PiUsersThreeBold
                    className={`${entryIconClass} opacity-90`}
                    aria-hidden
                  />
                  <p
                    className={entryDescClass}
                    data-source-groups-entry-browse-desc={
                      browseCopy.empty ? "empty" : "available"
                    }
                  >
                    {browseCopy.description}
                  </p>
                  <button
                    type="button"
                    onClick={handleBrowseGroups}
                    disabled={!browseEnabled || swipeExitHold}
                    aria-disabled={!browseEnabled || swipeExitHold}
                    className={entryRaisedBtnClass}
                    data-source-groups-entry-browse
                    data-source-groups-entry-browse-enabled={
                      browseEnabled ? "true" : "false"
                    }
                    data-source-groups-entry-btn="browse"
                  >
                    {browseCopy.buttonLabel}
                  </button>
                </section>
              </div>
            </div>
          ) : (
            <div
              className={[
                "absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y bg-transparent",
                "[-webkit-overflow-scrolling:touch]",
              ].join(" ")}
              style={{ touchAction: "pan-y" }}
              data-source-groups-card-scroll
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 96) {
                  void loadMore();
                }
              }}
            >
              <div className="mx-auto w-full max-w-lg">
                {loading ? (
                  <div aria-busy>
                    <SourceGroupsRailSkeleton />
                  </div>
                ) : error && rows.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
                    <p className="text-sm text-white/75">
                      {socialUiCopy.sourceGroupsError}
                    </p>
                    {sourcePostId ? (
                      <button
                        type="button"
                        className="rounded-full border border-white/25 px-3 py-1.5 text-[12px] font-semibold text-white/85"
                        onClick={() => void loadFirstPage(sourcePostId, true)}
                      >
                        Try again
                      </button>
                    ) : null}
                  </div>
                ) : rows.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-sm text-white/75">
                      {entryCopy.seeEmpty}
                    </p>
                  </div>
                ) : (
                  <SourceGroupsRail
                    rows={rows}
                    occursLabelFor={occursLabelFor}
                    sourceCaption={sourceCaption}
                    busyId={null}
                    onPrimary={(row) => void handlePrimary(row)}
                    onSeePost={() => {
                      handleClose();
                    }}
                    onOpenCreatorProfile={(row) => {
                      const key = resolveGroupHostProfileOpenKey(row);
                      if (!key) return;
                      handleClose();
                      navigate(profileByUsername(key), {
                        state: { from: location.pathname },
                      });
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Entry: centered X. List: [X] [Create/My group] [Discover]. */}
        <footer
          className="relative z-[2] shrink-0 bg-transparent px-3 pb-2 pt-2.5 sm:px-4"
          data-source-groups-footer
          data-source-groups-footer-mode={isEntry ? "entry" : "list"}
        >
          <div
            className={[
              "mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-full p-1.5",
              "max-[360px]:gap-1 max-[360px]:p-1",
              "border border-black/[0.12]",
              "bg-[color-mix(in_oklab,var(--surface)_94%,var(--text)_6%)]",
              "app-dark:border-white/12",
              "app-dark:bg-[color-mix(in_oklab,var(--surface-2)_86%,#0a0a0b)]",
            ].join(" ")}
            data-source-groups-nav-capsule
            data-source-groups-capsule-edge="subtle"
          >
            <button
              type="button"
              aria-label="Close"
              title="Close"
              disabled={swipeExitHold}
              onClick={() => {
                if (swipeExitHold) return;
                handleClose();
              }}
              className={[
                "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                "bg-[color-mix(in_oklab,var(--text)_12%,transparent)]",
                "text-[var(--text)]",
                "app-dark:bg-white/14 app-dark:text-white",
                "motion-safe:active:opacity-70",
                "disabled:opacity-40",
              ].join(" ")}
              data-source-groups-close
            >
              <PiX className="h-[18px] w-[18px]" aria-hidden />
            </button>

            {!isEntry ? (
              <>
                <button
                  type="button"
                  onClick={primaryFooterAction}
                  className={[
                    "inline-flex h-9 shrink-0 items-center justify-center rounded-full",
                    "border border-[color-mix(in_oklab,var(--brand-ink)_12%,transparent)]",
                    "bg-[var(--brand)] text-[var(--brand-ink)]",
                    "px-3.5 text-xs font-semibold leading-none tracking-tight",
                    "max-[360px]:px-3 max-[360px]:text-[11px] sm:px-4 sm:text-[13px]",
                    "motion-safe:active:opacity-90",
                  ].join(" ")}
                  data-source-groups-primary
                  data-source-groups-create-flat="true"
                  data-source-groups-create={ownsActive ? undefined : "true"}
                  data-source-groups-my-group={ownsActive ? "true" : undefined}
                >
                  {primaryFooterLabel}
                </button>

                <button
                  type="button"
                  aria-label="Discover groups"
                  title="Discover groups"
                  disabled={swipeExitHold}
                  onClick={handleDiscover}
                  className={[
                    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                    "bg-[color-mix(in_oklab,var(--text)_12%,transparent)]",
                    "text-[var(--text)]",
                    "app-dark:bg-white/14 app-dark:text-white",
                    "motion-safe:active:opacity-70",
                    "disabled:opacity-40",
                  ].join(" ")}
                  data-source-groups-discover
                >
                  <PiCompassBold className="h-[18px] w-[18px]" aria-hidden />
                </button>
              </>
            ) : null}
          </div>
        </footer>
      </div>
    </BottomDrawer>

    {composer ? (
      <GroupUpRequestNoteComposer
        open
        draft={composer.draft}
        busy={isSourceGroupRequestBusy(composer.opportunityId)}
        context={{
          identitySource: composer.identitySource,
          caption: composer.caption,
          scheduleLabel: composer.scheduleLabel,
          scheduleLabelKind: composer.scheduleLabelKind,
          feedNeutralEchoSeed: composer.feedNeutralEchoSeed,
        }}
        onDraftChange={(value) => {
          setComposer((prev) => (prev ? { ...prev, draft: value } : prev));
        }}
        onCancel={() => {
          if (submitFlightRef.current) return;
          setComposer(null);
          emitGroupUpComposerToast("cancel", {
            info: (message) => {
              toast(message);
            },
          });
        }}
        onDismiss={() => {
          if (submitFlightRef.current) return;
          setComposer(null);
        }}
        onSubmit={(draft) => {
          void submitGroupUpRequest(composer.opportunityId, draft);
        }}
      />
    ) : null}
    </>
  );
}
