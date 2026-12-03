import { describe, expect, it } from "vitest";
import {
  HOME_FILTER_CLICK_DEDUPE_MS,
  HOME_FILTER_TAP_MOVE_THRESHOLD_PX,
  shouldCommitHomeFilterPointerUp,
  shouldIgnoreClickAfterHomeFilterPointer,
  type HomeFilterPressOrigin,
} from "./homeFilterFirstTap";

const origin = (
  over: Partial<HomeFilterPressOrigin> = {}
): HomeFilterPressOrigin => ({
  trigger: "main",
  x: 100,
  y: 200,
  pointerId: 7,
  ...over,
});

describe("homeFilterFirstTap (F1)", () => {
  it("1. completed pointer tap commits (opens filters)", () => {
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin(),
        trigger: "main",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("2. small movement during momentum still commits (tap, not drag)", () => {
    const limit = HOME_FILTER_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin({ trigger: "compact" }),
        trigger: "compact",
        clientX: 100 + limit - 1,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("3. canceled / missing origin does not commit", () => {
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: null,
        trigger: "main",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("4. drag beyond threshold does not commit", () => {
    const limit = HOME_FILTER_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin(),
        trigger: "main",
        clientX: 100 + limit + 1,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("5. pointer-up then synthetic click is deduped (no double toggle)", () => {
    const t0 = 1000;
    expect(shouldIgnoreClickAfterHomeFilterPointer(t0 + 1, t0)).toBe(true);
    expect(
      shouldIgnoreClickAfterHomeFilterPointer(
        t0 + HOME_FILTER_CLICK_DEDUPE_MS - 1,
        t0
      )
    ).toBe(true);
    expect(
      shouldIgnoreClickAfterHomeFilterPointer(
        t0 + HOME_FILTER_CLICK_DEDUPE_MS,
        t0
      )
    ).toBe(false);
  });

  it("5b. F4: time dedupe alone does not cover clicks after the window (gesture ownership does)", () => {
    // Documented contract: late clicks need homeFiltersOpenGesture, not this helper.
    const t0 = 1000;
    expect(
      shouldIgnoreClickAfterHomeFilterPointer(
        t0 + HOME_FILTER_CLICK_DEDUPE_MS + 1,
        t0
      )
    ).toBe(false);
  });

  it("6. keyboard/AT click path is not ignored without prior pointer tap", () => {
    expect(shouldIgnoreClickAfterHomeFilterPointer(5000, 0)).toBe(false);
  });

  it("7. both main and compact triggers commit with matching origin", () => {
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin({ trigger: "main" }),
        trigger: "main",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin({ trigger: "compact" }),
        trigger: "compact",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("8. mismatched trigger or pointer id does not commit", () => {
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin({ trigger: "main" }),
        trigger: "compact",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin({ pointerId: 1 }),
        trigger: "main",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("9. non-primary button does not commit", () => {
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 1,
        origin: origin(),
        trigger: "main",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("10. rapid repeated pointer taps can each commit; click dedupe is time-bounded", () => {
    const t1 = 2000;
    const t2 = t1 + HOME_FILTER_CLICK_DEDUPE_MS + 10;
    expect(shouldIgnoreClickAfterHomeFilterPointer(t1 + 50, t1)).toBe(true);
    expect(shouldIgnoreClickAfterHomeFilterPointer(t2, t1)).toBe(false);
    expect(
      shouldCommitHomeFilterPointerUp({
        button: 0,
        origin: origin({ pointerId: 9 }),
        trigger: "main",
        clientX: 100,
        clientY: 200,
        pointerId: 9,
      })
    ).toBe(true);
  });
});

