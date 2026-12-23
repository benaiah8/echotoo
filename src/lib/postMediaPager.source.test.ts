import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("shared native Post media pager (source)", () => {
  it("uses native snap paging on list surfaces and keeps detail on Swiper", () => {
    const pager = read("src/components/PostMediaPager.tsx");
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const carousel = read("src/components/MediaCarousel.tsx");
    const post = read("src/components/Post.tsx");
    const selector = read("src/lib/correctedListMedia.ts");

    expect(pager).toContain("data-post-media-pager");
    expect(pager).toContain("snap-x snap-mandatory");
    expect(pager).toContain("overflow-x-auto");
    expect(pager).toContain('touchAction: "auto"');
    expect(pager).not.toContain("setPointerCapture");
    expect(pager).not.toContain("from \"swiper");
    expect(pager).toContain("postMediaPagerVisibleIndexFromOverlap");
    expect(pager).toContain("userScrollingRef.current");
    expect(pager).not.toContain("el.scrollLeft = postMediaPagerScrollLeft(index, width);\n    }");
    expect(surface).toContain("postMediaPagerShouldAdmitSlide");
    expect(carousel).toContain("postMediaPagerShouldAdmitSlide");
    expect(surface).toContain("<PostMediaPager");
    expect(surface).toContain('data-list-media-impl="pager"');
    expect(surface).toContain("<PublishedMediaCarousel");
    expect(carousel).toContain("<PostMediaPager");
    expect(carousel).toContain("autoplay={false}");
    expect(carousel).not.toContain("swiper/modules");
    expect(post).toContain("autoplay={false}");
    expect(selector).toContain('original-swiper-feed');
    expect(read("src/components/detail/PublishedMediaCarousel.tsx")).toContain(
      'from "swiper/react"',
    );
    expect(read("src/lib/iosStabilityDiagnostics.ts")).toContain(
      "production-viewport-release",
    );
    expect(read("src/lib/iosStabilityDiagnostics.ts")).toContain(
      "bounded-viewport-release",
    );
  });

  it("keeps ordinary pager selection independent of iOS-only gating", () => {
    const selector = read("src/lib/correctedListMedia.ts");
    expect(selector).not.toContain("isNativeIosApp");
    expect(selector).toContain("return true");
  });
});
