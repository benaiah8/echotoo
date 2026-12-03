import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __getPostScheduleFormatterCacheSizeForTests,
  __getPostScheduleFormatterConstructionCountForTests,
  __resetPostScheduleFormatterCacheForTests,
  calendarDayKey,
  getPostScheduleLabel,
} from "./postScheduleLabel";

const HOME_TZ = "Africa/Addis_Ababa";
const UTC = "UTC";
const LA = "America/Los_Angeles";

/** Pre-2J path: construct Intl.DateTimeFormat on every call (benchmark only). */
function calendarDayKeyUncached(d: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) return "";
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function clockPartsUncached(
  instant: Date,
  timeZone: string
): { hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  return {
    hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0),
    minute: Number(parts.find((p) => p.type === "minute")?.value ?? 0),
    second: Number(parts.find((p) => p.type === "second")?.value ?? 0),
  };
}

beforeEach(() => {
  __resetPostScheduleFormatterCacheForTests();
});

afterEach(() => {
  __resetPostScheduleFormatterCacheForTests();
});

describe("postScheduleLabel Intl formatter reuse", () => {
  it("reuses equivalent DateTimeFormat instances across repeated calendarDayKey calls", () => {
    const d = new Date("2026-08-26T12:00:00Z");
    expect(calendarDayKey(d, HOME_TZ)).toBeTruthy();
    const afterFirst = __getPostScheduleFormatterConstructionCountForTests();
    expect(afterFirst).toBeGreaterThanOrEqual(1);

    for (let i = 0; i < 200; i++) {
      expect(calendarDayKey(new Date(d.getTime() + i * 60_000), HOME_TZ)).toMatch(
        /^\d{4}-\d{2}-\d{2}$/
      );
    }

    expect(__getPostScheduleFormatterConstructionCountForTests()).toBe(afterFirst);
    expect(__getPostScheduleFormatterCacheSizeForTests()).toBeLessThanOrEqual(48);
  });

  it("caches distinct formatters per timezone without cross-talk", () => {
    // Near UTC midnight so calendar days diverge across zones.
    const d = new Date("2026-08-26T07:00:00Z");
    const utcKey = calendarDayKey(d, UTC);
    const laKey = calendarDayKey(d, LA);
    const addisKey = calendarDayKey(d, HOME_TZ);
    expect(utcKey).toBe("2026-08-26");
    expect(laKey).toBe("2026-08-26");
    // Addis is UTC+3 → already 10:00 on the 26th; still same day here.
    expect(addisKey).toBe("2026-08-26");

    // Force a divergent LA day with an evening UTC instant.
    const evening = new Date("2026-08-26T08:00:00Z");
    expect(calendarDayKey(evening, UTC)).toBe("2026-08-26");
    expect(calendarDayKey(evening, LA)).toBe("2026-08-26");
    const late = new Date("2026-08-27T06:00:00Z");
    expect(calendarDayKey(late, UTC)).toBe("2026-08-27");
    expect(calendarDayKey(late, LA)).toBe("2026-08-26");

    const constructions = __getPostScheduleFormatterConstructionCountForTests();
    // Three calendarDay formatters (one per TZ) — no extras from repeats.
    expect(constructions).toBe(3);

    expect(calendarDayKey(d, UTC)).toBe(utcKey);
    expect(calendarDayKey(d, LA)).toBe(laKey);
    expect(calendarDayKey(d, HOME_TZ)).toBe(addisKey);
    expect(__getPostScheduleFormatterConstructionCountForTests()).toBe(3);
  });

  it("preserves output equivalence vs uncached Intl construction", () => {
    const instants = [
      new Date("2026-08-26T00:00:00Z"),
      new Date("2026-08-26T12:00:00Z"),
      new Date("2026-08-26T23:59:00Z"),
      new Date("2026-11-20T09:00:00.000Z"),
      new Date("2026-03-08T10:00:00Z"), // near DST transition US
    ];
    for (const tz of [UTC, HOME_TZ, LA]) {
      for (const d of instants) {
        expect(calendarDayKey(d, tz)).toBe(calendarDayKeyUncached(d, tz));
      }
    }
  });

  it("preserves getPostScheduleLabel output for recurring and non-recurring fixtures", () => {
    const now = new Date("2026-08-26T12:00:00Z");
    const nonRecurring = getPostScheduleLabel({
      type: "hangout",
      createdAt: "2020-01-01T00:00:00Z",
      selectedDates: ["2026-08-28T00:00:00.000Z"],
      now,
      timeZone: UTC,
    });
    expect(nonRecurring).toEqual({
      label: "This Friday",
      kind: "next_weekday",
      highlight: false,
    });

    const recurring = getPostScheduleLabel({
      type: "hangout",
      createdAt: "2020-01-01T00:00:00Z",
      selectedDates: [],
      now,
      timeZone: UTC,
      isRecurring: true,
      recurrenceDays: ["FR", "SA"],
    });
    expect(recurring.label).toBe("This Friday");
    expect(recurring.kind).toBe("next_weekday");

    const timed = getPostScheduleLabel({
      type: "hangout",
      createdAt: "2020-01-01T00:00:00Z",
      selectedDates: ["2026-08-26T18:30:00.000Z"],
      now: new Date("2026-08-26T12:00:00Z"),
      timeZone: UTC,
    });
    // Same calendar day with explicit start → relative minutes / happening wording.
    expect(["in_minutes", "happening_now", "today"]).toContain(timed.kind);
    expect(timed.label.length).toBeGreaterThan(0);
  });

  it("still throws on invalid timezone (uncached failure path)", () => {
    expect(() =>
      calendarDayKey(new Date("2026-08-26T12:00:00Z"), "Not/A_Real_Zone")
    ).toThrow();
    // Failed constructions must not pollute the cache.
    expect(__getPostScheduleFormatterCacheSizeForTests()).toBe(0);
    expect(__getPostScheduleFormatterConstructionCountForTests()).toBe(0);
  });

  it("bounds cache size under many timezones", () => {
    const d = new Date("2026-08-26T12:00:00Z");
    const zones = Array.from({ length: 60 }, (_, i) => `Etc/GMT${i % 2 === 0 ? "+" : "-"}${Math.floor(i / 2) % 12 || 1}`);
    for (const tz of zones) {
      try {
        calendarDayKey(d, tz);
      } catch {
        // Some synthetic Etc/GMT combos may be invalid — skip.
      }
    }
    expect(__getPostScheduleFormatterCacheSizeForTests()).toBeLessThanOrEqual(48);
  });
});

