import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_EVENT_TIMEZONE } from "../homeFeedConstants";
import {
  __getOccurrenceResolutionStatsForTests,
  __resetOccurrenceResolutionStatsForTests,
  formatPreparedPostScheduleLabel,
  getPostScheduleLabel,
  preparePostScheduleLabel,
} from "../postScheduleLabel";
import {
  __getPeopleSourceContextPrepareCountForTests,
  __resetPeopleSourceContextPrepareCountForTests,
  applyPeopleSourceContextRelativeLabels,
  buildPeopleSourceContextMapIncremental,
  peopleSourceContextCalendarDayBucket,
  type PeopleSourceContextRow,
} from "./peopleSourceContext";

const TZ = "UTC";

function row(
  overrides: Partial<PeopleSourceContextRow> & { source_post_id: string }
): PeopleSourceContextRow {
  return {
    source_type: "hangout",
    source_caption: "Park",
    source_created_at: "2020-01-01T00:00:00Z",
    source_selected_dates: ["2026-08-26T18:00:00.000Z"],
    source_is_recurring: false,
    source_recurrence_days: null,
    ...overrides,
  };
}

beforeEach(() => {
  __resetPeopleSourceContextPrepareCountForTests();
  __resetOccurrenceResolutionStatsForTests();
});

afterEach(() => {
  __resetPeopleSourceContextPrepareCountForTests();
  __resetOccurrenceResolutionStatsForTests();
});

describe("prepared vs getPostScheduleLabel equivalence", () => {
  const cases: Array<{
    name: string;
    now: string;
    input: Parameters<typeof getPostScheduleLabel>[0];
  }> = [
    {
      name: "today timed in 2h",
      now: "2026-08-26T16:00:00Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: ["2026-08-26T18:00:00.000Z"],
        timeZone: TZ,
      },
    },
    {
      name: "today timed in 45m",
      now: "2026-08-26T17:15:00Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: ["2026-08-26T18:00:00.000Z"],
        timeZone: TZ,
      },
    },
    {
      name: "happening now",
      now: "2026-08-26T18:00:00Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: ["2026-08-26T18:00:00.000Z"],
        timeZone: TZ,
      },
    },
    {
      name: "tomorrow with clock",
      now: "2026-08-26T12:00:00Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: ["2026-08-27T18:00:00.000Z"],
        timeZone: TZ,
      },
    },
    {
      name: "date-only today",
      now: "2026-08-26T15:00:00Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: ["2026-08-26T00:00:00.000Z"],
        timeZone: TZ,
      },
    },
    {
      name: "recurring Saturday",
      now: "2026-08-26T12:00:00Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: ["2026-08-29T20:00:00.000Z"],
        timeZone: TZ,
        isRecurring: true,
        recurrenceDays: ["SA"],
      },
    },
    {
      name: "matched occurrence window day",
      now: "2026-09-08T02:00:00.000Z",
      input: {
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: [
          "2026-09-07T21:00:00.000Z",
          "2026-09-08T21:00:00.000Z",
        ],
        timeZone: HOME_EVENT_TIMEZONE,
        matchedOccurrenceDayKey: "2026-09-08",
      },
    },
  ];

  it.each(cases)("$name", ({ now, input }) => {
    const wall = new Date(now);
    const original = getPostScheduleLabel({ ...input, now: wall });
    const prepared = preparePostScheduleLabel({ ...input, now: wall });
    const fromPrep = formatPreparedPostScheduleLabel(prepared, wall);
    expect(fromPrep).toEqual(original);
  });
});

