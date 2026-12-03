/**
 * Today Discover permanent source-context prep — windowed matched-occurrence.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOME_EVENT_TIMEZONE } from "../homeFeedConstants";
import { calendarDayKey } from "../postScheduleLabel";
import {
  buildPeopleSourceContextMapIncremental,
  peopleSourceContextEffectiveTimeZone,
  type PeopleSourceContext,
  type PeopleSourceContextRow,
} from "./peopleSourceContext";

function row(
  overrides: Partial<PeopleSourceContextRow> & { source_post_id: string }
): PeopleSourceContextRow {
  return {
    source_type: "hangout",
    source_caption: "Today event",
    source_created_at: "2026-11-01T00:00:00.000Z",
    source_selected_dates: ["2026-12-01T15:30:00.000Z"],
    source_is_recurring: false,
    source_recurrence_days: null,
    ...overrides,
  };
}

function simulateTodayPrep(
  eventRows: PeopleSourceContextRow[],
  window: { occursFrom: string; occursTo: string } | null,
  prevMap: Map<string, PeopleSourceContext> | null,
  prevFp: Map<string, string> | null,
  peopleActive: boolean,
  now = new Date("2026-12-01T10:00:00.000Z")
) {
  if (!peopleActive) {
    return {
      build: null as ReturnType<
        typeof buildPeopleSourceContextMapIncremental
      > | null,
      map: prevMap,
      nextMap: prevMap,
      nextFp: prevFp,
    };
  }
  const timeZone = peopleSourceContextEffectiveTimeZone(window);
  const build = buildPeopleSourceContextMapIncremental(eventRows, window, {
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

describe("Today permanent source-context behavior", () => {
  it("1. Today body wires incremental map with todayWindow; no inline normalize in map", () => {
    const body = readFileSync(
      join(process.cwd(), "src/pages/people/PeopleDiscoverTodayBody.tsx"),
      "utf8"
    );
    expect(body).toContain("buildPeopleSourceContextMapIncremental");
    expect(body).toContain("getPeopleSourceContext");
    expect(body).toContain("todayWindow");
    expect(body).toContain("usePeopleScheduleSurfaceClock");
    expect(body).toContain("applyPeopleSourceContextRelativeLabels");
    expect(body).toContain("calendarDayBucket");
    // Primary path is map lookup; normalize remains miss fallback only.
    expect(body).toContain("getPeopleSourceContext(");
    expect(body.indexOf("buildPeopleSourceContextMapIncremental")).toBeLessThan(
      body.indexOf("getPeopleSourceContext(")
    );
  });

  it("2. windowed prep uses Addis; pagination reuses unchanged posts", () => {
    const window = { occursFrom: "2026-12-01", occursTo: "2026-12-01" };
    expect(peopleSourceContextEffectiveTimeZone(window)).toBe(
      HOME_EVENT_TIMEZONE
    );

    let prevMap: Map<string, PeopleSourceContext> | null = null;
    let prevFp: Map<string, string> | null = null;
    const page1 = [row({ source_post_id: "a" }), row({ source_post_id: "b" })];
    const cold = simulateTodayPrep(page1, window, prevMap, prevFp, true);
    expect(cold.build?.computed).toBe(2);
    prevMap = cold.nextMap;
    prevFp = cold.nextFp;

    const page2 = [
      ...page1,
      row({
        source_post_id: "c",
        source_selected_dates: ["2026-12-01T18:00:00.000Z"],
      }),
    ];
    const appended = simulateTodayPrep(page2, window, prevMap, prevFp, true);
    expect(appended.build?.reused).toBe(2);
    expect(appended.build?.computed).toBe(1);
    expect(appended.map?.get("a")).toBe(prevMap!.get("a"));
  });

  it("3. day/window change invalidates prior contexts", () => {
    const rows = [row({ source_post_id: "a" })];
    const w1 = { occursFrom: "2026-12-01", occursTo: "2026-12-01" };
    const w2 = { occursFrom: "2026-12-02", occursTo: "2026-12-02" };
    const first = simulateTodayPrep(rows, w1, null, null, true);
    const second = simulateTodayPrep(
      rows,
      w2,
      first.nextMap,
      first.nextFp,
      true
    );
    expect(second.build?.reused).toBe(0);
    expect(second.build?.computed).toBe(1);
    expect(second.map?.get("a")).not.toBe(first.map?.get("a"));
  });

  it("4. inactive Today suspends prep; same-row re-prep reuses all", () => {
    const window = { occursFrom: "2026-12-01", occursTo: "2026-12-01" };
    const rows = [row({ source_post_id: "a" }), row({ source_post_id: "b" })];
    const active = simulateTodayPrep(rows, window, null, null, true);
    const hidden = simulateTodayPrep(
      rows,
      window,
      active.nextMap,
      active.nextFp,
      false
    );
    expect(hidden.build).toBeNull();
    expect(hidden.map).toBe(active.nextMap);

    const again = simulateTodayPrep(
      rows,
      window,
      active.nextMap,
      active.nextFp,
      true
    );
    expect(again.build?.reused).toBe(2);
    expect(again.build?.computed).toBe(0);
  });

  it("5. duplicate source_post_id: last wins under today window", () => {
    const window = { occursFrom: "2026-12-01", occursTo: "2026-12-01" };
    const built = simulateTodayPrep(
      [
        row({ source_post_id: "dup", source_caption: "First" }),
        row({ source_post_id: "dup", source_caption: "Second" }),
      ],
      window,
      null,
      null,
      true
    );
    expect(built.map?.size).toBe(1);
    expect(built.map?.get("dup")?.caption).toBe("Second");
  });
});
