/**
 * Universal People See post + Detail parity (Groups poster-only).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People universal See post + video/detail parity", () => {
  it("1–2: Duo/Discover show See post left of date via shared control", () => {
    const canonical = read(
      "components/people/PeopleCanonicalCandidatePresentation.tsx",
    );
    expect(canonical).toContain("PeopleSeePostControl");
    expect(canonical).toContain("data-people-source-date-row");
    expect(canonical).toContain("showSeePost");
    const row = canonical.slice(
      canonical.indexOf("data-people-source-date-row"),
      canonical.indexOf("/** Visible caption/date"),
    );
    expect(row.indexOf("PeopleSeePostControl")).toBeLessThan(
      row.indexOf("dateText"),
    );

    const control = read("components/people/PeopleSeePostControl.tsx");
    expect(control).toContain("PiArrowSquareOutBold");
    expect(control).toContain("peopleUiCopy.deckSeePost");
    expect(control).toContain("data-people-see-post");

    const duo = read("pages/people/PeopleDuoCandidateSlide.tsx");
    expect(duo).toContain("onSeePost");
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("handleSeePostFor");
    expect(overlay).toContain("canSeePostFor");
  });

  it("3: Plans does not expose See post under anonymity rules", () => {
    const plans = read("components/people/PeopleOpenPlanFeedCard.tsx");
    expect(plans).not.toContain("onSeePost");
    expect(plans).toContain('data-people-open-plan-anonymous="true"');
    expect(plans).not.toContain("onOpenProfile");
    const body = read("pages/people/OpenPlanDeckBody.tsx");
    const card = read("components/people/PeopleOpenPlanFeedCard.tsx");
    expect(body).not.toContain("onSeePost");
    expect(card).not.toContain("onSeePost");
    expect(card).toContain("data-people-open-plan-anonymous");
  });

  it("4–6: Groups uses shared See post; no duplicates; same open path", () => {
    const groups = read("components/people/PeopleGroupUpFeedCard.tsx");
    expect(groups).toContain('data-people-group-up-see-post="true"');
    expect(groups).not.toContain("data-people-group-see-post-slot");
    expect(groups).not.toContain("data-people-group-see-post-icon");
    expect(groups).toContain("onSeePost");

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("handleSeePost");
    expect(body).toContain("navigateToPostDetailInApp");
    expect(body).not.toContain("handleSeePostImmersive");
  });

  it("7–11: Groups Detail handoff passes media key + cache; Duo still releases ownership", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("initialMediaKey");
    expect(body).toContain("ensurePublishedMediaCacheForDetailHandoff");
    expect(body).toContain("resolveGroupSourcePostInitialMediaKey");
    expect(body).not.toContain("releaseAllPublishedListVideoOwnership");
    expect(body).not.toContain("openImmersiveFullscreen");

    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("releaseAllPublishedListVideoOwnership");
    expect(overlay).toContain("navigateToPostDetailInApp");
  });

  it("Groups list has no inline player; Detail scrubber default remains", () => {
    expect(
      existsSync(join(root, "components/people/PeopleGroupPublishedVideo.tsx")),
    ).toBe(false);

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).not.toContain("PublishedVideoPlayer");
    expect(body).not.toContain("PeopleGroupPublishedMediaSurface");

    const player = read("components/detail/PublishedVideoPlayer.tsx");
    expect(player).not.toContain("showScrubber?: boolean");
    expect(player).not.toContain("showScrubberProp");
    expect(player).toContain("VideoPlaybackLoadingSpinner");
    expect(player).toMatch(
      /showScrubber =\s*showChrome && \(!isListSurface \|\| listChromeRevealed\)/,
    );

  });

  it("18–22: Feed/Profile/Detail scrubber default preserved; Plans/Duo cards unchanged", () => {
    const feed = read("components/PublishedMediaSurface.tsx");
    expect(feed).not.toContain("showScrubber={false}");
    expect(feed).toContain("PublishedVideoPlayer");

    const carousel = read("components/detail/PublishedMediaCarousel.tsx");
    expect(carousel).not.toContain("showScrubber={false}");
    expect(carousel).toContain("PublishedVideoPlayer");

    const openPlan = read("components/people/PeopleOpenPlanFeedCard.tsx");
    expect(openPlan).toContain('data-people-open-plan-feed-card="true"');
  });
});