describe("relative remap without occurrence recompute", () => {
  it("transitions in 2h → in 45m → Happening now from one prepare", () => {
    const candidates = [row({ source_post_id: "p1" })];
    const t0 = new Date("2026-08-26T16:00:00Z");
    const dayBucket = peopleSourceContextCalendarDayBucket(t0, TZ);

    __resetPeopleSourceContextPrepareCountForTests();
    __resetOccurrenceResolutionStatsForTests();
    const built = buildPeopleSourceContextMapIncremental(candidates, null, {
      now: t0,
      timeZone: TZ,
      freshnessBucket: dayBucket,
    });
    expect(built.computed).toBe(1);
    const preparesAfterBuild = __getPeopleSourceContextPrepareCountForTests();
    const occurrenceAfterBuild = __getOccurrenceResolutionStatsForTests();

    const at2h = applyPeopleSourceContextRelativeLabels(built.map, t0);
    expect(at2h.map.get("p1")?.scheduleLabel).toBe("Today · in 2h");

    const t45 = new Date("2026-08-26T17:15:00Z");
    const at45 = applyPeopleSourceContextRelativeLabels(built.map, t45);
    expect(at45.map.get("p1")?.scheduleLabel).toBe("Today · in 45m");
    expect(at45.changed).toBe(1);

    const tNow = new Date("2026-08-26T18:00:00Z");
    const happening = applyPeopleSourceContextRelativeLabels(built.map, tNow);
    expect(happening.map.get("p1")?.scheduleLabel).toBe("Happening now");

    // No additional prepares / occurrence work on minute remaps.
    expect(__getPeopleSourceContextPrepareCountForTests()).toBe(
      preparesAfterBuild
    );
    expect(__getOccurrenceResolutionStatsForTests()).toEqual(
      occurrenceAfterBuild
    );

    // Unchanged stable entries keep object identity.
    const stable = row({
      source_post_id: "p2",
      source_selected_dates: ["2026-08-28T00:00:00.000Z"],
    });
    const mixed = buildPeopleSourceContextMapIncremental(
      [row({ source_post_id: "p1" }), stable],
      null,
      { now: t0, timeZone: TZ, freshnessBucket: dayBucket }
    );
    const remapped = applyPeopleSourceContextRelativeLabels(mixed.map, t45);
    expect(remapped.map.get("p2")).toBe(mixed.map.get("p2"));
  });

  it("keeps computed=0 across minute ticks when fingerprints are calendar-day scoped", () => {
    const candidates = [row({ source_post_id: "a" }), row({ source_post_id: "b" })];
    const morning = new Date("2026-08-26T10:00:00Z");
    const dayBucket = peopleSourceContextCalendarDayBucket(morning, TZ);
    const first = buildPeopleSourceContextMapIncremental(candidates, null, {
      now: morning,
      timeZone: TZ,
      freshnessBucket: dayBucket,
    });
    expect(first.computed).toBe(2);

    const later = new Date("2026-08-26T16:30:00Z");
    const second = buildPeopleSourceContextMapIncremental(candidates, null, {
      previous: first.map,
      previousFingerprints: first.fingerprints,
      now: later,
      timeZone: TZ,
      freshnessBucket: dayBucket,
    });
    expect(second.computed).toBe(0);
    expect(second.reused).toBe(2);

    applyPeopleSourceContextRelativeLabels(second.map, later);
    expect(second.computed).toBe(0);
  });

  it("midnight calendar-day bucket forces structural recompute", () => {
    const candidates = [
      row({
        source_post_id: "a",
        // Date-only so wording is day-scoped (Tomorrow → Today), not relative hours.
        source_selected_dates: ["2026-08-27T00:00:00.000Z"],
      }),
    ];
    const beforeMidnight = new Date("2026-08-26T23:30:00Z");
    const afterMidnight = new Date("2026-08-27T00:30:00Z");
    const dayA = peopleSourceContextCalendarDayBucket(beforeMidnight, TZ);
    const dayB = peopleSourceContextCalendarDayBucket(afterMidnight, TZ);
    expect(dayA).not.toBe(dayB);

    const first = buildPeopleSourceContextMapIncremental(candidates, null, {
      now: beforeMidnight,
      timeZone: TZ,
      freshnessBucket: dayA,
    });
    expect(first.map.get("a")?.scheduleLabel).toBe("Tomorrow");

    const second = buildPeopleSourceContextMapIncremental(candidates, null, {
      previous: first.map,
      previousFingerprints: first.fingerprints,
      now: afterMidnight,
      timeZone: TZ,
      freshnessBucket: dayB,
    });
    expect(second.computed).toBe(1);
    expect(second.map.get("a")?.scheduleLabel).toBe("Today");
  });

  it("matched Today window prep remains Addis-equivalent under relative remap", () => {
    const window = { occursFrom: "2026-08-26", occursTo: "2026-08-26" };
    const now = new Date("2026-08-26T09:00:00.000Z");
    const candidates = [
      row({
        source_post_id: "w1",
        source_selected_dates: ["2026-08-26T15:00:00.000Z"],
      }),
    ];
    const built = buildPeopleSourceContextMapIncremental(candidates, window, {
      now,
      freshnessBucket: peopleSourceContextCalendarDayBucket(
        now,
        HOME_EVENT_TIMEZONE
      ),
    });
    const original = getPostScheduleLabel({
      type: "hangout",
      createdAt: "2020-01-01T00:00:00Z",
      selectedDates: ["2026-08-26T15:00:00.000Z"],
      now,
      timeZone: HOME_EVENT_TIMEZONE,
      matchedOccurrenceDayKey: "2026-08-26",
    });
    const remapped = applyPeopleSourceContextRelativeLabels(built.map, now);
    expect(remapped.map.get("w1")?.scheduleLabel).toBe(original.label);
    expect(remapped.map.get("w1")?.scheduleLabelKind).toBe(original.kind);
  });
});

describe("Combined/Today clock wiring (source)", () => {
  it("minute bucket is not a structural prep dependency; relative apply is separate", () => {
    const combined = readFileSync(
      join(process.cwd(), "src/pages/people/PeopleDiscoverCombinedBody.tsx"),
      "utf8"
    );
    const today = readFileSync(
      join(process.cwd(), "src/pages/people/PeopleDiscoverTodayBody.tsx"),
      "utf8"
    );
    for (const src of [combined, today]) {
      expect(src).toContain("usePeopleScheduleSurfaceClock");
      expect(src).toContain("applyPeopleSourceContextRelativeLabels");
      expect(src).toContain("scheduleClock.calendarDayBucket");
      expect(src).toContain("scheduleClock.minuteBucket");
      // Structural memo must not list minuteBucket in its dependency array comment contract.
      expect(src).toContain(
        "minute ticks must not rebuild occurrence prep"
      );
    }

    const clock = readFileSync(
      join(process.cwd(), "src/hooks/usePeopleScheduleSurfaceClock.ts"),
      "utf8"
    );
    expect(clock).toContain("visibilitychange");
    expect(clock).toContain("visibilityState");
    expect(clock).toContain("60_000");
    expect(clock).not.toContain("per-card");
  });
});
