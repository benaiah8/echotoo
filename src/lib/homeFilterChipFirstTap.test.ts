import { describe, expect, it } from "vitest";
import {
  HOME_FILTER_CHIP_CLICK_DEDUPE_MS,
  HOME_FILTER_CHIP_TAP_MOVE_THRESHOLD_PX,
  HOME_FILTER_CLEAR_CONTROL_ID,
  homeFilterChipControlId,
  shouldCommitHomeFilterChipPointerUp,
  shouldIgnoreClickAfterHomeFilterChipPointer,
  type HomeFilterChipBarPressOrigin,
} from "./homeFilterChipFirstTap";

const origin = (
  over: Partial<HomeFilterChipBarPressOrigin> = {}
): HomeFilterChipBarPressOrigin => ({
  controlId: homeFilterChipControlId("today"),
  x: 100,
  y: 200,
  pointerId: 7,
  ...over,
});

describe("homeFilterChipFirstTap (T2)", () => {
  it("1. single completed chip tap commits", () => {
    const id = homeFilterChipControlId("today");
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: id }),
        controlId: id,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("2. small movement during vertical momentum still commits", () => {
    const id = homeFilterChipControlId("events");
    const limit = HOME_FILTER_CHIP_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: id }),
        controlId: id,
        clientX: 100,
        clientY: 200 + (limit - 1),
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("3. horizontal swipe beyond threshold does not select", () => {
    const id = homeFilterChipControlId("friends");
    const limit = HOME_FILTER_CHIP_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: id }),
        controlId: id,
        clientX: 100 + limit + 1,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("4. drag/cancel (missing origin) does not select", () => {
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: null,
        controlId: homeFilterChipControlId("today"),
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("5. pointer-up then synthetic click is deduped", () => {
    const t0 = 1000;
    expect(shouldIgnoreClickAfterHomeFilterChipPointer(t0 + 1, t0)).toBe(true);
    expect(
      shouldIgnoreClickAfterHomeFilterChipPointer(
        t0 + HOME_FILTER_CHIP_CLICK_DEDUPE_MS,
        t0
      )
    ).toBe(false);
  });

  it("6. rapid intentional pointer taps on same chip can each commit", () => {
    const id = homeFilterChipControlId("posts");
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: id, pointerId: 1 }),
        controlId: id,
        clientX: 100,
        clientY: 200,
        pointerId: 1,
      })
    ).toBe(true);
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: id, pointerId: 2 }),
        controlId: id,
        clientX: 100,
        clientY: 200,
        pointerId: 2,
      })
    ).toBe(true);
  });

  it("7. separate chips do not share commit identity", () => {
    const today = homeFilterChipControlId("today");
    const events = homeFilterChipControlId("events");
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: today }),
        controlId: events,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("8. separate chips keep independent click-dedupe clocks", () => {
    const tToday = 3000;
    expect(shouldIgnoreClickAfterHomeFilterChipPointer(tToday + 10, tToday)).toBe(
      true
    );
    // Other chip never committed — clock 0.
    expect(shouldIgnoreClickAfterHomeFilterChipPointer(tToday + 10, 0)).toBe(
      false
    );
  });

  it("9. Clear action commits once with its own control id", () => {
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: HOME_FILTER_CLEAR_CONTROL_ID }),
        controlId: HOME_FILTER_CLEAR_CONTROL_ID,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
    expect(
      shouldCommitHomeFilterChipPointerUp({
        button: 0,
        origin: origin({ controlId: HOME_FILTER_CLEAR_CONTROL_ID }),
        controlId: homeFilterChipControlId("today"),
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("10. keyboard/AT click is not ignored without prior pointer commit", () => {
    expect(shouldIgnoreClickAfterHomeFilterChipPointer(9000, 0)).toBe(false);
  });
});
