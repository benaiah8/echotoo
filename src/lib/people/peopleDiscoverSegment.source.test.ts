import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import PeopleDiscoverSegmentToggle from "../../components/people/PeopleDiscoverSegmentToggle";
import {
  DISCOVER_SEGMENT_ORDER,
  PEOPLE_FLAT_DESTINATION_ORDER,
  peopleFlatDestinationFromLegacy,
} from "../../pages/people/peopleShellLayout";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

const overlay = readFileSync(
  resolve(process.cwd(), "src/pages/people/MatchDeckOverlay.tsx"),
  "utf8"
);
const plans = readFileSync(
  resolve(process.cwd(), "src/pages/people/OpenPlanDeckBody.tsx"),
  "utf8"
);
const nav = readFileSync(
  resolve(process.cwd(), "src/pages/people/PeopleFeedTopNav.tsx"),
  "utf8"
);

describe("Discover Events/Plans segment", () => {
  it("keeps three primary tabs and maps a retired Plans tab to Discover", () => {
    expect([...PEOPLE_FLAT_DESTINATION_ORDER]).toEqual([
      "discover",
      "duo",
      "groups",
    ]);
    expect([...DISCOVER_SEGMENT_ORDER]).toEqual(["today", "events", "plans"]);
    expect(peopleFlatDestinationFromLegacy("plans")).toBe("discover");
    expect(peopleFlatDestinationFromLegacy("groups")).toBe("groups");
    expect(nav).not.toContain("onSelectPlans");
    expect(nav).not.toContain('data-people-feed-dest="plans"');
  });

  it("shows Events as the Discover feed and Plans as the existing Open Plans body", () => {
    expect(overlay).toContain("PeopleDiscoverSegmentToggle");
    expect(overlay).toContain('feed === "plans"');
    expect(overlay).toContain("handleSelectOpenPlans");
    expect(overlay).toContain('visualScope === "open_plans"');
    expect(overlay).toContain("<OpenPlanDeckBody");
    expect(overlay).toContain("if (mode === \"p2p\" && activeScope === \"open_plans\") return;");
    expect(plans).toContain("requestOpenPlan");
    expect(plans).toContain("withdrawOpenPlanRequest");
    expect(plans).toContain("<PeopleOpenPlanFeedCard");
  });

  it("clears the segment under the nav without a second header row", () => {
    expect(overlay).toContain("discoverSegmentTopPad");
    expect(overlay).toContain("PEOPLE_DISCOVER_SEGMENT_CLEARANCE_PX");
    expect(overlay).toContain("peopleDuoModernScrollTopInset");
    // Groups / Plans decks keep Groups browse clearance; Discover uses segment clearance.
    expect(plans).toContain("PEOPLE_GROUPS_BROWSE_TOGGLE_CLEARANCE_PX");
    expect(overlay).toContain("PEOPLE_GROUPS_BROWSE_TOGGLE_CLEARANCE_PX");
    expect(overlay).not.toContain("onSelectPlans={handleSelectOpenPlans}");
    expect(overlay).toContain('activeScope === "my_plans"');
    expect(overlay).toContain(
      'groupUpScope.browseTab === "new" && dateChoice.kind !== "none"'
    );
  });

  it("presses Today and a type together, and lets the active type be cleared", () => {
    const html = renderToStaticMarkup(
      createElement(PeopleDiscoverSegmentToggle, {
        todayOn: true,
        typeFocus: "events",
        onToggleToday: () => {},
        onToggleType: () => {},
      })
    );
    expect(html).toContain(peopleUiCopy.discoverSegmentToday);
    expect(html).toContain(peopleUiCopy.discoverSegmentEvents);
    expect(html).toContain(peopleUiCopy.discoverSegmentPlans);
    expect(html).toContain('data-people-discover-segment="today-events"');
    expect(html).toContain('data-people-discover-segment-tab="today"');
    expect(html).toContain('data-people-discover-segment-tab="events"');
    expect(html).toContain('data-people-discover-segment-tab="plans"');
    expect(html.match(/data-people-discover-segment-tab-active="true"/g)?.length).toBe(2);
    expect(html).toContain('data-people-discover-segment-tab-active="false"');
    expect(html).toContain('data-people-discover-segment-info="true"');
    expect(html).toContain(peopleUiCopy.discoverSegmentInfoAria);
    expect(html.indexOf('data-people-discover-segment-info="true"')).toBeLessThan(
      html.indexOf('data-people-discover-segment-tab="today"')
    );
    expect(html).not.toContain('data-people-date-clear="true"');
    expect(html).not.toContain(peopleUiCopy.discoverFiltersClear);
    expect(html).not.toContain('data-people-discover-filter-clear-slot="true"');
    const withClear = renderToStaticMarkup(
      createElement(PeopleDiscoverSegmentToggle, {
        todayOn: true,
        typeFocus: "events",
        onToggleToday: () => {},
        onToggleType: () => {},
        onClearDate: () => {},
      })
    );
    expect(withClear).toContain('data-people-date-clear="true"');
    expect(withClear).toContain(peopleUiCopy.discoverFiltersClear);
    expect(withClear).not.toContain('data-people-discover-filter-clear-slot="true"');
    expect(withClear.indexOf('data-people-discover-segment-tab="plans"')).toBeLessThan(
      withClear.indexOf('data-people-date-clear="true"')
    );
    const toggle = readFileSync(
      resolve(process.cwd(), "src/components/people/PeopleDiscoverSegmentToggle.tsx"),
      "utf8"
    );
    expect(toggle).not.toContain("if (selected) return");
    expect(toggle).toContain("onToggleType(item.id)");
    expect(overlay).toContain("discoverFiltersActive");
    expect(overlay).toContain("clearDiscoverFilters");
    expect(overlay).toContain("applyDiscoverSelection(DISCOVER_SELECTION_DEFAULT)");
    expect(overlay).toContain("onDateChoiceChange?.(PEOPLE_DATE_NONE)");
    const home = readFileSync(
      resolve(process.cwd(), "src/components/HomeTopBar.tsx"),
      "utf8"
    );
    expect(home).toContain('aria-label="Clear filters"');
    expect(home).not.toContain("discoverFiltersActive");
  });

  it("explains Events and Plans as separate things without naming an organizer", () => {
    const toggle = readFileSync(
      resolve(process.cwd(), "src/components/people/PeopleDiscoverSegmentToggle.tsx"),
      "utf8"
    );
    expect(peopleUiCopy.discoverSegmentInfoEvents).toContain(
      "already has a time and date"
    );
    expect(peopleUiCopy.discoverSegmentInfoEvents).toContain("up for a Duo");
    expect(peopleUiCopy.discoverSegmentInfoPlans).toContain(
      "place or a post"
    );
    expect(peopleUiCopy.discoverSegmentInfoPlans).toContain(
      "they chose the time"
    );
    expect(peopleUiCopy.discoverSegmentInfoEvents).not.toMatch(
      /display_name|username/i
    );
    expect(peopleUiCopy.discoverSegmentInfoPlans).not.toMatch(
      /display_name|username/i
    );
    expect(toggle).toContain("ConfirmDialog");
    expect(toggle).toContain("peopleUiCopy.discoverSegmentInfoToday");
    expect(toggle).toContain("peopleUiCopy.discoverSegmentInfoEvents");
    expect(toggle).toContain("peopleUiCopy.discoverSegmentInfoPlans");
    expect(toggle).toContain('role="separator"');
    expect(toggle).toContain("hideCancel");
    expect(toggle).toContain("setInfoOpen(false)");
  });
});
