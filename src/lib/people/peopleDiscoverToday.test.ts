import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PEOPLE_TODAY_PAGE_LIMIT } from "./peopleDiscoverToday";
import {
  addisTodayYmd,
  discoverFiltersActive,
  discoverSelectionAfterDateChoice,
  discoverVisibleFeed,
  DISCOVER_SELECTION_DEFAULT,
  reduceDiscoverChip,
  shouldFetchPeopleToday,
  shouldPaginateCombinedSection,
  shouldPaginateTodaySection,
  type DiscoverSelection,
} from "./peopleDiscoverToday";
import { peopleDateBounds } from "./peopleSearchFilter";
import {
  clearMatchDeckSession,
  consumeMatchDeckSession,
  emptyGroupUpDeckScopeSnapshot,
  emptyMatchDeckScopeSnapshot,
  suspendMatchDeckSession,
} from "../matchDeckSession";

const root = resolve(process.cwd(), "src");

function read(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

describe("Discover Today", () => {
  it("uses the Addis calendar day, not the device-local date", () => {
    const lateUtc = new Date("2026-11-20T22:00:00.000Z");
    expect(addisTodayYmd(lateUtc)).toBe("2026-11-21");
    expect(peopleDateBounds({ kind: "preset", preset: "today" }, lateUtc)).toEqual({
      occursFrom: "2026-11-21",
      occursTo: "2026-11-21",
    });
    expect(lateUtc.getUTCDate()).toBe(20);
  });

  it("does not fetch or paginate before Today is open and visible", () => {
    expect(shouldFetchPeopleToday({ opened: false, visible: true })).toBe(false);
    expect(shouldFetchPeopleToday({ opened: true, visible: false })).toBe(false);
    expect(
      shouldPaginateTodaySection({
        opened: true,
        visible: false,
        armed: true,
        hasMore: true,
        inFlight: false,
        hasCursor: true,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
      })
    ).toBe(false);
  });

  it("requires arming before a page; in-flight blocks duplicate requests", () => {
    const near = {
      opened: true,
      visible: true,
      hasMore: true,
      inFlight: false,
      hasCursor: true,
      distanceToSectionEndPx: 0,
      viewportHeightPx: 800,
    };
    expect(shouldPaginateTodaySection({ ...near, armed: false })).toBe(false);
    expect(shouldPaginateTodaySection({ ...near, armed: true })).toBe(true);
    expect(
      shouldPaginateTodaySection({ ...near, armed: true, inFlight: true })
    ).toBe(false);
    expect(
      shouldPaginateCombinedSection({
        visible: true,
        armed: false,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
      })
    ).toBe(false);
    expect(
      shouldPaginateCombinedSection({
        visible: false,
        armed: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
      })
    ).toBe(false);
    expect(
      shouldPaginateCombinedSection({
        visible: true,
        armed: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
      })
    ).toBe(true);
  });

  it("requests at most 10 rows per section with today/today bounds and its own state", () => {
    expect(PEOPLE_TODAY_PAGE_LIMIT).toBe(10);
    const fetch = read("lib/people/peopleDiscoverToday.ts");
    const hook = read("hooks/usePeopleDiscoverToday.ts");
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(fetch).toContain("list_discover_pair_up_candidates");
    expect(fetch).toContain("list_open_plan_candidates");
    expect(fetch).toContain("p_limit: PEOPLE_TODAY_PAGE_LIMIT");
    expect(fetch).toContain("p_occurs_from: input.day");
    expect(fetch).toContain("p_occurs_to: input.day");
    expect(fetch).not.toContain("usePairUpCandidates");
    expect(fetch).not.toContain("useOpenPlanCandidates");
    expect(fetch).not.toContain("setCachedPairUpDeck");
    expect(fetch).not.toContain("setCachedOpenPlanDeck");
    expect(hook).not.toContain("usePairUpCandidates");
    expect(hook).not.toContain("useOpenPlanCandidates");
    expect(overlay).toContain("DISCOVER_SELECTION_DEFAULT");
    expect(overlay).toContain("applyDiscoverSelection(discoverSelection)");
    expect(overlay).not.toContain(
      'applyDiscoverSelection({ todayOn: true, typeFocus: "all" })'
    );
    expect(overlay).toContain("reduceDiscoverChip");
    expect(overlay).toContain("discoverSelectionAfterDateChoice");
    expect(overlay).toContain("peopleTodayScrollKey");
    expect(overlay).not.toContain("filterLocked={");
    expect(overlay).toContain("PEOPLE_DISCOVER_EVENTS_SCROLL_KEY");
    expect(overlay).toContain("PEOPLE_DISCOVER_COMBINED_SCROLL_KEY");
    expect(overlay).toContain('discoverFeed === "combined"');
    expect(overlay).toContain("PeopleDiscoverCombinedBody");
    expect(overlay).toContain("PEOPLE_OPEN_PLANS_SCROLL_KEY");
    const memory = read("lib/people/peopleFeedScrollMemory.ts");
    expect(memory).toContain('PEOPLE_DISCOVER_TODAY_SCROLL_KEY = "discover-today"');
    expect(memory).toContain(
      'PEOPLE_DISCOVER_TODAY_EVENTS_SCROLL_KEY = "discover-today-events"'
    );
    expect(memory).toContain(
      'PEOPLE_DISCOVER_TODAY_PLANS_SCROLL_KEY = "discover-today-plans"'
    );
    expect(hook).toContain('which !== "plans"');
    expect(hook).toContain('which !== "events"');
    expect(hook).toContain("eventsGenRef");
    expect(hook).toContain("plansGenRef");
    const body = read("pages/people/PeopleDiscoverTodayBody.tsx");
    expect(body).toContain('aria-label={peopleUiCopy.todayEventsHeading}');
    expect(body).toContain('aria-label={peopleUiCopy.todayPlansHeading}');
    expect(body).not.toMatch(/<h2[^>]*>\s*\{peopleUiCopy\.todayEventsHeading\}/);
    expect(body).not.toContain('sections === "both"');
    expect(body).not.toMatch(/<h2[^>]*>\s*\{peopleUiCopy\.todayPlansHeading\}/);
    expect(body).toContain('data-people-today-section="events"');
    expect(body).toContain('data-people-today-section-end="events"');
    expect(body).toContain('data-people-today-section-end="plans"');
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    expect(combined).not.toContain("usePeopleDiscoverToday");
    expect(combined).not.toContain("fetchTodayDiscoverEvents");
    expect(combined).not.toContain("list_discover_pair_up_candidates");
    expect(combined).toContain("shouldPaginateCombinedSection");
    expect(combined).toContain("openPlanFeedIdentitySource");
    expect(combined).toContain("display_name: null");
    expect(combined).not.toContain('data-people-combined-heading="events"');
    expect(combined).toContain('data-people-combined-section-end="events"');
    expect(combined).not.toContain('data-people-combined-heading="plans"');
    expect(combined).not.toContain("HEADING_CLASS");
    expect(body).toContain('sections !== "events"');
    expect(body).toContain("buildDiscoverIdentityByPersonKey");
    expect(body).toContain("adaptDuoPresentationIdentity");
    const hero = read("components/profile/ProfilePhotoHero.tsx");
    expect(hero).toContain("visibleProfileHeroPhotos");
    expect(hero).toContain('data-profile-hero-empty="true"');
    expect(hero).not.toContain(">Echo<");
    expect(overlay).toContain("applyPeopleDateChoice");
    expect(overlay).toContain('preset: "today"');
    expect(overlay).toContain("filteredEventsEmpty");
    expect(overlay).toContain("filteredDuoEmpty");
  });

  it("shows Plan creator names and keeps the request composer nameless", () => {
    const body = read("pages/people/PeopleDiscoverTodayBody.tsx");
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    expect(body).toContain("openPlanFeedIdentitySource");
    expect(body).toContain("display_name: row.display_name");
    expect(body).toContain("planComposerIdentity");
    expect(body).toContain("display_name: null");
    expect(body).toContain("username: null");
    expect(combined).toContain("display_name: row.display_name");
    expect(combined).toContain("planComposerIdentity");
    expect(combined).toContain("display_name: null");
    expect(body).toContain("requestOpenPlan");
    expect(body).toContain("withdrawOpenPlanRequest");
    expect(body).toContain('data-people-today-empty="events"');
    expect(body).toContain('data-people-today-empty="plans"');
    expect(body).toContain("data-people-today-error");
  });

  it("keeps Today independent from the Events and Plans type", () => {
    const both: DiscoverSelection = { todayOn: true, typeFocus: "all" };
    expect(discoverVisibleFeed(both)).toBe("today-both");
    expect(discoverVisibleFeed(reduceDiscoverChip(both, "events"))).toBe(
      "today-events"
    );
    expect(discoverVisibleFeed(reduceDiscoverChip(both, "plans"))).toBe(
      "today-plans"
    );
    expect(discoverVisibleFeed(reduceDiscoverChip(both, "today"))).toBe("combined");
    const todayEvents = reduceDiscoverChip(both, "events");
    expect(discoverVisibleFeed(reduceDiscoverChip(todayEvents, "events"))).toBe(
      "today-both"
    );
    const plansOnly = reduceDiscoverChip(
      { todayOn: false, typeFocus: "plans" },
      "plans"
    );
    expect(plansOnly).toEqual({ todayOn: false, typeFocus: "all" });
    expect(discoverVisibleFeed(plansOnly)).toBe("combined");
    const eventsOnly: DiscoverSelection = { todayOn: false, typeFocus: "events" };
    expect(reduceDiscoverChip(eventsOnly, "events")).toEqual({
      todayOn: false,
      typeFocus: "all",
    });
    expect(discoverVisibleFeed(reduceDiscoverChip(eventsOnly, "today"))).toBe(
      "today-events"
    );
    expect(discoverVisibleFeed(DISCOVER_SELECTION_DEFAULT)).toBe("combined");
    expect(discoverFiltersActive(DISCOVER_SELECTION_DEFAULT, false)).toBe(false);
    expect(
      discoverFiltersActive({ todayOn: true, typeFocus: "all" }, false)
    ).toBe(true);
    expect(
      discoverFiltersActive({ todayOn: false, typeFocus: "events" }, false)
    ).toBe(true);
    expect(
      discoverFiltersActive({ todayOn: false, typeFocus: "plans" }, false)
    ).toBe(true);
    expect(discoverFiltersActive(DISCOVER_SELECTION_DEFAULT, true)).toBe(true);
    expect(
      discoverFiltersActive({ todayOn: true, typeFocus: "plans" }, true)
    ).toBe(true);
    expect(
      discoverVisibleFeed({ todayOn: false, typeFocus: "events" })
    ).toBe("events");
    expect(
      discoverVisibleFeed({ todayOn: false, typeFocus: "plans" })
    ).toBe("plans");
    expect(
      discoverVisibleFeed({ todayOn: true, typeFocus: "all" })
    ).toBe("today-both");
  });

  it("treats only the Addis today as the Today toggle", () => {
    const lateUtc = new Date("2026-11-20T22:00:00.000Z");
    const both: DiscoverSelection = { todayOn: true, typeFocus: "all" };
    const todayPreset = discoverSelectionAfterDateChoice(
      { todayOn: false, typeFocus: "plans" },
      { kind: "preset", preset: "today" },
      lateUtc
    );
    expect(todayPreset.applyChoice).toBe(false);
    expect(todayPreset.selection).toEqual({ todayOn: true, typeFocus: "plans" });
    const nextWeek = discoverSelectionAfterDateChoice(
      both,
      { kind: "preset", preset: "next_week" },
      lateUtc
    );
    expect(nextWeek.applyChoice).toBe(true);
    expect(nextWeek.selection).toEqual({ todayOn: false, typeFocus: "events" });
    const otherDay = discoverSelectionAfterDateChoice(
      { todayOn: true, typeFocus: "plans" },
      { kind: "day", occursOn: "2026-11-25" },
      lateUtc
    );
    expect(otherDay.selection).toEqual({ todayOn: false, typeFocus: "plans" });
    const addisToday = discoverSelectionAfterDateChoice(
      { todayOn: false, typeFocus: "events" },
      { kind: "day", occursOn: "2026-11-21" },
      lateUtc
    );
    expect(addisToday.applyChoice).toBe(false);
    expect(addisToday.selection.todayOn).toBe(true);
  });

  it("keeps Discover selection across an in-memory remount snapshot", () => {
    clearMatchDeckSession();
    suspendMatchDeckSession({
      mode: "groups",
      activeScope: "my_plans",
      scopes: {
        my_plans: emptyMatchDeckScopeSnapshot(),
        discover: emptyMatchDeckScopeSnapshot(),
        open_plans: emptyMatchDeckScopeSnapshot(),
      },
      groupUp: emptyGroupUpDeckScopeSnapshot(),
      discoverSelection: { todayOn: true, typeFocus: "events" },
    });
    const restored = consumeMatchDeckSession();
    expect(restored?.discoverSelection).toEqual({
      todayOn: true,
      typeFocus: "events",
    });
    expect(restored?.mode).toBe("groups");
    clearMatchDeckSession();
  });
});
