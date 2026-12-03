import { describe, expect, it } from "vitest";
import { nextPeopleScheduleClock } from "./usePeopleScheduleSurfaceClock";

const zone = "UTC";
const base = 1_700_000_040_000;

describe("nextPeopleScheduleClock", () => {
  it("keeps the same clock inside a minute so resume does not re-render cards", () => {
    const previous = nextPeopleScheduleClock(
      {
        nowMs: 0,
        minuteBucket: "",
        calendarDayBucket: "",
      },
      zone,
      base
    );
    const again = nextPeopleScheduleClock(previous, zone, base + 20_000);
    expect(again).toBe(previous);
  });

  it("publishes a new clock when the minute bucket changes", () => {
    const previous = nextPeopleScheduleClock(
      {
        nowMs: 0,
        minuteBucket: "",
        calendarDayBucket: "",
      },
      zone,
      base
    );
    const next = nextPeopleScheduleClock(previous, zone, base + 60_000);
    expect(next).not.toBe(previous);
    expect(next.minuteBucket).not.toBe(previous.minuteBucket);
  });
});