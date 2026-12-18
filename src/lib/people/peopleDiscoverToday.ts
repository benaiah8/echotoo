/**
 * Today segment fetches. Direct RPC calls so Discover Events and Open Plans
 * keep their own hook state, module caches, and scroll keys.
 */
import { parseOpenPlanCandidatesPage } from "../../api/services/openPlans";
import { PEOPLE_DISCOVER_V3_ENABLED } from "../featureFlags";
import {
  advanceDiscoverSessionWindow,
  discoverPairUpRpcArgs,
  ensureDiscoverSessionWindow,
} from "./discoverWindowContract";
import {
  isOwnP2pDiscoverDisabled,
  parseDiscoverPairUpCandidatesPage,
} from "../../api/services/pairUp";
import { supabase } from "../supabaseClient";
import type { PairUpCandidatesPage } from "./types";
import type { OpenPlanCandidatesPage } from "./types";
import { peopleDateBounds, type PeopleDateChoice } from "./peopleSearchFilter";
import {
  cursorForActiveDiscovery,
  geographicRpcDisposition,
  getDiscoveryGeneration,
  settleDiscoveryPlan,
  rememberDiscoveryCursor,
} from "../discoveryRequest";

export const PEOPLE_TODAY_PAGE_LIMIT = 10;

/**
 * P9a: Combined/Today prefetch distance in scroll-container viewports.
 * One viewport anticipates ~one tall Discover card before the section sentinel
 * without copying filtered-Events' 2-viewport prefetch (heavier dual sections).
 */
export const PEOPLE_TODAY_PAGINATE_VIEWPORTS = 1;

/**
 * Settle-driven rearms without a new user scroll (Home-like bound).
 * User scroll resets the counter; exhaustion / no-growth / hide stop.
 */
export const PEOPLE_TODAY_SETTLE_REARM_MAX = 2;

/** Prefetch threshold from the People list viewport (not window). */
export function peopleTodayPaginateThresholdPx(viewportHeightPx: number): number {
  return Math.max(1, viewportHeightPx) * PEOPLE_TODAY_PAGINATE_VIEWPORTS;
}

export function isPeopleTodaySectionNearEnd(input: {
  distanceToSectionEndPx: number;
  viewportHeightPx: number;
}): boolean {
  return (
    input.distanceToSectionEndPx <=
    peopleTodayPaginateThresholdPx(input.viewportHeightPx)
  );
}

/**
 * After a page settles: continue only while still near-end, content grew,
 * and the settle-rearm budget remains. Never starts a request itself.
 */
export function shouldRearmPeopleSectionAfterSettle(input: {
  visible: boolean;
  hasMore: boolean;
  inFlight: boolean;
  distanceToSectionEndPx: number;
  viewportHeightPx: number;
  settleRearmCount: number;
  contentGrew: boolean;
  maxSettleRearms?: number;
}): boolean {
  if (!input.visible || !input.hasMore || input.inFlight) return false;
  if (!input.contentGrew) return false;
  const max = input.maxSettleRearms ?? PEOPLE_TODAY_SETTLE_REARM_MAX;
  if (input.settleRearmCount >= max) return false;
  return isPeopleTodaySectionNearEnd({
    distanceToSectionEndPx: input.distanceToSectionEndPx,
    viewportHeightPx: input.viewportHeightPx,
  });
}

export function addisTodayYmd(now: Date = new Date()): string | null {
  return (
    peopleDateBounds({ kind: "preset", preset: "today" }, now)?.occursFrom ??
    null
  );
}

export type DiscoverTypeFocus = "all" | "events" | "plans";

export type DiscoverSelection = {
  todayOn: boolean;
  typeFocus: DiscoverTypeFocus;
};

export type DiscoverVisibleFeed =
  | "combined"
  | "today-both"
  | "today-events"
  | "today-plans"
  | "events"
  | "plans";

