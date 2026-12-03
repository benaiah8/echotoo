import { describe, expect, it } from "vitest";
import {
  addisCalendarYmd,
  rowsToOpportunityCountMap,
} from "./getPeopleOpportunityDayCounts";

describe("people opportunity day count rows", () => {
  it("maps positive counts and drops zeros", () => {
    const map = rowsToOpportunityCountMap([
      { day: "2026-11-01", opportunity_count: 2 },
      { day: "2026-11-02", opportunity_count: 0 },
    ]);
    expect(map.get("2026-11-01")).toBe(2);
    expect(map.has("2026-11-02")).toBe(false);
  });

  it("places 21:00 UTC on the next Addis calendar day", () => {
    expect(addisCalendarYmd("2026-11-18T20:30:00.000Z")).toBe("2026-11-18");
    expect(addisCalendarYmd("2026-11-18T21:00:00.000Z")).toBe("2026-11-19");
  });
});
