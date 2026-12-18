import { describe, expect, it } from "vitest";
import { resolveKeyboardInsetPx } from "../hooks/useCreateKeyboardInset";

/** Physical Android samples, CSS pixels. Layout height stayed 832. */
const LAYOUT = 832;
const VISUAL_OPEN = 473.6;
const PAN = 131.2;
/** Expanded panel was 785 tall, so the status-bar clearance is 47. */
const TOP_GAP = 47;
const EXPANDED = 785;
/** 78% of 832. */
const IDLE = 648.96;

function visualGap(vvHeight: number, offsetTop: number): number {
  return Math.max(0, LAYOUT - vvHeight - offsetTop);
}

/**
 * Shell is bottom-anchored. Its used height is the panel height until
 * max-height cuts it. The measured node is the panel, top-aligned in the shell.
 */
function panelTop(input: {
  panelHeight: number;
  bottomOffset: number;
  shellMaxHeight: number;
}): number {
  const shellHeight = Math.min(input.panelHeight, input.shellMaxHeight);
  return LAYOUT - input.bottomOffset - shellHeight;
}

describe("discovery editor physical viewport samples", () => {
  it("keeps a closed keyboard at zero inset", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: visualGap(LAYOUT, 0),
        capInset: 0,
        layoutShrinkPx: 0,
        vvOffsetTop: 0,
      })
    ).toBe(0);
  });

  it("returns the visual gap when the layout viewport does not shrink", () => {
    const gap = visualGap(VISUAL_OPEN, 0);
    expect(gap).toBeCloseTo(358.4);
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: gap,
        capInset: gap,
        layoutShrinkPx: 0,
        vvOffsetTop: 0,
      })
    ).toBeCloseTo(358.4);
  });

  it("returns only the residual gap while the visual viewport is panned", () => {
    const gap = visualGap(VISUAL_OPEN, PAN);
    expect(gap).toBeCloseTo(227.2);
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: gap,
        capInset: 358.4,
        layoutShrinkPx: 0,
        vvOffsetTop: PAN,
      })
    ).toBeCloseTo(227.2);
  });

  it("does not add a second lift when the layout viewport shrinks", () => {
    const shrink = LAYOUT - VISUAL_OPEN;
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 0,
        capInset: shrink,
        layoutShrinkPx: shrink,
        vvOffsetTop: 0,
      })
    ).toBe(0);
  });

  it("repeats the same inset on refocus and clears it on dismissal", () => {
    const open = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: visualGap(VISUAL_OPEN, 0),
      capInset: visualGap(VISUAL_OPEN, 0),
      layoutShrinkPx: 0,
      vvOffsetTop: 0,
    });
    const again = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: visualGap(VISUAL_OPEN, 0),
      capInset: visualGap(VISUAL_OPEN, 0),
      layoutShrinkPx: 0,
      vvOffsetTop: 0,
    });
    const dismissed = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: visualGap(LAYOUT, 0),
      capInset: 0,
      layoutShrinkPx: 0,
      vvOffsetTop: 0,
    });
    expect(again).toBeCloseTo(open);
    expect(dismissed).toBe(0);
  });

  it("explains the settled drop from 47 to 405 as max-height shrink with bottom 0", () => {
    const inset = Math.round(visualGap(VISUAL_OPEN, 0));
    expect(inset).toBe(358);
    const uncapped = panelTop({
      panelHeight: EXPANDED,
      bottomOffset: 0,
      shellMaxHeight: EXPANDED,
    });
    const capped = panelTop({
      panelHeight: EXPANDED,
      bottomOffset: 0,
      shellMaxHeight: LAYOUT - inset - TOP_GAP,
    });
    expect(uncapped).toBe(47);
    expect(capped).toBe(405);
    expect(capped + EXPANDED).toBe(1190);
  });

  it("explains the earlier 78dvh sheet landing at top 405 and bottom 1053.96", () => {
    const top = panelTop({
      panelHeight: IDLE,
      bottomOffset: 0,
      shellMaxHeight: LAYOUT - 358 - TOP_GAP,
    });
    expect(LAYOUT - IDLE).toBeCloseTo(183.04);
    expect(top).toBe(405);
    expect(top + IDLE).toBeCloseTo(1053.96);
  });

  it("explains dismissal as that shrunk top minus the pan, after the panel grew", () => {
    const visualTop = 405 - PAN;
    expect(Math.round(visualTop)).toBe(274);
    expect(Math.round(visualTop + EXPANDED)).toBe(1059);
    expect(EXPANDED - IDLE).toBeCloseTo(136.04);
  });

  it("places a content-sized sheet on the visual bottom when lifted by the inset", () => {
    const inset = Math.round(visualGap(VISUAL_OPEN, 0));
    const contentHeight = 280;
    const top = panelTop({
      panelHeight: contentHeight,
      bottomOffset: inset,
      shellMaxHeight: LAYOUT - inset - TOP_GAP,
    });
    expect(top + contentHeight).toBe(LAYOUT - inset);
    expect(top).toBeGreaterThan(0);
    expect(top + contentHeight).toBeLessThanOrEqual(VISUAL_OPEN + 1);
  });

  it("keeps the inset stable when only the panel height changes", () => {
    const gap = visualGap(VISUAL_OPEN, 0);
    const inset = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: gap,
      capInset: gap,
      layoutShrinkPx: 0,
      vvOffsetTop: 0,
    });
    expect(EXPANDED).toBeGreaterThan(IDLE);
    expect(inset).toBeCloseTo(gap);
  });
});
