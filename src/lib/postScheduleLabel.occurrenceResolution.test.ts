import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __getOccurrenceResolutionStatsForTests,
  __occurrenceInstantForCalendarDayForTests,
  __occurrenceInstantForCalendarDayMinuteScanForTests,
  __resetOccurrenceResolutionStatsForTests,
  getPostScheduleLabel,
} from "./postScheduleLabel";
import type { CreateFlowStartTime } from "./createFlowStartTime";

const HOME_TZ = "Africa/Addis_Ababa";
const NY = "America/New_York";
const LA = "America/Los_Angeles";
const KOLKATA = "Asia/Kolkata";
const EUCLA = "Australia/Eucla";
const KATHMANDU = "Asia/Kathmandu";
const UTC = "UTC";

type Case = {
  name: string;
  dayKey: string;
  time: CreateFlowStartTime;
  timeZone: string;
};

function isoOrNull(d: Date | null): string | null {
  return d ? d.toISOString() : null;
}

const MATRIX: Case[] = [
  // Normal
  { name: "Addis afternoon", dayKey: "2026-08-26", time: { hours: 15, minutes: 30 }, timeZone: HOME_TZ },
  { name: "UTC noon", dayKey: "2026-08-26", time: { hours: 12, minutes: 0 }, timeZone: UTC },
  { name: "LA evening", dayKey: "2026-08-26", time: { hours: 19, minutes: 45 }, timeZone: LA },
  // Midnight-ish (normalize turns 0:00 → 0:01)
  { name: "explicit 00:01 Addis", dayKey: "2026-08-26", time: { hours: 0, minutes: 1 }, timeZone: HOME_TZ },
  { name: "normalized 00:00→00:01 UTC", dayKey: "2026-11-20", time: { hours: 0, minutes: 0 }, timeZone: UTC },
  { name: "late night 23:59 NY", dayKey: "2026-08-26", time: { hours: 23, minutes: 59 }, timeZone: NY },
  // Fractional-hour zones
  { name: "Kolkata +5:30", dayKey: "2026-08-26", time: { hours: 9, minutes: 15 }, timeZone: KOLKATA },
  { name: "Eucla +8:45", dayKey: "2026-08-26", time: { hours: 10, minutes: 0 }, timeZone: EUCLA },
  { name: "Kathmandu +5:45", dayKey: "2026-08-26", time: { hours: 18, minutes: 30 }, timeZone: KATHMANDU },
  // DST spring gap (US) — 02:30 does not exist
  { name: "NY spring gap 02:30", dayKey: "2026-03-08", time: { hours: 2, minutes: 30 }, timeZone: NY },
  { name: "NY spring before gap 01:30", dayKey: "2026-03-08", time: { hours: 1, minutes: 30 }, timeZone: NY },
  { name: "NY spring after gap 03:30", dayKey: "2026-03-08", time: { hours: 3, minutes: 30 }, timeZone: NY },
  { name: "LA spring gap 02:15", dayKey: "2026-03-08", time: { hours: 2, minutes: 15 }, timeZone: LA },
  // DST fall overlap — 01:30 occurs twice; earlier UTC must win
  { name: "NY fall overlap 01:30", dayKey: "2026-11-01", time: { hours: 1, minutes: 30 }, timeZone: NY },
  { name: "NY fall overlap 01:00", dayKey: "2026-11-01", time: { hours: 1, minutes: 0 }, timeZone: NY },
  { name: "LA fall overlap 01:45", dayKey: "2026-11-01", time: { hours: 1, minutes: 45 }, timeZone: LA },
  // Recurring-style ordinary weekdays across zones
  { name: "Friday Addis", dayKey: "2026-11-20", time: { hours: 20, minutes: 0 }, timeZone: HOME_TZ },
  { name: "Saturday LA", dayKey: "2026-11-21", time: { hours: 11, minutes: 5 }, timeZone: LA },
];

beforeEach(() => {
  __resetOccurrenceResolutionStatsForTests();
});

afterEach(() => {
  __resetOccurrenceResolutionStatsForTests();
});

