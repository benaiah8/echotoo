import { describe, expect, it } from "vitest";
import {
  clampPostMediaPagerIndex,
  postMediaPagerIndexFromScroll,
  postMediaPagerIsSnapped,
  postMediaPagerScrollLeft,
  postMediaPagerShouldAdmitSlide,
  postMediaPagerShouldPrepare,
  postMediaPagerVisibleIndexFromOverlap,
} from "./postMediaPager";

describe("postMediaPager", () => {
  it("clamps bounded manual indices", () => {
    expect(clampPostMediaPagerIndex(-2, 3)).toBe(0);
    expect(clampPostMediaPagerIndex(1.6, 3)).toBe(2);
    expect(clampPostMediaPagerIndex(9, 3)).toBe(2);
  });

  it("maps native scroll position to the nearest page", () => {
    expect(
      postMediaPagerIndexFromScroll({
        scrollLeft: 0,
        pageWidth: 320,
        count: 3,
      }),
    ).toBe(0);
    expect(
      postMediaPagerIndexFromScroll({
        scrollLeft: 300,
        pageWidth: 320,
        count: 3,
      }),
    ).toBe(1);
    expect(postMediaPagerScrollLeft(2, 320)).toBe(640);
    expect(
      postMediaPagerIsSnapped({
        scrollLeft: 320,
        pageWidth: 320,
        count: 3,
      }),
    ).toBe(true);
    expect(
      postMediaPagerIsSnapped({
        scrollLeft: 300,
        pageWidth: 320,
        count: 3,
      }),
    ).toBe(false);
  });

  it("prepares only current and adjacent slides on a visible host", () => {
    expect(
      postMediaPagerShouldPrepare({
        logicalIndex: 2,
        activeIndex: 1,
        hostVisible: true,
        nearViewport: true,
      }),
    ).toBe(true);
    expect(
      postMediaPagerShouldPrepare({
        logicalIndex: 3,
        activeIndex: 1,
        hostVisible: true,
        nearViewport: true,
      }),
    ).toBe(false);
    expect(
      postMediaPagerShouldPrepare({
        logicalIndex: 1,
        activeIndex: 1,
        hostVisible: false,
        nearViewport: true,
      }),
    ).toBe(false);
  });

  it("admits a slide after prepare and keeps it admitted", () => {
    expect(
      postMediaPagerShouldAdmitSlide({
        prepare: false,
        active: false,
        alreadyAdmitted: false,
      }),
    ).toBe(false);
    expect(
      postMediaPagerShouldAdmitSlide({
        prepare: true,
        active: false,
        alreadyAdmitted: false,
      }),
    ).toBe(true);
    expect(
      postMediaPagerShouldAdmitSlide({
        prepare: false,
        active: false,
        alreadyAdmitted: true,
      }),
    ).toBe(true);
    expect(
      postMediaPagerShouldAdmitSlide({
        prepare: false,
        active: false,
        alreadyAdmitted: true,
        releaseDistant: true,
      }),
    ).toBe(false);
  });

  it("chooses the slide with the largest visible overlap", () => {
    expect(
      postMediaPagerVisibleIndexFromOverlap({
        pagerLeft: 0,
        pagerRight: 320,
        count: 3,
        slides: [
          { left: -200, right: 120 },
          { left: 120, right: 440 },
          { left: 440, right: 760 },
        ],
      }),
    ).toBe(1);
  });
});
