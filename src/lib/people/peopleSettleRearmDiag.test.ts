/**
 * Settle rearm is product behavior. The P11a isolation flag is gone.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  shouldPaginateCombinedSection,
  shouldRearmPeopleSectionAfterSettle,
} from "./peopleDiscoverToday";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

const eligibleRearm = {
  visible: true,
  hasMore: true,
  inFlight: false,
  distanceToSectionEndPx: 0,
  viewportHeightPx: 800,
  settleRearmCount: 0,
  contentGrew: true,
} as const;

describe("people settle rearm has no isolation flag", () => {
  it("rearm stays eligible and scroll pagination still works", () => {
    expect(shouldRearmPeopleSectionAfterSettle(eligibleRearm)).toBe(true);
    expect(
      shouldPaginateCombinedSection({
        visible: true,
        armed: true,
        hasMore: true,
        inFlight: false,
        distanceToSectionEndPx: 100,
        viewportHeightPx: 800,
      })
    ).toBe(true);
  });

  it("Combined/Today call the helper; the DEV isolation flag is gone", () => {
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    const mod = read("lib/people/peopleDiscoverToday.ts");
    expect(combined).toContain("shouldRearmPeopleSectionAfterSettle");
    expect(today).toContain("shouldRearmPeopleSectionAfterSettle");
    expect(mod).not.toContain("DBG_PEOPLE_DISABLE_SETTLE_REARM");
    expect(mod).not.toContain("isPeopleSettleRearmDisabledForDiag");
    expect(combined).not.toContain("setInterval");
    expect(today).not.toContain("setInterval");
  });
});
