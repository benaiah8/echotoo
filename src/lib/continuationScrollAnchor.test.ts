import { describe, expect, it } from "vitest";
import {
  continuationScrollAdjustment,
  continuationSkeletonClipPx,
} from "./continuationScrollAnchor";

describe("continuation scroll anchor", () => {
  it("keeps a reader in the loading footer from being shifted by a front prune", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 9000,
        clientHeight: 800,
        scrollHeight: 9800,
        footerHeight: 900,
        removedHeight: 2000,
        scrollYAfterCommit: 9000,
      }),
    ).toBeNull();
  });

  it("moves a mid-feed reader up by only the removed prefix", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 4000,
        clientHeight: 800,
        scrollHeight: 9800,
        footerHeight: 900,
        removedHeight: 1500,
        scrollYAfterCommit: 4000,
      }),
    ).toBe(2500);
  });

  it("does not apply a second adjustment after the browser already moved", () => {
    expect(
      continuationScrollAdjustment({
        scrollY: 4000,
        clientHeight: 800,
        scrollHeight: 9800,
        footerHeight: 900,
        removedHeight: 1500,
        scrollYAfterCommit: 2600,
      }),
    ).toBeNull();
  });

  it("clips the second skeleton to 60 percent of its height", () => {
    expect(continuationSkeletonClipPx(500)).toBe(300);
    expect(continuationSkeletonClipPx(0)).toBe(0);
  });
});
