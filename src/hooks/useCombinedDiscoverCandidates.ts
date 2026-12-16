/**
 * Combined Discover Architecture B — single cursor feed.
 * Only mounted when PEOPLE_COMBINED_DISCOVER_RPC_ENABLED.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  combinedDiscoverRankingCacheKey,
  listCombinedDiscoverCandidates,
} from "../api/services/discoverCombined";
import { appendCombinedDiscoverItems } from "../lib/people/combinedDiscoverPresentation";
import {
  classifyDiscoverIdentityBump,
  combinedDiscoverDeckFilterKey,
  combinedDiscoverReplaceFailure,
  discoverScopeChangeBypassesCache,
  nextCombinedDiscoverContinuation,
  planCombinedDiscoverPageZero,
  type DiscoverIdentityParts,
} from "../lib/people/combinedDiscoverContinuation";
import {
  invalidateCombinedDiscoverDeck,
  isCombinedDiscoverDeckSoftStale,
} from "../lib/combinedDiscoverCache";
import {
  peopleListFilterCacheKey,
  type PeopleListFilter,
} from "../lib/people/peopleListFilter";
import {
  discoverWindowFromUserId,
  nextDiscoverWindow,
} from "../lib/people/discoverWindowContract";
import {
  noteDiscoverLoadAttemptStart as noteDiscoverLoadAttemptStartRaw,
  noteDiscoverLoadCacheHit as noteDiscoverLoadCacheHitRaw,
  noteDiscoverLoadCandidatesAccepted as noteDiscoverLoadCandidatesAcceptedRaw,
  noteDiscoverLoadCandidatesDiscarded as noteDiscoverLoadCandidatesDiscardedRaw,
  noteDiscoverLoadGenerationBump as noteDiscoverLoadGenerationBumpRaw,
  noteDiscoverLoadRequestStart as noteDiscoverLoadRequestStartRaw,
  noteDiscoverLoadRpcComplete as noteDiscoverLoadRpcCompleteRaw,
} from "../lib/people/discoverLoadPresentationDebug";
import { scheduleAfterPeopleFirstPaint } from "../lib/peopleActivationPaint";
import { useTabActive } from "../router/PersistentTabContainer.new";
import { discoveryRequestScope } from "../lib/discoveryRequest";
import {
  hiddenDiscoveryPresentation,
  useBrowsingDiscoveryScope,
  useLiveDiscoveryScope,
} from "../lib/useBrowsingDiscoveryScope";
import { supabase } from "../lib/supabaseClient";
import type { CombinedDiscoverItem } from "../lib/people/types";

const COMBINED_LOAD_SURFACE = "combined" as const;
const noteDiscoverLoadAttemptStart: typeof noteDiscoverLoadAttemptStartRaw = (
  input
) => noteDiscoverLoadAttemptStartRaw({ ...input, surface: COMBINED_LOAD_SURFACE });
const noteDiscoverLoadCacheHit: typeof noteDiscoverLoadCacheHitRaw = (input) =>
  noteDiscoverLoadCacheHitRaw({ ...input, surface: COMBINED_LOAD_SURFACE });
const noteDiscoverLoadCandidatesAccepted: typeof noteDiscoverLoadCandidatesAcceptedRaw =
  (input) =>
    noteDiscoverLoadCandidatesAcceptedRaw({
      ...input,
      surface: COMBINED_LOAD_SURFACE,
    });
const noteDiscoverLoadCandidatesDiscarded: typeof noteDiscoverLoadCandidatesDiscardedRaw =
  (input) =>
    noteDiscoverLoadCandidatesDiscardedRaw({
      ...input,
      surface: COMBINED_LOAD_SURFACE,
    });
const noteDiscoverLoadGenerationBump: typeof noteDiscoverLoadGenerationBumpRaw = (
  input
) =>
  noteDiscoverLoadGenerationBumpRaw({
    ...input,
    surface: COMBINED_LOAD_SURFACE,
  });
const noteDiscoverLoadRequestStart: typeof noteDiscoverLoadRequestStartRaw = (
  input
) => noteDiscoverLoadRequestStartRaw({ ...input, surface: COMBINED_LOAD_SURFACE });
const noteDiscoverLoadRpcComplete: typeof noteDiscoverLoadRpcCompleteRaw = (
  input
) => noteDiscoverLoadRpcCompleteRaw({ ...input, surface: COMBINED_LOAD_SURFACE });

export type UseCombinedDiscoverCandidatesResult = {
  items: CombinedDiscoverItem[];
  hasMore: boolean;
  loading: boolean;
  isValidating: boolean;
  error: Error | null;
  hasLoaded: boolean;
  refresh: () => Promise<void>;
  hardRefresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  patchPlanStatus: (
    opportunityId: string,
    status: "pending" | null
  ) => void;
  removeItem: (opportunityId: string) => void;
};

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(String(err));
}

export function useCombinedDiscoverCandidates(options?: {
  limit?: number;
  enabled?: boolean;
  filter?: PeopleListFilter | null;
  followBrowsing?: boolean;
}): UseCombinedDiscoverCandidatesResult {
  const limit = options?.limit ?? 20;
  const enabled = options?.enabled === true;
  const followBrowsing = options?.followBrowsing === true;
  const followBrowsingRef = useRef(followBrowsing);
  followBrowsingRef.current = followBrowsing;
  const browsingScope = useBrowsingDiscoveryScope(followBrowsing);
  const liveScope = useLiveDiscoveryScope();
  const filterKey = peopleListFilterCacheKey(options?.filter);
  const filterRef = useRef(options?.filter ?? null);
  filterRef.current = options?.filter ?? null;

  const peopleActive = useTabActive("people");
  const peopleActiveRef = useRef(peopleActive);
  peopleActiveRef.current = peopleActive;

  const [items, setItems] = useState<CombinedDiscoverItem[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const hasLoadedRef = useRef(false);
  hasLoadedRef.current = hasLoaded;
  /** Page-0 identity already accepted for this viewer+filter. Hidden returns reuse it. */
  const loadedIdentityRef = useRef<string | null>(null);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const nextCursorRef = useRef(nextCursor);
  nextCursorRef.current = nextCursor;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadMoreInFlightRef = useRef(false);
  const listGenerationRef = useRef(0);
  const windowRef = useRef(0);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const softRefreshInFlightRef = useRef(false);
  /** True after a continuation page has been accepted for this identity. */
  const continuationAcceptedRef = useRef(false);
  /** Bumps when a population replace or a continuation commits. */
  const feedEpochRef = useRef(0);
  const noGrowthRetriesRef = useRef(0);
  const continuationPauseRef = useRef(false);
  const identityPartsRef = useRef<DiscoverIdentityParts | null>(null);
  const resetContinuation = () => {
    continuationAcceptedRef.current = false;
    continuationPauseRef.current = false;
    noGrowthRetriesRef.current = 0;
    feedEpochRef.current += 1;
  };
  const [paintedScope, setPaintedScope] = useState(browsingScope);
  const hiddenRows = hiddenDiscoveryPresentation({
    follow: followBrowsing,
    liveScope,
    heldScope: browsingScope,
    hasPaintedRows: items.length > 0,
  });
  if (hiddenRows.dropPaintedRows) {
    loadedIdentityRef.current = null;
    hasLoadedRef.current = false;
    resetContinuation();
    setItems([]);
    setHasMore(false);
    setNextCursor(null);
    setHasLoaded(false);
    setLoading(false);
    setError(null);
  }
  if (followBrowsing && paintedScope !== browsingScope) {
    setPaintedScope(browsingScope);
    loadedIdentityRef.current = null;
    hasLoadedRef.current = false;
    resetContinuation();
    setItems([]);
    setHasMore(false);
    setNextCursor(null);
    setHasLoaded(false);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setUserId(data.session?.user?.id ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const id = (userId ?? "").trim();
    if (!id) return;
    if (windowRef.current === 0) {
      windowRef.current = discoverWindowFromUserId(id);
    }
  }, [userId]);

  const fetchPage = useCallback(
    async (opts: {
      cursor: string | null;
      replace: boolean;
      force: boolean;
      advanceWindow: boolean;
      generation: number;
      reason: "cold" | "soft_revalidate" | "filter" | "hard_refresh" | "load_more";
      attemptId?: string;
      /** Identity this response is allowed to mark as loaded. */
      acceptIdentity?: string;
      /** Explicit refresh or a new identity. Same-identity revalidation reconciles. */
      forceReplace?: boolean;
    }) => {
      if (!enabledRef.current) return;
      const uid = userIdRef.current;
      if (!uid) return;
      if (opts.advanceWindow && peopleActiveRef.current) {
        windowRef.current = nextDiscoverWindow(windowRef.current);
      }
      const epochAtStart = feedEpochRef.current;
      const owns = () =>
        listGenerationRef.current === opts.generation &&
        enabledRef.current &&
        feedEpochRef.current === epochAtStart;

      const attemptId =
        opts.attemptId ||
        noteDiscoverLoadRequestStart({
          generation: opts.generation,
          reason: opts.reason,
          force: opts.force,
          background: opts.reason === "soft_revalidate",
          peopleActive: peopleActiveRef.current,
        });

      try {
        const { page, fromCache } = await listCombinedDiscoverCandidates({
          limit,
          cursor: opts.cursor,
          filter: filterRef.current,
          discoverWindow: windowRef.current,
          force: opts.force,
        });
        if (!owns()) {
          noteDiscoverLoadCandidatesDiscarded({
            attemptId,
            generation: opts.generation,
            reason: "stale_generation",
          });
          return;
        }
        if (userIdRef.current !== uid) {
          noteDiscoverLoadCandidatesDiscarded({
            attemptId,
            generation: opts.generation,
            reason: "user_changed",
          });
          return;
        }

        if (fromCache) {
          noteDiscoverLoadCacheHit({
            attemptId,
            generation: opts.generation,
            candidateCount: page.candidates.length,
          });
        } else {
          noteDiscoverLoadRpcComplete({
            attemptId,
            generation: opts.generation,
            candidateCount: page.candidates.length,
            hasMore: page.has_more,
            ok: true,
          });
        }

        setError(null);
        if (opts.replace) {
          if (!owns()) {
            noteDiscoverLoadCandidatesDiscarded({
              attemptId,
              generation: opts.generation,
              reason: "superseded_continuation",
            });
            return;
          }
          const plan = planCombinedDiscoverPageZero({
            current: itemsRef.current,
            incoming: page.candidates,
            continued: continuationAcceptedRef.current,
            forceReplace: opts.forceReplace === true,
            headLimit: limit,
          });
          if (plan.action === "keep") {
            noteDiscoverLoadCandidatesDiscarded({
              attemptId,
              generation: opts.generation,
              reason: "superseded_continuation",
            });
            if (opts.acceptIdentity) loadedIdentityRef.current = opts.acceptIdentity;
            setHasLoaded(true);
            return;
          }
          itemsRef.current = plan.items;
          setItems(plan.items);
          if (plan.action === "replace") {
            setHasMore(page.has_more);
            setNextCursor(page.next_cursor);
            continuationAcceptedRef.current = false;
            noGrowthRetriesRef.current = 0;
            continuationPauseRef.current = false;
            feedEpochRef.current += 1;
          }
          noteDiscoverLoadCandidatesAccepted({
            attemptId,
            generation: opts.generation,
            candidateCount: plan.items.length,
            source:
              opts.reason === "hard_refresh"
                ? "hard_refresh"
                : fromCache
                  ? "cache"
                  : "rpc",
            softTailPreserved: plan.action === "refresh_head",
          });
          if (opts.acceptIdentity) loadedIdentityRef.current = opts.acceptIdentity;
        } else {
          if (!owns()) {
            noteDiscoverLoadCandidatesDiscarded({
              attemptId,
              generation: opts.generation,
              reason: "superseded_continuation",
            });
            return;
          }
          const previous = itemsRef.current;
          const previousCursor = nextCursorRef.current;
          const nextItems = appendCombinedDiscoverItems(previous, page.candidates);
          const growth = nextCombinedDiscoverContinuation({
            previousCount: previous.length,
            nextCount: nextItems.length,
            hasMore: page.has_more,
            retries: noGrowthRetriesRef.current,
          });
          noGrowthRetriesRef.current = growth.retries;
          continuationPauseRef.current = growth.pause;
          itemsRef.current = nextItems;
          setItems(nextItems);
          setHasMore(page.has_more);
          setNextCursor(page.next_cursor);
          if (nextItems.length > previous.length || page.next_cursor !== previousCursor) {
            continuationAcceptedRef.current = true;
          }
          feedEpochRef.current += 1;
          noteDiscoverLoadCandidatesAccepted({
            attemptId,
            generation: opts.generation,
            candidateCount: nextItems.length,
            source: "load_more",
          });
        }
        setHasLoaded(true);
      } catch (err) {
        if (err instanceof Error && err.message === "discovery-superseded") return;
        if (!owns()) {
          noteDiscoverLoadCandidatesDiscarded({
            attemptId,
            generation: opts.generation,
            reason: "stale_generation",
          });
          return;
        }
        noteDiscoverLoadRpcComplete({
          attemptId,
          generation: opts.generation,
          candidateCount: 0,
          hasMore: false,
          ok: false,
        });
        setError(toError(err));
        if (
          opts.replace &&
          combinedDiscoverReplaceFailure(itemsRef.current.length) === "clear_unloaded"
        ) {
          itemsRef.current = [];
          setItems([]);
          setHasMore(false);
          setNextCursor(null);
          continuationAcceptedRef.current = false;
        }
      }
    },
    [limit]
  );

  const refresh = useCallback(async () => {
    if (!enabled || !userId) return;
    const generation = listGenerationRef.current;
    setIsValidating(true);
    try {
      await fetchPage({
        cursor: null,
        replace: true,
        force: true,
        advanceWindow: false,
        generation,
        reason: "soft_revalidate",
        forceReplace: false,
        acceptIdentity: `${userId}|${peopleListFilterCacheKey(filterRef.current)}${browsingScope}`,
      });
    } finally {
      if (listGenerationRef.current === generation) setIsValidating(false);
    }
  }, [enabled, userId, browsingScope, fetchPage]);

  const hardRefresh = useCallback(async () => {
    if (!enabled || !userId) return;
    resetContinuation();
    listGenerationRef.current += 1;
    const generation = listGenerationRef.current;
    noteDiscoverLoadAttemptStart({
      reason: "hard_refresh",
      generation,
      force: true,
      peopleActive: peopleActiveRef.current,
    });
    noteDiscoverLoadGenerationBump({
      attemptId: "",
      generation,
      reason: "hard_refresh",
    });
    setLoading(true);
    setIsValidating(false);
    setError(null);
    try {
      await fetchPage({
        cursor: null,
        replace: true,
        force: true,
        advanceWindow: true,
        generation,
        reason: "hard_refresh",
        forceReplace: true,
        acceptIdentity: `${userId}|${peopleListFilterCacheKey(filterRef.current)}${browsingScope}`,
      });
    } finally {
      if (listGenerationRef.current === generation) setLoading(false);
    }
  }, [enabled, userId, browsingScope, fetchPage]);

  const loadMore = useCallback(async () => {
    if (!enabled || !userId) return;
    if (!peopleActiveRef.current) return;
    if (!hasMoreRef.current || !nextCursorRef.current) return;
    if (continuationPauseRef.current) return;
    if (loadMoreInFlightRef.current) return;
    loadMoreInFlightRef.current = true;
    const generation = listGenerationRef.current;
    try {
      await fetchPage({
        cursor: nextCursorRef.current,
        replace: false,
        force: true,
        advanceWindow: false,
        generation,
        reason: "load_more",
      });
    } finally {
      loadMoreInFlightRef.current = false;
    }
  }, [enabled, userId, browsingScope, fetchPage]);

  const patchPlanStatus = useCallback(
    (opportunityId: string, status: "pending" | null) => {
      setItems((prev) =>
        prev.map((item) => {
          if (item.kind !== "plan" || item.row.opportunity_id !== opportunityId) {
            return item;
          }
          return {
            kind: "plan",
            row: { ...item.row, my_request_status: status },
          };
        })
      );
    },
    []
  );

  const removeItem = useCallback((opportunityId: string) => {
    setItems((prev) =>
      prev.filter((item) => item.row.opportunity_id !== opportunityId)
    );
  }, []);

  // Initial / filter identity load
  useEffect(() => {
    if (!enabled || userId == null) return;
    if (userId === null) {
      loadedIdentityRef.current = null;
      identityPartsRef.current = null;
      itemsRef.current = [];
      resetContinuation();
      invalidateCombinedDiscoverDeck();
      setItems([]);
      setHasMore(false);
      setNextCursor(null);
      setHasLoaded(true);
      setLoading(false);
      setError(null);
      return;
    }
    const discoveryScope = browsingScope;
    const identity = `${userId}|${filterKey}${discoveryScope}`;
    if (!peopleActive || !followBrowsingRef.current) {
      if (!peopleActive && (loadedIdentityRef.current !== identity || !hasLoadedRef.current)) {
        noteDiscoverLoadCandidatesDiscarded({
          generation: listGenerationRef.current,
          reason: "people_inactive",
        });
      }
      return;
    }

    const stillCurrent = (generation: number, cancelled: () => boolean) =>
      !cancelled() &&
      peopleActiveRef.current === true &&
      listGenerationRef.current === generation &&
      enabledRef.current;

    const deckFilterKey = combinedDiscoverDeckFilterKey(
      filterKey,
      discoveryRequestScope()
    );
    if (loadedIdentityRef.current === identity && hasLoadedRef.current) {
      const rankingKey = combinedDiscoverRankingCacheKey(windowRef.current);
      if (!isCombinedDiscoverDeckSoftStale(userId, deckFilterKey, rankingKey)) return;
      if (softRefreshInFlightRef.current) return;
      const generation = listGenerationRef.current;
      let cancelled = false;
      const cancelDeferred = scheduleAfterPeopleFirstPaint(
        () => {
          if (!stillCurrent(generation, () => cancelled)) {
            if (!cancelled && !peopleActiveRef.current) {
              noteDiscoverLoadCandidatesDiscarded({
                generation,
                reason: "people_inactive",
              });
            }
            return;
          }
          if (softRefreshInFlightRef.current) return;
          softRefreshInFlightRef.current = true;
          setIsValidating(true);
          void fetchPage({
            cursor: null,
            replace: true,
            force: true,
            advanceWindow: false,
            generation,
            reason: "soft_revalidate",
            forceReplace: false,
            acceptIdentity: identity,
          }).finally(() => {
            softRefreshInFlightRef.current = false;
            if (listGenerationRef.current === generation) setIsValidating(false);
          });
        },
        {
          isStillCurrent: () => stillCurrent(generation, () => cancelled),
        }
      );
      return () => {
        cancelled = true;
        cancelDeferred();
      };
    }

    const nextParts = { userId, filterKey, scope: discoveryScope };
    const previousScope = identityPartsRef.current?.scope ?? null;
    const bumpReason = classifyDiscoverIdentityBump(
      identityPartsRef.current,
      nextParts
    );
    identityPartsRef.current = nextParts;
    resetContinuation();
    listGenerationRef.current += 1;
    const generation = listGenerationRef.current;
    noteDiscoverLoadGenerationBump({
      attemptId: "",
      generation,
      reason: bumpReason,
    });
    itemsRef.current = [];
    setItems([]);
    setHasMore(false);
    setNextCursor(null);
    setLoading(true);
    setError(null);
    let cancelled = false;
    const cancelDeferred = scheduleAfterPeopleFirstPaint(
      () => {
        if (!stillCurrent(generation, () => cancelled)) {
          if (!cancelled && listGenerationRef.current === generation) {
            noteDiscoverLoadCandidatesDiscarded({
              generation,
              reason: peopleActiveRef.current ? "stale_generation" : "people_inactive",
            });
            setLoading(false);
          }
          return;
        }
        void fetchPage({
          cursor: null,
          replace: true,
          force: discoverScopeChangeBypassesCache(previousScope, discoveryScope),
          advanceWindow: false,
          generation,
          reason: "cold",
          forceReplace: true,
          acceptIdentity: identity,
        })
          .then(() => {
            if (!stillCurrent(generation, () => cancelled)) return;
            const rankingKey = combinedDiscoverRankingCacheKey(windowRef.current);
            if (!isCombinedDiscoverDeckSoftStale(userId, deckFilterKey, rankingKey)) return;
            if (softRefreshInFlightRef.current) return;
            softRefreshInFlightRef.current = true;
            setIsValidating(true);
            void fetchPage({
              cursor: null,
              replace: true,
              force: true,
              advanceWindow: false,
              generation,
              reason: "soft_revalidate",
              forceReplace: false,
              acceptIdentity: identity,
            }).finally(() => {
              softRefreshInFlightRef.current = false;
              if (listGenerationRef.current === generation) setIsValidating(false);
            });
          })
          .finally(() => {
            if (listGenerationRef.current === generation) setLoading(false);
          });
      },
      {
        isStillCurrent: () => stillCurrent(generation, () => cancelled),
      }
    );
    return () => {
      cancelled = true;
      cancelDeferred();
      if (listGenerationRef.current === generation && !hasLoadedRef.current) {
        setLoading(false);
      }
    };
  }, [enabled, userId, filterKey, fetchPage, peopleActive, followBrowsing, browsingScope]);

  return {
    items,
    hasMore,
    loading,
    isValidating,
    error,
    hasLoaded,
    refresh,
    hardRefresh,
    loadMore,
    patchPlanStatus,
    removeItem,
  };
}
