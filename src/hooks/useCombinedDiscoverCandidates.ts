/**
 * Combined Discover Architecture B — single cursor feed.
 * Only mounted when PEOPLE_COMBINED_DISCOVER_RPC_ENABLED.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  combinedDiscoverRankingCacheKey,
  listCombinedDiscoverCandidates,
} from "../api/services/discoverCombined";
import {
  appendCombinedDiscoverItems,
  uniqueCombinedDiscoverItems,
} from "../lib/people/combinedDiscoverPresentation";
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
}): UseCombinedDiscoverCandidatesResult {
  const limit = options?.limit ?? 20;
  const enabled = options?.enabled === true;
  const filterKey = peopleListFilterCacheKey(options?.filter);
  const filterRef = useRef(options?.filter ?? null);
  filterRef.current = options?.filter ?? null;

  const peopleActive = useTabActive("people");
  const peopleActiveRef = useRef(peopleActive);
  peopleActiveRef.current = peopleActive;

  const [items, setItems] = useState<CombinedDiscoverItem[]>([]);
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
    }) => {
      if (!enabledRef.current) return;
      const uid = userIdRef.current;
      if (!uid) return;
      if (opts.advanceWindow && peopleActiveRef.current) {
        windowRef.current = nextDiscoverWindow(windowRef.current);
      }
      const owns = () =>
        listGenerationRef.current === opts.generation && enabledRef.current;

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
          noteDiscoverLoadCandidatesAccepted({
            attemptId,
            generation: opts.generation,
            candidateCount: page.candidates.length,
            source:
              opts.reason === "hard_refresh"
                ? "hard_refresh"
                : opts.reason === "load_more"
                  ? "load_more"
                  : "rpc",
          });
        }

        setError(null);
        setHasMore(page.has_more);
        setNextCursor(page.next_cursor);
        setItems((prev) =>
          opts.replace
            ? uniqueCombinedDiscoverItems(page.candidates)
            : appendCombinedDiscoverItems(prev, page.candidates)
        );
        setHasLoaded(true);
        if (opts.replace) {
          loadedIdentityRef.current = `${uid}|${peopleListFilterCacheKey(filterRef.current)}`;
        }
      } catch (err) {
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
        if (opts.replace) {
          setItems([]);
          setHasMore(false);
          setNextCursor(null);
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
      });
    } finally {
      if (listGenerationRef.current === generation) setIsValidating(false);
    }
  }, [enabled, userId, fetchPage]);

  const hardRefresh = useCallback(async () => {
    if (!enabled || !userId) return;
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
      });
    } finally {
      if (listGenerationRef.current === generation) setLoading(false);
    }
  }, [enabled, userId, fetchPage]);

  const loadMore = useCallback(async () => {
    if (!enabled || !userId) return;
    if (!peopleActiveRef.current) return;
    if (!hasMoreRef.current || !nextCursorRef.current) return;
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
  }, [enabled, userId, fetchPage]);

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
      invalidateCombinedDiscoverDeck();
      setItems([]);
      setHasMore(false);
      setNextCursor(null);
      setHasLoaded(true);
      setLoading(false);
      setError(null);
      return;
    }
    const identity = `${userId}|${filterKey}`;
    if (!peopleActive) {
      if (loadedIdentityRef.current !== identity || !hasLoadedRef.current) {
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

    if (loadedIdentityRef.current === identity && hasLoadedRef.current) {
      const rankingKey = combinedDiscoverRankingCacheKey(windowRef.current);
      if (!isCombinedDiscoverDeckSoftStale(userId, filterKey, rankingKey)) return;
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

    listGenerationRef.current += 1;
    const generation = listGenerationRef.current;
    noteDiscoverLoadGenerationBump({
      attemptId: "",
      generation,
      reason: "filter",
    });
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
          force: false,
          advanceWindow: false,
          generation,
          reason: "cold",
        })
          .then(() => {
            if (!stillCurrent(generation, () => cancelled)) return;
            const rankingKey = combinedDiscoverRankingCacheKey(windowRef.current);
            if (!isCombinedDiscoverDeckSoftStale(userId, filterKey, rankingKey)) return;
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
  }, [enabled, userId, filterKey, fetchPage, peopleActive]);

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
