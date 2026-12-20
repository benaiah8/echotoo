import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import { resetPeoplePhotoPromptSession } from "../../lib/peoplePhotoPromptSession";
import { shouldSuppressUnderlyingBackForPhotoPrompt } from "../../lib/pairUpPhotoPromptStore";
import { shouldSuppressUnderlyingBackForMediaGalleryLightbox } from "../../lib/mediaGalleryLightboxBackGuard";
import {
  resetMineCandidateProfileBackGuard,
  shouldSuppressUnderlyingBackForMineCandidateProfile,
} from "../../lib/people/mineCandidateProfileOverlayBackGuard";
import {
  resetGroupUpRequestNoteComposerBackGuard,
  shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer,
} from "../../lib/people/groupUpRequestNoteComposerBackGuard";
import {
  resetOpenPlanRequestNoteComposerBackGuard,
  shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer,
} from "../../lib/people/openPlanRequestNoteComposerBackGuard";
import { syncAppSafeAreaBottom } from "../../lib/appSafeAreaBottom";
import { PAIR_UP_DECK_KIND_DISCOVER } from "../../lib/pairUpCache";
import { discoverPairUpDeckOwnsPresentation } from "../../lib/people/pairUpProfileRefresh";
import type { DiscoverVisibleFeed } from "../../lib/people/peopleDiscoverToday";
import { useCombinedDiscoverCandidates } from "../../hooks/useCombinedDiscoverCandidates";
import { useOpenPlanCandidates } from "../../hooks/useOpenPlanCandidates";
import { useGroupUpCandidates } from "../../hooks/useGroupUpCandidates";
import { usePairUpCandidates } from "../../hooks/usePairUpCandidates";
import {
  useClosePeople,
  useTabActive,
} from "../../router/PersistentTabContainer.new";
import { tabTransitionNoteRetainedRender } from "../../lib/tabTransitionDebug";
import MatchDeckOverlay from "./MatchDeckOverlay";
import { trackPeopleVisit } from "../../lib/usageAnalytics";
import {
  peopleDebugBumpRender,
} from "../../lib/people/peopleDeckDebug";
import { PEOPLE_COMBINED_DISCOVER_RPC_ENABLED } from "../../lib/featureFlags";
import {
  dismissPeopleFilterSheetIfOpen,
  peopleAppliedFilterKey,
  PEOPLE_DATE_NONE,
  peopleListFilterFromSearch,
  peoplePlansListFilter,
  type PeopleDateChoice,
} from "../../lib/people/peopleSearchFilter";
import type { PeopleListFilter } from "../../lib/people/peopleListFilter";
import {
  clearPeopleFeedScroll,
  PEOPLE_DISCOVER_COMBINED_SCROLL_KEY,
  PEOPLE_DISCOVER_EVENTS_SCROLL_KEY,
  PEOPLE_OPEN_PLANS_SCROLL_KEY,
} from "../../lib/people/peopleFeedScrollMemory";
import { noteStability } from "../../lib/iosStabilityDiagnostics";

/**
 * Persistent People tab — vertical feed + global BottomTab.
 * Discover mounts warm by default; Plans/Groups stay lazy until first open.
 */
