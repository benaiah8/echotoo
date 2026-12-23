import { describe, expect, it } from "vitest";
import {
  boundedMediaAdmitDistancePx,
  boundedMediaReleaseDistancePx,
  distanceOutsideViewportPx,
  FULL_MEDIA_RELEASE_VIEWPORTS,
  mediaResidencyPolicy,
  shouldAdmitBoundedMedia,
  shouldReleaseBoundedMedia,
  mediaVerticalScrollRoot,
  shouldReleaseFullMedia,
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

  it("keeps full residency independent and releases hidden hosts", () => {
    expect(mediaResidencyPolicy("normal")).toBe("sticky");
    expect(mediaResidencyPolicy("full-media-residency")).toBe("full");
    expect(mediaResidencyPolicy("static-media-load-states")).toBe("sticky");
    expect(FULL_MEDIA_RELEASE_VIEWPORTS).toBe(1.5);
    expect(
      shouldReleaseFullMedia({
        distancePx: 1300,
        viewportHeight: 800,
        online: true,
        hostPresented: true,
        currentlyAdmitted: true,
      }),
    ).toBe(true);
    expect(
      shouldReleaseFullMedia({
        distancePx: 0,
        viewportHeight: 800,
        online: true,
        hostPresented: false,
        currentlyAdmitted: true,
      }),
    ).toBe(true);
    expect(
      shouldReleaseFullMedia({
        distancePx: 2000,
        viewportHeight: 800,
        online: false,
        hostPresented: false,
        currentlyAdmitted: true,
      }),
    ).toBe(false);
  });

  it("observes residency against the nearest overflow scroller", () => {
    expect(mediaVerticalScrollRoot(null)).toBe(null);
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
