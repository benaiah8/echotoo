import { useEffect, useRef, useState } from "react";
import { useLiveDiscoveryScope } from "../lib/useBrowsingDiscoveryScope";
import {
  getInternationalReleaseEpoch,
  subscribeInternationalDiscoveryClosed,
} from "../lib/discoveryRequest";
import { useSyncExternalStore } from "react";
import type { HomeHangoutOccurrenceDayCountsMap } from "../api/queries/getHomeHangoutOccurrenceDayCounts";
import {
  invalidateHomeCalendarMonthCountsCache,
  loadHomeCalendarMonthCounts,
  peekHomeCalendarMonthCounts,
  pickerMonthToStartYmd,
} from "../lib/homeCalendarMonthCountsCache";

export type HomeCalendarMonthCountsStatus = "idle" | "loading" | "ready" | "error";

export type HomeCalendarMonthCountsState = {
  status: HomeCalendarMonthCountsStatus;
  /** Present only when status is `ready`. Empty map = no events that month. */
  countsByYmd: HomeHangoutOccurrenceDayCountsMap | null;
  missingRpc: boolean;
};

const INITIAL: HomeCalendarMonthCountsState = {
  status: "idle",
  countsByYmd: null,
  missingRpc: false,
};

/**
 * What to show before a fetch settles.
 * A cache hit or the same month's current ready map stays visible.
 * A different month or friends filter never keeps the previous map.
 */
export function nextHomeCalendarCountsState(input: {
  enabled: boolean;
  peeked: HomeHangoutOccurrenceDayCountsMap | null;
  previous: HomeCalendarMonthCountsState;
  previousKey: string | null;
  requestKey: string;
}): HomeCalendarMonthCountsState {
  if (!input.enabled) return INITIAL;
  if (input.peeked) {
    return {
      status: "ready",
      countsByYmd: input.peeked,
      missingRpc: false,
    };
  }
  if (
    input.previousKey === input.requestKey &&
    input.previous.status === "ready" &&
    input.previous.countsByYmd
  ) {
    return input.previous;
  }
  return { status: "loading", countsByYmd: null, missingRpc: false };
}

export type UseHomeCalendarMonthCountsParams = {
  enabled: boolean;
  displayMonth: Date;
  friendsOnly: boolean;
  refreshEpoch?: number;
};

/**
 * Lazy monthly hangout counts for the Home filter calendar.
 * No fetch until `enabled` (drawer calendar visible).
 */
export function useHomeCalendarMonthCounts(
  params: UseHomeCalendarMonthCountsParams
): HomeCalendarMonthCountsState {
  const { enabled, displayMonth, friendsOnly, refreshEpoch = 0 } = params;
  const monthStartYmd = pickerMonthToStartYmd(displayMonth);
  const discoveryScope = useLiveDiscoveryScope();
  const releaseEpoch = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    getInternationalReleaseEpoch,
    () => 0
  );

  const [state, setState] = useState<HomeCalendarMonthCountsState>(INITIAL);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const requestKey = enabled
    ? `${monthStartYmd}|${friendsOnly ? "1" : "0"}${discoveryScope}|r${releaseEpoch}`
    : "";

  if (shownKey !== requestKey) {
    const peeked = enabled
      ? peekHomeCalendarMonthCounts({ monthStartYmd, friendsOnly })
      : null;
    const next = nextHomeCalendarCountsState({
      enabled,
      peeked,
      previous: state,
      previousKey: shownKey,
      requestKey,
    });
    setShownKey(requestKey);
    setState(next);
  }

  const prevRefreshEpoch = useRef(refreshEpoch);
  useEffect(() => {
    if (!enabled) return;
    if (refreshEpoch !== prevRefreshEpoch.current) {
      prevRefreshEpoch.current = refreshEpoch;
      if (refreshEpoch > 0) {
        invalidateHomeCalendarMonthCountsCache();
      }
    }
  }, [refreshEpoch, enabled]);

  useEffect(() => {
    if (!enabled) {
      requestSeq.current += 1;
      setState(INITIAL);
      return;
    }

    const seq = ++requestSeq.current;
    const controller = new AbortController();

    setState((previous) =>
      nextHomeCalendarCountsState({
        enabled: true,
        peeked: peekHomeCalendarMonthCounts({ monthStartYmd, friendsOnly }),
        previous,
        previousKey: requestKey,
        requestKey,
      })
    );

    void (async () => {
      const result = await loadHomeCalendarMonthCounts({
        monthStartYmd,
        friendsOnly,
        signal: controller.signal,
      });

      if (controller.signal.aborted || seq !== requestSeq.current) return;

      if (!result.ok && result.error.message === "discovery-superseded") return;

      if (result.ok) {
        setState({
          status: "ready",
          countsByYmd: result.countsByYmd,
          missingRpc: false,
        });
        return;
      }

      setState({
        status: "error",
        countsByYmd: null,
        missingRpc: result.missingRpc,
      });
    })();

    return () => {
      controller.abort();
    };
  }, [enabled, monthStartYmd, friendsOnly, refreshEpoch, requestKey]);

  return state;
}
