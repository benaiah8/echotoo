import { describe, expect, it } from "vitest";
import {
  railCardAdmitsMedia,
  railMediaHorizontalWindow,
} from "./railMediaAdmission";

describe("railMediaAdmission", () => {
  it("admits nearby horizontal cards and withholds distant ones", () => {
    const window = railMediaHorizontalWindow({
      scrollLeft: 0,
      containerWidth: 390,
      stridePx: 252,
      itemCount: 20,
    });
    expect(window.start).toBe(0);
    expect(window.end).toBeLessThan(12);
    expect(
      railCardAdmitsMedia({
        hostVisible: true,
        railNearViewport: true,
        index: 0,
        window,
      }),
    ).toBe(true);
    expect(
      railCardAdmitsMedia({
        hostVisible: true,
        railNearViewport: true,
        index: 19,
        window,
      }),
    ).toBe(false);
  });

  it("withholds every card when the rail is far from the vertical viewport", () => {
    const window = railMediaHorizontalWindow({
      scrollLeft: 0,
      containerWidth: 390,
      stridePx: 252,
      itemCount: 8,
    });
    expect(
      railCardAdmitsMedia({
        hostVisible: true,
        railNearViewport: false,
        index: 0,
        window,
      }),
    ).toBe(false);
  });

  it("moves the horizontal window when the rail scrolls", () => {
    const window = railMediaHorizontalWindow({
      scrollLeft: 252 * 8,
      containerWidth: 390,
      stridePx: 252,
      itemCount: 20,
    });
    expect(window.start).toBeGreaterThan(0);
    expect(
      railCardAdmitsMedia({
        hostVisible: true,
        railNearViewport: true,
        index: 8,
        window,
      }),
    ).toBe(true);
    expect(
      railCardAdmitsMedia({
        hostVisible: true,
        railNearViewport: true,
        index: 0,
        window,
      }),
    ).toBe(false);
  });
});
