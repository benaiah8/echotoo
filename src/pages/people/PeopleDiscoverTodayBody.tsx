/**
 * Discover → Today. Two independent sections, one scroller.
 * Does not use the Events or Plans deck hooks.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";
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
import { PeopleFilteredEndFooter } from "../../components/people/PeopleFilteredEmptyPanel";
import PeopleOpenPlanFeedCard from "../../components/people/PeopleOpenPlanFeedCard";
import { shouldShowTodayFilteredEnd } from "../../lib/people/peopleFilteredEnd";
import PeoplePlansGroupsFeedSkeleton from "../../components/people/PeoplePlansGroupsFeedSkeleton";
import { usePeopleDiscoverToday } from "../../hooks/usePeopleDiscoverToday";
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
import { groupDiscoverOpportunities } from "../../lib/people/groupDiscoverOpportunities";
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
import { formatOpenPlanSchedule } from "../../lib/openPlanSchedule";
import { getPostScheduleLabel } from "../../lib/postScheduleLabel";
import { usePeopleScheduleSurfaceClock } from "../../hooks/usePeopleScheduleSurfaceClock";
import {
  getDiscoverHeartRevision,
  readDiscoverHeartPhase,
  subscribeDiscoverHeart,
} from "../../lib/people/discoverHeartState";
import {
  shouldPaginateTodaySection,
  shouldRearmPeopleSectionAfterSettle,
  type TodaySectionMode,
} from "../../lib/people/peopleDiscoverToday";
import { usePeopleSectionPaginationExpecting } from "../../hooks/usePeopleSectionPaginationExpecting";
import { usePeopleDiscoverAppearanceFocus } from "../../hooks/usePeopleDiscoverAppearanceFocus";
import type { ProfileIdentityMediaSource } from "../../lib/profileIdentityMedia";
import type { OpenPlanCandidate, PairUpCandidate } from "../../lib/people/types";
import { noteDiscoverBrowseScrollFromScroller } from "../../lib/peoplePhotoBrowseGate";
import { peopleUiCopy } from "./peopleUiCopy";

type Props = {
  opened: boolean;
  visible: boolean;
  /** Changes after a deliberate refresh so the scroller returns to the top. */
  scrollResetKey: number;
  /**
   * Registers Today deck.refresh so MatchDeckOverlay PTR can await the same
   * work (scrollResetKey alone must not start a second refresh).
   */
  bindPtrRefresh?: (run: (() => Promise<void>) | null) => void;
  sections: TodaySectionMode;
  scrollMemoryKey: string;
  topPad: string;
  /** Viewer auth id for browsing photo requirement. */
  viewerUserId?: string | null;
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
  onExploreOtherDates?: () => void;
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

