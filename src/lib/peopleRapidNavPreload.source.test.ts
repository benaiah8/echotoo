/**
 * People rapid-nav preload + Group pending-vs-empty media (focused).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PEOPLE_DECK_PREFETCH_REMAINING,
} from "./people/matchDeckNavigation";
import { planMineButtonStep, createMineButtonFlightLatch } from "./people/mineEdgeNavGesture";
import {
  lookupGroupPublishedMedia,
} from "./groupUpPublishedMedia";
import type { PublishedMediaItem } from "./publishedMedia";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const sampleImage: PublishedMediaItem = {
  kind: "image",
  key: "image:1",
  url: "https://cdn.example/a.jpg",
};

describe("People rapid-nav preload + Group media pending", () => {
  it("1: next-page prefetch starts at remaining <= 8", () => {
    expect(PEOPLE_DECK_PREFETCH_REMAINING).toBe(8);
    for (const rel of [
      "pages/people/MatchDeckOverlay.tsx",
      "pages/people/OpenPlanDeckBody.tsx",
      "pages/people/GroupUpDeckBody.tsx",
    ]) {
      const src = read(rel);
      expect(src).toContain("PEOPLE_DECK_PREFETCH_REMAINING");
      expect(src).toContain(
        "remaining > PEOPLE_DECK_PREFETCH_REMAINING"
      );
      expect(src).not.toMatch(/PREFETCH_REMAINING\s*=\s*3/);
    }
  });

  it("2: page size remains 20", () => {
    expect(read("hooks/usePairUpCandidates.ts")).toContain(
      "options?.limit ?? 20"
    );
    expect(read("hooks/useOpenPlanCandidates.ts")).toContain(
      "options?.limit ?? 20"
    );
    expect(read("hooks/useGroupUpCandidates.ts")).toContain(
      "options?.limit ?? 20"
    );
  });

  it("3: rapid navigation cannot select an unloaded row", () => {
    const latch = createMineButtonFlightLatch();
    const planned = planMineButtonStep(latch, 99, 0, 3, true);
    expect(planned.clamped).toBe(2);
    expect(planned.clamped).toBeLessThan(3);

    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("planMineButtonStep");
    expect(overlay).toContain("Math.min(carouselItems.length - 1");
  });

  it("4: Group pending media is NOT treated as authoritative no-media", () => {
    const pending = lookupGroupPublishedMedia({}, "post-1", false);
    expect(pending.status).toBe("pending");
    expect(pending.items).toEqual([]);

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).not.toContain("PeopleGroupPublishedMediaSurface");
  });

  it("5: Group Up feed uses organizer identity on the live card", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).toContain("creatorEchoPreset");
  });

  it("6: settled empty Group is not pending", () => {
    const empty = lookupGroupPublishedMedia({ "post-1": [] }, "post-1", false);
    expect(empty.status).toBe("settled");
    expect(empty.items).toEqual([]);
  });

  it("7: settled media removes loading state", () => {
    const settled = lookupGroupPublishedMedia(
      { "post-1": [sampleImage] },
      "post-1",
      false
    );
    expect(settled.status).toBe("settled");
    expect(settled.items).toHaveLength(1);
    const first = settled.items[0];
    expect(first?.kind).toBe("image");
    if (first?.kind === "image") {
      expect(first.url).toContain("a.jpg");
    }
  });

  it("8–9: published-media batching/cache remains; no per-card Group requests", () => {
    const hook = read("hooks/useGroupUpCandidates.ts");
    expect(hook).toContain("ensureGroupUpPublishedMediaMap");
    expect(hook).toContain("readFreshGroupUpPublishedMediaMap");
    expect(hook).toContain("collectGroupUpSourcePostIds");
    expect(hook).not.toMatch(/getOrFetchPublishedMedia\(/);

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).not.toContain("getOrFetchPublishedMedia(");
    expect(body).not.toContain("ensureGroupUpPublishedMediaMap");
  });

  it("10: existing Duo/Discover warm helpers + Plans feed remain wired", () => {
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("mineImageWarmOffsets");
    expect(overlay).toContain("resolveMineProxyImageUrl");
    expect(overlay).toContain("collectMineWarmFrontUrls");

    const warm = read("lib/people/mineCandidateImageWarm.ts");
    expect(warm).toContain("mineImageWarmOffsets");
    expect(warm).toContain("matchDeckPhotoMountRadius");

    const plans = read("pages/people/OpenPlanDeckBody.tsx");
    expect(plans).toContain("PeopleFeedList");
    expect(plans).toContain("PeopleOpenPlanFeedCard");
  });

  it("11: live Groups deck does not mount a Groups video plate", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).not.toContain("PeopleGroupPublishedMediaSurface");
    expect(body).not.toContain("PublishedVideoPlayer");
    expect(body).toContain("PeopleGroupUpFeedCard");
  });

  it("12: exhausted deck never shows an indefinite loading indicator", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("isTrueCaughtUpState");
    expect(body).toContain("trueCaughtUp");
    // Loading spinner is media-plate only via mediaPending — not deck-empty path.
    expect(body).not.toContain("VideoPlaybackLoadingSpinner");
    expect(body).toContain("PeopleGroupUpFeedCard");
  });

  it("lookup: unavailable / missing source are not pending", () => {
    expect(
      lookupGroupPublishedMedia({}, "post-1", true).status
    ).toBe("unavailable");
    expect(lookupGroupPublishedMedia({}, "", false).status).toBe("settled");
    expect(lookupGroupPublishedMedia({}, null, false).status).toBe("settled");
  });
});
