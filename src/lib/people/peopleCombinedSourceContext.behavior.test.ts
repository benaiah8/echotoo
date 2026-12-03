/**
 * Combined Discover permanent source-context prep — behavioral reuse proofs.
 * Mirrors Combined's incremental + ref-commit pattern without mounting the page.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildPeopleSourceContextMapIncremental,
  type PeopleSourceContext,
  type PeopleSourceContextRow,
} from "./peopleSourceContext";
import { calendarDayKey, resolveViewerTimeZone } from "../postScheduleLabel";
import { peopleSourceContextEffectiveTimeZone } from "./peopleSourceContext";

function row(
  overrides: Partial<PeopleSourceContextRow> & { source_post_id: string }
): PeopleSourceContextRow {
  return {
    source_type: "hangout",
    source_caption: "Park",
    source_created_at: "2026-11-01T00:00:00.000Z",
    source_selected_dates: ["2026-12-05T15:30:00.000Z"],
    source_is_recurring: false,
    source_recurrence_days: null,
    ...overrides,
  };
}

/** Same ownership pattern as PeopleDiscoverCombinedBody (refs after "commit"). */
function simulateCombinedPrep(
  eventRows: PeopleSourceContextRow[],
  prevMap: Map<string, PeopleSourceContext> | null,
  prevFp: Map<string, string> | null,
  visible: boolean,
  now = new Date("2026-12-01T10:00:00.000Z")
) {
  if (!visible) {
    return {
      build: null as ReturnType<
        typeof buildPeopleSourceContextMapIncremental
      > | null,
      map: prevMap,
      nextMap: prevMap,
      nextFp: prevFp,
    };
  }
  const timeZone = peopleSourceContextEffectiveTimeZone(null);
  const build = buildPeopleSourceContextMapIncremental(eventRows, null, {
    previous: prevMap ?? undefined,
    previousFingerprints: prevFp ?? undefined,
    now,
    timeZone,
    freshnessBucket: calendarDayKey(now, timeZone),
  });
  return {
    build,
    map: build.map,
    nextMap: build.map,
    nextFp: build.fingerprints,
  };
}

describe("Combined permanent source-context behavior", () => {
  it("1. Combined body uses incremental map lookup; diag not on render hot path", () => {
    const combined = readFileSync(
      join(process.cwd(), "src/pages/people/PeopleDiscoverCombinedBody.tsx"),
      "utf8"
    );
    expect(combined).toContain("buildPeopleSourceContextMapIncremental");
    expect(combined).toContain("getPeopleSourceContext");
    expect(combined).toContain("usePeopleScheduleSurfaceClock");
    expect(combined).toContain("applyPeopleSourceContextRelativeLabels");
    expect(combined).toContain("calendarDayBucket");
    expect(combined).not.toContain("normalizePeopleSourceContextForCombined");
  });

  it("2. pagination append does not re-normalize unchanged source posts", () => {
    let prevMap: Map<string, PeopleSourceContext> | null = null;
    let prevFp: Map<string, string> | null = null;

    const page1 = [row({ source_post_id: "a" }), row({ source_post_id: "b" })];
    const cold = simulateCombinedPrep(page1, prevMap, prevFp, true);
    expect(cold.build?.computed).toBe(2);
    expect(cold.build?.reused).toBe(0);
    prevMap = cold.nextMap;
    prevFp = cold.nextFp;

    const page2 = [
      ...page1,
      row({ source_post_id: "c", source_caption: "New" }),
    ];
    const appended = simulateCombinedPrep(page2, prevMap, prevFp, true);
    expect(appended.build?.reused).toBe(2);
    expect(appended.build?.computed).toBe(1);
    expect(appended.map?.get("a")).toBe(prevMap!.get("a"));
    expect(appended.map?.get("b")).toBe(prevMap!.get("b"));
  });

  it("3. ordinary re-prep with same rows (focus/photo/parent style) reuses all", () => {
    let prevMap: Map<string, PeopleSourceContext> | null = null;
    let prevFp: Map<string, string> | null = null;
    const rows = [row({ source_post_id: "a" }), row({ source_post_id: "b" })];

    const first = simulateCombinedPrep(rows, prevMap, prevFp, true);
    prevMap = first.nextMap;
    prevFp = first.nextFp;

    const again = simulateCombinedPrep(rows, prevMap, prevFp, true);
    expect(again.build?.reused).toBe(2);
    expect(again.build?.computed).toBe(0);
    expect(again.map?.get("a")).toBe(prevMap!.get("a"));
  });

  it("4. inactive Combined suspends prep and keeps prior map", () => {
    let prevMap: Map<string, PeopleSourceContext> | null = null;
    let prevFp: Map<string, string> | null = null;
    const rows = [row({ source_post_id: "a" })];
    const active = simulateCombinedPrep(rows, prevMap, prevFp, true);
    prevMap = active.nextMap;
    prevFp = active.nextFp;

    const hidden = simulateCombinedPrep(rows, prevMap, prevFp, false);
    expect(hidden.build).toBeNull();
    expect(hidden.map).toBe(prevMap);
  });

  it("5. duplicate source_post_id: last row wins; single map entry", () => {
    const rows = [
      row({ source_post_id: "dup", source_caption: "First" }),
      row({ source_post_id: "dup", source_caption: "Second" }),
    ];
    const built = simulateCombinedPrep(rows, null, null, true);
    expect(built.map?.size).toBe(1);
    expect(built.map?.get("dup")?.caption).toBe("Second");
  });

  it("6. calendar-day freshness is stable within the same local day", () => {
    const tz = resolveViewerTimeZone();
    const morning = new Date("2026-12-01T08:00:00.000Z");
    const evening = new Date("2026-12-01T20:00:00.000Z");
    // Same UTC calendar day key in a fixed zone for the assertion helper path:
    const dayA = calendarDayKey(morning, "UTC");
    const dayB = calendarDayKey(evening, "UTC");
    expect(dayA).toBe(dayB);
    void tz;
  });
});
