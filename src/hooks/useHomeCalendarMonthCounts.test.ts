import { describe, expect, it } from "vitest";
import { nextHomeCalendarCountsState } from "./useHomeCalendarMonthCounts";

const counts = new Map([["2026-11-05", 3]]);
const ready = {
  status: "ready" as const,
  countsByYmd: counts,
  missingRpc: false,
};

describe("nextHomeCalendarCountsState", () => {
  it("shows a cache hit immediately", () => {
    const next = nextHomeCalendarCountsState({
      enabled: true,
      peeked: counts,
      previous: { status: "idle", countsByYmd: null, missingRpc: false },
      previousKey: null,
      requestKey: "2026-11-01|0",
    });
    expect(next.status).toBe("ready");
    expect(next.countsByYmd).toBe(counts);
  });

  it("keeps the same month's counts when the cache was invalidated", () => {
    const next = nextHomeCalendarCountsState({
      enabled: true,
      peeked: null,
      previous: ready,
      previousKey: "2026-11-01|0",
      requestKey: "2026-11-01|0",
    });
    expect(next).toBe(ready);
  });

  it("does not keep counts for a different month or friends filter", () => {
    const next = nextHomeCalendarCountsState({
      enabled: true,
      peeked: null,
      previous: ready,
      previousKey: "2026-11-01|0",
      requestKey: "2026-12-01|1",
    });
    expect(next.status).toBe("loading");
    expect(next.countsByYmd).toBeNull();
  });

  it("clears to idle when the calendar is hidden", () => {
    const next = nextHomeCalendarCountsState({
      enabled: false,
      peeked: counts,
      previous: ready,
      previousKey: "2026-11-01|0",
      requestKey: "",
    });
    expect(next.status).toBe("idle");
    expect(next.countsByYmd).toBeNull();
  });
});
