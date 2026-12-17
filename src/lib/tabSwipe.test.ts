import { describe, expect, it } from "vitest";
import {
  clampElementScrollTop,
  tabSwipeCreateImmersion,
  tabSwipeFilledOpacity,
  tabSwipeIconClip,
  tabSwipeIndicatorBox,
  tabSwipeSharedPaneBox,
  tabSwipeShouldClaim,
  tabSwipeShouldComplete,
  tabSwipeSettledPillChrome,
  tabSwipeShouldYieldToScroll,
  tabSwipeEdgeFeatherPx,
  tabSwipeEdgeMask,
  resolveTabSwipeOutgoingPaint,
  tabSwipeOutgoingEdgeMask,
  tabSwipeOutgoingOpacity,
  tabSwipeOutgoingOrigin,
  tabSwipeOutgoingScale,
  tabSwipeSettleEase,
  tabSwipeTranslateX,
} from "./tabSwipe";

describe("tab swipe", () => {
  it("yields to a vertical move and claims a horizontal one", () => {
    expect(tabSwipeShouldYieldToScroll(4, 20)).toBe(true);
    expect(tabSwipeShouldClaim(4, 20)).toBe(false);
    expect(tabSwipeShouldClaim(24, 6)).toBe(true);
    expect(tabSwipeShouldClaim(8, 0)).toBe(false);
  });

  it("completes past the distance or on a flick", () => {
    expect(tabSwipeShouldComplete(0.1, 0)).toBe(false);
    expect(tabSwipeShouldComplete(0.3, 0)).toBe(true);
    expect(tabSwipeShouldComplete(0.08, 0.6)).toBe(true);
  });

  it("uses the same column box in both directions", () => {
    const box = tabSwipeSharedPaneBox(356, 664);
    expect(box).toEqual({
      position: "absolute",
      left: 0,
      top: 0,
      width: 356,
      height: 664,
    });
    const forward = tabSwipeTranslateX("incoming", 1, 0.25, box.width);
    const back = tabSwipeTranslateX("incoming", -1, 0.25, box.width);
    expect(forward).toBe(-back);
    expect(back).toBe(-267);
  });

  it("moves the indicator between unequal tab faces", () => {
    expect(
      tabSwipeIndicatorBox({ left: 8, width: 52 }, { left: 168, width: 64 }, 0),
    ).toEqual({ left: 8, width: 52 });
    expect(
      tabSwipeIndicatorBox({ left: 8, width: 52 }, { left: 168, width: 64 }, 0.5),
    ).toEqual({ left: 88, width: 58 });
    expect(
      tabSwipeIndicatorBox({ left: 8, width: 52 }, { left: 168, width: 64 }, 1),
    ).toEqual({ left: 168, width: 64 });
  });

  it("clamps a remembered element scroll into the live range", () => {
    expect(clampElementScrollTop(4000, 664, 1600)).toBe(1600);
    expect(clampElementScrollTop(700, 664, 1600)).toBe(36);
    expect(clampElementScrollTop(700, 664, -20)).toBe(0);
  });

  it("clips the dark icon to the pill overlap", () => {
    const face = { left: 8, width: 52 };
    expect(tabSwipeIconClip(face, { left: 8, width: 52 })).toEqual({
      left: 0,
      right: 0,
    });
    expect(tabSwipeIconClip(face, { left: 80, width: 52 })).toEqual({
      left: 100,
      right: 0,
    });
    expect(tabSwipeIconClip(face, { left: 34, width: 52 })).toEqual({
      left: 50,
      right: 0,
    });
  });

  it("crossfades filled icons with gesture progress and retracts the tab for Create", () => {
    expect(tabSwipeFilledOpacity("home", "home", "people", 0)).toBe(1);
    expect(tabSwipeFilledOpacity("home", "home", "people", 0.25)).toBe(0.75);
    expect(tabSwipeFilledOpacity("people", "home", "people", 0.25)).toBe(0.25);
    expect(tabSwipeFilledOpacity("messages", "home", "people", 0.5)).toBe(0);
    expect(tabSwipeFilledOpacity("home", "home", "people", 1)).toBe(0);
    expect(tabSwipeFilledOpacity("people", "people", "home", 0.4)).toBe(0.6);
    expect(tabSwipeCreateImmersion("people", "create", 0.4)).toBe(0.4);
    expect(tabSwipeCreateImmersion("create", "messages", 0.4)).toBe(0.6);
    expect(tabSwipeCreateImmersion("home", "people", 1)).toBe(0);
  });

  it("matches the resting selection chrome on the commit frame", () => {
    const feed = tabSwipeSettledPillChrome("people");
    expect(feed).toEqual(tabSwipeSettledPillChrome("home"));
    expect(feed).toEqual(tabSwipeSettledPillChrome("messages"));
    expect(feed).toEqual(tabSwipeSettledPillChrome("profile"));
    expect(feed.borderColor).toBe("var(--bottom-tab-feed-notif-active-border)");
    expect(tabSwipeSettledPillChrome("create")).toEqual({
      background: "var(--bottom-tab-create-active-bg)",
      borderColor: "var(--bottom-tab-create-active-bg)",
      boxShadow: "var(--glass-active-shadow)",
    });
  });

  it("moves the source and the incoming pane together", () => {
    expect(tabSwipeTranslateX("source", 1, 0.5, 200)).toBe(-100);
    expect(tabSwipeTranslateX("incoming", 1, 0.5, 200)).toBe(100);
    expect(tabSwipeTranslateX("incoming", 1, 1, 200)).toBe(0);
    expect(tabSwipeTranslateX("source", -1, 1, 200)).toBe(200);
    expect(tabSwipeTranslateX("incoming", -1, 0, 200)).toBe(-200);
  });

  it("fades the outgoing page early and feathers its facing edge", () => {
    expect(tabSwipeOutgoingOpacity(0)).toBe(1);
    expect(tabSwipeOutgoingOpacity(0.25)).toBeGreaterThan(0.65);
    expect(tabSwipeOutgoingOpacity(0.25)).toBeLessThan(0.75);
    expect(tabSwipeOutgoingOpacity(0.5)).toBeGreaterThan(0.5);
    expect(tabSwipeOutgoingOpacity(0.5)).toBeLessThan(0.6);
    expect(tabSwipeOutgoingOpacity(0.75)).toBeGreaterThan(0.35);
    expect(tabSwipeOutgoingOpacity(0.75)).toBeLessThan(0.45);
    expect(tabSwipeOutgoingOpacity(1)).toBeCloseTo(0.3);
    expect(tabSwipeEdgeFeatherPx(0)).toBe(0);
    expect(tabSwipeEdgeFeatherPx(1)).toBe(0);
    expect(tabSwipeEdgeFeatherPx(0.25)).toBeCloseTo(34);
    expect(tabSwipeEdgeFeatherPx(0.5)).toBeCloseTo(34);
    expect(tabSwipeEdgeFeatherPx(0.75)).toBeCloseTo(34);
    expect(tabSwipeSettleEase(0)).toBe(0);
    expect(tabSwipeSettleEase(1)).toBeCloseTo(1);
    expect(tabSwipeEdgeMask(1, 0, 366)).toBe("");
    expect(tabSwipeEdgeMask(1, 34, 366)).toContain("to right");
    expect(tabSwipeEdgeMask(1, 34, 366)).toContain("rgba(0,0,0,1) 332.0px");
    expect(tabSwipeEdgeMask(-1, 34, 366)).toContain("to left");
    expect(tabSwipeEdgeMask(1, 34, 366)).not.toContain("calc(");
    expect(tabSwipeOutgoingEdgeMask("profile", -1, 34, 366, true)).toBe("");
    expect(tabSwipeOutgoingEdgeMask("profile", -1, 34, 366, false)).toContain("to left");
    expect(tabSwipeOutgoingEdgeMask("messages", 1, 34, 366, true)).toContain("to right");
    expect(tabSwipeOutgoingEdgeMask("home", -1, 34, 366, true)).toContain("to left");
    const people = resolveTabSwipeOutgoingPaint({
      from: "people",
      sign: 1,
      featherPx: 34,
      widthPx: 366,
      android: true,
      scale: 0.96,
      opacity: 0.5,
    });
    expect(people.mask).toContain("to right");
    expect(people.scale).toBe(0.96);
    expect(people.opacity).toBe(0.5);
    expect(
      resolveTabSwipeOutgoingPaint({
        from: "people",
        sign: 1,
        featherPx: 34,
        widthPx: 366,
        android: true,
        scale: 0.96,
        opacity: 0.5,
        probe: { mask: false },
      }).mask,
    ).toBe("");
    expect(
      resolveTabSwipeOutgoingPaint({
        from: "profile",
        sign: -1,
        featherPx: 34,
        widthPx: 366,
        android: true,
        scale: 0.96,
        opacity: 0.5,
        probe: { mask: true },
      }).mask,
    ).toContain("to left");
    expect(
      resolveTabSwipeOutgoingPaint({
        from: "people",
        sign: 1,
        featherPx: 34,
        widthPx: 366,
        android: true,
        scale: 0.96,
        opacity: 0.5,
        probe: { scale: false },
      }).scale,
    ).toBe(1);
    expect(
      resolveTabSwipeOutgoingPaint({
        from: "people",
        sign: 1,
        featherPx: 34,
        widthPx: 366,
        android: true,
        scale: 0.96,
        opacity: 0.5,
        probe: { opacity: false },
      }).opacity,
    ).toBe(1);
    expect(tabSwipeOutgoingScale(0)).toBe(1);
    expect(tabSwipeOutgoingScale(0.5)).toBeGreaterThan(0.94);
    expect(tabSwipeOutgoingScale(0.5)).toBeLessThan(0.97);
    expect(tabSwipeOutgoingScale(1)).toBeGreaterThan(0.94);
    expect(tabSwipeOutgoingScale(1)).toBeLessThan(0.96);
    expect(tabSwipeOutgoingOrigin(1)).toBe("right center");
    expect(tabSwipeOutgoingOrigin(-1)).toBe("left center");
    expect(tabSwipeTranslateX("incoming", 1, 0.5, 200)).toBe(100);
    expect(tabSwipeTranslateX("source", 1, 0.5, 200)).toBe(-100);
    expect(tabSwipeTranslateX("incoming", 1, 0, 200, 0)).toBe(200);
    expect(tabSwipeTranslateX("incoming", 1, 1, 200, 0)).toBe(0);
    expect(tabSwipeTranslateX("source", 1, 0.5, 200, 34)).toBe(-100);
  });
});
