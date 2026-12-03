import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX,
  shouldCommitCompletedPointerTap,
  shouldIgnoreClickAfterCompletedPointerTap,
  type CompletedPointerTapOrigin,
} from "./completedPointerTap";

const origin = (
  over: Partial<CompletedPointerTapOrigin<string>> = {}
): CompletedPointerTapOrigin<string> => ({
  controlId: "a",
  x: 100,
  y: 200,
  pointerId: 7,
  ...over,
});

describe("completedPointerTap (T1)", () => {
  it("1. completed pointer tap commits", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin(),
        controlId: "a",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("2. drag beyond threshold does not commit", () => {
    const limit = DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX;
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin(),
        controlId: "a",
        clientX: 100 + limit + 1,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("3. cancel / missing origin does not commit (leave/cancel clears origin)", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: null,
        controlId: "a",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("4. wrong pointer identity does not commit", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin({ pointerId: 1 }),
        controlId: "a",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });

  it("5. synthetic click after pointer commit is deduped", () => {
    const t0 = 1000;
    expect(shouldIgnoreClickAfterCompletedPointerTap(t0 + 1, t0)).toBe(true);
    expect(
      shouldIgnoreClickAfterCompletedPointerTap(
        t0 + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS - 1,
        t0
      )
    ).toBe(true);
    expect(
      shouldIgnoreClickAfterCompletedPointerTap(
        t0 + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
        t0
      )
    ).toBe(false);
  });

  it("6. two legitimate rapid pointer taps can each commit (dedupe is click-only)", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin({ pointerId: 1 }),
        controlId: "a",
        clientX: 100,
        clientY: 200,
        pointerId: 1,
      })
    ).toBe(true);
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin({ pointerId: 2 }),
        controlId: "a",
        clientX: 101,
        clientY: 200,
        pointerId: 2,
      })
    ).toBe(true);
  });

  it("7. keyboard/AT click is not ignored without prior pointer commit", () => {
    expect(shouldIgnoreClickAfterCompletedPointerTap(5000, 0)).toBe(false);
  });

  it("8. independent controls: mismatched controlId does not commit", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin({ controlId: "a" }),
        controlId: "b",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin({ controlId: "b" }),
        controlId: "b",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(true);
  });

  it("9. independent dedupe clocks: one control commit does not block another", () => {
    const tA = 2000;
    expect(shouldIgnoreClickAfterCompletedPointerTap(tA + 10, tA)).toBe(true);
    // Control B never committed — its clock stays 0.
    expect(shouldIgnoreClickAfterCompletedPointerTap(tA + 10, 0)).toBe(false);
  });

  it("10. configurable move threshold is respected", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin(),
        controlId: "a",
        clientX: 100 + 20,
        clientY: 200,
        pointerId: 7,
        moveThresholdPx: 24,
      })
    ).toBe(true);
    expect(
      shouldCommitCompletedPointerTap({
        button: 0,
        origin: origin(),
        controlId: "a",
        clientX: 100 + 20,
        clientY: 200,
        pointerId: 7,
        moveThresholdPx: 12,
      })
    ).toBe(false);
  });

  it("11. non-primary button does not commit", () => {
    expect(
      shouldCommitCompletedPointerTap({
        button: 2,
        origin: origin(),
        controlId: "a",
        clientX: 100,
        clientY: 200,
        pointerId: 7,
      })
    ).toBe(false);
  });
});
