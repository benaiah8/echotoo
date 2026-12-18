import { describe, expect, it } from "vitest";
import {
  calendarDayKey,
  discoveryCalendarTimeZone,
  contentCityClockLine,
  eventTimeZone,
  instantMatchesDiscoveryDay,
  nextWeeklyLocalInstant,
  timeZoneClarification,
  wallTimeToUtc,
} from "./timeZones";
import { HOME_EVENT_TIMEZONE } from "./homeFeedConstants";

describe("shared time zones", () => {
  it("names the content-city clock and daylight-saving behavior", () => {
    const addis = contentCityClockLine("Africa/Addis_Ababa", new Date("2026-07-15T12:00:00.000Z"));
    const vegas = contentCityClockLine("America/Los_Angeles", new Date("2026-07-15T12:00:00.000Z"));
    expect(addis).toContain("15:00");
    expect(addis).toContain("does not change its clock");
    expect(vegas).toContain("05:00");
    expect(vegas).toContain("changes its clock");
  });

  it("keeps the legacy discovery calendar on Addis Ababa", () => {
    expect(discoveryCalendarTimeZone()).toBe(HOME_EVENT_TIMEZONE);
    expect(eventTimeZone(null)).toBe("Africa/Addis_Ababa");
    expect(eventTimeZone("America/Los_Angeles")).toBe("America/Los_Angeles");
  });

  it("stores 7 PM Las Vegas as the Los Angeles instant, not the device offset", () => {
    const summer = wallTimeToUtc(
      { year: 2026, month: 7, day: 15, hours: 19, minutes: 0 },
      "America/Los_Angeles"
    );
    const winter = wallTimeToUtc(
      { year: 2026, month: 1, day: 15, hours: 19, minutes: 0 },
      "America/Los_Angeles"
    );
    expect(summer.kind).toBe("unique");
    expect(summer.utc.toISOString()).toBe("2026-07-16T02:00:00.000Z");
    expect(winter.utc.toISOString()).toBe("2026-01-16T03:00:00.000Z");
    expect(
      wallTimeToUtc(
        { year: 2026, month: 7, day: 15, hours: 19, minutes: 0 },
        "Africa/Addis_Ababa"
      ).utc.toISOString()
    ).toBe("2026-07-15T16:00:00.000Z");
  });

  it("moves a missing spring-forward time forward and keeps the earlier fall-back instant", () => {
    const gap = wallTimeToUtc(
      { year: 2026, month: 3, day: 8, hours: 2, minutes: 30 },
      "America/Los_Angeles"
    );
    const overlap = wallTimeToUtc(
      { year: 2026, month: 11, day: 1, hours: 1, minutes: 30 },
      "America/Los_Angeles"
    );
    expect(gap.kind).toBe("gap");
    expect(gap.utc.toISOString()).toBe("2026-03-08T10:30:00.000Z");
    expect(calendarDayKey(gap.utc, "America/Los_Angeles")).toBe("2026-03-08");
    expect(overlap.kind).toBe("overlap");
    expect(overlap.utc.toISOString()).toBe("2026-11-01T08:30:00.000Z");
  });

  it("keeps a weekly 7 PM local time across the daylight-saving change", () => {
    const before = nextWeeklyLocalInstant(
      new Date("2026-03-04T00:00:00.000Z"),
      "America/Los_Angeles",
      3,
      19,
      0
    );
    const after = nextWeeklyLocalInstant(
      new Date("2026-03-09T00:00:00.000Z"),
      "America/Los_Angeles",
      3,
      19,
      0
    );
    expect(before.toISOString()).toBe("2026-03-05T03:00:00.000Z");
    expect(after.toISOString()).toBe("2026-03-12T02:00:00.000Z");
    expect(calendarDayKey(before, "America/Los_Angeles")).toBe("2026-03-04");
    expect(calendarDayKey(after, "America/Los_Angeles")).toBe("2026-03-11");
  });

  it("matches a Las Vegas evening to the discovery day that contains that instant", () => {
    const vegas = wallTimeToUtc(
      { year: 2026, month: 7, day: 15, hours: 23, minutes: 30 },
      "America/Los_Angeles"
    ).utc;
    expect(instantMatchesDiscoveryDay(vegas, "2026-07-15", "America/Los_Angeles")).toBe(true);
    expect(instantMatchesDiscoveryDay(vegas, "2026-07-16", "America/New_York")).toBe(true);
    expect(instantMatchesDiscoveryDay(vegas, "2026-07-15", "America/New_York")).toBe(false);
    expect(timeZoneClarification("America/Los_Angeles", "Africa/Addis_Ababa")).toBe(
      "Times are Pacific Time"
    );
    expect(timeZoneClarification("Africa/Addis_Ababa", "Africa/Addis_Ababa")).toBeNull();
  });
});
