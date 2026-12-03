/**
 * Groups card polish — host notch / title / Join CTA / media diagnostic (source).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Groups card polish (source)", () => {
  it("Groups host opens embedded Profile; Back only; same opportunity", () => {
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("createGroupHostProfileOpenContext");
    expect(overlay).toContain("openGroupHostProfile");
    expect(overlay).toContain("onOpenHostProfile={openGroupHostProfile}");
    expect(read("lib/people/mineCandidateProfileOpenContext.ts")).toContain(
      "export function isMineCandidateProfileOpenContext"
    );

    const profileOverlay = read(
      "components/people/MineCandidateProfileOverlay.tsx",
    );
    expect(profileOverlay).toContain("PeopleEmbeddedProfileOpen");
    expect(profileOverlay).toContain('open.scope === "my_plans"');
    expect(profileOverlay).toContain('data-people-embedded-profile-scope');

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("onOpenHostProfile");
    expect(body).toContain("onOpenHostProfile(row)");
  });

  it("Join copy; Requested/Open + mutations unchanged", () => {
    const copy = read("pages/people/peopleUiCopy.ts");
    expect(copy).toMatch(/groupUpShellRequest:\s*"Join"/);
    expect(copy).toContain('groupUpBrowseRequested: "Requested"');

    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("peopleUiCopy.groupUpShellRequest");
    expect(body).toContain("handleJoin");
    expect(body).toContain("requestGroupUp");
    expect(body).toContain("peopleUiCopy.groupUpBrowseRequested");
    expect(body).toContain("withdrawGroupUpRequest");
    expect(body).toContain("peopleUiCopy.groupUpShellOpen");
    expect(body).toContain('labelKey === "request"');
  });

  it("16–18: Groups media handoff; no per-card fetch; debug removed", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("lookupGroupPublishedMedia");
    expect(body).toContain("publishedMediaByPostId");
    expect(body).toContain("PeopleGroupUpFeedCard");
    expect(body).toContain("lookupGroupPublishedMedia");
    expect(body).not.toContain("getOrFetchPublishedMedia(");
    expect(body).not.toContain("ensureGroupUpPublishedMediaMap");
    expect(body).not.toContain("[GroupMediaDebug]");
  });

  it("19–22: New/Yours browse + Duo/Discover/Plans cards unchanged by polish", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("groupUpRowMatchesBrowseTab");

    const duo = read("pages/people/PeopleDuoCandidateSlide.tsx");
    expect(duo).toContain("PeopleCanonicalCandidatePresentation");
    expect(duo).not.toContain("PeopleGroupHostNotch");

    const plans = read("components/people/PeopleOpenPlanFeedCard.tsx");
    expect(plans).not.toContain("onOpenProfile");
    expect(plans).not.toContain("PeopleGroupHostNotch");
  });
});
