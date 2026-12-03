import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { peopleListRpcArgs } from "./peopleListFilter";
import { viewerLocalOccurrence } from "../homeVerticalFilters";
import {
  PEOPLE_SEARCH_DEBOUNCE_MS,
  peopleAppliedFilterKey,
  peopleCalendarSurfaceFor,
  peopleDateBounds,
  peopleListFilterFromSearch,
  peoplePlansListFilter,
} from "./peopleSearchFilter";

const root = resolve(process.cwd(), "src");

function read(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

describe("people search and filter mapping", () => {
  it("debounces and searches creator identity, not captions", () => {
    expect(PEOPLE_SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(250);
    const named = peopleListFilterFromSearch({ query: " Ada ", occursOn: null });
    expect(peopleListRpcArgs(named)).toEqual({ p_query: "Ada" });
    const plans = peoplePlansListFilter({
      query: "Ada",
      occursOn: "2026-11-20",
    });
    expect(peopleListRpcArgs(plans)).toEqual({
      p_occurs_from: "2026-11-20",
      p_occurs_to: "2026-11-20",
    });
    expect(peopleListRpcArgs(plans).p_query).toBeUndefined();
  });

  it("keeps Events, Plans, Duo, and Group New on separate cache identities", () => {
    const named = peopleListFilterFromSearch({
      query: "ada",
      occursOn: "2026-11-20",
    });
    const plans = peoplePlansListFilter({
      query: "ada",
      occursOn: "2026-11-20",
    });
    expect(peopleAppliedFilterKey(named)).not.toBe(peopleAppliedFilterKey(plans));
    expect(peopleAppliedFilterKey(null)).toBe("");
  });

  it("maps Today, Tomorrow, and week presets to Addis ranges", () => {
    const now = new Date("2026-11-19T09:00:00Z");
    const today = peopleDateBounds({ kind: "preset", preset: "today" }, now);
    const tomorrow = peopleDateBounds({ kind: "preset", preset: "tomorrow" }, now);
    expect(today).toEqual({
      occursFrom: viewerLocalOccurrence(0, now)?.occursOn,
      occursTo: viewerLocalOccurrence(0, now)?.occursOn,
    });
    expect(tomorrow?.occursFrom).toBe(tomorrow?.occursTo);
    expect(tomorrow?.occursFrom).not.toBe(today?.occursFrom);
    const week = peopleDateBounds({ kind: "preset", preset: "this_week" }, now);
    const weekend = peopleDateBounds({ kind: "preset", preset: "this_weekend" }, now);
    const next = peopleDateBounds({ kind: "preset", preset: "next_week" }, now);
    expect(week && week.occursFrom <= week.occursTo).toBe(true);
    expect(weekend && weekend.occursFrom <= weekend.occursTo).toBe(true);
    expect(next && next.occursFrom > (week?.occursTo ?? "")).toBe(true);
    const named = peopleListFilterFromSearch({
      query: "Ada",
      date: { kind: "preset", preset: "this_weekend" },
    });
    const liveWeekend = peopleDateBounds({
      kind: "preset",
      preset: "this_weekend",
    });
    expect(peopleListRpcArgs(named).p_occurs_from).toBe(liveWeekend?.occursFrom);
    expect(peopleListRpcArgs(named).p_occurs_to).toBe(liveWeekend?.occursTo);
  });

  it("maps calendar surfaces and skips Group Yours", () => {
    expect(
      peopleCalendarSurfaceFor({
        mode: "p2p",
        scope: "discover",
        groupsTab: "new",
      })
    ).toBe("discover_events");
    expect(
      peopleCalendarSurfaceFor({
        mode: "p2p",
        scope: "open_plans",
        groupsTab: "new",
      })
    ).toBe("discover_plans");
    expect(
      peopleCalendarSurfaceFor({
        mode: "p2p",
        scope: "my_plans",
        groupsTab: "new",
      })
    ).toBe("duo");
    expect(
      peopleCalendarSurfaceFor({
        mode: "groups",
        scope: "discover",
        groupsTab: "new",
      })
    ).toBe("group_new");
    expect(
      peopleCalendarSurfaceFor({
        mode: "groups",
        scope: "discover",
        groupsTab: "yours",
      })
    ).toBeNull();
  });
});

describe("people search header and list wiring", () => {
  const nav = read("pages/people/PeopleFeedTopNav.tsx");
  const page = read("pages/people/PeoplePage.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const sheet = read("pages/people/PeopleFilterSheet.tsx");
  const counts = read("hooks/usePeopleOpportunityDayCounts.ts");
  const openPlans = read("hooks/useOpenPlanCandidates.ts");
  const discover = read("hooks/usePairUpCandidates.ts");
  const groups = read("hooks/useGroupUpCandidates.ts");

  it("keeps one header row with edge controls at a narrow width", () => {
    expect(nav).toContain('data-people-unified-header="true"');
    expect(nav).toContain("bg-[#e11d48]");
    expect(nav).toContain("aria-label={peopleUiCopy.peopleSearchClose}");
    expect(nav).not.toContain(">{peopleUiCopy.peopleSearchClose}<");
    expect(nav).toContain("max-[360px]:px-1.5");
    expect(nav).toContain("min-w-0");
    expect(nav).toContain('data-people-search-button="true"');
    expect(nav).toContain('data-people-search-input="true"');
    expect(nav).toContain('data-people-search-clear="true"');
    expect(nav).toContain('data-people-search-close="true"');
    expect(nav).toContain('data-people-filter-button="true"');
    expect(nav).toContain("PEOPLE_SEARCH_DEBOUNCE_MS");
    expect(nav).toContain("h-12");
    expect(nav).toContain("p-1");
    expect(nav).toContain("h-10 w-10");
    expect(nav).toContain("bg-[#000000] text-white");
    expect(nav).toContain("app-light:bg-[#FFFFFF] app-light:text-[#000000]");
    expect(nav).toContain("app-dark:bg-[#000000] app-dark:text-white");
    expect(nav).toContain('const slotIconClass = "block h-[18px] w-[18px] shrink-0"');
    expect(nav).not.toContain("rounded-full bg-transparent text-[var(--text)]");
    expect(nav).toContain("app-dark:border-white/20");
    expect(nav).toContain("app-light:border-black/25");
    expect(nav).toContain("flex h-10 min-w-0 flex-1");
    expect(nav).toContain('searchOpen ? "w-full" : "w-fit"');
    expect(nav).not.toContain("flex-1 justify-center");
    expect(sheet).toContain("max-h-[78%]");
    expect(sheet).toContain("h-auto");
    expect(sheet).not.toContain("flex h-[78%]");
    expect(sheet).not.toContain("flex-1 overflow-x-hidden");
    expect(nav).toContain("bg-[#e11d48]");
  });

  it("applies a filter only to the visible list and omits Plans names", () => {
    expect(page).toContain("listTarget.groupsTab !== \"new\"");
    expect(page).toContain("peoplePlansListFilter");
    expect(page).toContain("filter: appliedFilters.discover");
    expect(page).toContain("filter: appliedFilters.duo");
    expect(page).toContain("filter: appliedFilters.plans");
    expect(page).toContain("filter: appliedFilters.groups");
    expect(openPlans).toContain("occursFrom: options.filter.occursFrom");
    expect(openPlans).not.toContain("query: options.filter.query");
    expect(discover).toContain("filter: filterRef.current");
    expect(discover).toContain("nextCursorRef.current = null");
    expect(groups).toContain("filter: filterRef.current");
    expect(groups).toContain("cursor: null");
  });

  it("does not query the calendar for Group Yours and drops stale counts", () => {
    expect(sheet).toContain('data-people-filter-drag-handle="true"');
    expect(sheet).toContain("HOME_DATE_FILTER_DRAWER_OPTIONS");
    expect(sheet).toContain("data-people-date-preset={option.value}");
    expect(sheet).toContain('data-people-filter-done="true"');
    expect(sheet).toContain("peopleFilterCountNote");
    expect(sheet).toContain('data-people-filter-calendar="unavailable"');
    expect(sheet).toContain("enabled: open && surface != null");
    expect(counts).toContain("if (!active || !surface)");
    expect(counts).toContain("peopleOpportunityDayCountView");
    expect(overlay).toContain("peopleCalendarSurfaceFor");
  });

  it("resets scroll for a new filter and leaves hidden-tab gates in place", () => {
    expect(overlay).toContain("scrollResetKey={eventsScrollResetKey}");
    expect(overlay).toContain("scrollResetKey={plansScrollResetKey}");
    expect(page).toContain("clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY)");
    expect(page).toContain("clearPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY)");
    expect(discover).toContain("if (!peopleActive) return");
    expect(overlay).toContain("!isPeopleTabVisible");
    expect(read("components/people/PeopleFeedList.tsx")).toContain("scrollResetKey");
  });
});
