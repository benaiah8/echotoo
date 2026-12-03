import { describe, expect, it } from "vitest";
import {
  applyPlanScrollAnchor,
  estimatePlanCardHeight,
  invalidatePlanHeightsForWidth,
  planAnchorScrollDelta,
  planScrollCompensation,
  planSpacerHeights,
  rememberPlanHeight,
  selectPlanMountRange,
  stabilizePlanOrder,
} from "./openPlanFeedWindow";

describe("stabilizePlanOrder", () => {
  it("keeps unseen-first order only for a fresh list", () => {
    expect(
      stabilizePlanOrder([], ["a", "b", "c"], new Set(["b"]))
    ).toEqual(["a", "c", "b"]);
  });

  it("does not reorder displayed ids when they become seen", () => {
    const established = ["a", "b", "c", "d"];
    expect(
      stabilizePlanOrder(established, established, new Set(["a", "b", "c"]))
    ).toEqual(established);
  });

  it("appends new server ids once and drops duplicates", () => {
    expect(
      stabilizePlanOrder(["a", "b"], ["a", "b", "c", "a", "d"], new Set())
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("drops ids the server no longer returns without sorting the rest", () => {
    expect(
      stabilizePlanOrder(["a", "b", "c"], ["c", "a"], new Set(["a"]))
    ).toEqual(["a", "c"]);
  });
});

describe("plan card heights and spacers", () => {
  it("estimates photo cards taller than Echo cards", () => {
    const photo = estimatePlanCardHeight({
      kind: "photo",
      contentWidth: 360,
      viewportHeight: 800,
    });
    const echo = estimatePlanCardHeight({
      kind: "echo",
      contentWidth: 360,
      viewportHeight: 800,
    });
    expect(photo).toBeGreaterThan(echo);
    expect(photo).toBe(Math.round(360 * 1.25 + 40 + 128));
    expect(echo).toBe(Math.round(800 * 0.36 + 40 + 128));
  });

  it("records a measurement once and ignores the same size", () => {
    const cache = new Map();
    expect(rememberPlanHeight(cache, "a", 610.4, 360)).toBe(true);
    expect(rememberPlanHeight(cache, "a", 610.2, 361)).toBe(false);
    expect(cache.get("a")).toEqual({ height: 610, width: 360 });
    expect(invalidatePlanHeightsForWidth(cache, 400)).toBe(1);
    expect(cache.size).toBe(0);
  });

  it("sums unmounted prefix and suffix", () => {
    expect(planSpacerHeights([100, 200, 300, 400], 1, 3)).toEqual({
      top: 100,
      bottom: 400,
    });
  });
});

describe("selectPlanMountRange", () => {
  const heights = Array.from({ length: 200 }, () => 620);

  it("keeps a long list to a handful of mounted rows", () => {
    const range = selectPlanMountRange({
      heights,
      scrollTop: 0,
      viewportHeight: 700,
    });
    expect(range.end - range.start).toBeLessThanOrEqual(8);
    expect(range.end - range.start).toBeGreaterThan(0);
    expect(range.overage).toBe(0);
  });

  it("still mounts few rows deep in a 200-id list", () => {
    const range = selectPlanMountRange({
      heights,
      scrollTop: 100 * 620,
      viewportHeight: 700,
      focusIndex: 100,
    });
    expect(range.start).toBeLessThanOrEqual(100);
    expect(range.end).toBeGreaterThan(100);
    expect(range.end - range.start).toBeLessThanOrEqual(8);
  });

  it("expands ahead of a fast forward fling", () => {
    const slow = selectPlanMountRange({
      heights,
      scrollTop: 4000,
      viewportHeight: 700,
    });
    const fast = selectPlanMountRange({
      heights,
      scrollTop: 4000,
      viewportHeight: 700,
      velocityPx: 5000,
    });
    expect(fast.end).toBeGreaterThan(slow.end);
    expect(fast.end - fast.start).toBeGreaterThan(8);
    expect(fast.overage).toBeGreaterThan(0);
  });

  it("remounts earlier indexes when scroll moves backward", () => {
    const forward = selectPlanMountRange({
      heights,
      scrollTop: 20 * 620,
      viewportHeight: 700,
      focusIndex: 20,
    });
    const back = selectPlanMountRange({
      heights,
      scrollTop: 2 * 620,
      viewportHeight: 700,
      focusIndex: 2,
      velocityPx: -2000,
    });
    expect(back.start).toBeLessThan(forward.start);
    expect(back.start).toBeLessThanOrEqual(2);
  });

  it("never drops an intersecting row to satisfy the ceiling", () => {
    const visible = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const range = selectPlanMountRange({
      heights: Array.from({ length: 30 }, () => 200),
      scrollTop: 0,
      viewportHeight: 400,
      visibleIndexes: visible,
      focusIndex: 0,
    });
    for (const index of visible) {
      expect(index >= range.start && index < range.end).toBe(true);
    }
    expect(range.end - range.start).toBeGreaterThan(10);
    expect(range.overage).toBe(range.end - range.start - 10);
  });
});

describe("plan anchor compensation", () => {
  const heights = [620, 620, 620, 400, 400];

  it("does not move scroll when a window shift keeps the same heights", () => {
    expect(planAnchorScrollDelta(heights, heights, 3)).toBe(0);
    expect(planSpacerHeights(heights, 0, 3).top).toBe(0);
    expect(planSpacerHeights(heights, 2, 5).top).toBe(1240);
  });

  it("compensates one height increase above the anchor and ignores one below", () => {
    const grownAbove = [620, 700, 620, 400, 400];
    expect(planAnchorScrollDelta(heights, grownAbove, 3)).toBe(80);
    const grownBelow = [620, 620, 620, 400, 520];
    expect(planAnchorScrollDelta(heights, grownBelow, 3)).toBe(0);
    expect(planAnchorScrollDelta(heights, grownAbove, 3)).toBe(80);
    expect(planAnchorScrollDelta(grownAbove, grownAbove, 3)).toBe(0);
  });

  it("records an initial baseline and appended rows without a jump", () => {
    expect(planAnchorScrollDelta(null, heights, 4)).toBe(0);
    expect(planAnchorScrollDelta(heights, [...heights, 620], 3)).toBe(0);
  });

  it("ignores a subpixel height change", () => {
    expect(planAnchorScrollDelta([620], [620.4], 1)).toBe(0);
  });
});

describe("plan scroll anchor", () => {
  it("compensates top-spacer changes and ignores subpixel noise", () => {
    expect(planScrollCompensation(1000, 1400, 0)).toBe(400);
    expect(planScrollCompensation(1400, 1000, 0)).toBe(-400);
    expect(planScrollCompensation(1000, 1000, 20)).toBe(20);
    expect(planScrollCompensation(1000, 1000.4, 0)).toBe(0);
  });

  it("applies the correction on the scroll element", () => {
    const root = { scrollTop: 500 };
    expect(applyPlanScrollAnchor(root, 40)).toBe(40);
    expect(root.scrollTop).toBe(540);
    expect(applyPlanScrollAnchor(root, 0.4)).toBe(0);
    expect(root.scrollTop).toBe(540);
  });
});
