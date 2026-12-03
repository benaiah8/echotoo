import { describe, expect, it } from "vitest";
import {
  discoverTrackSlotKey,
  resolveDiscoverTrackFrontPaintReady,
} from "./discoverTrackFrontPaintReady";

function fakeImg(ready: boolean): HTMLImageElement {
  return {
    complete: ready,
    naturalWidth: ready ? 120 : 0,
  } as HTMLImageElement;
}

describe("discoverTrackFrontPaintReady", () => {
  it("keeps ready when path was already paint-ready even if img briefly null", () => {
    expect(
      resolveDiscoverTrackFrontPaintReady({
        frontPath: "a.jpg",
        failed: false,
        pathKnownReady: true,
        frontImg: null,
      })
    ).toBe(true);
  });

  it("uses mounted img when path not yet known ready", () => {
    expect(
      resolveDiscoverTrackFrontPaintReady({
        frontPath: "a.jpg",
        failed: false,
        pathKnownReady: false,
        frontImg: fakeImg(true),
      })
    ).toBe(true);
    expect(
      resolveDiscoverTrackFrontPaintReady({
        frontPath: "a.jpg",
        failed: false,
        pathKnownReady: false,
        frontImg: fakeImg(false),
      })
    ).toBe(false);
  });

  it("failed / empty path stay unready", () => {
    expect(
      resolveDiscoverTrackFrontPaintReady({
        frontPath: "a.jpg",
        failed: true,
        pathKnownReady: true,
        frontImg: fakeImg(true),
      })
    ).toBe(false);
    expect(
      resolveDiscoverTrackFrontPaintReady({
        frontPath: "",
        failed: false,
        pathKnownReady: true,
        frontImg: fakeImg(true),
      })
    ).toBe(false);
  });

  it("slot keys omit neighbor index identity", () => {
    expect(discoverTrackSlotKey(1, "p.jpg")).toBe("1-p.jpg");
    expect(discoverTrackSlotKey(0, "p.jpg")).not.toContain("neighbors");
  });
});