describe("occurrenceInstantForCalendarDay equivalence matrix", () => {
  it("matches the legacy minute scan on every matrix case", () => {
    const mismatches: string[] = [];
    for (const c of MATRIX) {
      const legacy = __occurrenceInstantForCalendarDayMinuteScanForTests(
        c.dayKey,
        c.time,
        c.timeZone
      );
      __resetOccurrenceResolutionStatsForTests();
      const next = __occurrenceInstantForCalendarDayForTests(
        c.dayKey,
        c.time,
        c.timeZone
      );
      if (isoOrNull(legacy) !== isoOrNull(next)) {
        mismatches.push(
          `${c.name}: legacy=${isoOrNull(legacy)} next=${isoOrNull(next)}`
        );
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("returns null for nonexistent spring-forward local times", () => {
    expect(
      isoOrNull(
        __occurrenceInstantForCalendarDayForTests(
          "2026-03-08",
          { hours: 2, minutes: 30 },
          NY
        )
      )
    ).toBeNull();
  });

  it("picks the earlier UTC instant on fall-back overlaps", () => {
    const hit = __occurrenceInstantForCalendarDayForTests(
      "2026-11-01",
      { hours: 1, minutes: 30 },
      NY
    );
    expect(hit?.toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("returns null for invalid calendar day keys", () => {
    expect(
      __occurrenceInstantForCalendarDayForTests(
        "not-a-day",
        { hours: 12, minutes: 0 },
        UTC
      )
    ).toBeNull();
    expect(
      __occurrenceInstantForCalendarDayForTests(
        "2026-13-40",
        { hours: 12, minutes: 0 },
        UTC
      )
    ).toBeNull();
  });

  it("preserves timed hangout labels for recurring and non-recurring", () => {
    const day = "2026-08-26";
    expect(
      getPostScheduleLabel({
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: [`${day}T18:00:00.000Z`],
        now: new Date(`${day}T16:00:00Z`),
        timeZone: UTC,
      }).label
    ).toBe("Today · in 2h");

    expect(
      getPostScheduleLabel({
        type: "hangout",
        createdAt: "2020-01-01T00:00:00Z",
        selectedDates: [`2026-08-29T20:00:00.000Z`],
        now: new Date(`2026-08-29T22:00:00Z`),
        timeZone: UTC,
        isRecurring: true,
        recurrenceDays: ["SA"],
      }).label
    ).toBe("Happening now");
  });
});

describe("occurrenceInstantForCalendarDay performance (informational)", () => {
  it(
    "reports before/after time, probes, and fallback frequency",
    () => {
      const workload: Case[] = [];
      for (const tz of [HOME_TZ, NY, LA, KOLKATA, UTC]) {
        for (let h = 0; h < 24; h += 1) {
          for (const minutes of [0, 15, 30, 45]) {
            workload.push({
              name: `${tz} ${h}:${minutes}`,
              dayKey: "2026-08-26",
              time: { hours: h, minutes },
              timeZone: tz,
            });
          }
        }
      }
      for (const c of MATRIX) workload.push(c);

      // BEFORE: legacy scan only
      let legacyProbes = 0;
      const t0 = performance.now();
      for (const c of workload) {
        __resetOccurrenceResolutionStatsForTests();
        __occurrenceInstantForCalendarDayMinuteScanForTests(
          c.dayKey,
          c.time,
          c.timeZone
        );
        legacyProbes += __getOccurrenceResolutionStatsForTests().scanProbes;
      }
      const beforeMs = performance.now() - t0;

      // AFTER: constructive path only (no equivalence scans in the timed loop)
      let afterConstructive = 0;
      let afterScan = 0;
      let afterFallback = 0;
      const results: Array<string | null> = [];
      const t1 = performance.now();
      for (const c of workload) {
        __resetOccurrenceResolutionStatsForTests();
        results.push(
          isoOrNull(
            __occurrenceInstantForCalendarDayForTests(
              c.dayKey,
              c.time,
              c.timeZone
            )
          )
        );
        const stats = __getOccurrenceResolutionStatsForTests();
        afterConstructive += stats.constructiveProbes;
        afterScan += stats.scanProbes;
        afterFallback += stats.fallbackCount;
      }
      const afterMs = performance.now() - t1;

      let mismatches = 0;
      for (let i = 0; i < workload.length; i++) {
        const c = workload[i]!;
        const legacy = isoOrNull(
          __occurrenceInstantForCalendarDayMinuteScanForTests(
            c.dayKey,
            c.time,
            c.timeZone
          )
        );
        if (legacy !== results[i]) mismatches += 1;
      }
      expect(mismatches).toBe(0);

      // eslint-disable-next-line no-console
      console.log(
        JSON.stringify(
          {
            phase: "2K-occurrence-resolution",
            cases: workload.length,
            beforeMs: Number(beforeMs.toFixed(2)),
            afterMs: Number(afterMs.toFixed(2)),
            beforeProbeCount: legacyProbes,
            afterConstructiveProbes: afterConstructive,
            afterScanProbes: afterScan,
            fallbackCount: afterFallback,
            mismatches,
          },
          null,
          2
        )
      );
    },
    30_000
  );
});
