/**
 * Combined Discover (Architecture B) — list_combined_discover_candidates.
 * Flag-gated callers only. Does not replace standalone Events/Plans RPCs.
 */
import { supabase } from "../../lib/supabaseClient";
import { requestManager } from "../../lib/requestManager";
import {
  peopleListFilterCacheKey,
  peopleListRpcArgs,
  type PeopleListFilter,
} from "../../lib/people/peopleListFilter";
import { activeDiscoverWindow } from "../../lib/people/discoverWindowContract";
import {
  getCachedCombinedDiscoverDeck,
  setCachedCombinedDiscoverDeck,
} from "../../lib/combinedDiscoverCache";
import type {
  CombinedDiscoverCandidatesPage,
  CombinedDiscoverItem,
} from "../../lib/people/types";
import { __parsePairUpCandidateForTests } from "./pairUp";
import { __parseOpenPlanCandidateForTests } from "./openPlans";
import {
  cursorForActiveDiscovery,
  discoveryRequestScope,
  geographicRpcDisposition,
  getDiscoveryGeneration,
  settleDiscoveryPlan,
  rememberDiscoveryCursor,
} from "../../lib/discoveryRequest";

async function requireSessionUserId(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session?.user?.id) throw new Error("Not authenticated");
  return session.user.id;
}

function parseOpaqueCursor(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Combined always keys page-0 by window (RPC always sends p_window). */
export function combinedDiscoverRankingCacheKey(window?: unknown): string {
  return `:w=${activeDiscoverWindow(window) ?? 0}`;
}

export function parseCombinedDiscoverItem(
  raw: unknown
): CombinedDiscoverItem | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const kind = row.candidate_kind;
  if (kind === "plan") {
    const plan = __parseOpenPlanCandidateForTests(raw);
    return plan ? { kind: "plan", row: plan } : null;
  }
  if (kind === "event") {
    const event = __parsePairUpCandidateForTests(raw);
    return event ? { kind: "event", row: event } : null;
  }
  return null;
}

export function parseCombinedDiscoverCandidatesPage(
  data: unknown
): CombinedDiscoverCandidatesPage {
  const payload = data as {
    candidates?: unknown;
    has_more?: unknown;
    next_cursor?: unknown;
    error?: unknown;
  } | null;
  const list = Array.isArray(payload?.candidates) ? payload.candidates : [];
  const candidates = list
    .map(parseCombinedDiscoverItem)
    .filter((row): row is CombinedDiscoverItem => row != null);
  return {
    candidates,
    has_more: payload?.has_more === true,
    next_cursor: parseOpaqueCursor(payload?.next_cursor),
    error:
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : null,
  };
}

function toCombinedRpcError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    return new Error((error as { message: string }).message);
  }
  return new Error(String(error));
}

/**
 * Combined always sends p_window (0..7). Invalid values fall back to 0.
 */
export function discoverCombinedRpcArgs<T extends Record<string, unknown>>(
  args: T,
  window?: unknown
): T & { p_window: number } {
  const active = activeDiscoverWindow(window);
  return { ...args, p_window: active ?? 0 };
}

export type CombinedDiscoverListResult = {
  page: CombinedDiscoverCandidatesPage;
  fromCache: boolean;
};

export async function listCombinedDiscoverCandidates(options?: {
  limit?: number;
  cursor?: string | null;
  filter?: PeopleListFilter | null;
  discoverWindow?: number | null;
  force?: boolean;
}): Promise<CombinedDiscoverListResult> {
  const cursor = cursorForActiveDiscovery(
    "combined_discover",
    options?.cursor ?? null
  );
  const limit = options?.limit ?? 20;
  const force = options?.force === true;
  const filterKey =
    peopleListFilterCacheKey(options?.filter) + discoveryRequestScope();
  const filterArgs = peopleListRpcArgs(options?.filter);
  const userId = await requireSessionUserId();
  const window = options?.discoverWindow ?? 0;
  const rankingKey = combinedDiscoverRankingCacheKey(window);
  const isFirstPage = !cursor;

  if (isFirstPage && !force) {
    const cached = getCachedCombinedDiscoverDeck(
      userId,
      filterKey,
      rankingKey
    );
    if (cached) return { page: cached, fromCache: true };
  }

  const result = await requestManager.execute(
    `combined_discover:${userId}:${cursor ?? "start"}${filterKey}${rankingKey}`,
    async () => {
      const plan = await settleDiscoveryPlan(
        discoverCombinedRpcArgs(
          {
            p_limit: limit,
            p_cursor: cursor,
            ...filterArgs,
          },
          window
        )
      );
      if (plan.action === "empty" || plan.action === "closed") {
        return {
          candidates: [],
          has_more: false,
          next_cursor: null,
          error: null,
        };
      }
      const started = getDiscoveryGeneration();
      const { data, error } = await supabase.rpc(
        "list_combined_discover_candidates",
        plan.args
      );
      const disposition = geographicRpcDisposition(error, started);
      if (disposition === "stale") throw new Error("discovery-superseded");
      if (disposition === "closed") {
        return {
          candidates: [],
          has_more: false,
          next_cursor: null,
          error: null,
        };
      }
      if (error) throw toCombinedRpcError(error);
      rememberDiscoveryCursor("combined_discover");
      return parseCombinedDiscoverCandidatesPage(data);
    },
    "high"
  );

  if (result.error?.message === "discovery-superseded") {
    throw result.error;
  }
  if (result.error) throw toCombinedRpcError(result.error);
  const page =
    result.data ?? {
      candidates: [],
      has_more: false,
      next_cursor: null,
      error: null,
    };

  if (isFirstPage) {
    setCachedCombinedDiscoverDeck(userId, page, filterKey, rankingKey);
  }
  return { page, fromCache: false };
}

/** @internal Vitest */
export function __parseCombinedDiscoverItemForTests(
  raw: unknown
): CombinedDiscoverItem | null {
  return parseCombinedDiscoverItem(raw);
}
