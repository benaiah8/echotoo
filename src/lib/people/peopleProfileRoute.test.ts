import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  peopleProfileLocationState,
  peopleProfileNavIsActive,
  profileRowMatchesOpenKey,
  readPeopleProfileNavState,
} from "./peopleProfileRoute";

const nav = {
  returnTo: "/people",
  scope: "my_plans" as const,
  opportunityId: "opp-1",
  personKey: "prof-1",
  openKey: "ada",
};

describe("people profile route state", () => {
  it("round-trips Duo navigation state and ignores unrelated state", () => {
    const state = peopleProfileLocationState(nav);
    expect(readPeopleProfileNavState(state)?.openKey).toBe("ada");
    expect(readPeopleProfileNavState(state)).not.toHaveProperty("showConnect");
    expect(readPeopleProfileNavState(null)).toBeNull();
    expect(readPeopleProfileNavState({ peopleProfile: { kind: "other" } })).toBeNull();
  });

  it("keeps contextual chrome only on the opened profile", () => {
    const stored = readPeopleProfileNavState(peopleProfileLocationState(nav));
    expect(peopleProfileNavIsActive(stored, "/u/ada")).toBe(true);
    expect(peopleProfileNavIsActive(stored, "/u/Ada")).toBe(true);
    expect(peopleProfileNavIsActive(stored, "/u/other")).toBe(false);
    expect(peopleProfileNavIsActive(stored, "/")).toBe(false);
    expect(peopleProfileNavIsActive(stored, "/people")).toBe(false);
    expect(peopleProfileNavIsActive(stored, "/profile")).toBe(false);
    expect(peopleProfileNavIsActive(stored, "/u/me")).toBe(false);
  });

  it("matches follow target by username, profile id, or auth user id", () => {
    expect(
      profileRowMatchesOpenKey(
        { id: "p1", user_id: "u1", username: "ada" },
        "ada"
      )
    ).toBe(true);
    expect(
      profileRowMatchesOpenKey(
        { id: "p1", user_id: "u1", username: "ada" },
        "u1"
      )
    ).toBe(true);
    expect(
      profileRowMatchesOpenKey(
        { id: "p1", user_id: "u1", username: "ada" },
        "someone"
      )
    ).toBe(false);
  });

});

describe("profile entry points stay on the standard route", () => {
  const read = (rel: string) =>
    readFileSync(resolve(process.cwd(), rel), "utf8");

  it("Post Detail creator uses the source post author, not a Duo actor", () => {
    const body = read("src/components/detail/PostDetailBody.tsx");
    const go = body.slice(body.indexOf("const goToProfile"), body.indexOf("const { images: gallery }"));
    expect(go).toContain("post.author?.username || post.author_id");
    expect(go).toContain("profileByUsername(slug)");
    expect(go).not.toContain("creator_id");
    expect(go).toContain("CLOSE_PEOPLE_PROFILE_OVERLAY_EVENT");
  });

  it("Duo and Discover open /u/:openKey and keep the deck mounted", () => {
    const overlay = read("src/pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("navigate(profileByUsername(nav.openKey)");
    expect(overlay).not.toContain("showConnect");
    expect(overlay).not.toContain("handleMineProfileConnect");
    expect(overlay).not.toContain("<MineCandidateProfileOverlay");
    const openMine = overlay.slice(
      overlay.indexOf("const openMineProfileForCandidate"),
      overlay.indexOf("const openGroupHostProfile")
    );
    expect(openMine).not.toContain("suspendDeckSession");
  });

  it("Group host uses the organizer open key and does not show Connect", () => {
    const overlay = read("src/pages/people/MatchDeckOverlay.tsx");
    const open = overlay.slice(
      overlay.indexOf("const openGroupHostProfile"),
      overlay.indexOf("const clearDuoActionFeedback")
    );
    expect(open).toContain('scope: "groups"');
    expect(open).not.toContain("showConnect");
    expect(open).toContain("ctx.openKey");
  });

  it("contextual Follow waits for the loaded row to match the open key", () => {
    const page = read("src/pages/OtherProfilePage.tsx");
    expect(page).toContain("profileRowMatchesOpenKey");
    expect(page).toContain("doFollow(profile.id)");
    expect(page).toContain("isPrivateAccount");
    expect(page).toContain('? "pending"');
    expect(page).toContain("navigate(Paths.profile, { replace: true })");
    expect(page).not.toContain("navigate(Paths.profile, { replace: true, state:");
  });

  it("bottom navigation stays mounted and chrome clears off the opened profile", () => {
    const tab = read("src/components/BottomTab.tsx");
    expect(tab).toContain('pathname.startsWith("/u/")');
    const shell = read("src/router/PersistentTabContainer.new.tsx");
    expect(shell).toContain("<PeopleProfileContextChrome />");
    const chrome = read("src/components/people/PeopleProfileContextChrome.tsx");
    expect(chrome).toContain("peopleProfileNavIsActive");
    expect(chrome).toContain("nav.returnTo");
    expect(chrome).toContain("data-people-profile-context-back");
    expect(chrome).not.toContain("data-people-profile-context-connect");
    expect(chrome).not.toContain("Heart");
    expect(chrome).not.toContain("Comment");
    expect(chrome).not.toContain("Join Group");
  });
});
