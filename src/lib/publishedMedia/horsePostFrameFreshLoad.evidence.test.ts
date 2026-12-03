/**
 * Evidence: horse post (aa5e8741…) after DB repair to 1080×1920.
 * Fresh sync metadata → portrait frame. No permanent stable-list unlock
 * unless a mounted orientation lock remains after fresh data (not required
 * when remount / cache miss establishes the video baseline).
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPublishedMediaCache,
  getPublishedMediaCache,
  invalidatePublishedMedia,
  publishedMediaViewerKey,
  resolvePublishedMultiMediaFrame,
  setPublishedMediaCache,
} from "../publishedMedia";
import type { PublishedMediaItem } from "./types";

const HORSE_POST_ID = "aa5e8741-6d88-4aad-9d51-716dad49f509";
const HORSE_MEDIA_ID = "12def9b5-672c-43ee-a88a-8f3d639f4b3b";

function horseItems(
  width: number,
  height: number,
): PublishedMediaItem[] {
  return [
    {
      kind: "video",
      key: `video:${HORSE_MEDIA_ID}`,
      mediaId: HORSE_MEDIA_ID,
      videoId: "81908e10-746b-4013-a894-9daf0be06660",
      status: "ready",
      posterUrl: null,
      width,
      height,
      durationSec: 8,
    },
    {
      kind: "image",
      key: "image:a",
      url: "https://cdn.example/a.webp",
    },
    {
      kind: "image",
      key: "image:b",
      url: "https://cdn.example/b.webp",
    },
  ];
}

describe("horse post frame — fresh load evidence", () => {
  beforeEach(() => {
    clearPublishedMediaCache();
  });

  it("fresh corrected 1080×1920 establishes a portrait shared frame", () => {
    const frame = resolvePublishedMultiMediaFrame({
      items: horseItems(1080, 1920),
    });
    expect(frame.source).toBe("video");
    expect(frame.aspectRatio).toBeCloseTo(1080 / 1920, 5);
    expect(frame.aspectRatio).toBeLessThan(1);
  });

  it("stale landscape cache entry is cleared by invalidatePublishedMedia", () => {
    const viewerKey = publishedMediaViewerKey("viewer-test");
    setPublishedMediaCache({
      postId: HORSE_POST_ID,
      viewerKey,
      items: horseItems(1920, 1080),
      mediaOrder: null,
      source: "feed",
      provenance: "media-order",
    });
    expect(getPublishedMediaCache(HORSE_POST_ID, viewerKey)?.items[0]).toMatchObject({
      kind: "video",
      width: 1920,
      height: 1080,
    });

    invalidatePublishedMedia(HORSE_POST_ID, viewerKey);
    expect(getPublishedMediaCache(HORSE_POST_ID, viewerKey)).toBeNull();

    // After miss, resolver uses corrected sync dims (Detail fetch / remount path).
    const frame = resolvePublishedMultiMediaFrame({
      items: horseItems(1080, 1920),
    });
    expect(frame.aspectRatio).toBeCloseTo(0.5625, 4);
  });

  it("stable-list committed landscape stays locked if dims change without remount (documented)", () => {
    const locked = resolvePublishedMultiMediaFrame({
      items: horseItems(1080, 1920),
      committedAspectRatio: 1920 / 1080,
    });
    expect(locked.source).toBe("committed");
    expect(locked.aspectRatio).toBeCloseTo(16 / 9, 5);
    // Fresh remount (committed null) recovers — see first test. No unlock hook
    // required for one-time stale-cache after hard reload / invalidate.
  });

  it("Phase 2 landscape + tall image cap unchanged", () => {
    const items: PublishedMediaItem[] = [
      {
        kind: "video",
        key: "video:x",
        mediaId: "mx",
        videoId: "vx",
        status: "ready",
        posterUrl: null,
        width: 1920,
        height: 1080,
        durationSec: 1,
      },
      {
        kind: "image",
        key: "image:tall",
        url: "https://cdn.example/tall.webp",
        width: 1080,
        height: 1920,
      },
    ];
    const frame = resolvePublishedMultiMediaFrame({ items });
    expect(frame.source).toBe("video-balanced");
    expect(frame.aspectRatio).toBeCloseTo(16 / 9 / 1.2, 5);
  });
});
