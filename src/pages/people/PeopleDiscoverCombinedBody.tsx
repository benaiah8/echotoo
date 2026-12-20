/**
 * Discover with no chips selected. Upcoming Events and open Plans share one
 * scroller and keep the deck hooks' own cursors. This does not call the Today
 * hook or start another candidate hook.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  discoveryRequestScope,
  subscribeDiscoveryIdentity,
} from "../../lib/discoveryRequest";
import toast from "react-hot-toast";
import { DiscoveryBrowseEmpty } from "../../components/discovery/DiscoveryBrowseEmpty";
import PeopleDiscoverFeedSkeleton from "../../components/people/PeopleDiscoverFeedSkeleton";
import PeopleDiscoverOpportunityBox from "../../components/people/PeopleDiscoverOpportunityBox";
import PeopleDiscoverPersonRow from "../../components/people/PeopleDiscoverPersonRow";
import OpenPlanRequestNoteComposer, {
  classifyOpenPlanRequestStatus,
  emitOpenPlanComposerToast,
  openOpenPlanRequestComposer,
  openPlanHeartIntent,
  runOpenPlanRequestSubmit,
  type OpenPlanRequestComposerState,
} from "../../components/people/OpenPlanRequestNoteComposer";
import {
  PeopleDiscoverExhaustedFooter,
  PeopleFilteredEndFooter,
} from "../../components/people/PeopleFilteredEmptyPanel";
import PeopleOpenPlanFeedCard from "../../components/people/PeopleOpenPlanFeedCard";
import {
  shouldShowPeopleDiscoverExhausted,
  shouldShowPeopleFilteredEnd,
} from "../../lib/people/peopleFilteredEnd";
import PeoplePlansGroupsFeedSkeleton from "../../components/people/PeoplePlansGroupsFeedSkeleton";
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
import { openPlanFeedIdentitySource } from "../../lib/people/openPlanFeedIdentity";
import type { DiscoverPersonAppearance } from "../../lib/people/groupDiscoverOpportunities";
import { buildDiscoverIdentityByPersonKey } from "../../lib/people/mergeDiscoverPersonIdentity";
import { adaptDuoPresentationIdentity } from "../../lib/people/duoPresentationIdentity";
import { pairUpPersonKey } from "../../lib/people/pairUpPersonKey";
import {
  applyPeopleSourceContextRelativeLabels,
  buildPeopleSourceContextMapIncremental,
  getPeopleSourceContext,
  normalizePeopleSourceContext,
  peopleSourceContextEffectiveTimeZone,
  type PeopleSourceContext,
  type PeopleSourceContextMapBuildResult,
} from "../../lib/people/peopleSourceContext";
import {
  clearPeopleFeedScroll,
  rememberPeopleFeedScroll,
  tryPeopleFeedScrollRestore,
} from "../../lib/people/peopleFeedScrollMemory";
import {
  PEOPLE_DISCOVER_FEED_COLUMN_CLASS,
  peopleFeedContentBottomPad,
} from "../../lib/people/peopleFeedLayout";
import {
  noteDiscoverLoadReactCommit,
  noteDiscoverLoadSkeleton,
} from "../../lib/people/discoverLoadPresentationDebug";
import { formatOpenPlanSchedule } from "../../lib/openPlanSchedule";
import { getPostScheduleLabel } from "../../lib/postScheduleLabel";
import {
  getDiscoverHeartRevision,
  readDiscoverHeartPhase,
  subscribeDiscoverHeart,
} from "../../lib/people/discoverHeartState";
import {
  shouldPaginateCombinedSection,
  shouldRearmPeopleSectionAfterSettle,
} from "../../lib/people/peopleDiscoverToday";
import { usePeopleSectionPaginationExpecting } from "../../hooks/usePeopleSectionPaginationExpecting";
import { usePeopleDiscoverAppearanceFocus } from "../../hooks/usePeopleDiscoverAppearanceFocus";
import { usePeopleScheduleSurfaceClock } from "../../hooks/usePeopleScheduleSurfaceClock";
import type { ProfileIdentityMediaSource } from "../../lib/profileIdentityMedia";
import { presentCombinedDiscoverItems } from "../../lib/people/combinedDiscoverPresentation";
import {
  fromCombinedStagedRows,
  isCombinedDiscoverStagedPresentationEnabled,
  shouldGateCombinedRpcPaginationForStaging,
  toCombinedStagedRows,
} from "../../lib/people/combinedDiscoverStagedPresentation";
import type {
  CombinedDiscoverItem,
  OpenPlanCandidate,
  PairUpCandidate,
} from "../../lib/people/types";
import { useDiscoverStagedPresentation } from "../../hooks/useDiscoverStagedPresentation";
import { noteDiscoverBrowseScrollFromScroller } from "../../lib/peoplePhotoBrowseGate";
import { peopleUiCopy } from "./peopleUiCopy";

type SectionPage = {
  loading: boolean;
  error: boolean;
  hasMore: boolean;
  loadMoreInFlight: boolean;
  onLoadMore: () => void | Promise<void>;
  onRetry: () => void;
};

type RpcFeed = {
  items: CombinedDiscoverItem[];
  loading: boolean;
  error: boolean;
  hasMore: boolean;
  onLoadMore: () => void | Promise<void>;
  onRetry: () => void;
};

type Props = {
  visible: boolean;
  /** Number or filter-composed string — change resets scroll chrome only. */
  scrollResetKey: number | string;
  scrollMemoryKey: string;
  topPad: string;
  /** Viewer auth user id for browsing photo requirement. */
  viewerUserId?: string | null;
  /** Architecture B — when set, dual Events/Plans sections are unused. */
  rpc?: RpcFeed | null;
  appearances: DiscoverPersonAppearance<PairUpCandidate>[];
  events: SectionPage;
  plans: (SectionPage & { rows: OpenPlanCandidate[] }) | null;
  seenIds: ReadonlySet<string>;
  onEventHeart: (row: PairUpCandidate) => void;
  onEventMessage: (
    row: PairUpCandidate,
    identity: ProfileIdentityMediaSource,
    displayName: string
  ) => void;
  onSeePost: (row: PairUpCandidate) => void;
  onOpenProfile: (row: PairUpCandidate) => void;
  canSeePost: (row: PairUpCandidate) => boolean;
  messageDisabled?: boolean;
  /** Calendar date is narrowing this combined feed. */
  dateFilterActive?: boolean;
  onClearDateFilter?: () => void;
  /** Soft refresh of the active combined source. */
  refreshing?: boolean;
  onPatchPlanStatus: (opportunityId: string, status: "pending" | null) => void;
  onRemovePlan: (opportunityId: string) => void;
};