describe("postScheduleLabel formatter reuse benchmark (informational)", () => {
  it("reports before/after durations and construction counts", () => {
    const steps = 2881; // same order as occurrenceInstantForCalendarDay window
    const dayAnchor = new Date("2026-08-26T00:00:00Z");

    // BEFORE: uncached Intl per calendarDayKey (+ periodic clockParts)
    let uncachedConstructions = 0;
    const t0 = performance.now();
    let dayHitsBefore = 0;
    const dayKeyBefore = calendarDayKeyUncached(dayAnchor, HOME_TZ);
    uncachedConstructions += 1;
    for (let i = 0; i < steps; i++) {
      const probe = new Date(dayAnchor.getTime() + i * 60_000);
      uncachedConstructions += 1;
      if (calendarDayKeyUncached(probe, HOME_TZ) === dayKeyBefore) {
        dayHitsBefore += 1;
      }
      if (i % 60 === 0) {
        uncachedConstructions += 1;
        clockPartsUncached(probe, HOME_TZ);
      }
    }
    const beforeMs = performance.now() - t0;

    // AFTER: module-owned cache (same calendarDayKey workload + clock warm)
    __resetPostScheduleFormatterCacheForTests();
    // Warm clock formatter once via timed label (same options as clockPartsInTimeZone).
    void getPostScheduleLabel({
      type: "hangout",
      createdAt: "2020-01-01T00:00:00Z",
      selectedDates: ["2026-08-26T15:30:00.000Z"],
      now: dayAnchor,
      timeZone: HOME_TZ,
    });
    const constructionsAfterWarm =
      __getPostScheduleFormatterConstructionCountForTests();

    const t1 = performance.now();
    let dayHitsAfter = 0;
    const dayKeyAfter = calendarDayKey(dayAnchor, HOME_TZ);
    for (let i = 0; i < steps; i++) {
      const probe = new Date(dayAnchor.getTime() + i * 60_000);
      if (calendarDayKey(probe, HOME_TZ) === dayKeyAfter) dayHitsAfter += 1;
      if (i % 60 === 0) {
        // Reuse clock formatter by formatting through a second timed label path
        // would dominate with minute-scan; clockParts equivalence is covered above.
        void calendarDayKey(probe, HOME_TZ);
      }
    }
    const afterMs = performance.now() - t1;
    const afterConstructions =
      __getPostScheduleFormatterConstructionCountForTests();

    expect(dayHitsAfter).toBe(dayHitsBefore);
    expect(afterConstructions).toBe(constructionsAfterWarm);
    expect(afterConstructions).toBeLessThan(uncachedConstructions);
    expect(afterConstructions).toBeLessThanOrEqual(4);

    // Non-recurring label micro-bench
    __resetPostScheduleFormatterCacheForTests();
    const nonRecurringDates = Array.from({ length: 40 }, (_, i) =>
      new Date(Date.UTC(2026, 7, 26 + (i % 14), 0, 0, 0)).toISOString()
    );
    const t2 = performance.now();
    for (const iso of nonRecurringDates) {
      getPostScheduleLabel({
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: [iso],
        now: dayAnchor,
        timeZone: HOME_TZ,
      });
    }
    const nonRecurringMs = performance.now() - t2;
    const nonRecurringConstructions =
      __getPostScheduleFormatterConstructionCountForTests();

    __resetPostScheduleFormatterCacheForTests();
    const t3 = performance.now();
    for (let i = 0; i < 40; i++) {
      getPostScheduleLabel({
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: [],
        now: dayAnchor,
        timeZone: HOME_TZ,
        isRecurring: true,
        recurrenceDays: ["MO", "WE", "FR"],
      });
    }
    const recurringMs = performance.now() - t3;
    const recurringConstructions =
      __getPostScheduleFormatterConstructionCountForTests();

    // Deterministic construction assertions only; timings are reported, not gated.
    expect(nonRecurringConstructions).toBeLessThanOrEqual(4);
    expect(recurringConstructions).toBeLessThanOrEqual(4);

    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify(
        {
          phase: "2J-formatter-reuse",
          minuteScanCalendarDayKey: {
            steps,
            beforeMs: Number(beforeMs.toFixed(2)),
            afterMs: Number(afterMs.toFixed(2)),
            beforeFormatterConstructions: uncachedConstructions,
            afterFormatterConstructions: afterConstructions,
            dayHits: dayHitsAfter,
          },
          labels: {
            nonRecurringMs: Number(nonRecurringMs.toFixed(2)),
            nonRecurringConstructions,
            recurringMs: Number(recurringMs.toFixed(2)),
            recurringConstructions,
          },
        },
        null,
        2
      )
    );
  });
});