export default function PeopleDiscoverTodayBody({
  opened,
  visible,
  scrollResetKey,
  bindPtrRefresh,
  sections,
  scrollMemoryKey,
  topPad,
  viewerUserId = null,
  seenIds,
  onEventHeart,
  onEventMessage,
  onSeePost,
  onOpenProfile,
  canSeePost,
  messageDisabled = false,
  onExploreOtherDates,
}: Props) {
  const deck = usePeopleDiscoverToday({ opened, visible, sections });
  const scrollKeyRef = useRef(scrollMemoryKey);
  scrollKeyRef.current = scrollMemoryKey;
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** Last committed incremental maps — updated in layout, not during render. */
  const prevSourceMapRef = useRef<Map<string, PeopleSourceContext> | null>(null);
  const prevSourceFpRef = useRef<Map<string, string> | null>(null);
  const eventsEndRef = useRef<HTMLDivElement | null>(null);
  const plansEndRef = useRef<HTMLDivElement | null>(null);
  const armedRef = useRef(false);
  /** P9a: settle-driven rearms without a new scroll; reset on user scroll / day / reset. */
  const eventsSettleRearmRef = useRef(0);
  const plansSettleRearmRef = useRef(0);
  const eventsWasLoadingMoreRef = useRef(false);
  const plansWasLoadingMoreRef = useRef(false);
  const eventsBaselineCountRef = useRef(0);
  const plansBaselineCountRef = useRef(0);
  const scrollResetSeenRef = useRef<number | null>(null);
  const prevScrollKeyRef = useRef(scrollMemoryKey);
  /** Phase 3E — same restore gates as Combined / PeopleFeedList. */
  const hiddenFeedRef = useRef(true);
  const pendingScrollRestoreRef = useRef(false);
  const applyingScrollRestoreRef = useRef(false);
  const lastBrowseScrollTopRef = useRef(0);
  const [photoIndex, setPhotoIndex] = useState<Record<string, number>>({});
  const [planBusyId, setPlanBusyId] = useState<string | null>(null);
  const [composer, setComposer] = useState<OpenPlanRequestComposerState | null>(
    null
  );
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

  const seenDayRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deck.day) return;
    if (seenDayRef.current === null) {
      seenDayRef.current = deck.day;
      return;
    }
    if (seenDayRef.current === deck.day) return;
    seenDayRef.current = deck.day;
    armedRef.current = false;
    eventsSettleRearmRef.current = 0;
    plansSettleRearmRef.current = 0;
    clearPeopleFeedScroll(scrollKeyRef.current);
    if (rootRef.current) rootRef.current.scrollTop = 0;
  }, [deck.day]);

  /** Stable window identity — avoid new object each render breaking map memo. */
  const todayWindow = useMemo(
    () =>
      deck.day != null ? { occursFrom: deck.day, occursTo: deck.day } : null,
    [deck.day]
  );

  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const deckRefreshRef = useRef(deck.refresh);
  deckRefreshRef.current = deck.refresh;
  useEffect(() => {
    if (!bindPtrRefresh) return;
    bindPtrRefresh(() => deckRefreshRef.current(sectionsRef.current));
    return () => bindPtrRefresh(null);
  }, [bindPtrRefresh]);

  /* scrollResetKey only resets scroll chrome. PTR awaits bindPtrRefresh. */

  const tryRestoreScroll = (root: HTMLElement) => {
    applyingScrollRestoreRef.current = true;
    const next = tryPeopleFeedScrollRestore({
      key: scrollMemoryKey,
      root,
      hidden: hiddenFeedRef.current,
      pending: pendingScrollRestoreRef.current,
      hasMore: deck.events.hasMore || deck.plans.hasMore,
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
      clearPeopleFeedScroll(scrollKeyRef.current);
      root.scrollTop = 0;
      pendingScrollRestoreRef.current = false;
      hiddenFeedRef.current = false;
      return;
    }
    if (root.clientHeight <= 0) {
      hiddenFeedRef.current = true;
      pendingScrollRestoreRef.current = true;
      return;
    }
    tryRestoreScroll(root);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hasMore live from deck
  }, [scrollMemoryKey, scrollResetKey]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(() => {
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollMemoryKey]);

  useEffect(() => {
    if (opened && visible) return;
    hiddenFeedRef.current = true;
    pendingScrollRestoreRef.current = true;
  }, [opened, visible]);

  const eventsPaginationResetKey = `${scrollMemoryKey}|${scrollResetKey}|${sections}|${deck.day ?? ""}|events`;
  const plansPaginationResetKey = `${scrollMemoryKey}|${scrollResetKey}|${sections}|${deck.day ?? ""}|plans`;

  const appearances = useMemo(
    () => groupDiscoverOpportunities(deck.events.rows),
    [deck.events.rows],
  );

  // P10a: Events portrait focus for media decode recovery — not seen-history.
  const { focusedAppearanceKey, noteScroll: noteAppearanceFocusScroll } =
    usePeopleDiscoverAppearanceFocus({
      rootRef,
      visible: opened && visible,
      resetKey: eventsPaginationResetKey,
      contentCount: appearances.length,
    });
  const eventsExpecting = usePeopleSectionPaginationExpecting({
    hasMore: deck.events.hasMore,
    inFlight: deck.events.loadingMore,
    contentCount: deck.events.rows.length,
    resetKey: eventsPaginationResetKey,
    visible: opened && visible,
  });
  const plansExpecting = usePeopleSectionPaginationExpecting({
    hasMore: deck.plans.hasMore,
    inFlight: deck.plans.loadingMore,
    contentCount: deck.plans.rows.length,
    resetKey: plansPaginationResetKey,
    visible: opened && visible,
  });

  const maybePaginate = () => {
    const root = rootRef.current;
    if (!root || !opened || !visible) return;
    const viewportHeightPx = root.clientHeight;
    if (viewportHeightPx <= 0) return;
    const eventsEnd = eventsEndRef.current;
    const plansEnd = plansEndRef.current;
    const rootBottom = root.getBoundingClientRect().bottom;
    // Phase 3E — same-turn parallel when both sections qualify.
    const wantEvents = Boolean(
      eventsEnd &&
        shouldPaginateTodaySection({
          opened,
          visible,
          armed: armedRef.current,
          hasMore: deck.events.hasMore,
          inFlight: deck.events.loadingMore,
          hasCursor: Boolean(deck.events.cursor),
          distanceToSectionEndPx:
            eventsEnd.getBoundingClientRect().top - rootBottom,
          viewportHeightPx,
        })
    );
    const wantPlans = Boolean(
      plansEnd &&
        shouldPaginateTodaySection({
          opened,
          visible,
          armed: armedRef.current,
          hasMore: deck.plans.hasMore,
          inFlight: deck.plans.loadingMore,
          hasCursor: Boolean(deck.plans.cursor),
          distanceToSectionEndPx:
            plansEnd.getBoundingClientRect().top - rootBottom,
          viewportHeightPx,
        })
    );
    if (!wantEvents && !wantPlans) return;
    armedRef.current = false;
    if (wantEvents) {
      eventsBaselineCountRef.current = deck.events.rows.length;
      eventsExpecting.notePaginationExpected();
      deck.loadMoreEvents();
    }
    if (wantPlans) {
      plansBaselineCountRef.current = deck.plans.rows.length;
      plansExpecting.notePaginationExpected();
      deck.loadMorePlans();
    }
  };
  const maybePaginateRef = useRef(maybePaginate);
  maybePaginateRef.current = maybePaginate;

  // P9a: when Today loadMore settles, rearm if section sentinel stays near.
  useEffect(() => {
    if (deck.events.loadingMore) {
      eventsWasLoadingMoreRef.current = true;
      return;
    }
    if (!eventsWasLoadingMoreRef.current) return;
    eventsWasLoadingMoreRef.current = false;
    if (!opened || !visible) return;
    const baseline = eventsBaselineCountRef.current;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const root = rootRef.current;
        const eventsEnd = eventsEndRef.current;
        if (!root || !eventsEnd || !opened || !visible) return;
        const vh = root.clientHeight;
        if (vh <= 0) return;
        const distance =
          eventsEnd.getBoundingClientRect().top -
          root.getBoundingClientRect().bottom;
        if (
          !shouldRearmPeopleSectionAfterSettle({
            visible: true,
            hasMore: deck.events.hasMore,
            inFlight: deck.events.loadingMore,
            distanceToSectionEndPx: distance,
            viewportHeightPx: vh,
            settleRearmCount: eventsSettleRearmRef.current,
            contentGrew: deck.events.rows.length > baseline,
          })
        ) {
          return;
        }
        eventsSettleRearmRef.current += 1;
        armedRef.current = true;
        maybePaginateRef.current();
      });
    });
  }, [
    deck.events.loadingMore,
    deck.events.hasMore,
    deck.events.rows.length,
    opened,
    visible,
  ]);

  useEffect(() => {
    if (deck.plans.loadingMore) {
      plansWasLoadingMoreRef.current = true;
      return;
    }
    if (!plansWasLoadingMoreRef.current) return;
    plansWasLoadingMoreRef.current = false;
    if (!opened || !visible) return;
    const baseline = plansBaselineCountRef.current;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const root = rootRef.current;
        const plansEnd = plansEndRef.current;
        if (!root || !plansEnd || !opened || !visible) return;
        const vh = root.clientHeight;
        if (vh <= 0) return;
        const distance =
          plansEnd.getBoundingClientRect().top -
          root.getBoundingClientRect().bottom;
        if (
          !shouldRearmPeopleSectionAfterSettle({
            visible: true,
            hasMore: deck.plans.hasMore,
            inFlight: deck.plans.loadingMore,
            distanceToSectionEndPx: distance,
            viewportHeightPx: vh,
            settleRearmCount: plansSettleRearmRef.current,
            contentGrew: deck.plans.rows.length > baseline,
          })
        ) {
          return;
        }
        plansSettleRearmRef.current += 1;
        armedRef.current = true;
        maybePaginateRef.current();
      });
    });
  }, [
    deck.plans.loadingMore,
    deck.plans.hasMore,
    deck.plans.rows.length,
    opened,
    visible,
  ]);

  useEffect(() => {
    if (opened && visible) return;
    eventsSettleRearmRef.current = 0;
    plansSettleRearmRef.current = 0;
  }, [opened, visible]);

  const todayIdentityByPerson = useMemo(
    () => buildDiscoverIdentityByPersonKey(deck.events.rows),
    [deck.events.rows]
  );

  /**
   * Permanent schedule prep (Phase 2M, same as Combined):
   * structural incremental map (calendar-day) + shared clock relative remap.
   * Matched-occurrence window unchanged. Clock suspended while Today inactive.
   */
  const peopleActive = opened && visible;
  const scheduleTimeZone = peopleSourceContextEffectiveTimeZone(todayWindow);
  const scheduleClock = usePeopleScheduleSurfaceClock(
    peopleActive,
    scheduleTimeZone
  );

  const sourceContextBuild: PeopleSourceContextMapBuildResult | null =
    useMemo(() => {
      if (!peopleActive) return null;
      const now = new Date(scheduleClock.nowMs);
      return buildPeopleSourceContextMapIncremental(
        deck.events.rows,
        todayWindow,
        {
          previous: prevSourceMapRef.current ?? undefined,
          previousFingerprints: prevSourceFpRef.current ?? undefined,
          now,
          timeZone: scheduleTimeZone,
          freshnessBucket: scheduleClock.calendarDayBucket,
        }
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps -- minute ticks must not rebuild occurrence prep
    }, [
      peopleActive,
      deck.events.rows,
      todayWindow,
      scheduleTimeZone,
      scheduleClock.calendarDayBucket,
    ]);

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
        deck.patchPlanStatus(id, "pending");
        emitOpenPlanComposerToast("pending", notify, toastCopy);
      } else if (kind === "accepted") {
        deck.removePlan(id);
        emitOpenPlanComposerToast("accepted", notify, toastCopy);
      } else {
        deck.removePlan(id);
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
        if (status === "withdrawn") deck.patchPlanStatus(id, null);
        else if (status === "closed") deck.removePlan(id);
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
        ? formatOpenPlanSchedule(row.occurs_at, row.occurs_time_explicit !== false) ||
          null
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

  return (
    <>
      <div
        ref={rootRef}
        className="people-feed-list min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        style={{ paddingTop: topPad, paddingBottom: peopleFeedContentBottomPad() }}
        data-people-feed-list="true"
        data-people-discover-today="true"
        onScroll={() => {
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
              allow: opened && visible,
            });
          } else if (root) {
            lastBrowseScrollTopRef.current = root.scrollTop;
          }
          armedRef.current = true;
          eventsSettleRearmRef.current = 0;
          plansSettleRearmRef.current = 0;
          noteAppearanceFocusScroll();
          maybePaginate();
        }}
        data-people-discover-focused={focusedAppearanceKey ?? ""}
      >
        <div className={PEOPLE_DISCOVER_FEED_COLUMN_CLASS}>
          {sections !== "plans" ? (
          <section aria-label={peopleUiCopy.todayEventsHeading} data-people-today-section="events">
            {deck.events.loading && deck.events.rows.length === 0 ? (
              <PeopleDiscoverFeedSkeleton
                variant="initial"
                embeddedInFeedColumn
              />
            ) : null}
            {deck.events.error && deck.events.rows.length === 0 ? (
              <SectionError onRetry={deck.retryEvents} />
            ) : null}
            {deck.events.loaded &&
            !deck.events.error &&
            deck.events.rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center" data-people-today-empty="events">
                <p className="m-0 text-[14px] text-[var(--text)]/60">
                  {peopleUiCopy.todayEventsEmpty}
                </p>
                {onExploreOtherDates ? (
                  <button
                    type="button"
                    className="rounded-full border border-[var(--bottom-tab-border)] px-4 py-2 text-[13px] font-semibold text-[var(--text)]"
                    onClick={onExploreOtherDates}
                  >
                    {peopleUiCopy.todayExploreOtherDates}
                  </button>
                ) : null}
              </div>
            ) : null}
            {appearances.map((appearance) => {
              const lead = appearance.opportunities[0]!;
              const displayName = lead.display_name?.trim() || "Someone";
              const identity =
                todayIdentityByPerson.get(appearance.personKey) ??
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
                        todayWindow,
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
            {/* Phase 3B: sentinel stays for trigger geometry; chrome after cards. */}
            <div ref={eventsEndRef} data-people-today-section-end="events" />
          </section>
          ) : null}
          {sections !== "events" ? (
          <section aria-label={peopleUiCopy.todayPlansHeading} data-people-today-section="plans">
            {deck.plans.loading && deck.plans.rows.length === 0 ? (
              <PeoplePlansGroupsFeedSkeleton
                variant="initial"
                surface="plans"
                embeddedInFeedColumn
              />
            ) : null}
            {deck.plans.error && deck.plans.rows.length === 0 ? (
              <SectionError onRetry={deck.retryPlans} />
            ) : null}
            {deck.plans.loaded && !deck.plans.error && deck.plans.rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center" data-people-today-empty="plans">
                <p className="m-0 text-[14px] text-[var(--text)]/60">
                  {peopleUiCopy.todayPlansEmpty}
                </p>
                {onExploreOtherDates ? (
                  <button
                    type="button"
                    className="rounded-full border border-[var(--bottom-tab-border)] px-4 py-2 text-[13px] font-semibold text-[var(--text)]"
                    onClick={onExploreOtherDates}
                  >
                    {peopleUiCopy.todayExploreOtherDates}
                  </button>
                ) : null}
              </div>
            ) : null}
            {deck.plans.rows.map((row) => {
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
            <div ref={plansEndRef} data-people-today-section-end="plans" />
          </section>
          ) : null}
          {(eventsExpecting.showPaginationSkeleton ||
            plansExpecting.showPaginationSkeleton) ? (
            <div
              className="flex w-full flex-col"
              data-people-today-pagination-footer="true"
            >
              {sections !== "plans" && eventsExpecting.showPaginationSkeleton ? (
                <div
                  className="w-full"
                  data-people-today-pagination-skeleton="events"
                  data-people-today-pagination-expecting={
                    eventsExpecting.expectingPage ? "true" : undefined
                  }
                >
                  <PeopleDiscoverFeedSkeleton variant="pagination" />
                </div>
              ) : null}
              {sections !== "events" && plansExpecting.showPaginationSkeleton ? (
                <div
                  className="w-full"
                  data-people-today-pagination-skeleton="plans"
                  data-people-today-pagination-expecting={
                    plansExpecting.expectingPage ? "true" : undefined
                  }
                >
                  <PeoplePlansGroupsFeedSkeleton
                    variant="pagination"
                    surface="plans"
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          {onExploreOtherDates &&
          shouldShowTodayFilteredEnd([
            {
              included: sections !== "plans",
              loaded: deck.events.loaded,
              visibleCount: deck.events.rows.length,
              hasMore: deck.events.hasMore,
              pending:
                deck.events.loading ||
                deck.events.loadingMore ||
                eventsExpecting.expectingPage ||
                eventsExpecting.showPaginationSkeleton,
              error: deck.events.error,
            },
            {
              included: sections !== "events",
              loaded: deck.plans.loaded,
              visibleCount: deck.plans.rows.length,
              hasMore: deck.plans.hasMore,
              pending:
                deck.plans.loading ||
                deck.plans.loadingMore ||
                plansExpecting.expectingPage ||
                plansExpecting.showPaginationSkeleton,
              error: deck.plans.error,
            },
          ]) ? (
            <PeopleFilteredEndFooter onClear={onExploreOtherDates} />
          ) : null}
        </div>
      </div>
      {composer ? (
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
    <div className="flex flex-col items-center gap-2 py-6 text-center" data-people-today-error="true">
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
