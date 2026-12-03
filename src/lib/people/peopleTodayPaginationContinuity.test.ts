/**
 * P9a: viewport-aware Combined/Today prefetch + bounded settle rearm.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PEOPLE_TODAY_PAGINATE_VIEWPORTS,
  PEOPLE_TODAY_SETTLE_REARM_MAX,
  isPeopleTodaySectionNearEnd,
  peopleTodayPaginateThresholdPx,
  shouldPaginateCombinedSection,
  shouldPaginateTodaySection,
  shouldRearmPeopleSectionAfterSettle,
} from "./peopleDiscoverToday";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("P9a People Today/Combined pagination continuity", () => {
  it("1. threshold is one list viewport (not fixed 240px, not Events' 2vp)", () => {
    expect(PEOPLE_TODAY_PAGINATE_VIEWPORTS).toBe(1);
    expect(peopleTodayPaginateThresholdPx(800)).toBe(800);
    expect(peopleTodayPaginateThresholdPx(0)).toBe(1);
    expect(isPeopleTodaySectionNearEnd({
      distanceToSectionEndPx: 800,
      viewportHeightPx: 800,
    })).toBe(true);
    expect(isPeopleTodaySectionNearEnd({
      distanceToSectionEndPx: 801,
      viewportHeightPx: 800,
    })).toBe(false);
    const mod = read("lib/people/peopleDiscoverToday.ts");
    expect(mod).not.toContain("PEOPLE_TODAY_PAGINATE_PX = 240");
  });

  it("2. pagination arms before the sentinel reaches the viewport bottom", () => {
    expect(
      shouldPaginateCombinedSection({
        visible: true,
        armed: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 400,
        viewportHeightPx: 800,
      })
    ).toBe(true);
    expect(
      shouldPaginateTodaySection({
        opened: true,
        visible: true,
        armed: true,
        hasMore: true,
        inFlight: false,
        hasCursor: true,
        distanceToSectionEndPx: 400,
        viewportHeightPx: 800,
      })
    ).toBe(true);
  });

  it("3. settle rearm when still near-end after content growth", () => {
    expect(PEOPLE_TODAY_SETTLE_REARM_MAX).toBe(2);
    expect(
      shouldRearmPeopleSectionAfterSettle({
        visible: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 100,
        viewportHeightPx: 800,
        settleRearmCount: 0,
        contentGrew: true,
      })
    ).toBe(true);
  });

  it("4. bounded continuation — stops at max settle rearms", () => {
    expect(
      shouldRearmPeopleSectionAfterSettle({
        visible: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
        settleRearmCount: PEOPLE_TODAY_SETTLE_REARM_MAX,
        contentGrew: true,
      })
    ).toBe(false);
  });

  it("5. exhaustion and no-growth stop rearm", () => {
    expect(
      shouldRearmPeopleSectionAfterSettle({
        visible: true,
        hasMore: false,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
        settleRearmCount: 0,
        contentGrew: true,
      })
    ).toBe(false);
    expect(
      shouldRearmPeopleSectionAfterSettle({
        visible: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
        settleRearmCount: 0,
        contentGrew: false,
      })
    ).toBe(false);
  });

  it("6. in-flight / hidden / not-near stop rearm and paginate", () => {
    expect(
      shouldRearmPeopleSectionAfterSettle({
        visible: true,
        hasMore: true,
        inFlight: true,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
        settleRearmCount: 0,
        contentGrew: true,
      })
    ).toBe(false);
    expect(
      shouldRearmPeopleSectionAfterSettle({
        visible: false,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
        settleRearmCount: 0,
        contentGrew: true,
      })
    ).toBe(false);
    expect(
      shouldPaginateCombinedSection({
        visible: true,
        armed: true,
        hasMore: true,
        inFlight: true,
        distanceToSectionEndPx: 0,
        viewportHeightPx: 800,
      })
    ).toBe(false);
  });

  it("7. unarmed scroll cannot start a page (no duplicate controller)", () => {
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
  });

  it("8. Combined/Today wire viewport + settle rearm; keep section independence", () => {
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    expect(combined).toContain("viewportHeightPx");
    expect(combined).toContain("shouldRearmPeopleSectionAfterSettle");
    expect(combined).toContain("eventsSettleRearmRef");
    expect(combined).toContain("plansSettleRearmRef");
    expect(today).toContain("viewportHeightPx");
    expect(today).toContain("shouldRearmPeopleSectionAfterSettle");
    expect(today).toContain("eventsSettleRearmRef");
    expect(today).toContain("plansSettleRearmRef");
    // Phase 3E: evaluate both sections, then start flights (Events block still first).
    expect(combined).toContain("const wantEvents = Boolean(");
    expect(combined).toContain("const wantPlans = Boolean(");
    expect(today).toContain("const wantEvents = Boolean(");
    expect(today).toContain("const wantPlans = Boolean(");
    expect(combined.indexOf("beginEventsFlight()")).toBeLessThan(
      combined.indexOf("beginPlansFlight()")
    );
  });

  it("9. hide/reset clears settle budget; user scroll resets counters", () => {
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    expect(combined).toMatch(
      /eventsSettleRearmRef\.current = 0;[\s\S]*?plansSettleRearmRef\.current = 0;/
    );
    expect(combined).toContain("onScroll={() => {");
    expect(combined).toContain("eventsSettleRearmRef.current = 0");
    expect(today).toContain("eventsSettleRearmRef.current = 0");
    expect(today).toContain("seenDayRef");
  });

  it("10. P8a in-section skeletons + P7d flight unchanged; no staging/Home edits", () => {
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    const feed = read("components/ProgressiveFeed.tsx");
    expect(combined).toContain('data-people-combined-pagination-skeleton="events"');
    expect(combined).toContain('data-people-combined-pagination-skeleton="plans"');
    expect(combined).toContain("beginEventsFlight");
    expect(combined).toContain("notePaginationExpected");
    expect(combined).toContain("useDiscoverStagedPresentation");
    expect(combined).toContain("stagedFlagEnabled");
    expect(combined).not.toContain("advanceDiscoverSessionWindow");
    expect(feed).not.toContain("shouldRearmPeopleSectionAfterSettle");
  });
});
