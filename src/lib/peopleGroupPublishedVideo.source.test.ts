/**
 * Groups detail handoff keeps published-media order.
 * The retired poster plate is not part of the production tree.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { resolveGroupSourcePostInitialMediaKey } from "./people/groupSourcePostOpen";
import type { PublishedMediaItem } from "./publishedMedia";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const img = (key: string): PublishedMediaItem => ({
  kind: "image",
  key: `image:${key}`,
  url: `https://cdn.example/${key}.jpg`,
});

const video = (key: string): PublishedMediaItem => ({
  kind: "video",
  key: `video:${key}`,
  mediaId: key,
  videoId: "bunny",
  status: "ready",
  posterUrl: `https://cdn.example/${key}-poster.jpg`,
  width: 1280,
  height: 720,
  durationSec: 12,
});

describe("Groups detail media key", () => {
  it("PublishedMediaItem order selects the active detail key", () => {
    const imageFirst = [img("a"), img("b"), video("c")];
    expect(imageFirst.map((item) => item.kind)).toEqual([
      "image",
      "image",
      "video",
    ]);
    expect(resolveGroupSourcePostInitialMediaKey(imageFirst, 2)).toBe(
      "video:c",
    );
    expect(resolveGroupSourcePostInitialMediaKey([video("a"), img("b")], 0)).toBe(
      "video:a",
    );
  });

  it("live Groups deck hands the key to Detail and does not mount a Groups player", () => {
    expect(
      existsSync(join(root, "components/people/PeopleGroupPublishedVideo.tsx")),
    ).toBe(false);

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("resolveGroupSourcePostInitialMediaKey");
    expect(body).toContain("initialMediaKey");
    expect(body).not.toContain("openImmersiveFullscreen");
    expect(body).not.toContain("handleSeePostImmersive");
    expect(body).not.toContain("onRequestVideoFullscreen");
    expect(body).not.toContain("releaseAllPublishedListVideoOwnership");
    expect(body).not.toContain("PeopleGroupPublishedMediaSurface");
  });

  it("Feed and Detail still mount the shared player", () => {
    const feed = read("components/PublishedMediaSurface.tsx");
    expect(feed).toContain("PublishedVideoPlayer");
    expect(feed).not.toContain("PeopleGroupPublishedVideo");

    const carousel = read("components/detail/PublishedMediaCarousel.tsx");
    expect(carousel).toContain("PublishedVideoPlayer");
    expect(carousel).not.toContain("PeopleGroup");
  });
});
