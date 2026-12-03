/**
 * People filter sheet and other blocking portals follow tab visibility.
 * Date, Search, and scroll state stay owned by PeoplePage.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), "src", rel), "utf8");
}

describe("People filter sheet leaves with the tab", () => {
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const sheet = read("pages/people/PeopleFilterSheet.tsx");
  const page = read("pages/people/PeoplePage.tsx");
  const note = read("components/people/PeopleExpandableNote.tsx");
  const toggle = read("components/people/PeopleDiscoverSegmentToggle.tsx");
  const panel = read("components/people/PeopleFilteredEmptyPanel.tsx");

  it("does not portal the sheet while People is inactive, and forgets open on return", () => {
    expect(overlay).toContain("open={filterSheetOpen && isPeopleTabVisible}");
    expect(overlay).toContain("if (isPeopleTabVisible) return;");
    expect(overlay).toContain("setFilterSheetOpen(false)");
    const gate = overlay.slice(
      overlay.indexOf("const [filterSheetOpen, setFilterSheetOpen]"),
      overlay.indexOf("onPeopleListTargetChange?.({")
    );
    expect(gate).toContain("if (isPeopleTabVisible) return;");
    expect(gate).toContain("setFilterSheetOpen(false)");
    expect(gate).not.toContain("onDateChoiceChange");
    expect(gate).not.toContain("setSearchQuery");
    expect(sheet).toContain("if (!open || typeof document === \"undefined\") return null;");
    expect(sheet.indexOf("useOverlayBackgroundScrollLock(open)")).toBeLessThan(
      sheet.indexOf("if (!open || typeof document === \"undefined\") return null;")
    );
    expect(sheet.indexOf("usePeopleOpportunityDayCounts")).toBeLessThan(
      sheet.indexOf("if (!open || typeof document === \"undefined\") return null;")
    );
  });

  it("keeps date, search, and dismissals while the sheet is active", () => {
    expect(page).toContain("useState<PeopleDateChoice>(PEOPLE_DATE_NONE)");
    expect(page).toContain("onDateChoiceChange={setDateChoice}");
    expect(page).toContain("onSearchQueryChange={setSearchQuery}");
    expect(overlay).toContain("onDateChoiceChange={applyPeopleDateChoice}");
    expect(overlay).toContain("onClose={() => setFilterSheetOpen(false)}");
    expect(sheet).toContain('data-people-filter-done="true"');
    expect(sheet).toContain("onClick={onClose}");
    expect(sheet).toContain('decision === "dismiss"');
    expect(sheet).toContain("onDateChoiceChange(PEOPLE_DATE_NONE)");
    expect(sheet).toContain("peopleFilterCountNote");
    expect(panel).not.toContain("navigate");
    expect(panel).not.toContain("Paths.home");
  });

  it("shares Home stacked day-count presentation with opportunity aria labels", () => {
    expect(sheet).toContain('data-filter-calendar="true"');
    expect(sheet).toContain('data-people-filter-calendar="true"');
    expect(sheet).toContain("CreateScheduleCalendarBody");
    expect(sheet).toContain("homeDayEventCounts={homeDayEventCounts}");
    expect(sheet).toContain('dayCountNoun="opportunity"');
    expect(sheet).toContain('dayPickerClassName="rdp-theme--full-width"');
    const css = readFileSync(
      resolve(process.cwd(), "src", "App.css"),
      "utf8"
    );
    expect(css).toContain(
      "[data-filter-calendar] .rdp-theme .home-rdp-event-count"
    );
    expect(css).toContain(
      "[data-filter-calendar] .rdp-theme .home-rdp-event-count-skeleton"
    );
  });

  it("drops other People blocking portals when the tab is hidden", () => {
    expect(overlay).toContain("isDuoDeckScope && isPeopleTabVisible");
    expect(note).toContain("peopleTabVisible && snap");
    expect(note).toContain("if (peopleTabVisible || !isFloating) return;");
    expect(toggle).toContain("open={infoOpen && peopleTabVisible}");
    expect(toggle).toContain("setInfoOpen(false)");
  });
});
