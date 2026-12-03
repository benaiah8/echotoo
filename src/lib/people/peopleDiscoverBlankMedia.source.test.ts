/**
 * Discover feedLayout: paint placeholder while photo is opacity-0 / not ready.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("peopleDiscoverBlankMedia", () => {
  it("feedLayout shows DuoFrontPaintLoader while src exists and slot not paint-ready", () => {
    const media = read("components/people/PeopleCandidateMedia.tsx");
    const show = media.slice(
      media.indexOf("const showDuoFrontPaintLoader"),
      media.indexOf("const cardRadius")
    );
    expect(show).toContain("feedLayout");
    expect(show).toContain("!slotReady");
    expect(show).toContain("Boolean(src)");
    expect(show).toContain('role === "front"');
    expect(show).toContain("!feedFailedPhotos.has(photoIndex)");
    expect(show).toContain('mineStackPose === "duoModern"');
  });

  it("unready feed photos stay opacity-0; loader uses existing shimmer (no new timers)", () => {
    const media = read("components/people/PeopleCandidateMedia.tsx");
    expect(media).toContain('slotReady ? "" : "opacity-0"');
    expect(media).toContain("<DuoFrontPaintLoader show reduceMotion={reduceMotion} />");
    const loaderStart = media.indexOf("function DuoFrontPaintLoader");
    const loaderEnd = media.indexOf("export default function PeopleCandidateMedia");
    const loader = media.slice(loaderStart, loaderEnd);
    expect(loader).toContain("people-duo-portrait-shimmer");
    expect(loader).not.toContain("setTimeout");
    expect(loader).not.toContain("setInterval");
  });

  it("failed Discover photos keep FeedEchoCompact fallback", () => {
    const media = read("components/people/PeopleCandidateMedia.tsx");
    expect(media).toContain("feedFailedPhotos.has(photoIndex)");
    expect(media).toContain("FeedEchoCompact");
    expect(media).toContain("feedEchoPreset");
  });

  it("DiscoverFeedPhotoTrack uses Echo fallback and front shimmer without blank plates", () => {
    const track = read("components/people/DiscoverFeedPhotoTrack.tsx");
    const media = read("components/people/PeopleCandidateMedia.tsx");
    expect(track).toContain("TrackEchoFallback");
    expect(track).toContain("TrackFrontPaintLoader");
    expect(track).toContain("people-duo-portrait-shimmer");
    expect(track).toContain("data-people-discover-track-echo-fallback");
    expect(track).toContain("data-people-discover-track-paint-shimmer");
    expect(track).toContain('isFront && !frontPaintReady ? "opacity-0"');
    expect(track).toContain("onPhotoFailureRef.current?.(path)");
    expect(track).not.toContain(
      '<div className="absolute inset-0 bg-[var(--surface-2)]" />'
    );
    expect(track).not.toContain("setInterval");
    expect(track).not.toContain("new Image(");
    expect(media).toContain("echoPreset={feedEchoPreset}");
    expect(media).toContain("discoverCompact={feedDiscoverCompact}");
    expect(media).toContain("onPhotoFailure={onFeedCharacterFallback");
  });
});
