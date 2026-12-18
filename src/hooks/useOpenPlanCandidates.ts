import { useCallback, useEffect, useRef, useState } from "react";
import { listOpenPlanCandidates } from "../api/services/openPlans";
import { supabase } from "../lib/supabaseClient";
import {
  getCachedOpenPlanDeck,
  isOpenPlanDeckSoftStale,
  subscribeOpenPlanCache,
} from "../lib/openPlanCache";
import type { OpenPlanCandidate } from "../lib/people/types";
import { peopleDebugRecord } from "../lib/people/peopleDeckDebug";
import {
  peopleListFilterCacheKey,
  type PeopleListFilter,
} from "../lib/people/peopleListFilter";
import { scheduleAfterPeopleFirstPaint } from "../lib/peopleActivationPaint";
import { useTabActive } from "../router/PersistentTabContainer.new";
import {
  hiddenDiscoveryPresentation,
  useBrowsingDiscoveryScope,
  useLiveDiscoveryScope,
} from "../lib/useBrowsingDiscoveryScope";

export type UseOpenPlanCandidatesResult = {
  candidates: OpenPlanCandidate[];
  hasMore: boolean;
  loading: boolean;
  isValidating: boolean;
  error: Error | null;
  hasLoaded: boolean;
  refresh: () => Promise<void>;
  /** Manual hard refresh — replace page 0; invalidates in-flight loadMore. */
  hardRefresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  /** Immediate local patch — does not invent Accepted card state. */
  patchRequestStatus: (
    opportunityId: string,
    status: "pending" | null
  ) => void;
  /** Authoritative local drop; pair with overlay removedIds via one shared callback. */
  removeCandidate: (opportunityId: string) => void;
};

function uniqueByOpportunityId(
  rows: OpenPlanCandidate[]
): OpenPlanCandidate[] {
  const seen = new Set<string>();
  const out: OpenPlanCandidate[] = [];
  for (const row of rows) {
    if (seen.has(row.opportunity_id)) continue;
    seen.add(row.opportunity_id);
    out.push(row);
  }
  return out;
}

function appendPage(
  prev: OpenPlanCandidate[],
  incoming: OpenPlanCandidate[]
): OpenPlanCandidate[] {
  const seen = new Set(prev.map((row) => row.opportunity_id));
  const added = incoming.filter((row) => !seen.has(row.opportunity_id));
  return added.length === 0 ? prev : [...prev, ...added];
}

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(String(err));
}

/**
 * Open Plans browse deck. Defaults to `enabled: false` until People first
 * opens the Open Plans scope (8E.2 lazy mount).
 */