/** Cold open and the first Discover entry. No chips selected. */
export const DISCOVER_SELECTION_DEFAULT: DiscoverSelection = {
  todayOn: false,
  typeFocus: "all",
};

/** Today, Events, Plans, or a date choice differs from the unfiltered feed. */
export function discoverFiltersActive(
  selection: DiscoverSelection,
  dateFiltered: boolean
): boolean {
  return (
    selection.todayOn !== DISCOVER_SELECTION_DEFAULT.todayOn ||
    selection.typeFocus !== DISCOVER_SELECTION_DEFAULT.typeFocus ||
    dateFiltered
  );
}

export type TodaySectionMode = "both" | "events" | "plans";

export function discoverVisibleFeed(
  selection: DiscoverSelection
): DiscoverVisibleFeed {
  if (selection.todayOn && selection.typeFocus === "events") return "today-events";
  if (selection.todayOn && selection.typeFocus === "plans") return "today-plans";
  if (selection.todayOn) return "today-both";
  if (selection.typeFocus === "plans") return "plans";
  if (selection.typeFocus === "events") return "events";
  return "combined";
}

export function todaySectionsFor(
  feed: DiscoverVisibleFeed
): TodaySectionMode | null {
  if (feed === "today-both") return "both";
  if (feed === "today-events") return "events";
  if (feed === "today-plans") return "plans";
  return null;
}

/** Chip toggle. Clearing Today or the active type returns to no selection. */
export function reduceDiscoverChip(
  selection: DiscoverSelection,
  chip: "today" | "events" | "plans"
): DiscoverSelection {
  if (chip === "today") {
    return { ...selection, todayOn: !selection.todayOn };
  }
  if (selection.typeFocus === chip) {
    return { ...selection, typeFocus: "all" };
  }
  return { ...selection, typeFocus: chip };
}

/**
 * A non-today sheet choice clears Today and is applied to Events or Plans.
 * The Today preset only turns Today on.
 */
export function discoverSelectionAfterDateChoice(
  selection: DiscoverSelection,
  choice: PeopleDateChoice,
  now: Date = new Date()
): { selection: DiscoverSelection; applyChoice: boolean } {
  if (choice.kind === "none") {
    return {
      selection: selection.todayOn
        ? reduceDiscoverChip(selection, "today")
        : selection,
      applyChoice: true,
    };
  }
  const today = addisTodayYmd(now);
  const exactToday =
    (choice.kind === "preset" && choice.preset === "today") ||
    (choice.kind === "day" && today != null && choice.occursOn === today);
  if (exactToday) {
    return {
      selection: { ...selection, todayOn: true },
      applyChoice: false,
    };
  }
  return {
    selection: {
      todayOn: false,
      typeFocus: selection.typeFocus === "all" ? "events" : selection.typeFocus,
    },
    applyChoice: true,
  };
}

export function shouldFetchPeopleToday(input: {
  opened: boolean;
  visible: boolean;
}): boolean {
  return input.opened && input.visible;
}

/** Hidden Today drops the previous city. A visible Today reloads it. */
export function peopleTodayScopeTransition(input: {
  enabled: boolean;
  previousScope: string;
  nextScope: string;
}): "ignore" | "invalidate" | "reload" {
  if (input.previousScope === input.nextScope) return "ignore";
  return input.enabled ? "reload" : "invalidate";
}

/**
 * Scroll- or settle-armed pagination for Combined. Threshold is one list
 * viewport from the section sentinel (P9a).
 */
export function shouldPaginateCombinedSection(input: {
  visible: boolean;
  armed: boolean;
  hasMore: boolean;
  inFlight: boolean;
  distanceToSectionEndPx: number;
  viewportHeightPx: number;
}): boolean {
  if (!input.visible || !input.armed || !input.hasMore || input.inFlight) {
    return false;
  }
  return isPeopleTodaySectionNearEnd({
    distanceToSectionEndPx: input.distanceToSectionEndPx,
    viewportHeightPx: input.viewportHeightPx,
  });
}

