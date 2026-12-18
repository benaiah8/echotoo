import { supabase } from "../../lib/supabaseClient";
import {
  geographicRpcDisposition,
  getDiscoveryGeneration,
  settleDiscoveryPlan,
} from "../../lib/discoveryRequest";

export const PEOPLE_CALENDAR_SURFACES = [
  "discover_events",
  "discover_plans",
  "duo",
  "group_new",
] as const;

export type PeopleCalendarSurface = (typeof PEOPLE_CALENDAR_SURFACES)[number];

export type PeopleOpportunityDayCountRow = {
  day: string;
  opportunity_count: number;
};

export function isPeopleCalendarSurface(
  value: string
): value is PeopleCalendarSurface {
  return (PEOPLE_CALENDAR_SURFACES as readonly string[]).includes(value);
}

/** First civil day of the month containing `ymd`. Null when the text is not a date. */
export function normalizeMonthStartYmd(ymd: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-01`;
}

/** Gregorian length. Addis civil months use the same calendar. */
export function gregorianMonthLength(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Addis is UTC+3 with no daylight saving.
 * 21:00 UTC is 00:00 the next Addis calendar day.
 */
export function addisCalendarYmd(utcIso: string): string {
  const ms = new Date(utcIso).getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function rowsToOpportunityCountMap(
  rows: PeopleOpportunityDayCountRow[]
): ReadonlyMap<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    const ymd = String(row.day).trim().slice(0, 10);
    const count = Number(row.opportunity_count);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !Number.isFinite(count) || count <= 0) {
      continue;
    }
    map.set(ymd, Math.floor(count));
  }
  return map;
}

function isMissingRpcError(message: string | undefined): boolean {
  if (!message) return false;
  const m = message.toLowerCase();
  return (
    m.includes("get_people_opportunity_day_counts") ||
    m.includes("could not find the function") ||
    m.includes("schema cache")
  );
}

export async function fetchPeopleOpportunityDayCounts(params: {
  monthStartYmd: string;
  surface: PeopleCalendarSurface;
  query?: string | null;
  sourceKind?: string | null;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; countsByYmd: ReadonlyMap<string, number>; rowCount: number }
  | { ok: false; error: Error; missingRpc: boolean }
> {
  if (params.signal?.aborted) {
    return { ok: false, error: new Error("Aborted"), missingRpc: false };
  }

  const args: Record<string, string> = {
    p_month_start: params.monthStartYmd,
    p_surface: params.surface,
  };
  const query = params.query?.trim() ?? "";
  if (params.surface !== "discover_plans" && query) {
    args.p_query = query;
  }
  if (
    params.surface === "group_new" &&
    (params.sourceKind === "hangout" || params.sourceKind === "experience")
  ) {
    args.p_source_kind = params.sourceKind;
  }

  const plan = params.surface === "duo" ? { action: "call" as const, args } : await settleDiscoveryPlan(args);
  if (plan.action === "empty" || plan.action === "closed") {
    return { ok: true, countsByYmd: rowsToOpportunityCountMap([]), rowCount: 0 };
  }
  const started = getDiscoveryGeneration();
  const { data, error } = await supabase.rpc(
    "get_people_opportunity_day_counts",
    plan.args
  );

  if (params.signal?.aborted) {
    return { ok: false, error: new Error("Aborted"), missingRpc: false };
  }
  if (params.surface !== "duo") {
    const disposition = geographicRpcDisposition(error, started);
    if (disposition === "stale") {
      return { ok: false, error: new Error("discovery-superseded"), missingRpc: false };
    }
    if (disposition === "closed") {
      return { ok: true, countsByYmd: rowsToOpportunityCountMap([]), rowCount: 0 };
    }
  }
  if (error) {
    return {
      ok: false,
      error: new Error(error.message),
      missingRpc: isMissingRpcError(error.message),
    };
  }
  const rows = (Array.isArray(data) ? data : []) as PeopleOpportunityDayCountRow[];
  return {
    ok: true,
    countsByYmd: rowsToOpportunityCountMap(rows),
    rowCount: rows.length,
  };
}
