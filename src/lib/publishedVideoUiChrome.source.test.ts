/**
 * Persistent mute / idle video mark / external playing frame shadow — UI contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("published video UI chrome (source)", () => {
  const player = read("src/components/detail/PublishedVideoPlayer.tsx");
  const surface = read("src/components/PublishedMediaSurface.tsx");
  const carousel = read("src/components/detail/PublishedMediaCarousel.tsx");

  it("keeps a single mute control and preference write", () => {
    const muteBtn = player.match(/data-published-video-mute(?!-)/g) ?? [];
    expect(muteBtn).toHaveLength(1);
    expect(player).toContain("setPublishedVideoSoundPreferenceMuted");
    expect(player).toContain('aria-label={muted ? "Unmute video" : "Mute video"}');
  });

  it("shows mute while genuinely playing even if other chrome is hidden", () => {
    expect(player).toContain(
      "const isActuallyPlaying = playing && isActive && !isWarm && canPlay",
    );
    expect(player).toContain("const showMuteWhilePlaying = isActuallyPlaying");
    expect(player).toContain(
      "const showTopControls = canPlay && (showChrome || showMuteWhilePlaying)",
    );
    expect(player).toContain("{showChrome && expandVisible ? (");
    expect(player).toContain("{showTopControls ? (");
    expect(player).toContain("{canPlay && showChrome ? (");
  });

  it("preserves list center/scrubber chrome gates", () => {
    expect(player).toMatch(
      /showCenterPlay = showChrome && \(!isListSurface \|\| listChromeRevealed\)/,
    );
    expect(player).toMatch(
      /showScrubber = showChrome && \(!isListSurface \|\| listChromeRevealed\)/,
    );
  });

  it("adds idle video marker without duplicating center play", () => {
    expect(player).toContain("data-published-video-idle-marker");
    expect(player).toContain("const showVideoIdleMarker =");
    expect(player).toContain("!showCenterPlay");
    expect(player).toContain("!playing");
  });

  it("uses external frame shadow — no internal playing glow overlay", () => {
    expect(player).not.toContain("data-published-video-playing-glow");
    expect(player).not.toContain("inset_0_0_0_2px_color-mix(in_oklab,var(--brand)");
    expect(player).toContain("onActualPlayingChange");
    expect(player).toMatch(
      /onActualPlayingChange\(isActuallyPlaying\)/,
    );

    expect(surface).toContain("data-published-media-frame-playing");
    expect(carousel).toContain("data-published-media-frame-playing");
    expect(surface).toContain("shadow-[0_5px_16px_rgba(245,201,65,0.22)]");
    expect(carousel).toContain("shadow-[0_5px_16px_rgba(245,201,65,0.22)]");
    expect(surface).toContain("onActualPlayingChange=");
    expect(carousel).toContain("onActualPlayingChange=");
    expect(surface).not.toMatch(/animate-|@keyframes|\bpulse\b/);
    expect(carousel).not.toMatch(/animate-|@keyframes|\bpulse\b/);
  });

  it("docks a single high-contrast mute control bottom-right above scrubber", () => {
    expect(player).toContain("data-published-video-mute-dock");
    const muteBtn = player.match(/data-published-video-mute(?!-)/g) ?? [];
    expect(muteBtn).toHaveLength(1);
    expect(player).toContain("flex h-10 w-10");
    expect(player).toContain("bg-black/75");
    expect(player).toContain(
      "text-[color-mix(in_oklab,var(--brand)_88%,white)]",
    );
    // Expand stays top-right; mute is not stacked with it.
    expect(player).toContain("data-published-video-top-chrome");
    expect(player).toMatch(
      /data-published-video-mute-dock[\s\S]*?data-published-video-mute(?!-)/,
    );
  });

  it("does not touch overlay obscuring or coordinator for the shadow", () => {
    expect(player).not.toContain("usePublishedVideoObscuringOverlay");
    expect(player).not.toContain("claimPublishedVideoObscuringOverlay");
    const coord = read(
      "src/lib/publishedMedia/publishedListVideoCoordinator.ts",
    );
    expect(coord).not.toContain("isActuallyPlaying");
    expect(coord).not.toContain("frameActuallyPlaying");
    expect(coord).not.toContain("idle-marker");
  });
});
