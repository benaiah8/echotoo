/**
 * N1c wiring: diagnostics attach without changing navigation behavior.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("tabTransitionDebug wiring (N1c)", () => {
  const util = read("src/lib/tabTransitionDebug.ts");
  const tab = read("src/components/BottomTab.tsx");
  const container = read("src/router/PersistentTabContainer.new.tsx");

  it("1. utility is DEV + DBG_TAB_TRANSITION opt-in and labels paint opportunity", () => {
    expect(util).toContain('TAB_TRANSITION_DEBUG_FLAG = "DBG_TAB_TRANSITION"');
    expect(util).toContain("if (!IS_DEV) return false");
    expect(util).toContain("tabTransitionNotePointerTap");
    expect(util).toContain("tabTransitionNoteNavigate");
    expect(util).toContain("tabTransitionNoteLayout");
    expect(util).toContain("tabTransitionNoteActive");
    expect(util).toContain("tabTransitionNoteContentVisible");
    expect(util).toContain("tabTransitionNoteWarmCachedContentVisible");
    expect(util).toContain("warmReturn");
    expect(util).toContain("PAINT_OPPORTUNITY");
    expect(util).toContain("not=full-paint-or-interactive");
    expect(util).toContain("scheduleBottomTabNavPaintAck");
  });

  it("2. BottomTab notes TAP on pointer-up commit and NAVIGATE before navigate()", () => {
    expect(tab).toContain('from "../lib/tabTransitionDebug"');
    expect(tab).toContain("tabTransitionNotePointerTap(index)");
    expect(tab).toContain('tabTransitionNoteNavigate("home", homePath)');
    expect(tab).toContain('tabTransitionNoteNavigate("profile", Paths.profileMe)');
    expect(tab).toContain('tabTransitionNoteNavigate("people", Paths.people)');
    expect(tab).toContain(
      'tabTransitionNoteNavigate("messages", Paths.messages)'
    );

    const pointerUpAt = tab.indexOf("onPointerUp={(e) => {");
    const tapAt = tab.indexOf("tabTransitionNotePointerTap(index)", pointerUpAt);
    const clickAt = tab.indexOf("item.onClick();", tapAt);
    expect(pointerUpAt).toBeGreaterThan(-1);
    expect(tapAt).toBeGreaterThan(pointerUpAt);
    expect(clickAt).toBeGreaterThan(tapAt);

    // A slide request sits between the note and the one route commit.
    // Reduced motion and non-major sources still call navigate. A slide does not.
    for (const dest of ["people", "messages"] as const) {
      const noteAt = tab.indexOf(`tabTransitionNoteNavigate("${dest}"`);
      const requestAt = tab.indexOf("requestMajorTabSlide(", noteAt);
      const navAt = tab.indexOf(
        dest === "people"
          ? "navigate(Paths.people)"
          : "navigate(Paths.messages)",
        requestAt
      );
      expect(noteAt).toBeGreaterThan(-1);
      expect(requestAt).toBeGreaterThan(noteAt);
      expect(navAt).toBeGreaterThan(requestAt);
      expect(navAt - noteAt).toBeLessThan(420);
    }
    const homeNote = tab.indexOf('tabTransitionNoteNavigate("home", homePath)');
    const homeRequest = tab.indexOf("requestMajorTabSlide(", homeNote);
    const homeNav = tab.indexOf("navigate(homePath)", homeRequest);
    expect(homeNote).toBeGreaterThan(-1);
    expect(homeRequest).toBeGreaterThan(homeNote);
    expect(homeNav).toBeGreaterThan(homeRequest);
    expect(homeNav - homeNote).toBeLessThan(420);
    const profileNote = tab.indexOf(
      'tabTransitionNoteNavigate("profile", Paths.profileMe)'
    );
    const profileRequest = tab.indexOf("requestMajorTabSlide(", profileNote);
    const profileNav = tab.indexOf("navigate(Paths.profileMe)", profileRequest);
    expect(profileNote).toBeGreaterThan(-1);
    expect(profileRequest).toBeGreaterThan(profileNote);
    expect(profileNav).toBeGreaterThan(profileRequest);
    expect(profileNav - profileNote).toBeLessThan(420);
  });

  it("3. PersistentTabContainer notes ACTIVE without changing display strategy", () => {
    expect(container).toContain('from "../lib/tabTransitionDebug"');
    expect(container).toContain("tabTransitionNoteLayout(activeTab)");
    expect(container).toContain("tabTransitionNoteActive(activeTab)");
    const layoutAt = container.indexOf("tabTransitionNoteLayout(activeTab)");
    const activeAt = container.indexOf("tabTransitionNoteActive(activeTab)");
    expect(layoutAt).toBeGreaterThan(-1);
    expect(activeAt).toBeGreaterThan(layoutAt);
    expect(container).toContain(
      "tabTransitionNoteWarmCachedContentVisible(activeTab)"
    );
    expect(container).toContain('display: tabVisible("home") ? "block" : "none"');
    expect(container).toContain(
      'display: tabVisible("people") ? "block" : "none"'
    );
    expect(container).toContain(
      'display: tabVisible("messages") ? "block" : "none"'
    );
    expect(container).not.toContain("content-visibility");
  });

  it("4. keeps tab navigation and lazy-retains major screens", () => {
    expect(tab).not.toContain("content-visibility");
    expect(tab).toContain("navigate(homePath)");
    expect(tab).toContain("navigate(Paths.profileMe)");
    expect(tab).toContain("navigate(Paths.people)");
    expect(tab).toContain("navigate(Paths.messages)");
    expect(container).toContain("nextRetainedMountState");
    expect(container).toContain("<HomePage key={ownerKey} />");
    expect(container).toContain("<PeoplePage key={ownerKey} />");
    expect(container).toContain("<MessagesInboxPage key={ownerKey} />");
    expect(container).toContain("mounted.people ?");
  });

  it("5. inactive tabs do not subscribe to every location change", () => {
    expect(container).toContain("tabActiveContexts");
    expect(container).toContain("function TabFlagProviders");
    const home = read("src/pages/HomePage.tsx");
    const surface = read("src/components/PublishedMediaSurface.tsx");
    expect(home).not.toContain("useLocation(");
    expect(read("src/pages/OwnProfilePage.tsx")).not.toContain("useNavigate(");
    expect(read("src/pages/people/MatchDeckOverlay.tsx")).not.toContain(
      "useNavigate("
    );
    expect(home).toContain("React.memo(HomePage)");
    expect(home).toContain('useTabActive("home")');
    expect(surface).not.toContain("useLocation(");
    expect(surface).toContain("usePublishedMediaDetailRouteOpen");
  });
});