function planIdentity(row: OpenPlanCandidate): ProfileIdentityMediaSource {
  return openPlanFeedIdentitySource({
    profile_photos: row.profile_photos,
    echo_preset: row.echo_preset,
    avatar_url: row.avatar_url,
    display_name: row.display_name,
  });
}

function planComposerIdentity(row: OpenPlanCandidate): ProfileIdentityMediaSource {
  return {
    ...planIdentity(row),
    display_name: null,
    username: null,
  };
}

export default function PeopleDiscoverCombinedBody({
  visible,
  scrollResetKey,
  scrollMemoryKey,
  topPad,
  viewerUserId = null,
  rpc = null,
  appearances,
  events,
  plans,
  seenIds,
  onEventHeart,
  onEventMessage,
  onSeePost,
  onOpenProfile,
  canSeePost,
  messageDisabled = false,
  dateFilterActive = false,
  onClearDateFilter,
  refreshing = false,
  onPatchPlanStatus,
  onRemovePlan,
}: Props) {
  const rpcMode = rpc != null;
  const discoveryScope = useSyncExternalStore(
    subscribeDiscoveryIdentity,
    discoveryRequestScope,
    () => ""
  );
  const scrollKeyRef = useRef(scrollMemoryKey);
  scrollKeyRef.current = scrollMemoryKey;
  const combinedStagedFlagOn = isCombinedDiscoverStagedPresentationEnabled();
  const acceptedStagedRows = useMemo(
    () => (rpcMode ? toCombinedStagedRows(rpc?.items ?? []) : []),
    [rpcMode, rpc?.items]
  );
  const staged = useDiscoverStagedPresentation({
    isDiscoverScope: rpcMode,
    acceptedRows: acceptedStagedRows,
    peopleTabVisible: visible,
    cancelKey: `${scrollMemoryKey}|${scrollResetKey}|${discoveryScope}`,
    stagedFlagEnabled: combinedStagedFlagOn,
    loadPresentSurface: "combined",
  });
  const presentedRpcItems = useMemo(
    () =>
      rpcMode ? fromCombinedStagedRows(staged.presentedRows) : ([] as CombinedDiscoverItem[]),
    [rpcMode, staged.presentedRows]
  );
  const stagingActiveRef = useRef(false);
  stagingActiveRef.current = staged.stagingActive;
  const presentedCountRef = useRef(0);
  presentedCountRef.current = staged.presentedCount;
  const acceptedCountRef = useRef(0);
  acceptedCountRef.current = staged.acceptedCount;
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** Last committed incremental maps — updated in layout, not during render. */
  const prevSourceMapRef = useRef<Map<string, PeopleSourceContext> | null>(null);
  const prevSourceFpRef = useRef<Map<string, string> | null>(null);
  const eventsEndRef = useRef<HTMLDivElement | null>(null);
  const plansEndRef = useRef<HTMLDivElement | null>(null);
  const rpcEndRef = useRef<HTMLDivElement | null>(null);
  const armedRef = useRef(false);
  /** P9a: settle-driven rearms without a new scroll; reset on user scroll / hide / reset. */
  const eventsSettleRearmRef = useRef(0);
  const plansSettleRearmRef = useRef(0);
  const rpcSettleRearmRef = useRef(0);
  const eventsContentCountRef = useRef(0);
  const plansContentCountRef = useRef(0);
  const rpcContentCountRef = useRef(0);
  /**
   * P7d: Combined owns section in-flight as React state (overlay does not set
   * loadMoreInFlight for Combined onLoadMore; plans was hardcoded false).
   * Refs keep sync re-entry guards inside maybePaginate.
   */
  const [eventsFlight, setEventsFlight] = useState(false);
  const [plansFlight, setPlansFlight] = useState(false);
  const [rpcFlight, setRpcFlight] = useState(false);
  const eventsFlightRef = useRef(false);
  const plansFlightRef = useRef(false);
  const rpcFlightRef = useRef(false);
  const scrollResetSeenRef = useRef<number | string | null>(null);
  const prevScrollKeyRef = useRef(scrollMemoryKey);
  /** Phase 3E — PeopleFeedList-compatible restore gates (no length-driven snap). */
  const hiddenFeedRef = useRef(true);
  const pendingScrollRestoreRef = useRef(false);
  const applyingScrollRestoreRef = useRef(false);
  const lastBrowseScrollTopRef = useRef(0);
  const [photoIndex, setPhotoIndex] = useState<Record<string, number>>({});
  const [planBusyId, setPlanBusyId] = useState<string | null>(null);
  const [composer, setComposer] = useState<OpenPlanRequestComposerState | null>(null);
  const submitFlightRef = useRef(false);
  const photoPromptOpen = useSyncExternalStore(
    subscribePairUpPhotoPrompt,
    isPairUpPhotoPromptOpen,
  );
  const heartRevision = useSyncExternalStore(
    subscribeDiscoverHeart,
    getDiscoverHeartRevision
  );
  void heartRevision;

  const beginEventsFlight = () => {
    eventsFlightRef.current = true;
    setEventsFlight(true);
  };
  const endEventsFlight = () => {
    eventsFlightRef.current = false;
    setEventsFlight(false);
  };
  const beginPlansFlight = () => {
    plansFlightRef.current = true;
    setPlansFlight(true);
  };
  const endPlansFlight = () => {
    plansFlightRef.current = false;
    setPlansFlight(false);
  };
  const beginRpcFlight = () => {
    rpcFlightRef.current = true;
    setRpcFlight(true);
  };
  const endRpcFlight = () => {
    rpcFlightRef.current = false;
    setRpcFlight(false);
  };

  const rpcBlocks = useMemo(() => {
    if (!rpcMode) return [] as ReturnType<typeof presentCombinedDiscoverItems>;
    return presentCombinedDiscoverItems(presentedRpcItems);
  }, [presentedRpcItems, rpcMode]);
  const visibleAppearances = appearances;

  const eventRows = useMemo(
    () =>
      rpcMode
        ? rpcBlocks
            .filter((block) => block.type === "events")
            .flatMap((block) => block.appearance.opportunities)
        : visibleAppearances.flatMap((appearance) => appearance.opportunities),
    [rpcMode, rpcBlocks, visibleAppearances]
  );
  eventsContentCountRef.current = eventRows.length;
  plansContentCountRef.current = plans?.rows.length ?? 0;
  /** Geometry / settle-rearm track presented length so staging cannot outpace itself. */
  rpcContentCountRef.current = rpcMode ? staged.presentedCount : 0;
  const eventsHasMoreRef = useRef(events.hasMore);
  eventsHasMoreRef.current = events.hasMore;
  const plansHasMoreRef = useRef(plans?.hasMore ?? false);
  plansHasMoreRef.current = plans?.hasMore ?? false;
  const rpcHasMoreRef = useRef(rpc?.hasMore ?? false);
  rpcHasMoreRef.current = rpc?.hasMore ?? false;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  /**
   * First activation mounts the column. Later hides keep those nodes so a warm
   * return does not recreate cards, media, or effects. Fetch, staging, scroll
   * writes, and focus stay gated on `visible`.
   */
  const columnMountedRef = useRef(false);
  if (visible) columnMountedRef.current = true;
  const showRetainedColumn = columnMountedRef.current;
  const identityByPerson = useMemo(
    () => buildDiscoverIdentityByPersonKey(eventRows),
    [eventRows]
  );

  /**
   * Permanent schedule prep (Phase 2M):
   * - Structural incremental map keyed by calendar-day bucket (occurrence once).
   * - Shared surface clock remaps relative today labels without re-resolution.
   * - Clock suspended while Combined inactive or document hidden.
   */
  const scheduleTimeZone = peopleSourceContextEffectiveTimeZone(null);
  const scheduleClock = usePeopleScheduleSurfaceClock(visible, scheduleTimeZone);

  const sourceContextBuild: PeopleSourceContextMapBuildResult | null =
    useMemo(() => {
      if (!visible) return null;
      const now = new Date(scheduleClock.nowMs);
      return buildPeopleSourceContextMapIncremental(eventRows, null, {
        previous: prevSourceMapRef.current ?? undefined,
        previousFingerprints: prevSourceFpRef.current ?? undefined,
        now,
        timeZone: scheduleTimeZone,
        freshnessBucket: scheduleClock.calendarDayBucket,
      });
      // Intentionally omit minuteBucket — relative remap is a separate pass.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- minute ticks must not rebuild occurrence prep
    }, [visible, eventRows, scheduleTimeZone, scheduleClock.calendarDayBucket]);

  useLayoutEffect(() => {
    if (!sourceContextBuild) return;
    prevSourceMapRef.current = sourceContextBuild.map;
    prevSourceFpRef.current = sourceContextBuild.fingerprints;
  }, [sourceContextBuild]);

  const sourceContextMap = useMemo(() => {
    const base = sourceContextBuild?.map ?? prevSourceMapRef.current;
    if (!base) return null;
    return applyPeopleSourceContextRelativeLabels(
      base,
      new Date(scheduleClock.nowMs)
    ).map;
  }, [sourceContextBuild, scheduleClock.minuteBucket, scheduleClock.nowMs]);

  const eventsPaginationResetKey = `${scrollMemoryKey}|${scrollResetKey}`;
  const plansPaginationResetKey = `${scrollMemoryKey}|${scrollResetKey}|plans`;
  // P10a: Events portrait focus for media decode recovery — not seen-history.
  const rpcEventAppearanceCount = useMemo(
    () => rpcBlocks.filter((block) => block.type === "events").length,
    [rpcBlocks]
  );
  const { focusedAppearanceKey, noteScroll: noteAppearanceFocusScroll } =
    usePeopleDiscoverAppearanceFocus({
      rootRef,
      visible,
      resetKey: eventsPaginationResetKey,
      contentCount: rpcMode
        ? rpcEventAppearanceCount
        : visibleAppearances.length,
      // Progressive staging: avoid focus thrash on each chunk; scroll + final still apply.
      suspendContentCountReconcile:
        rpcMode &&
        (staged.stagingActive ||
          staged.presentedCount < staged.acceptedCount),
    });

  // Feed P7a latch from Combined-owned flight only — not overlay props.
  const eventsExpecting = usePeopleSectionPaginationExpecting({
    hasMore: rpcMode ? false : events.hasMore,
    inFlight: eventsFlight,
    contentCount: rpcMode ? 0 : eventRows.length,
    resetKey: eventsPaginationResetKey,
    visible: visible && !rpcMode,
  });
  const plansExpecting = usePeopleSectionPaginationExpecting({
    hasMore: rpcMode ? false : (plans?.hasMore ?? false),
    inFlight: plansFlight,
    contentCount: rpcMode ? 0 : (plans?.rows.length ?? 0),
    resetKey: plansPaginationResetKey,
    visible: visible && !rpcMode,
  });
  const rpcExpecting = usePeopleSectionPaginationExpecting({
    hasMore: rpcMode ? (rpc?.hasMore ?? false) : false,
    inFlight: rpcFlight,
    contentCount: rpcMode ? staged.presentedCount : 0,
    resetKey: `${scrollResetKey}:rpc:${scrollMemoryKey}`,
    visible: visible && rpcMode,
  });
  const showRpcPaginationSkeleton =
    rpcExpecting.showPaginationSkeleton ||
    (rpcMode &&
      (staged.stagingActive ||
        staged.presentedCount < staged.acceptedCount));

  // Phase 3B baseline: reuse existing load-present skeleton notes (opt-in flag).
  useEffect(() => {
    noteDiscoverLoadSkeleton({
      visible: rpcMode
        ? showRpcPaginationSkeleton
        : eventsExpecting.showPaginationSkeleton ||
          Boolean(plans && plansExpecting.showPaginationSkeleton),
      renderedRowCount: rpcMode
        ? staged.presentedCount
        : appearances.length + (plans?.rows.length ?? 0),
      surface: rpcMode ? "combined" : "discover",
    });
  }, [
    appearances.length,
    eventsExpecting.showPaginationSkeleton,
    plans,
    plans?.rows.length,
    plansExpecting.showPaginationSkeleton,
    rpcMode,
    showRpcPaginationSkeleton,
    staged.presentedCount,
  ]);

  // Combined RPC: attribute accept → react commit → paint (same debug bus as Events).
  useLayoutEffect(() => {
    if (!visible || !rpcMode || !rpc) return;
    noteDiscoverLoadReactCommit({
      renderedRowCount: staged.presentedCount,
      acceptedCount: staged.acceptedCount,
      presentedCount: staged.presentedCount,
      stagingActive: staged.stagingActive,
      surface: "combined",
    });
  }, [
    visible,
    rpcMode,
    rpc,
    staged.acceptedCount,
    staged.presentedCount,
    staged.stagingActive,
  ]);

  /* scrollResetKey only resets scroll chrome. Combined PTR awaits hardRefresh
   * from MatchDeckOverlay so the spinner settles on the same Promise. */

  const tryRestoreScroll = (root: HTMLElement) => {
    applyingScrollRestoreRef.current = true;
    const next = tryPeopleFeedScrollRestore({
      key: scrollMemoryKey,
      root,
      hidden: hiddenFeedRef.current,
      pending: pendingScrollRestoreRef.current,
      hasMore: rpcMode
        ? Boolean(rpc?.hasMore)
        : events.hasMore || Boolean(plans?.hasMore),
    });
    applyingScrollRestoreRef.current = false;
    hiddenFeedRef.current = next.hidden;
    pendingScrollRestoreRef.current = next.pending;
  };

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (prevScrollKeyRef.current !== scrollMemoryKey) {
      if (root.clientHeight > 0) {
        rememberPeopleFeedScroll(prevScrollKeyRef.current, root);
      }
      prevScrollKeyRef.current = scrollMemoryKey;
      pendingScrollRestoreRef.current = true;
      hiddenFeedRef.current = true;
    }
    if (scrollResetSeenRef.current === null) {
      scrollResetSeenRef.current = scrollResetKey;
      pendingScrollRestoreRef.current = true;
    } else if (scrollResetSeenRef.current !== scrollResetKey) {
      scrollResetSeenRef.current = scrollResetKey;
      armedRef.current = false;
      eventsSettleRearmRef.current = 0;
      plansSettleRearmRef.current = 0;
      rpcSettleRearmRef.current = 0;
      endEventsFlight();
      endPlansFlight();
      endRpcFlight();
      clearPeopleFeedScroll(scrollKeyRef.current);
      root.scrollTop = 0;
      pendingScrollRestoreRef.current = false;
      hiddenFeedRef.current = false;
      return;
    }
    if (!visible) {
      hiddenFeedRef.current = true;
      pendingScrollRestoreRef.current = true;
      return;
    }
    if (root.clientHeight <= 0) {
      hiddenFeedRef.current = true;
      pendingScrollRestoreRef.current = true;
      return;
    }
    tryRestoreScroll(root);
    // Length growth retries via ResizeObserver + pending — not unconditional restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hasMore read live from props
  }, [scrollMemoryKey, scrollResetKey, visible]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(() => {
      if (!visibleRef.current) return;
      if (!pendingScrollRestoreRef.current && !hiddenFeedRef.current) return;
      tryRestoreScroll(root);
    });
    ro.observe(root);
    return () => {
      ro.disconnect();
      if (root.clientHeight > 0) {
        rememberPeopleFeedScroll(scrollKeyRef.current, root);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore uses live refs
  }, [scrollMemoryKey]);

  // Hide / leave Combined: drop flight so skeletons cannot stick; queue restore.
  useEffect(() => {
    if (visible) return;
    eventsSettleRearmRef.current = 0;
    plansSettleRearmRef.current = 0;
    rpcSettleRearmRef.current = 0;
    endEventsFlight();
    endPlansFlight();
    endRpcFlight();
    hiddenFeedRef.current = true;
    pendingScrollRestoreRef.current = true;
  }, [visible]);

  const maybePaginate = () => {
    const root = rootRef.current;
    if (!root || !visible) return;
    const viewportHeightPx = root.clientHeight;
    if (viewportHeightPx <= 0) return;
    const rootBottom = root.getBoundingClientRect().bottom;

    if (rpcMode && rpc) {
      // Home-like: do not page / settle-rearm while presented lags accepted.
      if (
        shouldGateCombinedRpcPaginationForStaging({
          stagingActive: stagingActiveRef.current,
          presentedCount: presentedCountRef.current,
          acceptedCount: acceptedCountRef.current,
        })
      ) {
        return;
      }
      const rpcEnd = rpcEndRef.current;
      const wantRpc = Boolean(
        rpcEnd &&
          shouldPaginateCombinedSection({
            visible,
            armed: armedRef.current,
            hasMore: rpc.hasMore,
            inFlight: rpcFlightRef.current,
            distanceToSectionEndPx:
              rpcEnd.getBoundingClientRect().top - rootBottom,
            viewportHeightPx,
          })
      );
      if (!wantRpc || !rpcEnd) return;
      armedRef.current = false;
      const baselineCount = rpcContentCountRef.current;
      beginRpcFlight();
      rpcExpecting.notePaginationExpected();
      void Promise.resolve(rpc.onLoadMore()).finally(() => {
        endRpcFlight();
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            const liveRoot = rootRef.current;
            const liveEnd = rpcEndRef.current;
            if (!liveRoot || !liveEnd || !visibleRef.current) return;
            if (
              shouldGateCombinedRpcPaginationForStaging({
                stagingActive: stagingActiveRef.current,
                presentedCount: presentedCountRef.current,
                acceptedCount: acceptedCountRef.current,
              })
            ) {
              return;
            }
            const vh = liveRoot.clientHeight;
            if (vh <= 0) return;
            const distance =
              liveEnd.getBoundingClientRect().top -
              liveRoot.getBoundingClientRect().bottom;
            if (
              !shouldRearmPeopleSectionAfterSettle({
                visible: true,
                hasMore: rpcHasMoreRef.current,
                inFlight: rpcFlightRef.current,
                distanceToSectionEndPx: distance,
                viewportHeightPx: vh,
                settleRearmCount: rpcSettleRearmRef.current,
                contentGrew: rpcContentCountRef.current > baselineCount,
              })
            ) {
              return;
            }
            rpcSettleRearmRef.current += 1;
            armedRef.current = true;
            maybePaginateRef.current();
          });
        });
      });
      return;
    }

    const eventsEnd = eventsEndRef.current;
    const plansEnd = plansEndRef.current;
    // Phase 3E — evaluate both sections before disarming; allow same-turn parallel load.
    const wantEvents = Boolean(
      eventsEnd &&
        shouldPaginateCombinedSection({
          visible,
          armed: armedRef.current,
          hasMore: events.hasMore,
          inFlight: eventsFlightRef.current,
          distanceToSectionEndPx:
            eventsEnd.getBoundingClientRect().top - rootBottom,
          viewportHeightPx,
        })
    );
    const wantPlans = Boolean(
      plans &&
        plansEnd &&
        shouldPaginateCombinedSection({
          visible,
          armed: armedRef.current,
          hasMore: plans.hasMore,
          inFlight: plansFlightRef.current,
          distanceToSectionEndPx:
            plansEnd.getBoundingClientRect().top - rootBottom,
          viewportHeightPx,
        })
    );
    if (!wantEvents && !wantPlans) return;
    armedRef.current = false;

    if (wantEvents && eventsEnd) {
      const baselineCount = eventsContentCountRef.current;
      beginEventsFlight();
      eventsExpecting.notePaginationExpected();
      void Promise.resolve(events.onLoadMore()).finally(() => {
        endEventsFlight();
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            const liveRoot = rootRef.current;
            const liveEnd = eventsEndRef.current;
            if (!liveRoot || !liveEnd || !visibleRef.current) return;
            const vh = liveRoot.clientHeight;
            if (vh <= 0) return;
            const distance =
              liveEnd.getBoundingClientRect().top -
              liveRoot.getBoundingClientRect().bottom;
            if (
              !shouldRearmPeopleSectionAfterSettle({
                visible: true,
                hasMore: eventsHasMoreRef.current,
                inFlight: eventsFlightRef.current,
                distanceToSectionEndPx: distance,
                viewportHeightPx: vh,
                settleRearmCount: eventsSettleRearmRef.current,
                contentGrew: eventsContentCountRef.current > baselineCount,
              })
            ) {
              return;
            }
            eventsSettleRearmRef.current += 1;
            armedRef.current = true;
            maybePaginateRef.current();
          });
        });
      });
    }

    if (wantPlans && plans && plansEnd) {
      const baselineCount = plansContentCountRef.current;
      beginPlansFlight();
      plansExpecting.notePaginationExpected();
      void Promise.resolve(plans.onLoadMore()).finally(() => {
        endPlansFlight();
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            const liveRoot = rootRef.current;
            const liveEnd = plansEndRef.current;
            if (!liveRoot || !liveEnd || !visibleRef.current) return;
            const vh = liveRoot.clientHeight;
            if (vh <= 0) return;
            const distance =
              liveEnd.getBoundingClientRect().top -
              liveRoot.getBoundingClientRect().bottom;
            if (
              !shouldRearmPeopleSectionAfterSettle({
                visible: true,
                hasMore: plansHasMoreRef.current,
                inFlight: plansFlightRef.current,
                distanceToSectionEndPx: distance,
                viewportHeightPx: vh,
                settleRearmCount: plansSettleRearmRef.current,
                contentGrew: plansContentCountRef.current > baselineCount,
              })
            ) {
              return;
            }
            plansSettleRearmRef.current += 1;
            armedRef.current = true;
            maybePaginateRef.current();
          });
        });
      });
    }
  };
  const maybePaginateRef = useRef(maybePaginate);
  maybePaginateRef.current = maybePaginate;

  const submitPlan = async (id: string, draft: string) => {
    const userId = viewerUserId;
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
      request: (opportunityId, options) =>
        requestOpenPlan(opportunityId, {
          identityVisibleToHost: true,
          note: options.note,
        }),
      onStart: () => setPlanBusyId(id),
    });
    if (outcome.status === "skipped") return;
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
    const toastCopy = {
      accepted: peopleUiCopy.openPlansAlreadyAccepted,
      error: peopleUiCopy.openPlansRequestError,
    };
    try {
      if (outcome.status === "error") {
        if (
          recoverOpenPlanPhotoRequiredError(outcome.error, {
            userId,
            intentKey: `open-plan-request:${id}`,
          })
        ) {
          return;
        }
        emitOpenPlanComposerToast("error", notify, toastCopy);
        return;
      }
      const status = String(outcome.result.status ?? "");
      const kind = classifyOpenPlanRequestStatus(status);
      if (kind === "pending") {
        onPatchPlanStatus(id, "pending");
        emitOpenPlanComposerToast("pending", notify, toastCopy);
      } else if (kind === "accepted") {
        onRemovePlan(id);
        emitOpenPlanComposerToast("accepted", notify, toastCopy);
      } else {
        onRemovePlan(id);
        emitOpenPlanComposerToast("refresh", notify, toastCopy);
      }
      setComposer(null);
    } finally {
      setPlanBusyId(null);
    }
  };

  const onPlanHeart = async (row: OpenPlanCandidate) => {
    const id = row.opportunity_id;
    if (planBusyId === id || photoPromptOpen) return;
    if (row.my_request_status === "pending") {
      setPlanBusyId(id);
      try {
        const request = await withdrawOpenPlanRequest(id);
        const status = String(request.status ?? "");
        if (status === "withdrawn") onPatchPlanStatus(id, null);
        else if (status === "closed") onRemovePlan(id);
      } catch {
        toast.error(peopleUiCopy.openPlansWithdrawError);
      } finally {
        setPlanBusyId(null);
      }
      return;
    }
    if (openPlanHeartIntent(row.my_request_status) === "compose") {
      const userId = viewerUserId;
      if (!userId) return;
      if (
        !ensureOpenPlanPhotoParticipation({
          userId,
          intentKey: `open-plan-request:${id}`,
        })
      ) {
        /* Required prompt; preserve list context. Deliberate Heart again. */
        return;
      }
      const scheduleLabel = row.occurs_at
        ? formatOpenPlanSchedule(row.occurs_at, row.occurs_time_explicit !== false) || null
        : null;
      const scheduleLabelKind = row.occurs_at
        ? getPostScheduleLabel({
            type: "hangout",
            createdAt: row.occurs_at,
            selectedDates: [row.occurs_at],
          }).kind
        : null;
      setComposer((prev) =>
        openOpenPlanRequestComposer(prev, id, {
          identitySource: planComposerIdentity(row),
          caption: row.source_caption?.trim() || null,
          scheduleLabel,
          scheduleLabelKind,
          feedNeutralEchoSeed: id,
        })
      );
    }
  };

  const eventsEmpty =
    !events.loading && !events.error && appearances.length === 0;
  const plansEmpty = Boolean(
    plans && !plans.loading && !plans.error && plans.rows.length === 0
  );
  const combinedFilteredEnd =
    Boolean(onClearDateFilter) &&
    (rpcMode && rpc
      ? shouldShowPeopleFilteredEnd({
          dateFilterActive,
          loaded: !rpc.loading,
          visibleCount: staged.presentedCount,
          hasMore: rpc.hasMore,
          pending:
            rpc.loading ||
            rpcFlight ||
            rpcExpecting.expectingPage ||
            rpcExpecting.showPaginationSkeleton,
          refreshing,
          error: rpc.error,
          presentationComplete:
            !staged.stagingActive &&
            staged.presentedCount >= staged.acceptedCount,
        })
      : shouldShowPeopleFilteredEnd({
          dateFilterActive,
          loaded: !events.loading && (!plans || !plans.loading),
          visibleCount: appearances.length + (plans?.rows.length ?? 0),
          hasMore: events.hasMore || Boolean(plans?.hasMore),
          pending:
            events.loading ||
            events.loadMoreInFlight ||
            eventsFlight ||
            eventsExpecting.expectingPage ||
            eventsExpecting.showPaginationSkeleton ||
            Boolean(
              plans &&
                (plans.loading ||
                  plans.loadMoreInFlight ||
                  plansFlight ||
                  plansExpecting.expectingPage ||
                  plansExpecting.showPaginationSkeleton)
            ),
          refreshing,
          error: events.error || Boolean(plans?.error),
          presentationComplete: true,
        }));

  const discoverExhausted =
    rpcMode &&
    rpc &&
    !combinedFilteredEnd &&
    shouldShowPeopleDiscoverExhausted({
      loaded: !rpc.loading,
      visibleCount: staged.presentedCount,
      hasMore: rpc.hasMore,
      pending:
        rpc.loading ||
        rpcFlight ||
        rpcExpecting.expectingPage ||
        rpcExpecting.showPaginationSkeleton,
      refreshing,
      error: Boolean(rpc.error),
      presentationComplete:
        !staged.stagingActive &&
        staged.presentedCount >= staged.acceptedCount,
    });

  const rpcEmpty =
    rpcMode &&
    rpc &&
    !rpc.loading &&
    !rpc.error &&
    rpc.items.length === 0;

  return (
    <>
      <div
        ref={rootRef}
        className="people-feed-list min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        style={{ paddingTop: topPad, paddingBottom: peopleFeedContentBottomPad() }}
        data-people-feed-list="true"
        data-people-discover-combined="true"
        data-people-combined-rpc={rpcMode ? "true" : undefined}
        data-people-combined-presentation={visible ? "live" : "held"}
        onScroll={() => {
          if (!visibleRef.current) return;
          const root = rootRef.current;
          if (
            root &&
            root.clientHeight > 0 &&
            !applyingScrollRestoreRef.current
          ) {
            pendingScrollRestoreRef.current = false;
            hiddenFeedRef.current = false;
            rememberPeopleFeedScroll(scrollKeyRef.current, root);
            noteDiscoverBrowseScrollFromScroller({
              userId: viewerUserId,
              scroller: root,
              lastScrollTopRef: lastBrowseScrollTopRef,
              allow: true,
            });
          } else if (root) {
            lastBrowseScrollTopRef.current = root.scrollTop;
          }
          armedRef.current = true;
          eventsSettleRearmRef.current = 0;
          plansSettleRearmRef.current = 0;
          rpcSettleRearmRef.current = 0;
          noteAppearanceFocusScroll();
          maybePaginate();
        }}
        data-people-discover-focused={focusedAppearanceKey ?? ""}
      >
        {showRetainedColumn ? (
        <div className={PEOPLE_DISCOVER_FEED_COLUMN_CLASS}>
          {rpcMode && rpc ? (
            <>
              {rpc.loading && rpc.items.length === 0 ? (
                <PeopleDiscoverFeedSkeleton
                  variant="initial"
                  embeddedInFeedColumn
                />
              ) : null}
              {rpc.error && rpc.items.length === 0 ? (
                <SectionError onRetry={rpc.onRetry} />
              ) : null}
              {rpcEmpty ? <DiscoveryBrowseEmpty /> : null}
              {rpcBlocks.map((block) => {
                if (block.type === "plan") {
                  const row = block.row;
                  const pending = row.my_request_status === "pending";
                  const scheduleLabel = row.occurs_at
                    ? formatOpenPlanSchedule(
                        row.occurs_at,
                        row.occurs_time_explicit !== false
                      ) || null
                    : null;
                  return (
                    <PeopleOpenPlanFeedCard
                      key={row.opportunity_id}
                      opportunityId={row.opportunity_id}
                      identitySource={planIdentity(row)}
                      feedNeutralEchoSeed={row.opportunity_id}
                      photoIndex={photoIndex[row.opportunity_id] ?? 0}
                      onPhotoIndexChange={(next) =>
                        setPhotoIndex((prev) => ({
                          ...prev,
                          [row.opportunity_id]: next,
                        }))
                      }
                      isCurrent={false}
                      caption={row.source_caption}
                      scheduleLabel={scheduleLabel}
                      note={row.description?.trim() || null}
                      heartLabel={
                        pending
                          ? peopleUiCopy.openPlansWithdraw
                          : peopleUiCopy.openPlansImDown
                      }
                      heartState={
                        planBusyId === row.opportunity_id
                          ? "busy"
                          : pending
                            ? "pending"
                            : "idle"
                      }
                      onHeart={() => {
                        void onPlanHeart(row);
                      }}
                    />
                  );
                }
                const appearance = block.appearance;
                const lead = appearance.opportunities[0]!;
                const displayName = lead.display_name?.trim() || "Someone";
                const identity =
                  identityByPerson.get(appearance.personKey) ??
                  adaptDuoPresentationIdentity({
                    profile_photos: lead.profile_photos,
                    echo_preset: lead.echo_preset,
                    avatar_url: lead.avatar_url,
                    display_name: lead.display_name,
                    username: lead.username,
                    user_id: lead.creator_id,
                    profile_id: lead.profile_id,
                  });
                return (
                  <PeopleDiscoverPersonRow
                    key={appearance.appearanceKey}
                    appearanceKey={appearance.appearanceKey}
                    personKey={appearance.personKey}
                    displayName={displayName}
                    identitySource={identity}
                    photoIndex={photoIndex[appearance.personKey] ?? 0}
                    onPhotoIndexChange={(next) =>
                      setPhotoIndex((prev) => ({
                        ...prev,
                        [appearance.personKey]: next,
                      }))
                    }
                    isFocused={appearance.appearanceKey === focusedAppearanceKey}
                    withPhoto
                    onOpenProfile={() => onOpenProfile(lead)}
                    feedNeutralEchoSeed={appearance.personKey}
                  >
                    {appearance.opportunities.map((candidate) => {
                      const source =
                        (sourceContextMap
                          ? getPeopleSourceContext(
                              sourceContextMap,
                              candidate.source_post_id
                            )
                          : null) ??
                        normalizePeopleSourceContext(
                          candidate,
                          null,
                          new Date(scheduleClock.nowMs),
                          scheduleTimeZone
                        );
                      const phase = readDiscoverHeartPhase(
                        candidate.opportunity_id,
                        candidate.expressed_by_me
                      );
                      return (
                        <PeopleDiscoverOpportunityBox
                          key={candidate.opportunity_id}
                          opportunityId={candidate.opportunity_id}
                          postType={
                            candidate.source_type === "experience"
                              ? "experience"
                              : "hangout"
                          }
                          caption={source.caption || null}
                          scheduleLabel={source.scheduleLabel || null}
                          scheduleLabelKind={source.scheduleLabelKind}
                          note={candidate.description?.trim() || null}
                          displayName={displayName}
                          personKey={pairUpPersonKey(candidate)}
                          isUnseen={!seenIds.has(candidate.opportunity_id)}
                          onSeePost={
                            canSeePost(candidate)
                              ? () => onSeePost(candidate)
                              : undefined
                          }
                          heartLabel={peopleUiCopy.deckConnectLabel}
                          heartState={
                            phase === "pending"
                              ? "busy"
                              : phase === "unavailable"
                                ? "disabled"
                                : phase === "active"
                                  ? "active"
                                  : "idle"
                          }
                          onHeart={() => onEventHeart(candidate)}
                          messageLabel="Message"
                          messageBusy={false}
                          messageDisabled={messageDisabled}
                          sourcePostId={candidate.source_post_id}
                          recipientUserId={candidate.creator_id}
                          duoCommentedByMe={candidate.duo_commented_by_me}
                          viewerHasActivePairUp={
                            candidate.viewer_has_active_pair_up
                          }
                          identitySource={identity}
                          onMessage={() =>
                            onEventMessage(candidate, identity, displayName)
                          }
                        />
                      );
                    })}
                  </PeopleDiscoverPersonRow>
                );
              })}
              <div ref={rpcEndRef} data-people-combined-section-end="rpc" />
              {showRpcPaginationSkeleton ? (
                <div
                  className="flex w-full flex-col"
                  data-people-combined-pagination-footer="true"
                  data-people-combined-pagination-rows="2"
                  data-people-combined-presentation-pending={
                    staged.stagingActive ||
                    staged.presentedCount < staged.acceptedCount
                      ? "true"
                      : undefined
                  }
                >
                  <div
                    className="w-full"
                    data-people-combined-pagination-skeleton="events"
                    data-people-combined-pagination-expecting={
                      rpcExpecting.expectingPage || staged.stagingActive
                        ? "true"
                        : undefined
                    }
                  >
                    <PeopleDiscoverFeedSkeleton variant="pagination" rows={1} />
                  </div>
                  <div
                    className="w-full"
                    data-people-combined-pagination-skeleton="plans"
                    data-people-combined-pagination-expecting={
                      rpcExpecting.expectingPage || staged.stagingActive
                        ? "true"
                        : undefined
                    }
                  >
                    <PeopleDiscoverFeedSkeleton variant="pagination" rows={1} />
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <>
          <section aria-label={peopleUiCopy.todayEventsHeading} data-people-combined-section="events">
            {events.loading && appearances.length === 0 ? (
              <PeopleDiscoverFeedSkeleton
                variant="initial"
                embeddedInFeedColumn
              />
            ) : null}
            {events.error && appearances.length === 0 ? (
              <SectionError onRetry={events.onRetry} />
            ) : null}
            {eventsEmpty ? <DiscoveryBrowseEmpty /> : null}
            {visibleAppearances.map((appearance) => {
              const lead = appearance.opportunities[0]!;
              const displayName = lead.display_name?.trim() || "Someone";
              const identity =
                identityByPerson.get(appearance.personKey) ??
                adaptDuoPresentationIdentity({
                  profile_photos: lead.profile_photos,
                  echo_preset: lead.echo_preset,
                  avatar_url: lead.avatar_url,
                  display_name: lead.display_name,
                  username: lead.username,
                  user_id: lead.creator_id,
                  profile_id: lead.profile_id,
                });
              return (
                <PeopleDiscoverPersonRow
                  key={appearance.appearanceKey}
                  appearanceKey={appearance.appearanceKey}
                  personKey={appearance.personKey}
                  displayName={displayName}
                  identitySource={identity}
                  photoIndex={photoIndex[appearance.personKey] ?? 0}
                  onPhotoIndexChange={(next) =>
                    setPhotoIndex((prev) => ({ ...prev, [appearance.personKey]: next }))
                  }
                  isFocused={appearance.appearanceKey === focusedAppearanceKey}
                  withPhoto
                  onOpenProfile={() => onOpenProfile(lead)}
                  feedNeutralEchoSeed={appearance.personKey}
                >
                  {appearance.opportunities.map((candidate) => {
                    const source =
                      (sourceContextMap
                        ? getPeopleSourceContext(
                            sourceContextMap,
                            candidate.source_post_id
                          )
                        : null) ??
                      normalizePeopleSourceContext(
                        candidate,
                        null,
                        new Date(scheduleClock.nowMs),
                        scheduleTimeZone
                      );
                    const phase = readDiscoverHeartPhase(
                      candidate.opportunity_id,
                      candidate.expressed_by_me
                    );
                    return (
                      <PeopleDiscoverOpportunityBox
                        key={candidate.opportunity_id}
                        opportunityId={candidate.opportunity_id}
                        postType={
                          candidate.source_type === "experience" ? "experience" : "hangout"
                        }
                        caption={source.caption || null}
                        scheduleLabel={source.scheduleLabel || null}
                        scheduleLabelKind={source.scheduleLabelKind}
                        note={candidate.description?.trim() || null}
                        displayName={displayName}
                        personKey={pairUpPersonKey(candidate)}
                        isUnseen={!seenIds.has(candidate.opportunity_id)}
                        onSeePost={
                          canSeePost(candidate) ? () => onSeePost(candidate) : undefined
                        }
                        heartLabel={peopleUiCopy.deckConnectLabel}
                        heartState={
                          phase === "pending"
                            ? "busy"
                            : phase === "unavailable"
                              ? "disabled"
                              : phase === "active"
                                ? "active"
                                : "idle"
                        }
                        onHeart={() => onEventHeart(candidate)}
                        messageLabel="Message"
                        messageBusy={false}
                        messageDisabled={messageDisabled}
                        sourcePostId={candidate.source_post_id}
                        recipientUserId={candidate.creator_id}
                        duoCommentedByMe={candidate.duo_commented_by_me}
                        viewerHasActivePairUp={candidate.viewer_has_active_pair_up}
                        identitySource={identity}
                        onMessage={() => onEventMessage(candidate, identity, displayName)}
                      />
                    );
                  })}
                </PeopleDiscoverPersonRow>
              );
            })}
            {/* Phase 3B: section sentinels stay here for pagination geometry;
                visual pagination chrome is after all presented cards. */}
            <div ref={eventsEndRef} data-people-combined-section-end="events" />
          </section>
          <section aria-label={peopleUiCopy.todayPlansHeading} data-people-combined-section="plans">
            {!plans || (plans.loading && plans.rows.length === 0) ? (
              <PeoplePlansGroupsFeedSkeleton
                variant="initial"
                surface="plans"
                embeddedInFeedColumn
              />
            ) : null}
            {plans?.error && plans.rows.length === 0 ? (
              <SectionError onRetry={plans.onRetry} />
            ) : null}
            {plansEmpty ? (
              <p className="m-0 py-6 text-center text-[14px] text-[var(--text)]/60">
                {peopleUiCopy.openPlansEmpty}
              </p>
            ) : null}
            {plans?.rows.map((row) => {
              const pending = row.my_request_status === "pending";
              const scheduleLabel = row.occurs_at
                ? formatOpenPlanSchedule(row.occurs_at, row.occurs_time_explicit !== false) ||
                  null
                : null;
              return (
                <PeopleOpenPlanFeedCard
                  key={row.opportunity_id}
                  opportunityId={row.opportunity_id}
                  identitySource={planIdentity(row)}
                  feedNeutralEchoSeed={row.opportunity_id}
                  photoIndex={photoIndex[row.opportunity_id] ?? 0}
                  onPhotoIndexChange={(next) =>
                    setPhotoIndex((prev) => ({ ...prev, [row.opportunity_id]: next }))
                  }
                  isCurrent={false}
                  caption={row.source_caption}
                  scheduleLabel={scheduleLabel}
                  note={row.description?.trim() || null}
                  heartLabel={
                    pending ? peopleUiCopy.openPlansWithdraw : peopleUiCopy.openPlansImDown
                  }
                  heartState={
                    planBusyId === row.opportunity_id ? "busy" : pending ? "pending" : "idle"
                  }
                  onHeart={() => {
                    void onPlanHeart(row);
                  }}
                />
              );
            })}
            <div ref={plansEndRef} data-people-combined-section-end="plans" />
          </section>
          {/* Phase 3B: all presented cards above pagination placeholders. */}
          {(eventsExpecting.showPaginationSkeleton ||
            (plans && plansExpecting.showPaginationSkeleton)) ? (
            <div
              className="flex w-full flex-col"
              data-people-combined-pagination-footer="true"
              data-people-combined-pagination-rows="2"
            >
              <div
                className="w-full"
                data-people-combined-pagination-skeleton="events"
                data-people-combined-pagination-expecting={
                  eventsExpecting.expectingPage ? "true" : undefined
                }
              >
                <PeopleDiscoverFeedSkeleton variant="pagination" rows={1} />
              </div>
              <div
                className="w-full"
                data-people-combined-pagination-skeleton="plans"
                data-people-combined-pagination-expecting={
                  plansExpecting.expectingPage ? "true" : undefined
                }
              >
                <PeopleDiscoverFeedSkeleton variant="pagination" rows={1} />
              </div>
            </div>
          ) : null}
            </>
          )}
          {discoverExhausted ? <PeopleDiscoverExhaustedFooter /> : null}
          {combinedFilteredEnd && onClearDateFilter ? (
            <PeopleFilteredEndFooter onClear={onClearDateFilter} />
          ) : null}
        </div>
        ) : null}
      </div>
      {visible && composer ? (
        <OpenPlanRequestNoteComposer
          open
          draft={composer.draft}
          busy={planBusyId != null && planBusyId === composer.opportunityId}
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
          }}
          onSubmit={(draft) => {
            void submitPlan(composer.opportunityId, draft);
          }}
        />
      ) : null}
    </>
  );
}

function SectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 py-6 text-center" data-people-combined-error="true">
      <p className="text-[14px] text-[var(--text)]/70">{peopleUiCopy.todaySectionError}</p>
      <button
        type="button"
        className="text-[13px] font-semibold text-[var(--brand-readable)]"
        onClick={onRetry}
      >
        {peopleUiCopy.todaySectionRetry}
      </button>
    </div>
  );
}
