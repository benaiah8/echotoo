/**
 * Open Plans People deck body: carousel + I'm down / Withdraw.
 * Mounted only when activeScope === open_plans.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import toast from "react-hot-toast";
import {
  requestOpenPlan,
  withdrawOpenPlanRequest,
} from "../../api/services/openPlans";
import {
  ensureOpenPlanPhotoParticipation,
  recoverOpenPlanPhotoRequiredError,
} from "../../lib/openPlanPhotoParticipationGate";
import {
  isPairUpPhotoPromptOpen,
  subscribePairUpPhotoPrompt,
} from "../../lib/pairUpPhotoPromptStore";
import type { UseOpenPlanCandidatesResult } from "../../hooks/useOpenPlanCandidates";
import { useCreateChooser } from "../../context/CreateChooserContext";
import PeopleDeckEmptyCard from "../../components/people/PeopleDeckEmptyCard";
import PeopleFilteredEmptyPanel, {
  PeopleFilteredEndFooter,
} from "../../components/people/PeopleFilteredEmptyPanel";
import { shouldShowPeopleFilteredEnd } from "../../lib/people/peopleFilteredEnd";
import type { MatchDeckScopeSnapshot } from "../../lib/matchDeckSession";
import {
  PEOPLE_DECK_PREFETCH_REMAINING,
  indexOfOpportunity,
  isTrueCaughtUpState,
  resolveNearestOpportunityId,
  shouldLoadMoreForEmptyWindow,
} from "../../lib/people/matchDeckNavigation";
import {
  firstUnseenOpportunityId,
  getPairUpSeenOpportunityIdSet,
} from "../../lib/people/peoplePairUpSeenHistory";
import {
  PEOPLE_DISCOVER_FEED_ROW_DIVIDER_HIDE_CLASS,
  discoverPersonUsesPhotoFrame,
  peopleFeedContentBottomPad,
  peopleFeedContentTopPad,
} from "../../lib/people/peopleFeedLayout";
import {
  applyPlanScrollAnchor,
  estimatePlanCardHeight,
  planAnchorScrollDelta,
  planSpacerHeights,
  invalidatePlanHeightsForWidth,
  rememberPlanHeight,
  selectPlanMountRange,
  stabilizePlanOrder,
  type PlanHeightEntry,
} from "../../lib/people/openPlanFeedWindow";
import {
  PEOPLE_OPEN_PLANS_SCROLL_KEY,
  clearPeopleFeedScroll,
  readPeopleFeedScroll,
} from "../../lib/people/peopleFeedScrollMemory";
import {
  isPeopleDeckSeenBootstrapReady,
  markLocalPeopleDeckSeenAndEnqueue,
} from "../../lib/people/peopleDeckSeenSync";
import type { OpenPlanCandidate } from "../../lib/people/types";
import {
  openPlanComposerIdentitySource,
  openPlanFeedIdentitySource,
} from "../../lib/people/openPlanFeedIdentity";
import type { ProfileIdentityMediaSource } from "../../lib/profileIdentityMedia";
import PeopleFeedList from "../../components/people/PeopleFeedList";
import PeopleOpenPlanFeedCard from "../../components/people/PeopleOpenPlanFeedCard";
import PeoplePlansGroupsFeedSkeleton from "../../components/people/PeoplePlansGroupsFeedSkeleton";
import { PEOPLE_GROUPS_BROWSE_TOGGLE_CLEARANCE_PX } from "../../components/people/PeopleGroupsBrowseToggle";
import { useTabActive } from "../../router/PersistentTabContainer.new";
import OpenPlanRequestNoteComposer, {
  classifyOpenPlanRequestStatus,
  emitOpenPlanComposerToast,
  openOpenPlanRequestComposer,
  openPlanHeartIntent,
  openPlanRequestComposerStillValid,
  runOpenPlanRequestSubmit,
  type OpenPlanRequestComposerContext,
  type OpenPlanRequestComposerState,
} from "../../components/people/OpenPlanRequestNoteComposer";
import { peopleUiCopy } from "./peopleUiCopy";
import { resolveOpenPlanShellActionState } from "./peopleShellPrimaryAction";
import type { PeopleShellPrimaryAction } from "./peopleShellPrimaryAction";
import { formatOpenPlanSchedule } from "../../lib/openPlanSchedule";
import { getPostScheduleLabel } from "../../lib/postScheduleLabel";
import {
  peopleDebugBumpRender,
  peopleDebugRecord,
  peopleDebugSetContext,
} from "../../lib/people/peopleDeckDebug";

const secondaryControlClass = [
  "flex min-h-11 min-w-[7.5rem] items-center justify-center rounded-full px-4",
  "border border-[var(--text)]/18",
  "bg-[color-mix(in_oklab,var(--surface)_86%,transparent)] text-[var(--text)]",
  "text-[13px] font-semibold",
  "transition active:scale-[0.94]",
  "disabled:pointer-events-none disabled:opacity-40",
].join(" ");

function identitySourceFor(row: OpenPlanCandidate): ProfileIdentityMediaSource {
  return openPlanFeedIdentitySource({
    profile_photos: row.profile_photos,
    echo_preset: row.echo_preset,
    avatar_url: row.avatar_url,
    display_name: row.display_name,
  });
}

function composerIdentityFor(row: OpenPlanCandidate): ProfileIdentityMediaSource {
  return openPlanComposerIdentitySource({
    profile_photos: row.profile_photos,
    echo_preset: row.echo_preset,
    avatar_url: row.avatar_url,
    display_name: row.display_name,
  });
}

/** Privacy-safe composer snapshot — never includes a host display name. */
function composerContextFromRow(
  row: OpenPlanCandidate
): OpenPlanRequestComposerContext {
  const scheduleLabel = row.occurs_at
    ? formatOpenPlanSchedule(
        row.occurs_at,
        row.occurs_time_explicit !== false
      ) || null
    : null;
  const scheduleLabelKind = row.occurs_at
    ? getPostScheduleLabel({
        type: "hangout",
        createdAt: row.occurs_at,
        selectedDates: [row.occurs_at],
      }).kind
    : null;
  return {
    identitySource: composerIdentityFor(row),
    caption: row.source_caption?.trim() || null,
    scheduleLabel,
    scheduleLabelKind,
    feedNeutralEchoSeed: row.opportunity_id,
  };
}

