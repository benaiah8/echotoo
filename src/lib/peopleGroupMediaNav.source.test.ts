/**
 * Live Groups feed does not own an in-card media carousel.
 * The retired portrait Prev/Next plate is not part of the production tree.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Group media navigation stays on the live feed", () => {
  it("text-first Groups card has no in-feed media cycle", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("mediaIndexById");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).toContain("PeopleFeedList");
    expect(body).not.toContain("setMediaIndexFor");
    expect(body).not.toContain("PeopleGroupSourceMedia");
  });

  it("Feed and Detail carousels stay free of the retired Groups plate", () => {
    const feed = read("components/PublishedMediaSurface.tsx");
    expect(feed).not.toContain("PeopleGroup");
    expect(feed).not.toContain("groupMediaPrevIndex");

    const carousel = read("components/detail/PublishedMediaCarousel.tsx");
    expect(carousel).not.toContain("PeopleGroup");
    expect(carousel).not.toContain("groupMediaNav");
  });
});
