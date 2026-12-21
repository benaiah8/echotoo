import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("list media track correction (source)", () => {
  it("routes iOS list surfaces through the corrected track and keeps detail on Swiper", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const carousel = read("src/components/MediaCarousel.tsx");
    const track = read("src/components/ListMediaTrack.tsx");
    const post = read("src/components/Post.tsx");
    const tabSwipe = read("src/lib/tabSwipe.ts");

    expect(surface).toContain("shouldUseCorrectedListMedia()");
    expect(surface).toContain("<ListMediaTrack");
    expect(surface).toContain('data-list-media-impl="corrected"');
    expect(surface).toContain('data-list-media-single={slideCount === 1 ? "true"');
    expect(surface).toContain("mode === \"detail\"");
    expect(surface).toContain("<PublishedMediaCarousel");
    expect(carousel).toContain("listSurface && shouldUseCorrectedListMedia()");
    expect(carousel).toContain("<ListMediaTrack");
    expect(carousel).toContain("nextListMediaAutoplayIndex");
    expect(post).toContain("listSurface");
    expect(track).toContain('data-list-media-track="true"');
    expect(track).toContain('data-horizontal-gesture="true"');
    expect(track).toContain('touchAction: "pan-y"');
    expect(track).toContain("onTransitionEnd");
    expect(track).toContain("LIST_MEDIA_TRACK_SETTLE_FALLBACK_MS");
    expect(track).toContain("phaseRef.current === \"settling\"");
    expect(track).toContain("onInteractionLockChange");
    expect(track).toContain("prepareAdjacent");
    expect(track).toContain("data-list-media-viewport");
    expect(track).not.toContain("swiper");
    expect(track).not.toContain("document.addEventListener");
    expect(carousel).toContain("interactionLockedRef");
    expect(carousel).toContain("onInteractionLockChange");
    expect(surface).toContain("onPointerSessionStart");
    expect(tabSwipe).toContain("[data-list-media-track]");
    expect(tabSwipe).not.toContain('data-list-media-track].swiper');
  });

  it("keeps detail and lightbox Swiper consumers off the list correction path", () => {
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

  it("exposes full-media corrected versus original Swiper diagnostics", () => {
    const page = read("src/pages/internal/IosStabilityDiagnosticsPage.tsx");
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const selector = read("src/lib/correctedListMedia.ts");
    expect(page).toContain('["corrected-feed-media", "Corrected Feed Media"]');
    expect(page).toContain('["original-swiper-feed", "Original Swiper Feed"]');
    expect(diagnostics).toContain('"corrected-feed-media"');
    expect(diagnostics).toContain('"original-swiper-feed"');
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
    expect(minimalFn).not.toContain("original-swiper-feed");
    expect(selector).toContain('=== "original-swiper-feed"');
    expect(selector).toContain("isNativeIosApp");
  });
});