export default function OpenPlanDeckBody({
  deck,
  scopeSnap,
  patchScope,
  onRemoveCandidate,
  onPrimaryActionChange,
  authUserId = null,
  seenEpoch = 0,
  onSeenMarked,
  scrollResetKey = "",
  dateFilterActive = false,
  onClearDateFilter,
}: {
  deck: UseOpenPlanCandidatesResult;
  scopeSnap: MatchDeckScopeSnapshot;
  patchScope: (patch: Partial<MatchDeckScopeSnapshot>) => void;
  /** Single shared removal path: hook remove + removedIds. */
  onRemoveCandidate: (opportunityId: string) => void;
  onPrimaryActionChange?: (action: PeopleShellPrimaryAction | null) => void;
  authUserId?: string | null;
  /** Shared People deck seen-history epoch (bumps on mark). */
  seenEpoch?: number;
  onSeenMarked?: () => void;
  scrollResetKey?: string;
  dateFilterActive?: boolean;
  onClearDateFilter?: () => void;
}) {
  peopleDebugBumpRender("openPlanDeckBody");

  /** SUSPEND: pause automatic pagination while People is hidden (Discover Step A). */
  const isPeopleTabVisible = useTabActive("people");

  const {
    candidates,
    hasMore,
    loading,
    isValidating,
    error,
    hasLoaded,
    refresh,
    loadMore,
    patchRequestStatus,
  } = deck;

  const { enterCreateAsDefaultPost } = useCreateChooser();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [composer, setComposer] = useState<OpenPlanRequestComposerState | null>(
    null
  );
  const submitFlightRef = useRef(false);
  const loadMoreInFlightRef = useRef(false);
  const [loadMoreInFlight, setLoadMoreInFlight] = useState(false);
  const lastValidIndexRef = useRef(0);
  const orderedIdsRef = useRef<string[]>([]);
  const scopeSnapRef = useRef(scopeSnap);
  scopeSnapRef.current = scopeSnap;
  const removedIds = useMemo(
    () => new Set(scopeSnap.removedIds),
    [scopeSnap.removedIds]
  );
  const visitedIds = useMemo(
    () => new Set(scopeSnap.visitedIds),
    [scopeSnap.visitedIds]
  );
  const plansSeenIds = useMemo(() => {
    void seenEpoch;
    if (!authUserId) return new Set<string>();
    return getPairUpSeenOpportunityIdSet(authUserId, "open_plans");
  }, [authUserId, seenEpoch]);
  const photoIndexById = scopeSnap.photoIndexById;

  const sourceRows = useMemo(() => {
    const ordered: OpenPlanCandidate[] = [];
    const seen = new Set<string>();
    for (const row of candidates) {
      const id = row.opportunity_id;
      if (!id || removedIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      ordered.push(row);
    }
    orderedIdsRef.current = ordered.map((row) => row.opportunity_id);
    return ordered;
  }, [candidates, removedIds]);

  const deckRows = useMemo(() => {
    const byId = new Map(sourceRows.map((row) => [row.opportunity_id, row]));
    const active = scopeSnap.activeOrderedIds;
    if (active.length === 0) return sourceRows;
    const rows: OpenPlanCandidate[] = [];
    for (const id of active) {
      const row = byId.get(id);
      if (row) rows.push(row);
    }
    return rows;
  }, [scopeSnap.activeOrderedIds, sourceRows]);

  const foundIndex = indexOfOpportunity(
    deckRows,
    scopeSnap.currentOpportunityId
  );
  if (foundIndex >= 0) {
    lastValidIndexRef.current = foundIndex;
  }
  const index =
    foundIndex >= 0
      ? foundIndex
      : scopeSnap.currentOpportunityId == null
        ? 0
        : lastValidIndexRef.current;
  const current = foundIndex >= 0 ? deckRows[foundIndex] : null;
  const photoPromptOpen = useSyncExternalStore(
    subscribePairUpPhotoPrompt,
    isPairUpPhotoPromptOpen,
  );
  const controlsLocked = busyId != null || photoPromptOpen;

  useEffect(() => {
    if (!composer || submitFlightRef.current) return;
    if (!openPlanRequestComposerStillValid(composer, deckRows)) {
      setComposer(null);
    }
  }, [composer, deckRows]);

  const prevOpenPlanDebugRef = useRef({
    index,
    currentOpportunityId: scopeSnap.currentOpportunityId,
  });

  useEffect(() => {
    peopleDebugRecord("deck:mount", { deck: "openPlanDeckBody" });
    peopleDebugSetContext({ mode: "open_plans", deck: "openPlanDeckBody" });
    return () => {
      peopleDebugRecord("deck:unmount", { deck: "openPlanDeckBody" });
    };
  }, []);

  useEffect(() => {
    const prev = prevOpenPlanDebugRef.current;
    if (prev.index !== index) {
      peopleDebugRecord("deck:index", {
        from: prev.index,
        to: index,
        deckRowsLen: deckRows.length,
        deck: "openPlanDeckBody",
      });
    }
    if (prev.currentOpportunityId !== scopeSnap.currentOpportunityId) {
      peopleDebugRecord("deck:currentOpportunityId", {
        from: prev.currentOpportunityId?.slice(0, 8) ?? null,
        to: scopeSnap.currentOpportunityId?.slice(0, 8) ?? null,
        index,
        deck: "openPlanDeckBody",
      });
    }
    prevOpenPlanDebugRef.current = {
      index,
      currentOpportunityId: scopeSnap.currentOpportunityId,
    };
  }, [index, scopeSnap.currentOpportunityId, deckRows.length]);

  useEffect(() => {
    const eligibleIds = new Set(sourceRows.map((row) => row.opportunity_id));
    const snap = scopeSnapRef.current;
    const preOrder =
      snap.activeOrderedIds.length > 0
        ? snap.activeOrderedIds
        : orderedIdsRef.current;

    if (
      authUserId &&
      snap.activeOrderedIds.length === 0 &&
      !isPeopleDeckSeenBootstrapReady(authUserId, "open_plans")
    ) {
      return;
    }

    const eligibleOrdered = sourceRows
      .map((row) => row.opportunity_id)
      .filter(Boolean);
    const nextActive = stabilizePlanOrder(
      snap.activeOrderedIds,
      eligibleOrdered,
      plansSeenIds
    );

    let nextCurrent = snap.currentOpportunityId;
    if (nextCurrent && !eligibleIds.has(nextCurrent)) {
      nextCurrent = resolveNearestOpportunityId(
        preOrder,
        eligibleIds,
        nextCurrent
      );
    } else if (nextCurrent == null && nextActive.length > 0) {
      nextCurrent =
        snap.activeOrderedIds.length === 0
          ? firstUnseenOpportunityId(nextActive, plansSeenIds)
          : (nextActive[0] ?? null);
    }

    const activeChanged =
      nextActive.length !== snap.activeOrderedIds.length ||
      nextActive.some((id, i) => id !== snap.activeOrderedIds[i]);
    const currentChanged = nextCurrent !== snap.currentOpportunityId;
    if (!activeChanged && !currentChanged) {
      return;
    }

    patchScope({
      ...(activeChanged ? { activeOrderedIds: nextActive } : {}),
      ...(currentChanged ? { currentOpportunityId: nextCurrent } : {}),
    });
  }, [authUserId, patchScope, plansSeenIds, seenEpoch, sourceRows]);

  useEffect(() => {
    const id =
      foundIndex >= 0
        ? deckRows[foundIndex]?.opportunity_id
        : scopeSnap.currentOpportunityId;
    if (!id || visitedIds.has(id)) return;
    patchScope({ visitedIds: [...scopeSnap.visitedIds, id] });
  }, [
    deckRows,
    foundIndex,
    patchScope,
    scopeSnap.currentOpportunityId,
    scopeSnap.visitedIds,
    visitedIds,
  ]);

  useEffect(() => {
    if (!isPeopleTabVisible) return;
    if (deckRows.length === 0) return;
    const remaining = deckRows.length - index - 1;
    const emptyNeedsPage = shouldLoadMoreForEmptyWindow({
      visibleCount: deckRows.length,
      hasMore,
      loadMoreInFlight,
    });
    const allLoadedSeen =
      deckRows.length > 0 &&
      deckRows.every((row) => plansSeenIds.has(row.opportunity_id));
    if (
      loadMoreInFlight ||
      !hasMore ||
      (!emptyNeedsPage &&
        remaining > PEOPLE_DECK_PREFETCH_REMAINING &&
        !allLoadedSeen)
    ) {
      return;
    }
    peopleDebugRecord("deck:prefetchTrigger", {
      remaining,
      index,
      deckRowsLen: deckRows.length,
      deck: "openPlanDeckBody",
      emptyNeedsPage,
      allLoadedSeen,
    });
    loadMoreInFlightRef.current = true;
    setLoadMoreInFlight(true);
    void loadMore()
      .catch(() => {})
      .finally(() => {
        loadMoreInFlightRef.current = false;
        setLoadMoreInFlight(false);
      });
  }, [
    deckRows,
    hasMore,
    index,
    isPeopleTabVisible,
    loadMore,
    loadMoreInFlight,
    plansSeenIds,
  ]);

  const setPhotoIndexFor = useCallback(
    (opportunityId: string, nextIndex: number) => {
      patchScope({
        photoIndexById: {
          ...photoIndexById,
          [opportunityId]: nextIndex,
        },
      });
    },
    [patchScope, photoIndexById]
  );

  const openRequestComposer = useCallback(
    (opportunityId: string) => {
      if (submitFlightRef.current) return;
      const row = deckRows.find((r) => r.opportunity_id === opportunityId);
      if (!row) return;
      const context = composerContextFromRow(row);
      setComposer((prev) =>
        openOpenPlanRequestComposer(prev, opportunityId, context)
      );
    },
    [deckRows]
  );

  const submitOpenPlanRequest = useCallback(
    async (id: string, draft: string) => {
      const userId = authUserId;
      if (!userId) return;
      if (
        !ensureOpenPlanPhotoParticipation({
          userId,
          intentKey: `open-plan-request:${id}`,
        })
      ) {
        /* Keep composer/draft; deliberate Request again after photo. */
        return;
      }
      const outcome = await runOpenPlanRequestSubmit({
        flight: submitFlightRef,
        opportunityId: id,
        draft,
        request: (id, options) =>
          requestOpenPlan(id, {
            identityVisibleToHost: true,
            note: options.note,
          }),
        onStart: () => setBusyId(id),
      });
      if (outcome.status === "skipped") return;
      try {
        const toastCopy = {
          accepted: peopleUiCopy.openPlansAlreadyAccepted,
          error: peopleUiCopy.openPlansRequestError,
        };
        const notify = {
          info: (message: string) => {
            toast(message);
          },
          accepted: (message: string) => {
            toast(message);
          },
          error: (message: string) => {
            toast.error(message);
          },
        };
        if (outcome.status === "error") {
          if (
            recoverOpenPlanPhotoRequiredError(outcome.error, {
              userId,
              intentKey: `open-plan-request:${id}`,
            })
          ) {
            /* Preserve composer + card; no stale removal. */
            return;
          }
          emitOpenPlanComposerToast("error", notify, toastCopy);
          return;
        }
        const status = String(outcome.result.status ?? "");
        const kind = classifyOpenPlanRequestStatus(status);
        if (kind === "pending") {
          patchRequestStatus(id, "pending");
          emitOpenPlanComposerToast("pending", notify, toastCopy);
        } else if (kind === "accepted") {
          onRemoveCandidate(id);
          emitOpenPlanComposerToast("accepted", notify, toastCopy);
        } else {
          onRemoveCandidate(id);
          void refresh();
          emitOpenPlanComposerToast("refresh", notify, toastCopy);
        }
        setComposer(null);
      } finally {
        setBusyId(null);
      }
    },
    [authUserId, onRemoveCandidate, patchRequestStatus, refresh]
  );

  const handleImDown = useCallback(() => {
    if (!current || controlsLocked) return;
    if (current.my_request_status === "pending") return;
    const userId = authUserId;
    if (!userId) return;
    const id = current.opportunity_id;
    if (
      !ensureOpenPlanPhotoParticipation({
        userId,
        intentKey: `open-plan-request:${id}`,
      })
    ) {
      /* Required prompt; card/scroll retained. Deliberate I'm down again. */
      return;
    }
    openRequestComposer(id);
  }, [authUserId, controlsLocked, current, openRequestComposer]);

  const handleWithdraw = useCallback(async () => {
    if (!current || controlsLocked) return;
    if (current.my_request_status !== "pending") return;
    const id = current.opportunity_id;
    setBusyId(id);
    try {
      const request = await withdrawOpenPlanRequest(id);
      const status = String(request.status ?? "");
      if (status === "closed") {
        onRemoveCandidate(id);
      } else if (status === "withdrawn") {
        patchRequestStatus(id, null);
      } else {
        void refresh();
      }
    } catch {
      toast.error(peopleUiCopy.openPlansWithdrawError);
    } finally {
      setBusyId(null);
    }
  }, [
    controlsLocked,
    current,
    onRemoveCandidate,
    patchRequestStatus,
    refresh,
  ]);

  const pending = current?.my_request_status === "pending";
  const actionBusy = busyId === current?.opportunity_id;

  useEffect(() => {
    if (!onPrimaryActionChange) return;
    const state = resolveOpenPlanShellActionState({
      hasCurrent: Boolean(current),
      pending: Boolean(pending),
    });
    if (state.labelKey === "none") {
      onPrimaryActionChange({
        label: peopleUiCopy.openPlansImDown,
        onPress: () => {},
        disabled: true,
        tone: "muted",
        icon: state.icon,
      });
    } else if (state.labelKey === "withdraw") {
      onPrimaryActionChange({
        label: peopleUiCopy.openPlansWithdraw,
        onPress: () => {
          void handleWithdraw();
        },
        disabled: actionBusy,
        busy: actionBusy,
        tone: state.tone,
        icon: state.icon,
      });
    } else {
      onPrimaryActionChange({
        label: peopleUiCopy.openPlansImDown,
        onPress: () => {
          void handleImDown();
        },
        disabled: !current || actionBusy,
        busy: actionBusy,
        tone: state.tone,
        icon: state.icon,
      });
    }
  }, [
    actionBusy,
    current,
    handleImDown,
    handleWithdraw,
    onPrimaryActionChange,
    pending,
  ]);

  useEffect(() => {
    return () => onPrimaryActionChange?.(null);
  }, [onPrimaryActionChange]);

  const listTopChromePad = `calc(${peopleFeedContentTopPad()} + ${PEOPLE_GROUPS_BROWSE_TOGGLE_CLEARANCE_PX}px)`;
  const frameRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef<Map<string, PlanHeightEntry>>(new Map());
  const [measureTick, setMeasureTick] = useState(0);
  const [mountRange, setMountRange] = useState({ start: 0, end: 0, overage: 0 });
  const mountRangeRef = useRef(mountRange);
  mountRangeRef.current = mountRange;
  const topSpacerRef = useRef(0);
  const heightBaselineRef = useRef<number[] | null>(null);
  const baselineIdentityRef = useRef<string | null>(null);
  const maxOverageRef = useRef(0);
  const viewerRef = useRef(authUserId);
  const previousViewerRef = useRef(authUserId);
  if (viewerRef.current !== authUserId) {
    viewerRef.current = authUserId;
    heightsRef.current.clear();
    heightBaselineRef.current = null;
    baselineIdentityRef.current = null;
  }
  useLayoutEffect(() => {
    if (!previousViewerRef.current || previousViewerRef.current === authUserId) {
      previousViewerRef.current = authUserId;
      return;
    }
    previousViewerRef.current = authUserId;
    clearPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY);
    const scroller = frameRef.current?.closest("[data-people-feed-list]");
    if (scroller instanceof HTMLElement && scroller.scrollTop !== 0) {
      scroller.scrollTop = 0;
    }
  }, [authUserId]);
  const deckRowsRef = useRef(deckRows);
  deckRowsRef.current = deckRows;
  const foundIndexRef = useRef(foundIndex);
  foundIndexRef.current = foundIndex;

  const cardHeights = useMemo(() => {
    void measureTick;
    const viewport =
      typeof window !== "undefined" ? window.innerHeight : 800;
    const width =
      frameRef.current?.clientWidth ||
      (typeof window !== "undefined" ? window.innerWidth : 360);
    return deckRows.map((row) => {
      const measured = heightsRef.current.get(row.opportunity_id);
      if (measured && Math.abs(measured.width - width) <= 2) return measured.height;
      return estimatePlanCardHeight({
        kind: discoverPersonUsesPhotoFrame(identitySourceFor(row))
          ? "photo"
          : "echo",
        contentWidth: Math.max(1, width),
        viewportHeight: viewport,
      });
    });
  }, [deckRows, measureTick]);
  const cardHeightsRef = useRef(cardHeights);
  cardHeightsRef.current = cardHeights;

  useEffect(() => {
    heightsRef.current.clear();
    heightBaselineRef.current = null;
    baselineIdentityRef.current = null;
    maxOverageRef.current = 0;
    setMeasureTick((tick) => tick + 1);
  }, [authUserId, scrollResetKey]);

  const publishRange = useCallback(
    (next: { start: number; end: number; overage: number }) => {
      if (next.overage > maxOverageRef.current) {
        maxOverageRef.current = next.overage;
      }
      setMountRange((prev) =>
        prev.start === next.start &&
        prev.end === next.end &&
        prev.overage === next.overage
          ? prev
          : next
      );
    },
    []
  );

  useEffect(() => {
    const scroller = frameRef.current?.closest("[data-people-feed-list]");
    const viewport =
      scroller instanceof HTMLElement && scroller.clientHeight > 0
        ? scroller.clientHeight
        : typeof window !== "undefined"
          ? window.innerHeight
          : 800;
    const saved = readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY) ?? 0;
    const live =
      scroller instanceof HTMLElement && scroller.clientHeight > 0
        ? scroller.scrollTop
        : saved;
    // Before PeopleFeedList restores, scrollTop is still 0. Keep the saved
    // window so that restore can land inside a tall enough list.
    const scrollTop = saved > 1 && live <= 1 ? saved : live;
    const next = selectPlanMountRange({
      heights: cardHeights,
      scrollTop,
      viewportHeight: viewport,
      focusIndex: foundIndex,
      previous:
        mountRangeRef.current.end > mountRangeRef.current.start
          ? mountRangeRef.current
          : null,
    });
    publishRange(next);
  }, [cardHeights, foundIndex, publishRange]);

  useEffect(() => {
    const frame = frameRef.current;
    const scroller = frame?.closest("[data-people-feed-list]");
    if (!(scroller instanceof HTMLElement) || !frame) return;
    let raf = 0;
    let last = scroller.scrollTop;
    const onScroll = () => {
      if (raf !== 0) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const top = scroller.scrollTop;
        const velocity = top - last;
        last = top;
        const rootRect = scroller.getBoundingClientRect();
        const visible: number[] = [];
        const rows = deckRowsRef.current;
        frame
          .querySelectorAll<HTMLElement>("[data-people-feed-opportunity]")
          .forEach((el) => {
            const id = el.dataset.peopleFeedOpportunity;
            const index = rows.findIndex((row) => row.opportunity_id === id);
            if (index < 0) return;
            const rect = el.getBoundingClientRect();
            if (rect.bottom > rootRect.top && rect.top < rootRect.bottom) {
              visible.push(index);
            }
          });
        publishRange(
          selectPlanMountRange({
            heights: cardHeightsRef.current,
            scrollTop: top,
            viewportHeight: scroller.clientHeight || 1,
            velocityPx: velocity,
            visibleIndexes: visible,
            focusIndex: foundIndexRef.current,
            previous: mountRangeRef.current,
          })
        );
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (raf !== 0) window.cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [deckRows.length, publishRange]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const invalidateWidth = (width: number) =>
      invalidatePlanHeightsForWidth(heightsRef.current, width) > 0;
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const el = entry.target;
        if (!(el instanceof HTMLElement)) continue;
        if (el === frame) {
          const width = Math.round(el.clientWidth);
          if (invalidateWidth(width)) changed = true;
          continue;
        }
        const id = el.dataset.peopleFeedOpportunity;
        if (!id) continue;
        const height = el.offsetHeight;
        const width = el.offsetWidth;
        if (!rememberPlanHeight(heightsRef.current, id, height, width)) continue;
        changed = true;
      }
      if (changed) setMeasureTick((tick) => tick + 1);
    });
    observer.observe(frame);
    frame
      .querySelectorAll<HTMLElement>("[data-people-feed-opportunity]")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [mountRange.start, mountRange.end, deckRows.length]);

  const savedScroll = readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY) ?? 0;
  const effectiveRange =
    mountRange.end > mountRange.start || deckRows.length === 0
      ? mountRange
      : selectPlanMountRange({
          heights: cardHeights,
          scrollTop: savedScroll,
          viewportHeight:
            typeof window !== "undefined" ? window.innerHeight : 800,
          focusIndex: foundIndex,
        });
  const spacers = planSpacerHeights(
    cardHeights,
    effectiveRange.start,
    effectiveRange.end
  );
  const mountedRows = deckRows.slice(effectiveRange.start, effectiveRange.end);

  const layoutIdentity = `${authUserId ?? ""}:${scrollResetKey}`;
  useLayoutEffect(() => {
    const anchor = foundIndex >= 0 ? foundIndex : effectiveRange.start;
    const sameList = baselineIdentityRef.current === layoutIdentity;
    if (!sameList || heightBaselineRef.current == null) {
      baselineIdentityRef.current = layoutIdentity;
      heightBaselineRef.current = cardHeights.slice();
      topSpacerRef.current = spacers.top;
      return;
    }
    const delta = planAnchorScrollDelta(
      heightBaselineRef.current,
      cardHeights,
      anchor
    );
    heightBaselineRef.current = cardHeights.slice();
    topSpacerRef.current = spacers.top;
    if (delta === 0) return;
    const scroller = frameRef.current?.closest("[data-people-feed-list]");
    if (!(scroller instanceof HTMLElement)) return;
    applyPlanScrollAnchor(scroller, delta);
  }, [
    cardHeights,
    effectiveRange.start,
    foundIndex,
    layoutIdentity,
    spacers.top,
  ]);

  if (loading && !hasLoaded && deckRows.length === 0) {
    return (
      <div
        className={`flex min-h-0 flex-1 flex-col ${PEOPLE_DISCOVER_FEED_ROW_DIVIDER_HIDE_CLASS}`}
        style={{ paddingTop: listTopChromePad }}
        data-people-open-plans-initial-loading="true"
        data-people-feed-out-of-list-chrome="true"
      >
        <PeoplePlansGroupsFeedSkeleton variant="initial" surface="plans" />
      </div>
    );
  }

  if (error && deckRows.length === 0) {
    return (
      <div
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
        style={{ paddingTop: listTopChromePad }}
        data-people-feed-out-of-list-chrome="true"
      >
        <p className="text-sm text-[var(--text)]/70">
          {peopleUiCopy.deckLoadError}
        </p>
        <button
          type="button"
          className={secondaryControlClass}
          onClick={() => void refresh()}
        >
          {peopleUiCopy.deckRetryLoad}
        </button>
      </div>
    );
  }

  if (
    isTrueCaughtUpState({
      visibleCount: deckRows.length,
      hasLoaded,
      hasMore,
      loadMoreInFlight,
    })
  ) {
    if (dateFilterActive && onClearDateFilter) {
      return (
        <div
          className="pointer-events-none flex w-full flex-col items-center"
          style={{ paddingTop: listTopChromePad }}
          data-people-feed-out-of-list-chrome="true"
          data-people-filtered-empty-host="true"
        >
          <PeopleFilteredEmptyPanel
            title={peopleUiCopy.filteredPlansEmpty}
            body={peopleUiCopy.filteredPlansEmptyBody}
            onClear={onClearDateFilter}
          />
        </div>
      );
    }
    return (
      <div
        className="relative flex min-h-0 flex-1 flex-col items-center justify-center"
        style={{ paddingTop: listTopChromePad, paddingBottom: peopleFeedContentBottomPad() }}
        data-people-feed-out-of-list-chrome="true"
      >
        <PeopleDeckEmptyCard
          kind="plans"
          discovery={{
            geographic: true,
            base: {
              title: peopleUiCopy.openPlansEmpty,
              body: peopleUiCopy.openPlansEmptyBody,
              ctaLabel: peopleUiCopy.openPlansEmptyCta,
              onCta: () => enterCreateAsDefaultPost(),
            },
          }}
        />
      </div>
    );
  }

  const handlePlansHeart = async (row: OpenPlanCandidate) => {
    if (controlsLocked) return;
    const id = row.opportunity_id;
    if (busyId === id) return;
    if (row.my_request_status === "pending") {
      setBusyId(id);
      try {
        const request = await withdrawOpenPlanRequest(id);
        const status = String(request.status ?? "");
        if (status === "closed") {
          onRemoveCandidate(id);
        } else if (status === "withdrawn") {
          patchRequestStatus(id, null);
        } else {
          void refresh();
        }
      } catch {
        toast.error(peopleUiCopy.openPlansWithdrawError);
      } finally {
        setBusyId(null);
      }
      return;
    }
    if (openPlanHeartIntent(row.my_request_status) === "compose") {
      const userId = authUserId;
      if (!userId) return;
      if (
        !ensureOpenPlanPhotoParticipation({
          userId,
          intentKey: `open-plan-request:${id}`,
        })
      ) {
        /* Required prompt; preserve card. Deliberate Heart again. */
        return;
      }
      openRequestComposer(id);
    }
  };

  return (
    <>
    <PeopleFeedList
      topChromePad={listTopChromePad}
      orderedIds={mountedRows.map((r) => r.opportunity_id)}
      hasMore={hasMore}
      loadMoreInFlight={loadMoreInFlight}
      loadMorePlaceholder="plans"
      onLoadMore={() => {
        if (!isPeopleTabVisible || loadMoreInFlight || !hasMore) return;
        loadMoreInFlightRef.current = true;
        setLoadMoreInFlight(true);
        void loadMore()
          .catch(() => {})
          .finally(() => {
            loadMoreInFlightRef.current = false;
            setLoadMoreInFlight(false);
          });
      }}
      onRowVisible={(opportunityId) => {
        if (!authUserId || !opportunityId) return;
        markLocalPeopleDeckSeenAndEnqueue(authUserId, "open_plans", opportunityId);
        onSeenMarked?.();
      }}
      focusedId={current?.opportunity_id ?? null}
      onFocusedIdChange={(id) => {
        patchScope({ currentOpportunityId: id });
      }}
      scrollMemoryKey={PEOPLE_OPEN_PLANS_SCROLL_KEY}
      scrollResetKey={scrollResetKey}
      exhaustedFooter={
        shouldShowPeopleFilteredEnd({
          dateFilterActive: dateFilterActive && Boolean(onClearDateFilter),
          loaded: hasLoaded,
          visibleCount: deckRows.length,
          hasMore,
          pending: loadMoreInFlight || loading,
          refreshing: isValidating,
          error: Boolean(error),
          presentationComplete: true,
        }) && onClearDateFilter ? (
          <PeopleFilteredEndFooter onClear={onClearDateFilter} />
        ) : null
      }
    >
      <div
        ref={frameRef}
        data-people-plans-window="true"
        data-people-plans-mounted-count={mountedRows.length}
        data-people-plans-overage={effectiveRange.overage}
        data-people-plans-max-overage={maxOverageRef.current}
        style={{ overflowAnchor: "none" }}
      >
      {deckRows.length === 0 ? (
        <PeoplePlansGroupsFeedSkeleton
          variant="initial"
          surface="plans"
          embeddedInFeedColumn
        />
      ) : null}
      {spacers.top > 0 ? (
        <div
          aria-hidden
          data-people-plans-spacer="top"
          style={{ height: spacers.top, overflowAnchor: "none" }}
        />
      ) : null}
      {mountedRows.map((row) => {
        const pendingRow = row.my_request_status === "pending";
        const busy = busyId === row.opportunity_id;
        const scheduleLabel = row.occurs_at
          ? formatOpenPlanSchedule(
              row.occurs_at,
              row.occurs_time_explicit !== false
            ) || null
          : null;
        return (
          <div key={row.opportunity_id} style={{ overflowAnchor: "none" }}>
          <PeopleOpenPlanFeedCard
            opportunityId={row.opportunity_id}
            identitySource={identitySourceFor(row)}
            feedNeutralEchoSeed={row.opportunity_id}
            photoIndex={photoIndexById[row.opportunity_id] ?? 0}
            onPhotoIndexChange={(next) =>
              setPhotoIndexFor(row.opportunity_id, next)
            }
            isCurrent={row.opportunity_id === current?.opportunity_id}
            caption={row.source_caption}
            scheduleLabel={scheduleLabel}
            note={row.description?.trim() || null}
            isUnseen={!plansSeenIds.has(row.opportunity_id)}
            heartLabel={
              pendingRow
                ? peopleUiCopy.openPlansWithdraw
                : peopleUiCopy.openPlansImDown
            }
            heartState={
              busy ? "busy" : pendingRow ? "pending" : "idle"
            }
            onHeart={() => {
              void handlePlansHeart(row);
            }}
          />
          </div>
        );
      })}
      {spacers.bottom > 0 ? (
        <div
          aria-hidden
          data-people-plans-spacer="bottom"
          style={{ height: spacers.bottom, overflowAnchor: "none" }}
        />
      ) : null}
      </div>
    </PeopleFeedList>
    {composer ? (
      <OpenPlanRequestNoteComposer
        open
        draft={composer.draft}
        busy={busyId != null && busyId === composer.opportunityId}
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
          emitOpenPlanComposerToast(
            "cancel",
            {
              info: (message) => {
                toast(message);
              },
              accepted: (message) => {
                toast(message);
              },
              error: (message) => {
                toast.error(message);
              },
            },
            {
              accepted: peopleUiCopy.openPlansAlreadyAccepted,
              error: peopleUiCopy.openPlansRequestError,
            }
          );
        }}
        onDismiss={() => {
          if (submitFlightRef.current) return;
          setComposer(null);
        }}
        onSubmit={(draft) => {
          void submitOpenPlanRequest(composer.opportunityId, draft);
        }}
      />
    ) : null}
    </>
  );
}
