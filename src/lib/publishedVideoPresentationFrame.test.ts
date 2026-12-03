/**
 * Portrait/landscape published frame orientation — presentation dims in
 * post_media.width/height are the authoritative sync frame source.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  publishedMediaFrameStyle,
  resolvePublishedMultiMediaFrame,
  PUBLISHED_DIMLESS_VIDEO_FALLBACK_ASPECT,
  PUBLISHED_MIXED_HEIGHT_CAP,
} from "./publishedMedia";
import type { PublishedMediaItem } from "./publishedMedia/types";

function read(rel: string) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function video(
  width: number | null,
  height: number | null,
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

describe("published video presentation frame orientation", () => {
  it("portrait video 480×854 → portrait video-only frame", () => {
    const style = publishedMediaFrameStyle([video(480, 854)], "50vh");
    expect(style.aspectRatio).toBe("480 / 854");
    expect(style.aspectRatio).not.toBe(PUBLISHED_DIMLESS_VIDEO_FALLBACK_ASPECT);
  });

  it("portrait primary in mixed carousel uses portrait shared ratio", () => {
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(480, 854), image("https://cdn/a.jpg")],
    });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBeCloseTo(480 / 854, 5);
    expect(frame.aspectRatio).toBeLessThan(1);
  });

  it("landscape video keeps landscape frame", () => {
    const style = publishedMediaFrameStyle([video(1920, 1080)], "50vh");
    expect(style.aspectRatio).toBe("1920 / 1080");
    const multi = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), image("https://cdn/a.jpg")],
    });
    expect(multi.aspectRatio).toBeCloseTo(16 / 9, 5);
  });

  it("square video keeps square baseline", () => {
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1080, 1080), image("https://cdn/a.jpg")],
    });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBe(1);
  });

  it("mixed landscape video + tall image keeps Phase 2 height cap", () => {
    const Rv = 16 / 9;
    const frame = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), image("https://cdn/a.jpg", 1080, 1920)],
    });
    expect(frame.source).toBe("video-balanced");
    expect(frame.aspectRatio).toBeCloseTo(Rv / PUBLISHED_MIXED_HEIGHT_CAP, 5);
  });

  it("missing dimensions → existing safe 16:9 video-only fallback", () => {
    const style = publishedMediaFrameStyle([video(null, null)], "50vh");
    expect(style.aspectRatio).toBe(PUBLISHED_DIMLESS_VIDEO_FALLBACK_ASPECT);
  });

  it("wrong orientation metadata (coded landscape) yields landscape frame until corrected", () => {
    // Documents current sync contract: frame follows post_media width/height.
    // Bunny rotation must be applied at ingest so presentation dims are stored.
    const style = publishedMediaFrameStyle([video(1920, 1080)], "50vh");
    expect(style.aspectRatio).toBe("1920 / 1080");
    const multi = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), image("https://cdn/a.jpg")],
    });
    expect(multi.aspectRatio).toBeCloseTo(16 / 9, 5);
  });

  it("stable-list freezes first video presentation ratio", () => {
    const items = [video(480, 854), image("https://cdn/a.jpg", 1080, 1920)];
    const first = resolvePublishedMultiMediaFrame({ items });
    expect(first.aspectRatio).toBeCloseTo(480 / 854, 5);
    const locked = resolvePublishedMultiMediaFrame({
      items: [video(1920, 1080), image("https://cdn/b.jpg", 1000, 1000)],
      committedAspectRatio: first.aspectRatio,
    });
    expect(locked.source).toBe("committed");
    expect(locked.aspectRatio).toBe(first.aspectRatio);
  });

  it("Feed/Profile/Detail share stable-list + post_media video dims", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const detail = read("src/components/detail/PublishedMediaCarousel.tsx");
    const webhook = read("supabase/functions/bunny-stream-webhook/helpers.ts");
    expect(surface).toContain('policy: "stable-list"');
    expect(detail).toContain('policy: "stable-list"');
    expect(webhook).toContain("toBunnyVideoPresentationSize");
    expect(webhook).toContain("video.rotation");
  });
});
