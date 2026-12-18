/**
 * Inactive / warm published-video silence — ghost-audio regressions.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyPublishedVideoInactiveSilence,
  resolveIdlePublishedVideoCleanup,
  resolvePublishedVideoElementMuted,
  shouldAbortPublishedPlayBecauseNotActive,
  shouldSilencePublishedPlayBecauseInactive,
  shouldTearDownIdlePublishedVideo,
} from "../publishedMedia";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("resolvePublishedVideoElementMuted", () => {
  it("forces mute while inactive even when UI prefers sound", () => {
    expect(
      resolvePublishedVideoElementMuted({
        isActive: false,
        silenceWhenInactive: true,
        uiMuted: false,
      }),
    ).toBe(true);
  });

  it("restores UI mute preference when active again", () => {
    expect(
      resolvePublishedVideoElementMuted({
        isActive: true,
        silenceWhenInactive: true,
        uiMuted: false,
      }),
    ).toBe(false);
    expect(
      resolvePublishedVideoElementMuted({
        isActive: true,
        silenceWhenInactive: true,
        uiMuted: true,
      }),
    ).toBe(true);
  });

  it("forces mute while audible autoplay is blocked even when UI prefers sound", () => {
    expect(
      resolvePublishedVideoElementMuted({
        isActive: true,
        silenceWhenInactive: true,
        uiMuted: false,
        audibleAutoplayBlocked: true,
      }),
    ).toBe(true);
  });
});

describe("applyPublishedVideoInactiveSilence", () => {
  it("mutes then pauses without requiring React mute state", () => {
    const calls: string[] = [];
    const video = {
      muted: false,
      pause: () => {
        calls.push(video.muted ? "pause-while-muted" : "pause-unmuted");
      },
    };
    applyPublishedVideoInactiveSilence(video);
    expect(video.muted).toBe(true);
    expect(calls).toEqual(["pause-while-muted"]);
  });
});

describe("active → warm / idle lifecycle contracts", () => {
  it("active → warm: no idle tearDown (warm retained) but silence required", () => {
    const warm = resolveIdlePublishedVideoCleanup({
      isActive: false,
      isWarm: true,
      manualPlayInFlight: false,
    });
    expect(warm.shouldCleanup).toBe(false);
    expect(warm.tearDown).toBe(false);
    expect(shouldSilencePublishedPlayBecauseInactive({ isActive: false })).toBe(
      true,
    );
  });

  it("active → idle: pause + tearDown", () => {
    const idle = resolveIdlePublishedVideoCleanup({
      isActive: false,
      isWarm: false,
      manualPlayInFlight: false,
    });
    expect(idle.shouldCleanup).toBe(true);
    expect(idle.forcePause).toBe(true);
    expect(idle.tearDown).toBe(true);
    expect(
      shouldTearDownIdlePublishedVideo({ isActive: false, isWarm: false }),
    ).toBe(true);
  });

  it("stale async play aborts when no longer active", () => {
    expect(
      shouldAbortPublishedPlayBecauseNotActive({ isActive: false }),
    ).toBe(true);
    expect(
      shouldSilencePublishedPlayBecauseInactive({ isActive: false }),
    ).toBe(true);
  });
});

describe("PublishedVideoPlayer wiring — ghost audio silence", () => {
  const player = read("src/components/detail/PublishedVideoPlayer.tsx");
  const surface = read("src/components/PublishedMediaSurface.tsx");

  it("uses inactive silence on list demotion and leave-active (list + non-list)", () => {
    expect(player).toContain("applyPublishedVideoInactiveSilence");
    expect(player).toContain("resolvePublishedVideoElementMuted");
    expect(player).toContain("pauseForListReason");
    expect(player).toContain('reason: "inactive-before-play"');
    expect(player).toContain("active-revoked-nonlist");
    expect(player).toContain("inactiveSilence: true");
    // Must not persist silence via shared preference setter in demotion path.
    const demotion = player.slice(
      player.indexOf("const pauseForListReason"),
      player.indexOf("registerListPlaybackPause(pauseForListReason)"),
    );
    expect(demotion).toContain("applyPublishedVideoInactiveSilence");
    expect(demotion).not.toContain("setPublishedVideoSoundPreferenceMuted");
    expect(demotion).not.toContain("setMuted(true)");
  });

  it("element mute sync restores uiMuted only while active", () => {
    expect(player).toContain("silenceWhenInactive: true");
    expect(player).toContain("uiMuted: muted");
    expect(player).toContain("}, [muted, isActive]);");
  });

  it("hidden tab / detail open still stop underlying feed via existing ownership", () => {
    const post = read("src/components/Post.tsx");
    expect(surface).toContain("hostVisible");
    expect(surface).toContain("detailRouteOpen");
    expect(post).toContain("releaseAllPublishedListVideoOwnership");
    expect(player).toContain("appStateChange");
    expect(player).toMatch(/appStateChange[\s\S]*?tearDownPlayback\(\)/);
    expect(player).toMatch(
      /if \(document\.hidden\) \{[\s\S]*tearDownPlayback\(\)/,
    );
  });

  it("preserves warm attach + idle tearDown architecture", () => {
    expect(player).toContain("Invisible list warm");
    expect(player).toContain("resolveIdlePublishedVideoCleanup");
    expect(player).toContain("tearDownPlayback");
    expect(surface).toContain("requestPublishedListVideoWarmOwnership");
    expect(surface).toContain("requestPublishedListVideoOwnership");
  });
});
