import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { peopleDateBounds } from "./peopleSearchFilter";
import { peopleScheduleForOccurrenceWindow } from "./peopleSourceContext";

const root = resolve(process.cwd(), "src");

function read(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

/** Friday 20 Nov 2026, 12:00 Africa/Addis_Ababa. */
const FRIDAY = new Date("2026-11-20T09:00:00.000Z");

function addisMidnightIso(addisDay: string): string {
  const [y, m, d] = addisDay.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d, 0, 0, 0) - 3 * 60 * 60 * 1000;
  return new Date(utc).toISOString();
}

describe("People date-filter schedule labels", () => {
  const next = peopleDateBounds({ kind: "preset", preset: "next_week" }, FRIDAY);

  it("keeps Next Week on the following Monday through Sunday", () => {
    expect(next?.occursFrom).toBe("2026-11-23");
    expect(next?.occursTo).toBe("2026-11-29");
    expect((next?.occursFrom ?? "") > "2026-11-20").toBe(true);
  });

  it("labels the next-week day when the event also occurs today", () => {
    const label = peopleScheduleForOccurrenceWindow(
      {
        source_type: "hangout",
        source_created_at: "2026-11-20T06:00:00.000Z",
        source_selected_dates: [
          addisMidnightIso("2026-11-20"),
          addisMidnightIso("2026-11-25"),
        ],
        source_is_recurring: false,
        source_recurrence_days: null,
      },
      next,
      FRIDAY
    );
    expect(label?.label).toBe("Next Wednesday");
  });

  it("labels the Friday inside Next Week for a Friday recurrence", () => {
    const label = peopleScheduleForOccurrenceWindow(
      {
        source_type: "hangout",
        source_created_at: "2026-01-01T00:00:00.000Z",
        source_selected_dates: null,
        source_is_recurring: true,
        source_recurrence_days: ["FR"],
      },
      next,
      FRIDAY
    );
    expect(label?.label).toBe("Next Friday");
  });

  it("does not invent a date for a today-only event under Next Week", () => {
    const label = peopleScheduleForOccurrenceWindow(
      {
        source_type: "hangout",
        source_created_at: "2026-11-20T06:00:00.000Z",
        source_selected_dates: [addisMidnightIso("2026-11-20")],
        source_is_recurring: false,
        source_recurrence_days: null,
      },
      next,
      FRIDAY
    );
    expect(label).toBeNull();
  });

  it("uses the earliest selected day inside the range", () => {
    const label = peopleScheduleForOccurrenceWindow(
      {
        source_type: "hangout",
        source_created_at: "2026-01-01T00:00:00.000Z",
        source_selected_dates: [
          addisMidnightIso("2026-11-27"),
          addisMidnightIso("2026-11-25"),
        ],
        source_is_recurring: false,
        source_recurrence_days: null,
      },
      next,
      FRIDAY
    );
    expect(label?.label).toBe("Next Wednesday");
  });

  it("keeps the soonest label when no date filter is active", () => {
    const row = {
      source_type: "hangout" as const,
      source_created_at: "2026-11-20T06:00:00.000Z",
      source_selected_dates: [
        addisMidnightIso("2026-11-20"),
        addisMidnightIso("2026-11-25"),
      ],
      source_is_recurring: false,
      source_recurrence_days: null,
    };
    expect(peopleScheduleForOccurrenceWindow(row, null, FRIDAY)?.label).toBe(
      "Today"
    );
    expect(
      peopleScheduleForOccurrenceWindow(
        row,
        { occursFrom: "2026-11-23", occursTo: "2026-11-29" },
        FRIDAY
      )?.label
    ).toBe("Next Wednesday");
  });

  it("leaves Open Plans on occurs_at and Group Yours off the matched window", () => {
    const plans = read("pages/people/OpenPlanDeckBody.tsx");
    const groups = read("pages/people/GroupUpDeckBody.tsx");
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(plans).toContain("selectedDates: [row.occurs_at]");
    expect(plans).not.toContain("getMatchedOccurrenceDayKey");
    expect(groups).toContain('browseTab === "new"');
    expect(groups).toContain('row.source_type === "hangout"');
    expect(overlay).toContain(
      'groupUpScope.browseTab === "new"\n                        ? peopleDateBounds(dateChoice)\n                        : null'
    );
  });
});
