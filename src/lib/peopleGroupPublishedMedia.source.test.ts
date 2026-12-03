/**
 * Groups list media stays on the shared feed surface.
 * The retired Groups-owned plate is not part of the production tree.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Groups feed media isolation", () => {
  it("Feed has no Groups mode and the live deck uses the text-first card", () => {
    const feed = read("components/PublishedMediaSurface.tsx");
    expect(feed).not.toContain("groupMode");
    expect(feed).not.toContain("PeopleGroup");
    expect(feed).not.toContain("people-group-published");
    expect(feed).toContain('layout={singleImage ? "natural" : "fill"}');
    expect(feed).toContain('fit={singleImage ? "contain" : "cover"}');

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).toContain("PeopleFeedList");
    expect(body).not.toContain("PeopleGroupPublishedMediaSurface");
  });

  it("Post Detail carousel is unchanged by Groups wiring", () => {
    const carousel = read("components/detail/PublishedMediaCarousel.tsx");
    expect(carousel).toContain("PublishedMediaCarousel");
    expect(carousel).not.toContain("PeopleGroup");
  });
});
