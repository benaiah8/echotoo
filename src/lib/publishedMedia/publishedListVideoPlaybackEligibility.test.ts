/**
 * V2B — published-list playback eligibility (ghost / offscreen restart).
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  evaluatePublishedListPlaybackEligibility,
  measurePublishedMediaViewportEffectiveRatio,
  publishedListVideoOwnerId,
  PUBLISHED_LIST_VIDEO_ACTIVE_EXIT_RATIO,
  __resetPublishedListVideoCoordinatorForTests,
} from "../publishedMedia";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function fakeEl(box: {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
  height?: number;
  width?: number;
}): Element {
  const left = box.left ?? 0;
  const right = box.right ?? 390;
  const height = box.height ?? Math.max(0, box.bottom - box.top);
  const width = box.width ?? Math.max(0, right - left);
  return {
    getBoundingClientRect: () =>
      ({
        top: box.top,
        bottom: box.bottom,
        left,
        right,
        height,
        width,
        x: left,
        y: box.top,
        toJSON: () => ({}),
      }) as DOMRect,
  } as Element;
}

describe("measurePublishedMediaViewportEffectiveRatio", () => {
  it("returns 0 when fully above or below the viewport", () => {
    expect(
      measurePublishedMediaViewportEffectiveRatio(
        fakeEl({ top: -900, bottom: -100 }),
        800,
      ),
    ).toBe(0);
    expect(
      measurePublishedMediaViewportEffectiveRatio(
        fakeEl({ top: 900, bottom: 1400 }),
        800,
      ),
    ).toBe(0);
  });

  it("reports high ratio when the media fills the viewport band", () => {
    const ratio = measurePublishedMediaViewportEffectiveRatio(
      fakeEl({ top: 100, bottom: 700, height: 600 }),
      800,
    );
    expect(ratio).toBeGreaterThan(0.9);
  });
});

describe("evaluatePublishedListPlaybackEligibility", () => {
  beforeEach(() => {
    __resetPublishedListVideoCoordinatorForTests();
  });

  it("non-list surfaces are always eligible", () => {
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: false,
      isActive: false,
      documentHidden: true,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: null,
    });
    expect(r.eligible).toBe(true);
    expect(r.reason).toBe("non-list");
  });

  it("rejects inactive list playback", () => {
    const owner = publishedListVideoOwnerId("p1", "m1");
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: false,
      documentHidden: false,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: fakeEl({ top: 0, bottom: 600 }),
      getActiveOwnerId: () => owner,
      viewportHeight: 800,
    });
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("inactive");
  });

  it("rejects mismatched ACTIVE owner", () => {
    const mine = publishedListVideoOwnerId("p1", "m1");
    const other = publishedListVideoOwnerId("p2", "m2");
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: true,
      documentHidden: false,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: fakeEl({ top: 0, bottom: 600 }),
      getActiveOwnerId: () => other,
      viewportHeight: 800,
    });
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("owner-mismatch");
    expect(r.expectedOwnerId).toBe(mine);
  });

  it("rejects fully offscreen visibility root", () => {
    const owner = publishedListVideoOwnerId("p1", "m1");
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: true,
      documentHidden: false,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: fakeEl({ top: -1200, bottom: -400 }),
      getActiveOwnerId: () => owner,
      viewportHeight: 800,
    });
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("offscreen");
    expect(r.effectiveRatio).toBe(0);
  });

  it("allows visible ACTIVE owner at/above EXIT", () => {
    const owner = publishedListVideoOwnerId("p1", "m1");
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: true,
      documentHidden: false,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: fakeEl({ top: 100, bottom: 700, height: 600 }),
      getActiveOwnerId: () => owner,
      viewportHeight: 800,
    });
    expect(r.eligible).toBe(true);
    expect(r.reason).toBe("ok");
    expect(r.effectiveRatio).toBeGreaterThanOrEqual(
      PUBLISHED_LIST_VIDEO_ACTIVE_EXIT_RATIO,
    );
  });

  it("rejects document-hidden even when active + owner match", () => {
    const owner = publishedListVideoOwnerId("p1", "m1");
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: true,
      documentHidden: true,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: fakeEl({ top: 0, bottom: 600 }),
      getActiveOwnerId: () => owner,
      viewportHeight: 800,
    });
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("document-hidden");
  });

  it("stale foreground ownership (inactive) cannot resume", () => {
    const r = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: true,
      documentHidden: false,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: fakeEl({ top: 100, bottom: 700, height: 600 }),
      getActiveOwnerId: () => null,
      viewportHeight: 800,
    });
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("owner-mismatch");
  });
});

describe("PublishedVideoPlayer / Surface V2B wiring", () => {
  const player = read("src/components/detail/PublishedVideoPlayer.tsx");
  const surface = read("src/components/PublishedMediaSurface.tsx");
  const carousel = read("src/components/detail/PublishedMediaCarousel.tsx");
  const fullscreen = read("src/components/PublishedMediaFullscreenViewer.tsx");

  it("wires list eligibility around play / ended / foreground / media events", () => {
    expect(player).toContain("evaluatePublishedListPlaybackEligibility");
    expect(player).toContain("assertListPlaybackEligible");
    expect(player).toContain("list-ineligible-before-play");
    expect(player).toContain("document-visible-resume");
    expect(player).toContain("media-play-event");
    expect(player).toContain("ended-loop");
    expect(player).toContain("timeupdate-watchdog");
    expect(player).toContain("listPostId");
    expect(player).toContain("listVisibilityRootRef");
  });

  it("timeupdate watchdog is ≤1 Hz on existing media listener", () => {
    expect(player).toContain("timeupdate-watchdog");
    expect(player).toContain(">= 1000");
    const watchdog = player.slice(
      player.indexOf("timeupdate-watchdog") - 200,
      player.indexOf("timeupdate-watchdog") + 80,
    );
    expect(watchdog).not.toContain("setInterval");
  });

  it("list looping cannot bypass gates via HTML loop + raw play()", () => {
    expect(player).toContain("loop={false}");
    expect(player).not.toContain("loop={isListSurface}");
    const endedAt = player.indexOf('assertListPlaybackEligible("ended-loop")');
    expect(endedAt).toBeGreaterThan(-1);
    const ended = player.slice(endedAt, endedAt + 700);
    expect(ended).toContain("tryPlayIfWanted");
    expect(ended).not.toMatch(/void video\.play\(\)/);
  });

  it("Surface passes postId + IO root; Detail/fullscreen omit list props", () => {
    expect(surface).toContain("listPostId={postId}");
    expect(surface).toContain("listVisibilityRootRef={rootRef}");
    expect(carousel).not.toContain("listPostId");
    expect(carousel).not.toContain("listVisibilityRootRef");
    expect(fullscreen).not.toContain("listPostId");
    expect(fullscreen).not.toContain("listVisibilityRootRef");
  });

  it("does not add extra IntersectionObservers or rAF eligibility loops", () => {
    expect(player).not.toContain("new IntersectionObserver");
    expect(player).not.toContain("requestAnimationFrame");
    expect(player).toContain("Invisible list warm");
  });

  it("keeps WARM silent architecture (inactive silence when !isActive)", () => {
    expect(player).toContain("applyPublishedVideoInactiveSilence");
    expect(player).toContain("silenceWhenInactive: true");
    expect(surface).toContain("requestPublishedListVideoWarmOwnership");
  });
});