function PeoplePage() {
  tabTransitionNoteRetainedRender("people");
  peopleDebugBumpRender("peoplePage");
  useEffect(() => {
    noteStability("people_mount", { tab: "people", feed: "people" });
    return () =>
      noteStability("people_unmount", { tab: "people", feed: "people" });
  }, []);

  const isPeopleVisible = useTabActive("people");
  const { closePeople } = useClosePeople();
  /**
   * Standalone Events/Today pair-up deck. When Combined RPC is on, stay cold
   * until Events/Today is selected (Combined owns the default feed).
   */
  const [discoverOpened, setDiscoverOpened] = useState(
    () => !PEOPLE_COMBINED_DISCOVER_RPC_ENABLED
  );
  /** Combined is the cold Discover body. The overlay reports the painted feed. */
  const [discoverPaintedFeed, setDiscoverPaintedFeed] =
    useState<DiscoverVisibleFeed>("combined");
  const onDiscoverPaintedFeed = useCallback((feed: DiscoverVisibleFeed) => {
    setDiscoverPaintedFeed((prev) => (prev === feed ? prev : feed));
  }, []);
  const [openPlansOpened, setOpenPlansOpened] = useState(false);
  const [groupUpsOpened, setGroupUpsOpened] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [dateChoice, setDateChoice] = useState<PeopleDateChoice>(PEOPLE_DATE_NONE);
  const [listTarget, setListTarget] = useState({
    mode: "p2p" as "p2p" | "groups",
    scope: "discover",
    groupsTab: "new" as "new" | "yours",
  });
  const namedFilter = useMemo(
    () => peopleListFilterFromSearch({ query: searchQuery, date: dateChoice }),
    [dateChoice, searchQuery]
  );
  const plansFilter = useMemo(
    () => peoplePlansListFilter({ query: searchQuery, date: dateChoice }),
    [dateChoice, searchQuery]
  );
  const [appliedFilters, setAppliedFilters] = useState<{
    discover: PeopleListFilter | null;
    duo: PeopleListFilter | null;
    plans: PeopleListFilter | null;
    groups: PeopleListFilter | null;
  }>({ discover: null, duo: null, plans: null, groups: null });

  useEffect(() => {
    setAppliedFilters((prev) => {
      if (listTarget.mode === "groups") {
        if (listTarget.groupsTab !== "new") return prev;
        if (peopleAppliedFilterKey(prev.groups) === peopleAppliedFilterKey(namedFilter)) {
          return prev;
        }
        return { ...prev, groups: namedFilter };
      }
      if (listTarget.scope === "my_plans") {
        if (peopleAppliedFilterKey(prev.duo) === peopleAppliedFilterKey(namedFilter)) {
          return prev;
        }
        return { ...prev, duo: namedFilter };
      }
      if (listTarget.scope === "open_plans") {
        if (peopleAppliedFilterKey(prev.plans) === peopleAppliedFilterKey(plansFilter)) {
          return prev;
        }
        return { ...prev, plans: plansFilter };
      }
      if (peopleAppliedFilterKey(prev.discover) === peopleAppliedFilterKey(namedFilter)) {
        return prev;
      }
      return { ...prev, discover: namedFilter };
    });
  }, [listTarget, namedFilter, plansFilter]);

  const discoverFilterKey = peopleAppliedFilterKey(appliedFilters.discover);
  const plansFilterKey = peopleAppliedFilterKey(appliedFilters.plans);
  const seenDiscoverFilter = useRef<string | null>(null);
  const seenPlansFilter = useRef<string | null>(null);
  useEffect(() => {
    if (seenDiscoverFilter.current === null) {
      seenDiscoverFilter.current = discoverFilterKey;
      return;
    }
    if (seenDiscoverFilter.current === discoverFilterKey) return;
    seenDiscoverFilter.current = discoverFilterKey;
    clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY);
    clearPeopleFeedScroll(PEOPLE_DISCOVER_COMBINED_SCROLL_KEY);
  }, [discoverFilterKey]);
  useEffect(() => {
    if (seenPlansFilter.current === null) {
      seenPlansFilter.current = plansFilterKey;
      return;
    }
    if (seenPlansFilter.current === plansFilterKey) return;
    seenPlansFilter.current = plansFilterKey;
    clearPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY);
  }, [plansFilterKey]);

  const discoverLive =
    isPeopleVisible && listTarget.mode === "p2p" && listTarget.scope === "discover";
  const plansLive =
    isPeopleVisible && listTarget.mode === "p2p" && listTarget.scope === "open_plans";
  const groupsNewLive =
    isPeopleVisible && listTarget.mode === "groups" && listTarget.groupsTab === "new";
  const myPlans = usePairUpCandidates({ filter: appliedFilters.duo });
  const discover = usePairUpCandidates({
    kind: PAIR_UP_DECK_KIND_DISCOVER,
    enabled: discoverOpened,
    filter: appliedFilters.discover,
    followBrowsing: discoverLive,
    presentationActive:
      discoverLive && discoverPairUpDeckOwnsPresentation(discoverPaintedFeed),
  });
  const combinedDiscover = useCombinedDiscoverCandidates({
    enabled: PEOPLE_COMBINED_DISCOVER_RPC_ENABLED,
    filter: appliedFilters.discover,
    followBrowsing: discoverLive,
  });
  const openPlans = useOpenPlanCandidates({
    enabled: openPlansOpened,
    filter: appliedFilters.plans,
    followBrowsing: plansLive,
  });
  const groupUps = useGroupUpCandidates({
    enabled: groupUpsOpened,
    filter: appliedFilters.groups,
    followBrowsing: groupsNewLive,
  });

  const onRequestDiscoverMount = useCallback(() => {
    setDiscoverOpened(true);
  }, []);

  const onRequestOpenPlansMount = useCallback(() => {
    setOpenPlansOpened(true);
  }, []);

  const onRequestGroupUpsMount = useCallback(() => {
    setGroupUpsOpened(true);
  }, []);

  useEffect(() => {
    if (!isPeopleVisible) return;
    trackPeopleVisit();
  }, [isPeopleVisible]);

  useEffect(() => {
    if (!isPeopleVisible) {
      resetPeoplePhotoPromptSession();
      resetMineCandidateProfileBackGuard();
      resetGroupUpRequestNoteComposerBackGuard();
      resetOpenPlanRequestNoteComposerBackGuard();
      return;
    }
    syncAppSafeAreaBottom();
  }, [isPeopleVisible]);

  useEffect(() => {
    if (!isPeopleVisible) return;
    return subscribeAndroidHardwareBack(() => {
      if (shouldSuppressUnderlyingBackForPhotoPrompt()) return;
      if (shouldSuppressUnderlyingBackForMediaGalleryLightbox()) return;
      if (shouldSuppressUnderlyingBackForMineCandidateProfile()) return;
      if (shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()) return;
      if (shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()) return;
      if (dismissPeopleFilterSheetIfOpen()) return;
      /* Leave People tab — BottomTab remains the primary nav affordance. */
      closePeople();
    });
  }, [isPeopleVisible, closePeople]);

  return (
    <div
      className={[
        "people-route-surface flex h-full max-h-full w-full flex-col overflow-x-hidden overflow-y-hidden bg-[var(--app-canvas)] text-[var(--text)]",
        "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
      ].join(" ")}
      data-people-route-surface
      data-people-route-active={isPeopleVisible ? "true" : "false"}
      data-people-feed-shell="true"
      style={{
        height: "100%",
        maxHeight: "100%",
        /* Below BottomTab (z-40) so global nav stays clickable. */
        zIndex: isPeopleVisible ? 30 : undefined,
        position: "relative",
      }}
    >
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-x-hidden">
        <MatchDeckOverlay
          myPlans={myPlans}
          discover={discoverOpened ? discover : null}
          combinedDiscover={
            PEOPLE_COMBINED_DISCOVER_RPC_ENABLED ? combinedDiscover : null
          }
          openPlans={openPlansOpened ? openPlans : null}
          groupUps={groupUpsOpened ? groupUps : null}
          onRequestDiscoverMount={onRequestDiscoverMount}
          onDiscoverPaintedFeed={onDiscoverPaintedFeed}
          onRequestOpenPlansMount={onRequestOpenPlansMount}
          onRequestGroupUpsMount={onRequestGroupUpsMount}
          onClose={closePeople}
          searchQuery={searchQuery}
          dateChoice={dateChoice}
          onSearchQueryChange={setSearchQuery}
          onDateChoiceChange={setDateChoice}
          eventsScrollResetKey={discoverFilterKey}
          plansScrollResetKey={plansFilterKey}
          groupsScrollResetKey={peopleAppliedFilterKey(appliedFilters.groups)}
          onPeopleListTargetChange={setListTarget}
        />
      </div>
    </div>
  );
}

export default memo(PeoplePage);
