import type { PeopleCalendarSurface } from "../../api/queries/getPeopleOpportunityDayCounts";
import {
  getDateRangeForFilter,
  viewerLocalOccurrence,
  type HomeDateFilterChip,
} from "../homeVerticalFilters";
import {
  peopleListFilterCacheKey,
  type PeopleListFilter,
} from "./peopleListFilter";

export const PEOPLE_SEARCH_DEBOUNCE_MS = 300;

export type PeopleDateChoice =
  | { kind: "none" }
  | { kind: "preset"; preset: HomeDateFilterChip }
  | { kind: "day"; occursOn: string };

export const PEOPLE_DATE_NONE: PeopleDateChoice = { kind: "none" };

/**
 * Inclusive Addis range. Today and Tomorrow are one day.
 * This Week, This Weekend, and Next Week use the Home Addis range helper.
 */
export function peopleDateBounds(
  choice: PeopleDateChoice,
  now: Date = new Date()
): { occursFrom: string; occursTo: string } | null {
  if (choice.kind === "none") return null;
  if (choice.kind === "day") {
    const day = choice.occursOn.trim();
    if (!day) return null;
    return { occursFrom: day, occursTo: day };
  }
  if (choice.preset === "today" || choice.preset === "tomorrow") {
    const occurrence = viewerLocalOccurrence(
      choice.preset === "today" ? 0 : 1,
      now
    );
    if (!occurrence?.occursOn) return null;
    return { occursFrom: occurrence.occursOn, occursTo: occurrence.occursOn };
  }
  const range = getDateRangeForFilter(choice.preset, now);
  if (!range) return null;
  return { occursFrom: range.occursFrom, occursTo: range.occursTo };
}

export function peopleDateChoiceActive(choice: PeopleDateChoice): boolean {
  return choice.kind !== "none";
}

export type PeopleSearchDraft = {
  query: string;
  occursOn?: string | null;
  date?: PeopleDateChoice | null;
};

/** Name search plus an Addis day or preset range. */
export function peopleListFilterFromSearch(
  draft: PeopleSearchDraft,
  options?: { includeQuery?: boolean }
): PeopleListFilter | null {
  const query =
    options?.includeQuery === false ? "" : draft.query.trim();
  const bounds = draft.date
    ? peopleDateBounds(draft.date)
    : draft.occursOn?.trim()
      ? { occursFrom: draft.occursOn.trim(), occursTo: draft.occursOn.trim() }
      : null;
  if (!query && !bounds) return null;
  return {
    query: query || null,
    occursFrom: bounds?.occursFrom ?? null,
    occursTo: bounds?.occursTo ?? null,
  };
}

export function peoplePlansListFilter(
  draft: PeopleSearchDraft
): PeopleListFilter | null {
  return peopleListFilterFromSearch(draft, { includeQuery: false });
}

export function peopleCalendarSurfaceFor(input: {
  mode: "groups" | "p2p";
  scope: string;
  groupsTab: "new" | "yours";
}): PeopleCalendarSurface | null {
  if (input.mode === "groups") {
    return input.groupsTab === "new" ? "group_new" : null;
  }
  if (input.scope === "open_plans") return "discover_plans";
  if (input.scope === "my_plans") return "duo";
  if (input.scope === "discover") return "discover_events";
  return null;
}

/** Stable cache identity. Unfiltered is an empty string. */
export function peopleAppliedFilterKey(
  filter: PeopleListFilter | null
): string {
  return peopleListFilterCacheKey(filter);
}

let filterSheetCloser: (() => void) | null = null;

export function registerPeopleFilterSheetCloser(closer: () => void): () => void {
  filterSheetCloser = closer;
  return () => {
    if (filterSheetCloser === closer) filterSheetCloser = null;
  };
}

/** Hardware back closes the filter sheet before leaving People. */
export function dismissPeopleFilterSheetIfOpen(): boolean {
  if (!filterSheetCloser) return false;
  filterSheetCloser();
  return true;
}
