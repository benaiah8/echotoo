import { describe, expect, it } from "vitest";
import {
  LIST_MEDIA_TRACK_SETTLE_FALLBACK_MS,
  LIST_MEDIA_TRACK_SETTLE_MS,
  clampListMediaTrackDragPx,
  commitListMediaTrackIndex,
  listMediaTrackNeighborIndices,
  listMediaTrackTranslatePx,
  nextListMediaAutoplayIndex,
  resolveListMediaTrackAxis,
  resolveListMediaTrackSnap,
} from "./listMediaTrackGesture";

describe("listMediaTrackGesture", () => {
  it("locks axis after the threshold and prefers the dominant direction", () => {
    expect(resolveListMediaTrackAxis(4, 3)).toBe("undecided");
    expect(resolveListMediaTrackAxis(20, 8)).toBe("horizontal");
    expect(resolveListMediaTrackAxis(8, 20)).toBe("vertical");
  });

  it("exposes adjacent-only neighbors for non-looping published media", () => {
    expect(listMediaTrackNeighborIndices(0, 3, "none")).toEqual({
      prev: null,
      current: 0,
      next: 1,
    });
    expect(listMediaTrackNeighborIndices(2, 3, "none")).toEqual({
      prev: 1,
      current: 2,
      next: null,
    });
  });

  it("wraps neighbors for rewind and loop collections", () => {
    expect(listMediaTrackNeighborIndices(0, 2, "rewind")).toEqual({
      prev: 1,
      current: 0,
      next: 1,
    });
    expect(listMediaTrackNeighborIndices(2, 3, "loop")).toEqual({
      prev: 1,
      current: 2,
      next: 0,
    });
  });

  it("centers the current slot and clamps edge drag for non-wrapping tracks", () => {
    expect(listMediaTrackTranslatePx({ slotWidthPx: 320, dragPx: 40 })).toBe(
      -280,
    );
    expect(
      clampListMediaTrackDragPx({
        dragPx: 80,
        slotWidthPx: 320,
        hasPrev: false,
        hasNext: true,
      }),
    ).toBe(0);
    expect(
      clampListMediaTrackDragPx({
        dragPx: -80,
        slotWidthPx: 320,
        hasPrev: true,
        hasNext: false,
      }),
    ).toBe(0);
  });

  it("commits only after a horizontal threshold and preserves wrap semantics", () => {
    expect(
      resolveListMediaTrackSnap({
        dragPx: -40,
        dy: 8,
        axis: "horizontal",
        thresholdPx: 24,
        hasPrev: true,
        hasNext: true,
      }),
    ).toBe("next");
    expect(
      resolveListMediaTrackSnap({
        dragPx: -10,
        dy: 2,
        axis: "horizontal",
        thresholdPx: 24,
        hasPrev: true,
        hasNext: true,
      }),
    ).toBe("stay");
    expect(
      commitListMediaTrackIndex({
        currentIndex: 2,
        count: 3,
        snap: "next",
        wrap: "loop",
      }),
    ).toBe(0);
    expect(
      commitListMediaTrackIndex({
        currentIndex: 0,
        count: 3,
        snap: "prev",
        wrap: "none",
      }),
    ).toBe(0);
  });

  it("advances autoplay with rewind and loop rules", () => {
    expect(
      nextListMediaAutoplayIndex({
        currentIndex: 1,
        count: 2,
        wrap: "rewind",
      }),
    ).toBe(0);
    expect(
      nextListMediaAutoplayIndex({
        currentIndex: 2,
        count: 3,
        wrap: "loop",
      }),
    ).toBe(0);
    expect(
      nextListMediaAutoplayIndex({
        currentIndex: 2,
        count: 3,
        wrap: "none",
      }),
    ).toBe(2);
  });

  it("uses a People-aligned settle duration with a fallback margin", () => {
    expect(LIST_MEDIA_TRACK_SETTLE_MS).toBe(220);
    expect(LIST_MEDIA_TRACK_SETTLE_FALLBACK_MS).toBeGreaterThan(
      LIST_MEDIA_TRACK_SETTLE_MS,
    );
  });
});