export function useOpenPlanCandidates(options?: {
  limit?: number;
  enabled?: boolean;
  /** Dates only. A name query is dropped before the request and the cache key. */
  filter?: PeopleListFilter | null;
  followBrowsing?: boolean;
}): UseOpenPlanCandidatesResult {
  const limit = options?.limit ?? 20;
  const enabled = options?.enabled === true;
  const followBrowsing = options?.followBrowsing === true;
  const followBrowsingRef = useRef(followBrowsing);
  followBrowsingRef.current = followBrowsing;
  const dateFilter: PeopleListFilter | null = options?.filter
    ? {
        occursFrom: options.filter.occursFrom,
        occursTo: options.filter.occursTo,
      }
    : null;
  const browsingScope = useBrowsingDiscoveryScope(followBrowsing);
  const liveScope = useLiveDiscoveryScope();
  const filterKey = peopleListFilterCacheKey(dateFilter) + browsingScope;
  const filterRef = useRef(dateFilter);
  filterRef.current = dateFilter;
  /** Pause automatic soft refresh while People tab is hidden (Duo pattern). */
  const peopleActive = useTabActive("people");
  const [candidates, setCandidates] = useState<OpenPlanCandidate[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  /** `undefined` = session not resolved yet; `null` = signed out. */
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const peopleActiveRef = useRef(peopleActive);
  peopleActiveRef.current = peopleActive;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const limitRef = useRef(limit);
  limitRef.current = limit;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const candidatesRef = useRef(candidates);
  candidatesRef.current = candidates;
  const hasLoadedRef = useRef(hasLoaded);
  hasLoadedRef.current = hasLoaded;
  const nextCursorRef = useRef(nextCursor);
  nextCursorRef.current = nextCursor;
  const seenFilterKeyRef = useRef<string | null>(null);
  const [paintedScope, setPaintedScope] = useState(filterKey);
  const hiddenRows = hiddenDiscoveryPresentation({
    follow: followBrowsing,
    liveScope,
    heldScope: browsingScope,
    hasPaintedRows: candidates.length > 0,
  });
  if (hiddenRows.dropPaintedRows) {
    candidatesRef.current = [];
    hasLoadedRef.current = false;
    nextCursorRef.current = null;
    setCandidates([]);
    setHasMore(false);
    setNextCursor(null);
    setHasLoaded(false);
    setLoading(false);
    setError(null);
  }
  if (followBrowsing && paintedScope !== filterKey) {
    setPaintedScope(filterKey);
    seenFilterKeyRef.current = "";
    candidatesRef.current = [];
    hasLoadedRef.current = false;
    nextCursorRef.current = null;
    setCandidates([]);
    setHasMore(false);
    setNextCursor(null);
    setHasLoaded(false);
    setLoading(true);
    setError(null);
  }
  const inflightRef = useRef<Promise<void> | null>(null);
  const listGenerationRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled) setUserId(session?.user?.id ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!cancelled) setUserId(session?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const revalidate = useCallback(async (force = false) => {
    if (!enabledRef.current) return;
    const uid = userIdRef.current;
    if (uid === undefined) return;
    if (!uid) {
      setCandidates([]);
      setHasMore(false);
      setNextCursor(null);
      setHasLoaded(false);
      setLoading(false);
      setIsValidating(false);
      return;
    }
    if (inflightRef.current) return inflightRef.current;

    const genAtStart = listGenerationRef.current;
    const run = (async () => {
      const usable =
        candidatesRef.current.length > 0 || hasLoadedRef.current;
      peopleDebugRecord("fetch:start", {
        hook: "openPlan",
        force,
        background: usable,
      });
      if (usable) {
        setIsValidating(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const page = await listOpenPlanCandidates({
          limit: limitRef.current,
          cursor: null,
          force,
          filter: filterRef.current,
        });
        if (genAtStart !== listGenerationRef.current) return;
        setCandidates(uniqueByOpportunityId(page.candidates));
        setHasMore(page.has_more);
        setNextCursor(page.next_cursor ?? null);
        setHasLoaded(true);
        hasLoadedRef.current = true;
        setError(null);
        peopleDebugRecord("fetch:complete", {
          hook: "openPlan",
          count: page.candidates.length,
          hasMore: page.has_more,
          hasCursor: Boolean(page.next_cursor),
        });
      } catch (err) {
        if (err instanceof Error && err.message === "discovery-superseded") return;
        if (genAtStart !== listGenerationRef.current) return;
        setError(toError(err));
        if (!hasLoadedRef.current) {
          setHasLoaded(true);
          hasLoadedRef.current = true;
        }
      } finally {
        setLoading(false);
        setIsValidating(false);
      }
    })();

    inflightRef.current = run;
    try {
      await run;
    } finally {
      if (inflightRef.current === run) inflightRef.current = null;
    }
  }, []);

  const refresh = useCallback(async () => {
    await revalidate(true);
  }, [revalidate]);

  const hardRefresh = useCallback(async () => {
    if (!enabledRef.current) return;
    const uid = userIdRef.current;
    if (uid === undefined) return;
    if (!uid) {
      setCandidates([]);
      setHasMore(false);
      setNextCursor(null);
      setHasLoaded(false);
      setLoading(false);
      setIsValidating(false);
      return;
    }
    const gen = ++listGenerationRef.current;
    const usable =
      candidatesRef.current.length > 0 || hasLoadedRef.current;
    if (usable) setIsValidating(true);
    else {
      setLoading(true);
      setError(null);
    }
    try {
      const page = await listOpenPlanCandidates({
        limit: limitRef.current,
        cursor: null,
        force: true,
        filter: filterRef.current,
      });
      if (gen !== listGenerationRef.current) return;
      setCandidates(uniqueByOpportunityId(page.candidates));
      setHasMore(page.has_more);
      setNextCursor(page.next_cursor ?? null);
      setHasLoaded(true);
      hasLoadedRef.current = true;
      setError(null);
    } catch (err) {
      if (err instanceof Error && err.message === "discovery-superseded") return;
      if (gen !== listGenerationRef.current) return;
      setError(toError(err));
      if (!usable) throw err;
      throw err;
    } finally {
      if (gen === listGenerationRef.current) {
        setLoading(false);
        setIsValidating(false);
      }
    }
  }, []);

  const patchRequestStatus = useCallback(
    (opportunityId: string, status: "pending" | null) => {
      if (!opportunityId) return;
      setCandidates((prev) => {
        let changed = false;
        const next = prev.map((row) => {
          if (row.opportunity_id !== opportunityId) return row;
          if (row.my_request_status === status) return row;
          changed = true;
          return { ...row, my_request_status: status };
        });
        if (!changed) return prev;
        candidatesRef.current = next;
        return next;
      });
    },
    []
  );

  const removeCandidate = useCallback((opportunityId: string) => {
    if (!opportunityId) return;
    setCandidates((prev) => {
      const next = prev.filter((row) => row.opportunity_id !== opportunityId);
      if (next.length === prev.length) return prev;
      candidatesRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    if (userId === undefined) return;
    if (!userId) {
      setCandidates([]);
      setHasMore(false);
      setNextCursor(null);
      setHasLoaded(false);
      setLoading(false);
      setIsValidating(false);
      hasLoadedRef.current = false;
      candidatesRef.current = [];
      nextCursorRef.current = null;
      return;
    }
    // Keep deck memory while People is hidden; resume soft checks on return.
    if (!peopleActive || !followBrowsingRef.current) return;

    if (seenFilterKeyRef.current !== filterKey) {
      const firstFilter = seenFilterKeyRef.current === null;
      seenFilterKeyRef.current = filterKey;
      if (!firstFilter) {
        listGenerationRef.current += 1;
        inflightRef.current = null;
        nextCursorRef.current = null;
        candidatesRef.current = [];
        hasLoadedRef.current = false;
        setCandidates([]);
        setNextCursor(null);
        setHasMore(false);
        setHasLoaded(false);
        setLoading(true);
      }
    }

    const cached = getCachedOpenPlanDeck(userId, filterKey);
    if (cached && candidatesRef.current.length === 0) {
      candidatesRef.current = cached.candidates;
      hasLoadedRef.current = true;
      nextCursorRef.current = cached.next_cursor ?? null;
      setCandidates(cached.candidates);
      setHasMore(cached.has_more);
      setNextCursor(cached.next_cursor ?? null);
      setLoading(false);
      setHasLoaded(true);
      peopleDebugRecord("cache:applied", {
        hook: "openPlan",
        count: cached.candidates.length,
        hasMore: cached.has_more,
      });
    } else if (!cached && !hasLoadedRef.current) {
      setLoading(true);
    }

    if (!cached) {
      // Cold path: load immediately so first paint can settle with data.
      void revalidate(false);
      return;
    }
    // N1b: soft-stale refresh is noncritical — paint retained deck first.
    let cancelDeferred: (() => void) | undefined;
    if (isOpenPlanDeckSoftStale(userId, filterKey)) {
      cancelDeferred = scheduleAfterPeopleFirstPaint(
        () => {
          if (!peopleActiveRef.current || !enabledRef.current) return;
          if (!userIdRef.current) return;
          void revalidate(true);
        },
        {
          isStillCurrent: () =>
            peopleActiveRef.current === true && enabledRef.current === true,
        }
      );
    }
    return () => {
      cancelDeferred?.();
    };
  }, [enabled, userId, peopleActive, followBrowsing, revalidate, filterKey]);

  useEffect(() => {
    if (!enabled) return;
    return subscribeOpenPlanCache(() => {
      if (!enabledRef.current) return;
      if (!peopleActiveRef.current) return;
      if (!userIdRef.current) return;
      void revalidate(true);
    });
  }, [enabled, revalidate]);

  const loadMore = useCallback(async () => {
    if (!enabledRef.current) return;
    const uid = userIdRef.current;
    if (!uid || !nextCursorRef.current) return;
    if (!hasMore) return;
    const gen = listGenerationRef.current;
    setError(null);
    peopleDebugRecord("loadMore:start", {
      hook: "openPlan",
      prevCount: candidatesRef.current.length,
      hasCursor: true,
    });
    try {
      const page = await listOpenPlanCandidates({
        limit: limitRef.current,
        cursor: nextCursorRef.current,
        filter: filterRef.current,
      });
      if (gen !== listGenerationRef.current) return;
      setCandidates((prev) => appendPage(prev, page.candidates));
      setHasMore(page.has_more);
      setNextCursor(page.next_cursor ?? null);
      peopleDebugRecord("loadMore:complete", {
        hook: "openPlan",
        added: page.candidates.length,
        hasMore: page.has_more,
      });
    } catch (err) {
      if (err instanceof Error && err.message === "discovery-superseded") return;
      if (gen !== listGenerationRef.current) return;
      setError(toError(err));
      throw err;
    }
  }, [hasMore]);

  return {
    candidates,
    hasMore,
    loading,
    isValidating,
    error,
    hasLoaded,
    refresh,
    hardRefresh,
    loadMore,
    patchRequestStatus,
    removeCandidate,
  };
}
