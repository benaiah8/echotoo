import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PEOPLE_DISCOVER_V3_ENABLED } from "../lib/featureFlags";
import {
  getDiscoverSessionWindowRevision,
  getDiscoverSessionWindowRevisionForFlag,
  peekDiscoverSessionWindow,
  subscribeDiscoverSessionWindowForFlag,
} from "../lib/people/discoverWindowContract";
import {
  addisTodayYmd,
  fetchTodayDiscoverEvents,
  fetchTodayOpenPlans,
  peopleTodayScopeTransition,
  rotateDiscoverEventsWindow,
  shouldFetchPeopleToday,
  type TodaySectionMode,
} from "../lib/people/peopleDiscoverToday";
import { useLiveDiscoveryScope } from "../lib/useBrowsingDiscoveryScope";
import type { OpenPlanCandidate, PairUpCandidate } from "../lib/people/types";

type Section<T> = {
  rows: T[];
  cursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  loaded: boolean;
};

function emptySection<T>(): Section<T> {
  return {
    rows: [],
    cursor: null,
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: false,
    loaded: false,
  };
}

function appendUnique<T>(prev: T[], next: T[], idOf: (row: T) => string): T[] {
  const seen = new Set(prev.map(idOf));
  const added = next.filter((row) => {
    const id = idOf(row);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return added.length === 0 ? prev : [...prev, ...added];
}

export function usePeopleDiscoverToday(input: {
  opened: boolean;
  visible: boolean;
  sections: TodaySectionMode;
}) {
  const enabled = shouldFetchPeopleToday(input);
  const discoveryScope = useLiveDiscoveryScope();
  const discoveryScopeRef = useRef(discoveryScope);
  const sections = input.sections;
  const [events, setEvents] = useState<Section<PairUpCandidate>>(emptySection);
  const [plans, setPlans] = useState<Section<OpenPlanCandidate>>(emptySection);
  const [day, setDay] = useState<string | null>(null);
  const dayRef = useRef<string | null>(null);
  const eventsRef = useRef(events);
  const plansRef = useRef(plans);
  const eventsGenRef = useRef(0);
  const plansGenRef = useRef(0);
  eventsRef.current = events;
  plansRef.current = plans;

  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const sessionRevision = useSyncExternalStore(
    subscribeDiscoverSessionWindowForFlag,
    getDiscoverSessionWindowRevisionForFlag
  );
  const seenWindowRevisionRef = useRef<number | null>(null);
  const eventsRefreshOwnsPublishRef = useRef(false);

  const loadEvents = useCallback(async (nextDay: string, cursor: string | null) => {
    const gen = eventsGenRef.current;
    const more = Boolean(cursor);
    setEvents((prev) => ({
      ...prev,
      loading: !more,
      loadingMore: more,
      error: false,
    }));
    try {
      const page = await fetchTodayDiscoverEvents({ day: nextDay, cursor });
      if (gen !== eventsGenRef.current || dayRef.current !== nextDay) return;
      if (
        PEOPLE_DISCOVER_V3_ENABLED &&
        page.discoverWindow !== peekDiscoverSessionWindow(page.viewerId)
      ) {
        setEvents((prev) => ({
          ...prev,
          loading: false,
          loadingMore: false,
        }));
        return;
      }
      setEvents((prev) => ({
        rows: more
          ? appendUnique(prev.rows, page.candidates, (row) => row.opportunity_id)
          : page.candidates,
        cursor: page.next_cursor ?? null,
        hasMore: page.has_more && Boolean(page.next_cursor),
        loading: false,
        loadingMore: false,
        error: false,
        loaded: true,
      }));
    } catch (err) {
      if (err instanceof Error && err.message === "discovery-superseded") return;
      if (gen !== eventsGenRef.current) return;
      setEvents((prev) => ({
        ...prev,
        loading: false,
        loadingMore: false,
        error: true,
        loaded: true,
      }));
    }
  }, []);

  const loadPlans = useCallback(async (nextDay: string, cursor: string | null) => {
    const gen = plansGenRef.current;
    const more = Boolean(cursor);
    setPlans((prev) => ({
      ...prev,
      loading: !more,
      loadingMore: more,
      error: false,
    }));
    try {
      const page = await fetchTodayOpenPlans({ day: nextDay, cursor });
      if (gen !== plansGenRef.current || dayRef.current !== nextDay) return;
      setPlans((prev) => ({
        rows: more
          ? appendUnique(prev.rows, page.candidates, (row) => row.opportunity_id)
          : page.candidates,
        cursor: page.next_cursor ?? null,
        hasMore: page.has_more && Boolean(page.next_cursor),
        loading: false,
        loadingMore: false,
        error: false,
        loaded: true,
      }));
    } catch (err) {
      if (err instanceof Error && err.message === "discovery-superseded") return;
      if (gen !== plansGenRef.current) return;
      setPlans((prev) => ({
        ...prev,
        loading: false,
        loadingMore: false,
        error: true,
        loaded: true,
      }));
    }
  }, []);

  const ensureSections = useCallback(
    (nextDay: string, which: TodaySectionMode) => {
      dayRef.current = nextDay;
      setDay(nextDay);
      if (
        which !== "plans" &&
        !eventsRef.current.loaded &&
        !eventsRef.current.loading
      ) {
        void loadEvents(nextDay, null);
      }
      if (
        which !== "events" &&
        !plansRef.current.loaded &&
        !plansRef.current.loading
      ) {
        void loadPlans(nextDay, null);
      }
    },
    [loadEvents, loadPlans]
  );

  const refresh = useCallback(
    async (which: TodaySectionMode) => {
      if (!enabled) return;
      if (PEOPLE_DISCOVER_V3_ENABLED && which !== "plans") {
        eventsRefreshOwnsPublishRef.current = true;
        try {
          await rotateDiscoverEventsWindow(true);
          seenWindowRevisionRef.current = getDiscoverSessionWindowRevision();
        } finally {
          eventsRefreshOwnsPublishRef.current = false;
        }
      }
      const nextDay = addisTodayYmd();
      if (!nextDay) return;
      const rolled = dayRef.current != null && dayRef.current !== nextDay;
      dayRef.current = nextDay;
      setDay(nextDay);
      if (rolled) {
        eventsGenRef.current += 1;
        plansGenRef.current += 1;
        setEvents(emptySection());
        setPlans(emptySection());
      }
      const tasks: Promise<void>[] = [];
      if (which !== "plans") {
        if (!rolled) eventsGenRef.current += 1;
        setEvents(emptySection());
        tasks.push(loadEvents(nextDay, null));
      }
      if (which !== "events") {
        if (!rolled) plansGenRef.current += 1;
        setPlans(emptySection());
        tasks.push(loadPlans(nextDay, null));
      }
      await Promise.all(tasks);
    },
    [enabled, loadEvents, loadPlans]
  );

  useEffect(() => {
    const action = peopleTodayScopeTransition({
      enabled,
      previousScope: discoveryScopeRef.current,
      nextScope: discoveryScope,
    });
    discoveryScopeRef.current = discoveryScope;
    if (action === "ignore") return;
    eventsGenRef.current += 1;
    plansGenRef.current += 1;
    setEvents(emptySection());
    setPlans(emptySection());
    if (action !== "reload") return;
    const nextDay = addisTodayYmd();
    if (!nextDay) return;
    dayRef.current = nextDay;
    setDay(nextDay);
    if (sections !== "plans") void loadEvents(nextDay, null);
    if (sections !== "events") void loadPlans(nextDay, null);
  }, [discoveryScope, enabled, loadEvents, loadPlans, sections]);

  useEffect(() => {
    if (!enabled) return;
    const nextDay = addisTodayYmd();
    if (!nextDay) return;
    if (dayRef.current && dayRef.current !== nextDay) {
      eventsGenRef.current += 1;
      plansGenRef.current += 1;
      setEvents(emptySection());
      setPlans(emptySection());
      dayRef.current = nextDay;
      setDay(nextDay);
      if (sections !== "plans") void loadEvents(nextDay, null);
      if (sections !== "events") void loadPlans(nextDay, null);
      return;
    }
    ensureSections(nextDay, sections);
  }, [enabled, ensureSections, loadEvents, loadPlans, sections]);

  useEffect(() => {
    if (!PEOPLE_DISCOVER_V3_ENABLED) return;
    if (!enabled || sections === "plans") return;
    if (eventsRefreshOwnsPublishRef.current) {
      seenWindowRevisionRef.current = sessionRevision;
      return;
    }
    if (seenWindowRevisionRef.current === sessionRevision) return;
    const firstSight = seenWindowRevisionRef.current === null;
    seenWindowRevisionRef.current = sessionRevision;
    if (firstSight) return;
    eventsGenRef.current += 1;
    setEvents(emptySection());
    const nextDay = dayRef.current ?? addisTodayYmd();
    if (!nextDay) return;
    dayRef.current = nextDay;
    setDay(nextDay);
    void loadEvents(nextDay, null);
  }, [enabled, loadEvents, sections, sessionRevision]);

  useEffect(() => {
    if (!enabled) return;
    const checkDay = () => {
      const nextDay = addisTodayYmd();
      if (!nextDay || nextDay === dayRef.current) return;
      eventsGenRef.current += 1;
      plansGenRef.current += 1;
      setEvents(emptySection());
      setPlans(emptySection());
      dayRef.current = nextDay;
      setDay(nextDay);
      const which = sectionsRef.current;
      if (which !== "plans") void loadEvents(nextDay, null);
      if (which !== "events") void loadPlans(nextDay, null);
    };
    const timer = window.setInterval(checkDay, 60_000);
    document.addEventListener("visibilitychange", checkDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkDay);
    };
  }, [enabled, loadEvents, loadPlans]);

  const loadMoreEvents = useCallback(() => {
    if (!enabled || sections === "plans") return;
    const current = eventsRef.current;
    const currentDay = dayRef.current;
    if (!currentDay || !current.cursor || !current.hasMore || current.loadingMore) {
      return;
    }
    void loadEvents(currentDay, current.cursor);
  }, [enabled, loadEvents, sections]);

  const loadMorePlans = useCallback(() => {
    if (!enabled || sections === "events") return;
    const current = plansRef.current;
    const currentDay = dayRef.current;
    if (!currentDay || !current.cursor || !current.hasMore || current.loadingMore) {
      return;
    }
    void loadPlans(currentDay, current.cursor);
  }, [enabled, loadPlans, sections]);

  const retryEvents = useCallback(() => {
    const currentDay = dayRef.current;
    if (!enabled || !currentDay) return;
    void loadEvents(currentDay, null);
  }, [enabled, loadEvents]);

  const retryPlans = useCallback(() => {
    const currentDay = dayRef.current;
    if (!enabled || !currentDay) return;
    void loadPlans(currentDay, null);
  }, [enabled, loadPlans]);

  const patchPlanStatus = useCallback(
    (opportunityId: string, status: "pending" | null) => {
      setPlans((prev) => ({
        ...prev,
        rows: prev.rows.map((row) =>
          row.opportunity_id === opportunityId
            ? { ...row, my_request_status: status }
            : row
        ),
      }));
    },
    []
  );

  const removePlan = useCallback((opportunityId: string) => {
    setPlans((prev) => ({
      ...prev,
      rows: prev.rows.filter((row) => row.opportunity_id !== opportunityId),
    }));
  }, []);

  return {
    day,
    events,
    plans,
    refresh,
    loadMoreEvents,
    loadMorePlans,
    retryEvents,
    retryPlans,
    patchPlanStatus,
    removePlan,
  };
}
