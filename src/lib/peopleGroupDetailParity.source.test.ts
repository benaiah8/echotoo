/**
 * Groups → Post Detail handoff (poster-only; no immersive expand).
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

const video: PublishedMediaItem = {
  kind: "video",
  key: "video:v1",
  mediaId: "m1",
  videoId: "bunny",
  status: "ready",
  posterUrl: "https://cdn.example/poster.jpg",
  width: 1280,
  height: 720,
  durationSec: 12,
};

describe("Groups Detail parity (poster-only)", () => {
  it("1–3: single open path passes current initialMediaKey; no immersive", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("const handleSeePostFor =");
    expect(body).not.toContain("handleSeePostImmersive");
    expect(body).not.toContain("openImmersiveFullscreen");
    expect(body).toContain("resolveGroupSourcePostInitialMediaKey");
    expect(body).toContain("initialMediaKey");
    expect(body).toContain("mediaIndexById[deckId]");

    expect(resolveGroupSourcePostInitialMediaKey([video, img("a")], 0)).toBe(
      "video:v1",
    );
    expect(resolveGroupSourcePostInitialMediaKey([video, img("a")], 1)).toBe(
      "image:a",
    );
  });

  it("4–6: cache handoff kept; no Group playback release; no Group Detail viewer", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("ensurePublishedMediaCacheForDetailHandoff");
    expect(body).toContain("navigateToPostDetailInApp");
    expect(body).not.toContain("releaseAllPublishedListVideoOwnership");
    expect(body).not.toContain("GroupPostDetail");
    expect(body).not.toContain("GroupPostViewer");

    const see = body.slice(
      body.indexOf("const handleSeePostFor ="),
      body.indexOf("const isPending ="),
    );
    expect(see.indexOf("ensurePublishedMediaCacheForDetailHandoff")).toBeLessThan(
      see.indexOf("navigateToPostDetailInApp"),
    );
  });

  it("live Groups list has no retired portrait player", () => {
    expect(
      existsSync(join(root, "components/people/PeopleGroupPublishedVideo.tsx")),
    ).toBe(false);
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("PeopleFeedList");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).not.toContain("PeopleGroupPublishedMediaSurface");
  });

  it("See post stays on the live Group Up card", () => {
    const card = read("components/people/PeopleGroupUpFeedCard.tsx");
    expect(card).not.toContain("data-people-group-see-post-slot");
    expect(card).not.toContain("data-people-group-see-post-icon");
    expect(card).toContain('data-people-group-up-see-post="true"');
    expect(card).toContain("onSeePost");
  });

  it("16: Feed/Profile/Post Detail player untouched", () => {
    const player = read("components/detail/PublishedVideoPlayer.tsx");
    expect(player).not.toContain("PeopleGroup");
    expect(player).not.toContain("GROUP_VIDEO_SEEKER");

    const feed = read("components/PublishedMediaSurface.tsx");
    expect(feed).not.toContain("PeopleGroupPublishedVideo");
    expect(feed).not.toContain("GROUP_VIDEO_SEEKER");
  });
});
