import { describe, expect, it } from "vitest";
import {
  continuationScrollAdjustment,
  continuationSkeletonTailPx,
} from "./continuationScrollAnchor";

describe("continuation scroll anchor", () => {
  it("pulls a footer reader off a clamp that kept the loading footer", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 9000,
        removedHeight: 2000,
        scrollYAfterCommit: 8600,
        maxScrollAfterCommit: 8600,
      }),
    ).toBe(7000);
  });

  it("moves a mid-feed reader up by only the removed prefix", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 4000,
        removedHeight: 1500,
        scrollYAfterCommit: 4000,
        maxScrollAfterCommit: 9000,
      }),
    ).toBe(2500);
  });

  it("does not write again when the position already matches", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 4000,
        removedHeight: 1500,
        scrollYAfterCommit: 2500,
        maxScrollAfterCommit: 9000,
      }),
    ).toBeNull();
  });

  it("does not invent an adjustment when nothing was removed", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 9000,
        removedHeight: 0,
        scrollYAfterCommit: 9000,
        maxScrollAfterCommit: 9800,
      }),
    ).toBeNull();
  });

  it("keeps the second skeleton's natural height and only insets the scroll tail", () => {
    expect(continuationSkeletonTailPx(500)).toBe(200);
    expect(continuationSkeletonTailPx(0)).toBe(0);
  });
});
