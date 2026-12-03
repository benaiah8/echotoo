/**
 * Phase 2: bounded taller shared frame for mixed video+image using sync image metadata.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  resolvePublishedMultiMediaFrame,
  resolveMixedVideoImageBalancedAspectRatio,
  findTallestPublishedImageAspectRatio,
  PUBLISHED_MIXED_HEIGHT_CAP,
  PUBLISHED_MIXED_HEIGHT_SIGNIFICANCE,
  PUBLISHED_MULTI_PROVISIONAL_ASPECT,
} from "./publishedMedia";
import type { PublishedMediaItem } from "./publishedMedia/types";

function read(rel: string) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function video(
  width: number,
  height: number,
  key = "video:1",
): PublishedMediaItem {
  return {
    kind: "video",
    key,
    mediaId: "m1",
    videoId: "v1",
    status: "ready",
    posterUrl: null,
    width,
    height,
    durationSec: 8,
  };
}

function image(
  url: string,
  width?: number,
  height?: number,
): PublishedMediaItem {
  const item: PublishedMediaItem = {
    kind: "image",
    key: `image:${url}`,
    url,
  };
  if (
    typeof width === "number" &&
    width > 0 &&
    typeof height === "number" &&
    height > 0
  ) {
    item.width = width;
    item.height = height;
  }
  return item;
}

describe("Phase 2 mixed-media balanced frame", () => {
  it("exports 10% significance and 20% height cap", () => {
    expect(PUBLISHED_MIXED_HEIGHT_SIGNIFICANCE).toBe(1.1);
    expect(PUBLISHED_MIXED_HEIGHT_CAP).toBe(1.2);
  });

  it("square video + 9:16 image → capped +20% height (ratio = 1/1.2)", () => {
    const Rv = 1;
    const Ri = 9 / 16;
    const { aspectRatio, balanced } = resolveMixedVideoImageBalancedAspectRatio(
      Rv,
      Ri,
    );
    expect(balanced).toBe(true);
    expect(aspectRatio).toBeCloseTo(Rv / PUBLISHED_MIXED_HEIGHT_CAP, 5);
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1080, 1080), image("https://cdn/a.jpg", 1080, 1920)],
    });
    expect(frame.source).toBe("video-balanced");
    expect(frame.aspectRatio).toBeCloseTo(1 / 1.2, 5);
  });

  it("16:9 video + 9:16 image → capped +20% height", () => {
    const Rv = 16 / 9;
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), image("https://cdn/a.jpg", 1080, 1920)],
    });
    expect(frame.source).toBe("video-balanced");
    expect(frame.aspectRatio).toBeCloseTo(Rv / 1.2, 5);
  });

  it("4:5 video + 3:4 image → below significance → video baseline", () => {
    // Rv=0.8, Ri=0.75 → height gain = 0.8/0.75 ≈ 1.067 < 1.1
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1080, 1350), image("https://cdn/a.jpg", 1080, 1440)],
    });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBeCloseTo(1080 / 1350, 5);
  });

  it("square video + square image → no bump", () => {
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1000, 1000), image("https://cdn/a.jpg", 800, 800)],
    });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBe(1);
  });

  it("video-only stays video ratio", () => {
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), video(1280, 720, "video:2")],
    });
    // First video wins; second ignored for primary
    expect(frame.aspectRatio).toBeCloseTo(1920 / 1080, 5);
    expect(frame.source).toBe("video");
  });

  it("image-only multi still uses sample median path (not video-balanced)", () => {
    const items = [
      image("https://cdn/a.jpg"),
      image("https://cdn/b.jpg"),
    ];
    const provisional = resolvePublishedMultiMediaFrame({
      items,
      imageAspectSamples: [],
    });
    expect(provisional.source).toBe("provisional");
    expect(provisional.aspectRatio).toBe(PUBLISHED_MULTI_PROVISIONAL_ASPECT);

    const locked = resolvePublishedMultiMediaFrame({
      items,
      imageAspectSamples: [
        { key: items[0]!.key, width: 1000, height: 1000 },
        { key: items[1]!.key, width: 1200, height: 900 },
      ],
    });
    expect(locked.source).toBe("image-median");
    expect(locked.source).not.toBe("video-balanced");
  });

  it("mixed with missing image metadata → video baseline", () => {
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), image("https://cdn/a.jpg")],
    });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBeCloseTo(16 / 9, 5);
  });

  it("invalid or zero image dimensions are ignored", () => {
    const items: PublishedMediaItem[] = [
      video(1920, 1080),
      { kind: "image", key: "image:bad", url: "https://cdn/bad.jpg", width: 0, height: 100 },
      { kind: "image", key: "image:tiny", url: "https://cdn/t.jpg", width: 8, height: 8 },
    ];
    expect(findTallestPublishedImageAspectRatio(items)).toBeNull();
    const frame = resolvePublishedMultiMediaFrame({ items });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBeCloseTo(16 / 9, 5);
  });

  it("multiple images uses the tallest (smallest ratio)", () => {
    const tallest = findTallestPublishedImageAspectRatio([
      image("https://cdn/wide.jpg", 1600, 900),
      image("https://cdn/tall.jpg", 900, 1600),
      image("https://cdn/mid.jpg", 1000, 1200),
    ]);
    expect(tallest).toBeCloseTo(900 / 1600, 5);
  });

  it("stable-list commit freezes balanced ratio against late samples", () => {
    const items = [
      video(1920, 1080),
      image("https://cdn/a.jpg", 1080, 1920),
    ];
    const first = resolvePublishedMultiMediaFrame({
      items,
      imageAspectSamples: [],
    });
    expect(first.source).toBe("video-balanced");
    const locked = resolvePublishedMultiMediaFrame({
      items,
      imageAspectSamples: [
        { key: items[1]!.key, width: 4000, height: 1000 },
      ],
      committedAspectRatio: first.aspectRatio,
    });
    expect(locked.source).toBe("committed");
    expect(locked.aspectRatio).toBe(first.aspectRatio);
  });

  it("Feed and Detail both use stable-list (parity)", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const detail = read("src/components/detail/PublishedMediaCarousel.tsx");
    expect(surface).toContain('policy: "stable-list"');
    expect(detail).toContain('policy: "stable-list"');
  });

  it("hook still ignores natural-size samples under stable-list (source)", () => {
    const hook = read("src/lib/publishedMedia/usePublishedMultiMediaFrame.ts");
    expect(hook).toContain("imageAspectSamples: []");
    expect(hook).toContain("Phase 1 image width/height");
  });

  it("surface still uses cover for multi images / contain for video path (source)", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    expect(surface).toContain('fit={singleImage ? "contain" : "cover"}');
    const player = read("src/components/detail/PublishedVideoPlayer.tsx");
    expect(player).toContain("object-contain");
  });
});
