/**
 * Incremental People source-context map — Phase 2F foundation.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PeopleSourceContextRow } from "./peopleSourceContext";
import {
  buildPeopleSourceContextMap,
  buildPeopleSourceContextMapIncremental,
  getPeopleSourceContext,
  peopleSourceContextEffectiveTimeZone,
  peopleSourceContextEntryFingerprint,
  peopleSourceContextFreshnessBucket,
} from "./peopleSourceContext";
import { HOME_EVENT_TIMEZONE } from "../homeFeedConstants";

function row(
  overrides: Partial<PeopleSourceContextRow> & { source_post_id: string }
): PeopleSourceContextRow {
  return {
    source_type: "hangout",
    source_caption: "Hike",
    source_created_at: "2026-11-01T00:00:00.000Z",
    source_selected_dates: ["2026-12-05T15:30:00.000Z"],
    source_is_recurring: false,
    source_recurrence_days: null,
    ...overrides,
  };
}

const FIXED_NOW = new Date("2026-12-01T10:00:00.000Z");
const BUCKET = peopleSourceContextFreshnessBucket(FIXED_NOW);

describe("peopleSourceContext incremental foundation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. freshness bucket floors to minute", () => {
    const a = peopleSourceContextFreshnessBucket(
      new Date("2026-12-01T10:00:30.000Z")
    );
    const b = peopleSourceContextFreshnessBucket(
      new Date("2026-12-01T10:00:59.999Z")
    );
    const c = peopleSourceContextFreshnessBucket(
      new Date("2026-12-01T10:01:00.000Z")
    );
    expect(a).toBe(b);
    expect(c).not.toBe(a);
  });

  it("2. effective timezone: windowed → Addis; open → viewer/explicit", () => {
    expect(
      peopleSourceContextEffectiveTimeZone({
        occursFrom: "2026-12-01",
        occursTo: "2026-12-01",
      })
    ).toBe(HOME_EVENT_TIMEZONE);
    expect(peopleSourceContextEffectiveTimeZone(null, "UTC")).toBe("UTC");
  });

  it("3. fingerprint stable for identical inputs; changes with schedule/window/tz/freshness", () => {
    const base = row({ source_post_id: "p1" });
    const window = { occursFrom: "2026-12-05", occursTo: "2026-12-05" };
    const opts = {
      freshnessBucket: BUCKET,
      timeZone: HOME_EVENT_TIMEZONE,
    };
    const a = peopleSourceContextEntryFingerprint(base, window, opts);
    const b = peopleSourceContextEntryFingerprint({ ...base }, window, opts);
    expect(a).toBe(b);

    expect(
      peopleSourceContextEntryFingerprint(
        row({ source_post_id: "p1", source_caption: "Other" }),
        window,
        opts
      )
    ).not.toBe(a);

    expect(
      peopleSourceContextEntryFingerprint(base, null, {
        freshnessBucket: BUCKET,
        timeZone: "UTC",
      })
    ).not.toBe(a);

    expect(
      peopleSourceContextEntryFingerprint(base, window, {
        ...opts,
        freshnessBucket: "0",
      })
    ).not.toBe(a);
  });

  it("4. buildPeopleSourceContextMap backward compat: full compute, last source_post_id wins", () => {
    const map = buildPeopleSourceContextMap(
      [
        row({ source_post_id: "s1", source_caption: "First" }),
        row({ source_post_id: "s1", source_caption: "Second" }),
        row({ source_post_id: "s2" }),
      ],
      null
    );
    expect(map.size).toBe(2);
    expect(getPeopleSourceContext(map, "s1")?.caption).toBe("Second");
    expect(getPeopleSourceContext(map, "s2")?.source_post_id).toBe("s2");
  });

  it("5. incremental append reuses unchanged entries; computes only new", () => {
    const first = buildPeopleSourceContextMapIncremental(
      [row({ source_post_id: "a" }), row({ source_post_id: "b" })],
      null,
      { now: FIXED_NOW, freshnessBucket: BUCKET, timeZone: "UTC" }
    );
    expect(first.computed).toBe(2);
    expect(first.reused).toBe(0);

    const second = buildPeopleSourceContextMapIncremental(
      [
        row({ source_post_id: "a" }),
        row({ source_post_id: "b" }),
        row({ source_post_id: "c" }),
      ],
      null,
      {
        previous: first.map,
        previousFingerprints: first.fingerprints,
        now: FIXED_NOW,
        freshnessBucket: BUCKET,
        timeZone: "UTC",
      }
    );
    expect(second.reused).toBe(2);
    expect(second.computed).toBe(1);
    expect(second.map.get("a")).toBe(first.map.get("a"));
    expect(second.map.get("b")).toBe(first.map.get("b"));
    expect(second.map.has("c")).toBe(true);
  });

  it("6. changed schedule input invalidates that entry only", () => {
    const first = buildPeopleSourceContextMapIncremental(
      [row({ source_post_id: "a" }), row({ source_post_id: "b" })],
      null,
      { now: FIXED_NOW, freshnessBucket: BUCKET, timeZone: "UTC" }
    );
    const second = buildPeopleSourceContextMapIncremental(
      [
        row({ source_post_id: "a", source_caption: "Changed" }),
        row({ source_post_id: "b" }),
      ],
      null,
      {
        previous: first.map,
        previousFingerprints: first.fingerprints,
        now: FIXED_NOW,
        freshnessBucket: BUCKET,
        timeZone: "UTC",
      }
    );
    expect(second.reused).toBe(1);
    expect(second.computed).toBe(1);
    expect(second.map.get("b")).toBe(first.map.get("b"));
    expect(second.map.get("a")).not.toBe(first.map.get("a"));
    expect(second.map.get("a")?.caption).toBe("Changed");
  });

  it("7. occurrence window / matched-day change invalidates", () => {
    const candidates = [
      row({
        source_post_id: "a",
        source_selected_dates: [
          "2026-12-05T12:00:00.000Z",
          "2026-12-06T12:00:00.000Z",
        ],
      }),
    ];
    const w1 = { occursFrom: "2026-12-05", occursTo: "2026-12-05" };
    const w2 = { occursFrom: "2026-12-06", occursTo: "2026-12-06" };
    const first = buildPeopleSourceContextMapIncremental(candidates, w1, {
      now: FIXED_NOW,
      freshnessBucket: BUCKET,
    });
    const second = buildPeopleSourceContextMapIncremental(candidates, w2, {
      previous: first.map,
      previousFingerprints: first.fingerprints,
      now: FIXED_NOW,
      freshnessBucket: BUCKET,
    });
    expect(second.reused).toBe(0);
    expect(second.computed).toBe(1);
    expect(second.map.get("a")).not.toBe(first.map.get("a"));
  });

  it("8. freshness bucket change forces recompute (no silent stale relative labels)", () => {
    const candidates = [row({ source_post_id: "a" })];
    const first = buildPeopleSourceContextMapIncremental(candidates, null, {
      now: FIXED_NOW,
      freshnessBucket: BUCKET,
      timeZone: "UTC",
    });
    const nextBucket = peopleSourceContextFreshnessBucket(
      new Date(FIXED_NOW.getTime() + 60_000)
    );
    expect(nextBucket).not.toBe(BUCKET);
    const second = buildPeopleSourceContextMapIncremental(candidates, null, {
      previous: first.map,
      previousFingerprints: first.fingerprints,
      now: new Date(FIXED_NOW.getTime() + 60_000),
      freshnessBucket: nextBucket,
      timeZone: "UTC",
    });
    expect(second.reused).toBe(0);
    expect(second.computed).toBe(1);
  });

  it("9. eviction drops ids absent from current list; does not mutate previous", () => {
    const first = buildPeopleSourceContextMapIncremental(
      [row({ source_post_id: "a" }), row({ source_post_id: "b" })],
      null,
      { now: FIXED_NOW, freshnessBucket: BUCKET, timeZone: "UTC" }
    );
    const prevSize = first.map.size;
    const second = buildPeopleSourceContextMapIncremental(
      [row({ source_post_id: "a" })],
      null,
      {
        previous: first.map,
        previousFingerprints: first.fingerprints,
        now: FIXED_NOW,
        freshnessBucket: BUCKET,
        timeZone: "UTC",
      }
    );
    expect(second.map.size).toBe(1);
    expect(second.map.has("b")).toBe(false);
    expect(first.map.size).toBe(prevSize);
    expect(first.map.has("b")).toBe(true);
  });

  it("10. empty source_post_id skipped; lookup trims ids", () => {
    const built = buildPeopleSourceContextMapIncremental(
      [
        row({ source_post_id: "  " }),
        row({ source_post_id: " keep " }),
      ],
      null,
      { now: FIXED_NOW, freshnessBucket: BUCKET, timeZone: "UTC" }
    );
    expect(built.map.size).toBe(1);
    expect(getPeopleSourceContext(built.map, " keep ")?.source_post_id).toBe(
      " keep "
    );
  });
});
