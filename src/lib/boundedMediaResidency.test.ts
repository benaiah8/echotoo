import { describe, expect, it } from "vitest";
import {
  boundedMediaAdmitDistancePx,
  boundedMediaReleaseDistancePx,
  distanceOutsideViewportPx,
  shouldAdmitBoundedMedia,
  shouldReleaseBoundedMedia,
} from "./boundedMediaResidency";

describe("boundedMediaResidency", () => {
  it("uses separate admit and release boundaries", () => {
    expect(boundedMediaAdmitDistancePx(800, 200)).toBe(800);
    expect(boundedMediaReleaseDistancePx(800)).toBe(1600);
  });

  it("measures distance outside the viewport", () => {
    expect(
      distanceOutsideViewportPx({ top: 100, bottom: 300, viewportHeight: 800 }),
    ).toBe(0);
    expect(
      distanceOutsideViewportPx({ top: 900, bottom: 1100, viewportHeight: 800 }),
    ).toBe(100);
    expect(
      distanceOutsideViewportPx({ top: -250, bottom: -50, viewportHeight: 800 }),
    ).toBe(50);
  });

  it("admits within one viewport and releases only beyond two", () => {
    expect(
      shouldAdmitBoundedMedia({ distancePx: 700, viewportHeight: 800 }),
    ).toBe(true);
    expect(
      shouldReleaseBoundedMedia({
        distancePx: 1200,
        viewportHeight: 800,
        online: true,
        hostVisible: true,
        currentlyAdmitted: true,
      }),
    ).toBe(false);
    expect(
      shouldReleaseBoundedMedia({
        distancePx: 1700,
        viewportHeight: 800,
        online: true,
        hostVisible: true,
        currentlyAdmitted: true,
      }),
    ).toBe(true);
  });

  it("does not release while offline or while the retained host is hidden", () => {
    expect(
      shouldReleaseBoundedMedia({
        distancePx: 2000,
        viewportHeight: 800,
        online: false,
        hostVisible: true,
        currentlyAdmitted: true,
      }),
    ).toBe(false);
    expect(
      shouldReleaseBoundedMedia({
        distancePx: 2000,
        viewportHeight: 800,
        online: true,
        hostVisible: false,
        currentlyAdmitted: true,
      }),
    ).toBe(false);
  });
});
