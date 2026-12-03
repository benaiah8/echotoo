/**
 * P2B: image-only published list surfaces skip video-ratio IO / dwell.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("PublishedMediaListSurface hasListVideo IO gate (source)", () => {
  const surface = read("components/PublishedMediaSurface.tsx");

  it("derives eligibility from mediaItems kind === video", () => {
    expect(surface).toContain(
      'const hasListVideo = mediaItems.some((item) => item.kind === "video")'
    );
  });

  it("gates video-ratio IntersectionObserver on hasListVideo", () => {
    expect(surface).toContain("new IntersectionObserver");
    expect(surface).toMatch(
      /if\s*\(\s*!el\s*\|\|\s*!hasListVideo\s*\|\|\s*!hostVisible\s*\|\|\s*detailRouteOpen\s*\)/
    );
    expect(surface).toContain(
      "}, [hasListVideo, hostVisible, detailRouteOpen, postId, visibilityEpoch]);"
    );
    expect(surface).toContain("return () => io.disconnect()");
    expect(surface).toContain("PUBLISHED_LIST_IO_THRESHOLDS");
  });

  it("gates dwell timer on hasListVideo", () => {
    expect(surface).toMatch(/!hasListVideo[\s\S]*?PUBLISHED_LIST_VIDEO_DWELL_MS/);
    expect(surface).toContain(
      "}, [hasListVideo, ratioOk, hostVisible, detailRouteOpen, visibilityEpoch]);"
    );
  });

  it("preserves Share/Rating overlay suppression contracts", () => {
    expect(surface).toContain("useSyncExternalStore");
    expect(surface).toContain("subscribePublishedVideoObscuringOverlay");
    expect(surface).toContain("isPublishedVideoObscuredByOverlay");
    expect(surface).toContain(
      "shouldOwnActive = policyShouldOwnActive && !obscuredByOverlay"
    );
  });

  it("does not gate overlay subscription or coordinator on hasListVideo", () => {
    const overlayBlock = surface.slice(
      surface.indexOf("const obscuredByOverlay"),
      surface.indexOf("const rootRef")
    );
    expect(overlayBlock).not.toContain("hasListVideo");
    expect(surface).toContain("requestPublishedListVideoOwnership");
    expect(surface).toContain("requestPublishedListVideoWarmOwnership");
    expect(surface).not.toContain("conditionally");
  });

  it("keeps hostVisible and detailRouteOpen gates for video lists", () => {
    expect(surface).toContain("!hostVisible");
    expect(surface).toContain("detailRouteOpen");
    expect(surface).toContain("computeEffectiveIntersectionRatio");
  });
});
