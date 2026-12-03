import { describe, expect, it } from "vitest";
import {
  BOTTOM_TAB_CLICK_DEDUPE_MS,
  BOTTOM_TAB_TAP_MOVE_THRESHOLD_PX,
  shouldCommitBottomTabPointerUp,
  shouldIgnoreClickAfterPointerNav,
  type BottomTabPressOrigin,
} from "./bottomTabFirstTapNav";

const origin = (over: Partial<BottomTabPressOrigin> = {}): BottomTabPressOrigin => ({
  index: 1,
  x: 100,
  y: 200,
  pointerId: 7,
  ...over,
});

describe("bottomTabFirstTapNav (N1a)", () => {
  it("1. single completed pointer tap commits", () => {
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin(),
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("2. small movement during momentum still commits (tap, not drag)", () => {
    const limit = BOTTOM_TAB_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin(),
        tabIndex: 1,
        clientX: 100 + limit - 1,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("3. canceled / missing origin does not commit", () => {
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: null,
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("4. drag beyond threshold does not commit", () => {
    const limit = BOTTOM_TAB_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin(),
        tabIndex: 1,
        clientX: 100 + limit + 1,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("5. pointer-up then synthetic click is deduped", () => {
    const t0 = 1000;
    expect(shouldIgnoreClickAfterPointerNav(t0 + 1, t0)).toBe(true);
    expect(
      shouldIgnoreClickAfterPointerNav(t0 + BOTTOM_TAB_CLICK_DEDUPE_MS - 1, t0)
    ).toBe(true);
    expect(
      shouldIgnoreClickAfterPointerNav(t0 + BOTTOM_TAB_CLICK_DEDUPE_MS, t0)
    ).toBe(false);
  });

  it("6. keyboard/AT click path is not ignored without prior pointer nav", () => {
    expect(shouldIgnoreClickAfterPointerNav(5000, 0)).toBe(false);
  });

  it("7. wrong tab index or pointer id does not commit (active re-tap still uses matching origin)", () => {
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin({ index: 0 }),
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin({ pointerId: 3 }),
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin({ index: 0 }),
        tabIndex: 0,
        clientX: 102,
        clientY: 201,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("8. non-primary button does not commit", () => {
    expect(
      shouldCommitBottomTabPointerUp({
        button: 2,
        origin: origin(),
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("9. rapid repeated taps: each pointer-up can commit; click dedupe is time-bounded", () => {
    const t1 = 2000;
    const t2 = t1 + BOTTOM_TAB_CLICK_DEDUPE_MS + 10;
    expect(shouldIgnoreClickAfterPointerNav(t1 + 50, t1)).toBe(true);
    expect(shouldIgnoreClickAfterPointerNav(t2, t1)).toBe(false);
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin(),
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("10. mismatched index cannot navigate a different tab from stale origin", () => {
    expect(
      shouldCommitBottomTabPointerUp({
        button: 0,
        origin: origin({ index: 3 }),
        tabIndex: 1,
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });
});
