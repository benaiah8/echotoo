import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("list media track retirement boundary (source)", () => {
  it("routes ordinary list surfaces through the native pager and keeps detail on Swiper", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const carousel = read("src/components/MediaCarousel.tsx");
    const post = read("src/components/Post.tsx");
    const tabSwipe = read("src/lib/tabSwipe.ts");

    expect(surface).toContain("shouldUseCorrectedListMedia()");
    expect(surface).toContain("<PostMediaPager");
    expect(surface).toContain('data-list-media-impl="pager"');
    expect(surface).not.toContain("<ListMediaTrack");
    expect(surface).toContain("mode === \"detail\"");
    expect(surface).toContain("<PublishedMediaCarousel");
    expect(carousel).toContain("listSurface && shouldUseCorrectedListMedia()");
    expect(carousel).toContain("<PostMediaPager");
    expect(carousel).not.toContain("<ListMediaTrack");
    expect(post).toContain("listSurface");
    expect(tabSwipe).toContain("[data-post-media-pager]");
    expect(tabSwipe).toContain(".overflow-x-auto");
  });

  it("keeps detail and lightbox Swiper consumers off the list pager path", () => {
    expect(read("src/components/detail/PublishedMediaCarousel.tsx")).toContain(
      'from "swiper/react"',
    );
    expect(read("src/components/PublishedMediaFullscreenViewer.tsx")).toContain(
      'from "swiper/react"',
    );
    expect(read("src/components/MediaGalleryLightbox.tsx")).toContain(
      'from "swiper/react"',
    );
    expect(read("src/components/ImageLightbox.tsx")).toContain(
      'from "swiper/react"',
    );
    expect(
      read("src/components/create/CreateFinalizeMixedMediaCarousel.tsx"),
    ).toContain('from "swiper/react"');
    expect(read("src/components/messages/DmPrivateImageLightbox.tsx")).toContain(
      'from "swiper/react"',
    );
    expect(read("src/components/detail/PostDetailBody.tsx")).not.toContain(
      "listSurface",
    );
    expect(read("src/components/create/CreateFinalizeHeroMedia.tsx")).not.toContain(
      "listSurface",
    );
  });

  it("exposes full-media pager versus original Swiper diagnostics", () => {
    const page = read("src/pages/internal/IosStabilityDiagnosticsPage.tsx");
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const selector = read("src/lib/correctedListMedia.ts");
    expect(page).toContain('["corrected-feed-media", "Corrected Feed Media"]');
    expect(page).toContain('["original-swiper-feed", "Original Swiper Feed"]');
    expect(diagnostics).toContain('"corrected-feed-media"');
    expect(diagnostics).toContain('"original-swiper-feed"');
    expect(diagnostics).toContain("postMediaPagers");
    const minimalStart = diagnostics.indexOf(
      "export function isMinimalMediaIsolationMode",
    );
    const minimalEnd = diagnostics.indexOf(
      "export function isHostInertIsolationMode",
      minimalStart,
    );
    const minimalFn = diagnostics.slice(minimalStart, minimalEnd);
    expect(minimalFn).toContain("no-key-details-scroller");
    expect(minimalFn).not.toContain("corrected-feed-media");
    expect(minimalFn).not.toContain("corrected-feed-media-key-details-simplified");
    expect(minimalFn).not.toContain("corrected-feed-media-staged-append");
    expect(minimalFn).not.toContain("corrected-feed-media-bounded-residency");
    expect(minimalFn).not.toContain("original-swiper-feed");
    expect(selector).toContain('=== "original-swiper-feed"');
    expect(selector).not.toContain("isNativeIosApp");
  });
});
