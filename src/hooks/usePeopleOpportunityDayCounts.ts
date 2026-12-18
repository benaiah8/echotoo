import { useEffect, useRef, useState } from "react";
import { useLiveDiscoveryScope } from "../lib/useBrowsingDiscoveryScope";
import {
  getInternationalReleaseEpoch,
  subscribeInternationalDiscoveryClosed,
} from "../lib/discoveryRequest";
import { useSyncExternalStore } from "react";
import type { PeopleCalendarSurface } from "../api/queries/getPeopleOpportunityDayCounts";
import { pickerMonthToStartYmd } from "../lib/homeCalendarMonthCountsCache";
import {
  loadPeopleOpportunityDayCounts,
  peopleOpportunityDayCountCacheKey,
  peopleOpportunityDayCountView,
  peekPeopleOpportunityDayCounts,
  type PeopleDayCountView,
} from "../lib/people/peopleOpportunityDayCountCache";

const IDLE: PeopleDayCountView = { status: "loading" };

/**
 * Monthly opportunity counts for the People filter calendar.
 * Disabled surfaces (Group Yours, closed sheet) do not call the RPC.
 */
export function usePeopleOpportunityDayCounts(params: {
  enabled: boolean;
  surface: PeopleCalendarSurface | null;
  displayMonth: Date;
  query?: string | null;
  userId?: string | null;
}): PeopleDayCountView {
  const { enabled, surface, displayMonth, query = "", userId = "" } = params;
  const monthStartYmd = pickerMonthToStartYmd(displayMonth);
  const discoveryScope = useLiveDiscoveryScope();
  const releaseEpoch = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    getInternationalReleaseEpoch,
    () => 0
  );
  const active = enabled && surface != null;
  const requestKey = active
    ? `${peopleOpportunityDayCountCacheKey({
        userId: userId || "pending",
        surface,
        monthStartYmd,
        query: surface === "discover_plans" ? "" : query,
      })}${surface === "duo" ? "" : `|r${releaseEpoch}`}`
    : "";
  void discoveryScope;

  const [state, setState] = useState<PeopleDayCountView>(IDLE);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const requestSeq = useRef(0);

  if (shownKey !== requestKey) {
    const peeked =
      active && userId
        ? peekPeopleOpportunityDayCounts(
            peopleOpportunityDayCountCacheKey({
              userId,
              surface: surface!,
              monthStartYmd,
              query: surface === "discover_plans" ? "" : query,
            })
          )
        : null;
    const next = peopleOpportunityDayCountView({
      enabled: active,
      requestKey,
      previousKey: shownKey,
      previous: state,
      peeked,
    });
    setShownKey(requestKey);
    setState(next);
  }

  useEffect(() => {
    if (!active || !surface) {
      requestSeq.current += 1;
      return;
    }
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    void (async () => {
      const result = await loadPeopleOpportunityDayCounts({
        surface,
        monthYmd: monthStartYmd,
        query: surface === "discover_plans" ? "" : query,
        signal: controller.signal,
      });
      if (controller.signal.aborted || seq !== requestSeq.current) return;
      if (result.status === "error" && result.error.message === "discovery-superseded") return;
      if (result.status === "ready" || result.status === "empty" || result.status === "error") {
        setState(
          result.status === "empty"
            ? { status: "empty" }
            : result.status === "ready"
              ? { status: "ready", countsByYmd: result.countsByYmd }
              : {
                  status: "error",
                  error: result.error,
                  missingRpc: result.missingRpc,
                }
        );
      }
    })();
    return () => {
      controller.abort();
    };
  }, [active, surface, monthStartYmd, query, requestKey]);

  return active ? state : IDLE;
}
