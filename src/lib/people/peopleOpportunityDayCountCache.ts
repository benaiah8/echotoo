import { supabase } from "../supabaseClient";
import { discoveryRequestScope } from "../discoveryRequest";
import {
  fetchPeopleOpportunityDayCounts,
  isPeopleCalendarSurface,
  normalizeMonthStartYmd,
  type PeopleCalendarSurface,
} from "../../api/queries/getPeopleOpportunityDayCounts";

const TTL_MS = 5 * 60 * 1000;

export type PeopleDayCountView =
  | { status: "loading" }
  | { status: "ready"; countsByYmd: ReadonlyMap<string, number> }
  | { status: "empty" }
  | { status: "error"; error: Error; missingRpc: boolean };

type CacheEntry = {
  countsByYmd: ReadonlyMap<string, number>;
  fetchedAt: number;
};

type LoadResult = PeopleDayCountView & { fromCache?: boolean };

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<LoadResult>>();
const generation = new Map<string, number>();

export function peopleOpportunityDayCountCacheKey(params: {
  userId: string;
  surface: PeopleCalendarSurface;
  monthStartYmd: string;
  query?: string | null;
  sourceKind?: string | null;
}): string {
  const query =
    params.surface === "discover_plans"
      ? ""
      : (params.query?.trim().toLowerCase() ?? "");
  const kind =
    params.surface === "group_new" &&
    (params.sourceKind === "hangout" || params.sourceKind === "experience")
      ? params.sourceKind
      : "";
  const scope = params.surface === "duo" ? "" : discoveryRequestScope();
  return `${params.userId}|${params.surface}|${params.monthStartYmd}|q=${query}|k=${kind}${scope}`;
}

export function acceptPeopleDayCountWrite(input: {
  requestKey: string;
  activeKey: string;
  generation: number;
  activeGeneration: number;
}): boolean {
  return (
    input.requestKey === input.activeKey &&
    input.generation === input.activeGeneration
  );
}

/**
 * Drop the previous tab's counts as soon as the request key changes.
 * A cache hit for the new key stays ready. An empty cached map stays empty.
 */
export function peopleOpportunityDayCountView(input: {
  enabled: boolean;
  requestKey: string;
  previousKey: string | null;
  previous: PeopleDayCountView;
  peeked: ReadonlyMap<string, number> | null;
}): PeopleDayCountView {
  if (!input.enabled) return { status: "loading" };
  if (input.peeked) {
    return input.peeked.size > 0
      ? { status: "ready", countsByYmd: input.peeked }
      : { status: "empty" };
  }
  if (input.previousKey === input.requestKey && input.previous.status !== "loading") {
    return input.previous;
  }
  return { status: "loading" };
}

export function clearPeopleOpportunityDayCountCache(): void {
  cache.clear();
  inFlight.clear();
  generation.clear();
}

export function peekPeopleOpportunityDayCounts(
  key: string
): ReadonlyMap<string, number> | null {
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.fetchedAt > TTL_MS) return null;
  return hit.countsByYmd;
}

function currentGeneration(key: string): number {
  return generation.get(key) ?? 0;
}

export async function loadPeopleOpportunityDayCounts(params: {
  surface: string;
  monthYmd: string;
  query?: string | null;
  sourceKind?: string | null;
  signal?: AbortSignal;
  forceRefresh?: boolean;
}): Promise<LoadResult> {
  const surface = params.surface;
  if (!isPeopleCalendarSurface(surface)) {
    return {
      status: "error",
      error: new Error("Unsupported People calendar surface"),
      missingRpc: false,
    };
  }
  const monthStartYmd = normalizeMonthStartYmd(params.monthYmd);
  if (!monthStartYmd) {
    return {
      status: "error",
      error: new Error("Invalid month"),
      missingRpc: false,
    };
  }

  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) {
    return {
      status: "error",
      error: new Error("Sign in required"),
      missingRpc: false,
    };
  }

  const key = peopleOpportunityDayCountCacheKey({
    userId,
    surface,
    monthStartYmd,
    query: params.query,
    sourceKind: params.sourceKind,
  });

  if (!params.forceRefresh) {
    const peeked = peekPeopleOpportunityDayCounts(key);
    if (peeked) {
      return peeked.size > 0
        ? { status: "ready", countsByYmd: peeked, fromCache: true }
        : { status: "empty", fromCache: true };
    }
  }

  const existing = inFlight.get(key);
  if (existing && !params.forceRefresh) return existing;

  const requestGeneration = (generation.get(key) ?? 0) + 1;
  generation.set(key, requestGeneration);

  const promise = (async (): Promise<LoadResult> => {
    const result = await fetchPeopleOpportunityDayCounts({
      monthStartYmd,
      surface,
      query: params.query,
      sourceKind: params.sourceKind,
      signal: params.signal,
    });
    if (
      !acceptPeopleDayCountWrite({
        requestKey: key,
        activeKey: key,
        generation: requestGeneration,
        activeGeneration: currentGeneration(key),
      }) ||
      params.signal?.aborted
    ) {
      return {
        status: "error",
        error: new Error(params.signal?.aborted ? "Aborted" : "Stale"),
        missingRpc: false,
      };
    }
    if (!result.ok) {
      return {
        status: "error",
        error: result.error,
        missingRpc: result.missingRpc,
      };
    }
    cache.set(key, { countsByYmd: result.countsByYmd, fetchedAt: Date.now() });
    return result.countsByYmd.size > 0
      ? { status: "ready", countsByYmd: result.countsByYmd, fromCache: false }
      : { status: "empty", fromCache: false };
  })();

  inFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  }
}
