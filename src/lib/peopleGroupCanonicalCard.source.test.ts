/**
 * Groups canonical card presentation — live feed only.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Groups canonical presentation (source)", () => {
  it("GroupUp feed uses PeopleFeedList + text-first Group Up card", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("PeopleFeedList");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).not.toContain("PeopleFeedRow");
    expect(body).not.toContain("GroupUpDeckCard");
    expect(body).not.toContain("MatchDeckPlanContext");
    expect(body).not.toContain("PeopleGroupSourceMedia");
  });

  it("uses publishedMediaByPostId without a per-card fetch", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("publishedMediaByPostId");
    expect(body).not.toContain("getOrFetchPublishedMedia(");
  });

  it("New/Yours filter unchanged", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("groupUpRowMatchesBrowseTab");
    expect(body).toContain("browseTab");
  });

  it("Duo and Plans live cards stay off the retired Groups portrait", () => {
    const duo = read("pages/people/PeopleDuoCandidateSlide.tsx");
    expect(duo).toContain("PeopleCanonicalCandidatePresentation");
    const plans = read("components/people/PeopleOpenPlanFeedCard.tsx");
    expect(plans).toContain('data-people-open-plan-feed-card="true"');
    expect(plans).not.toContain("PeopleGroupUp");
    const canonical = read(
      "components/people/PeopleCanonicalCandidatePresentation.tsx",
    );
    expect(canonical).not.toContain("PeopleGroupUp");
  });
});
