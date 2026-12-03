/**
 * Groups host notch compact polish + Duo-equivalent profile return (source).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Groups host profile return (source)", () => {
  it("Groups host opens the standard profile route; Back only", () => {
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("createGroupHostProfileOpenContext");
    expect(overlay).toContain("openGroupHostProfile");
    expect(overlay).toContain("openStandardPeopleProfile");
    expect(overlay).not.toContain("MineCandidateProfileOverlay");
    expect(overlay).not.toContain("setMineProfileOpen(ctx)");

    const route = read("lib/people/peopleProfileRoute.ts");
    expect(route).toContain('"groups"');
    expect(route).not.toContain("showConnect");
    const chrome = read("components/people/PeopleProfileContextChrome.tsx");
    expect(chrome).toContain("data-people-profile-context-back");
    expect(chrome).not.toContain("nav.showConnect");
    expect(chrome).not.toContain("data-people-profile-context-connect");
  });

  it("10–13: opening Profile does not reset Groups deck state", () => {
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    const openFn = overlay.slice(
      overlay.indexOf("const openGroupHostProfile"),
      overlay.indexOf("const runPairUpConnectForTarget"),
    );
    expect(openFn).toContain("openStandardPeopleProfile");
    expect(openFn).not.toContain("showConnect");
    expect(openFn).not.toContain("setMineProfileOpen(ctx)");
    expect(openFn).not.toContain("suspendDeckSession");
    expect(openFn).not.toContain("patchGroupUpScope");
    expect(openFn).not.toContain("setGroupUpScope");
    expect(openFn).not.toContain("emptyGroupUpDeckScopeSnapshot");

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("mediaIndexById");
    expect(body).toContain("currentOpportunityIdByTab");
    expect(body).toContain("PeopleFeedList");
    expect(body).toContain("PeopleGroupUpFeedCard");
  });

  it("14: People Android Back suppresses while profile open", () => {
    const page = read("pages/people/PeoplePage.tsx");
    expect(page).toContain(
      "shouldSuppressUnderlyingBackForMineCandidateProfile",
    );
  });

  it("15: Duo/Discover profile open path unchanged", () => {
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("openMineProfileForCandidate");
    expect(overlay).toContain("createMineCandidateProfileOpenContext");
    expect(overlay).toContain('contentScope !== "my_plans"');
    expect(overlay).toContain('contentScope !== "discover"');
  });

  it("outer Group feed list remains; card is text-first Group Up", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).toContain("PeopleFeedList");
    expect(body).not.toContain("PeopleFeedRow");
  });
});