export function shouldPaginateTodaySection(input: {
  opened: boolean;
  visible: boolean;
  armed: boolean;
  hasMore: boolean;
  inFlight: boolean;
  hasCursor: boolean;
  distanceToSectionEndPx: number;
  viewportHeightPx: number;
}): boolean {
  if (!shouldFetchPeopleToday(input)) return false;
  if (!input.armed || !input.hasMore || input.inFlight || !input.hasCursor) {
    return false;
  }
  return isPeopleTodaySectionNearEnd({
    distanceToSectionEndPx: input.distanceToSectionEndPx,
    viewportHeightPx: input.viewportHeightPx,
  });
}

async function viewerId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export async function rotateDiscoverEventsWindow(
  visible: boolean
): Promise<void> {
  if (!PEOPLE_DISCOVER_V3_ENABLED || !visible) return;
  const userId = await viewerId();
  if (!userId) return;
  advanceDiscoverSessionWindow(userId, true);
}

export async function fetchTodayDiscoverEvents(input: {
  day: string;
  cursor: string | null;
}): Promise<PairUpCandidatesPage & { discoverWindow: number | null; viewerId: string | null }> {
  const userId = await viewerId();
  if (!userId || isOwnP2pDiscoverDisabled(userId)) {
    return {
      candidates: [],
      has_more: false,
      next_cursor: null,
      discoverWindow: null,
      viewerId: userId,
    };
  }
  const cursor = cursorForActiveDiscovery("discover_today", input.cursor);
  const discoverWindow =
    PEOPLE_DISCOVER_V3_ENABLED ? ensureDiscoverSessionWindow(userId) : null;
  const plan = await settleDiscoveryPlan(
    discoverPairUpRpcArgs(
      {
        p_limit: PEOPLE_TODAY_PAGE_LIMIT,
        p_cursor: cursor,
        p_occurs_from: input.day,
        p_occurs_to: input.day,
      },
      discoverWindow
    )
  );
  if (plan.action === "empty" || plan.action === "closed") {
    return {
      candidates: [],
      has_more: false,
      next_cursor: null,
      discoverWindow,
      viewerId: userId,
    };
  }
  const started = getDiscoveryGeneration();
  const { data, error } = await supabase.rpc(
    "list_discover_pair_up_candidates",
    plan.args
  );
  const disposition = geographicRpcDisposition(error, started);
  if (disposition === "stale") throw new Error("discovery-superseded");
  if (disposition === "closed") {
    return {
      candidates: [],
      has_more: false,
      next_cursor: null,
      discoverWindow,
      viewerId: userId,
    };
  }
  if (error) throw error;
  rememberDiscoveryCursor("discover_today");
  return {
    ...parseDiscoverPairUpCandidatesPage(data),
    discoverWindow,
    viewerId: userId,
  };
}

export async function fetchTodayOpenPlans(input: {
  day: string;
  cursor: string | null;
}): Promise<OpenPlanCandidatesPage> {
  const cursor = cursorForActiveDiscovery("open_plan_today", input.cursor);
  const plan = await settleDiscoveryPlan({
    p_limit: PEOPLE_TODAY_PAGE_LIMIT,
    p_cursor: cursor,
    p_occurs_from: input.day,
    p_occurs_to: input.day,
  });
  if (plan.action === "empty" || plan.action === "closed") {
    return { candidates: [], has_more: false, next_cursor: null };
  }
  const started = getDiscoveryGeneration();
  const { data, error } = await supabase.rpc("list_open_plan_candidates", plan.args);
  const plansDisposition = geographicRpcDisposition(error, started);
  if (plansDisposition === "stale") throw new Error("discovery-superseded");
  if (plansDisposition === "closed") {
    return { candidates: [], has_more: false, next_cursor: null };
  }
  if (error) throw error;
  rememberDiscoveryCursor("open_plan_today");
  return parseOpenPlanCandidatesPage(data);
}
