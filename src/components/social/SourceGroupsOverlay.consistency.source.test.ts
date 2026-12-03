/**
 * Feed SourceGroupsOverlay consistency with People Groups (structural).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("SourceGroupsOverlay People consistency", () => {
  const overlay = read("src/components/social/SourceGroupsOverlay.tsx");
  const card = read("src/components/social/SourceGroupCard.tsx");
  const actions = read("src/lib/sourceGroupRequestActions.ts");

  it("reuses People card + note composer without editing People owners", () => {
    expect(card).toContain('from "../people/PeopleGroupUpFeedCard"');
    expect(card).not.toContain("data-request-toggle");
    expect(card).not.toContain("PiUserPlus");
    expect(overlay).toContain("GroupUpRequestNoteComposer");
    expect(overlay).toContain("openGroupUpRequestComposer");
    expect(overlay).toContain("openRequestComposer");
  });

  it("opens composer before request and passes note to shared runner", () => {
    expect(overlay).toContain("openRequestComposer(row)");
    expect(overlay).not.toMatch(
      /onContinue:\s*\(\)\s*=>\s*\{\s*void proceedRequest\(row\)/
    );
    expect(overlay).toContain("proceedRequest(row, draft)");
    expect(actions).toContain("trimmedNote.length > 0 ? { note: trimmedNote }");
  });

  it("uses frosted full-bleed chrome, top-aligned list, and X+Create+Discover footer", () => {
    expect(overlay).toContain("data-source-groups-overlay=\"v7-unified-frost\"");
    expect(overlay).toContain('data-source-groups-frost-surface="drawer-backdrop"');
    expect(overlay).toContain("backdropVariant=\"strong\"");
    expect(overlay).toContain("bg-transparent");
    expect(overlay).toContain("entryCopy.listTitle");
    expect(overlay).toContain("data-source-groups-entry");
    expect(overlay).toContain("safe-area-top-layout");
    expect(overlay).toContain("safe-area-bottom-layout");
    expect(overlay).toContain("SHEET_BOTTOM_PAD");
    expect(overlay).toContain(
      'data-source-groups-clip-fix="sheet-pad-aware-height"'
    );
    expect(overlay).toContain("PiCompassBold");
    expect(overlay).toContain('aria-label="Discover groups"');
    expect(overlay).toContain("handleDiscover");
    expect(overlay).toContain("data-source-groups-close");
    expect(overlay).toContain("data-source-groups-discover");
    expect(overlay).toContain("openGroupUpCreate");
    expect(overlay).toContain("requestPeopleGroupsOpen");
    expect(overlay).toContain("Paths.people");
    expect(overlay).not.toContain("flex-1 overflow-visible");
    expect(overlay).not.toContain("overlayFrostClass");
    expect(overlay).not.toContain("border-t border-");
    expect(overlay).toContain("data-source-groups-nav-capsule");
    expect(overlay).toContain('data-source-groups-capsule-edge="subtle"');
    expect(overlay).toContain("data-source-groups-create-flat");
    expect(overlay).not.toContain("translate-x-[-2.5px] translate-y-[2.5px]");
    const rail = read("src/components/social/SourceGroupsRail.tsx");
    expect(rail).toContain('data-source-groups-rail-align="top"');
    expect(rail).toContain('data-source-groups-rail-pad-top="16"');
    expect(rail).toContain("pt-4");
    expect(rail).not.toContain("ResizeObserver");
    expect(rail).not.toContain("shouldTopAlignGroupStack");
  });

  it("People MatchDeckOverlay consumes Feed Discover intent once into Groups", () => {
    const match = read("src/pages/people/MatchDeckOverlay.tsx");
    expect(match).toContain("consumePeopleGroupsOpenIntent");
    expect(match).toContain("subscribePeopleGroupsOpenIntent");
    expect(match).toContain("setMode(\"groups\")");
    expect(match).toContain("handleSelectGroupsBrowseTab(\"new\")");
  });

  it("People MatchDeckOverlay also consumes Duo join intent into Duo (isolated)", () => {
    const match = read("src/pages/people/MatchDeckOverlay.tsx");
    expect(match).toContain("consumePeopleDuoOpenIntent");
    expect(match).toContain('setMode("p2p")');
    expect(match).toContain('setActiveScope("my_plans")');
  });

  it("preserves create sourcePostId association", () => {
    expect(overlay).toContain("openGroupUpCreate(");
    expect(overlay).toContain("sourcePostId,");
    expect(overlay).toContain("overlay.sourceCaption");
    expect(overlay).toContain("overlay.sourceSchedule");
  });
});
