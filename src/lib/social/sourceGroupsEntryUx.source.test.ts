/**
 * Group overlay entry UX V5 — one panel, two raised buttons (source).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveGroupTapAction } from "./resolveGroupTapAction";
import {
  sourceGroupsBrowseCountHeading,
  sourceGroupsBrowseEntryCopy,
  sourceGroupsEntryCopy,
} from "./sourceGroupsEntryCopy";
import { socialUiCopy } from "./socialUiCopy";
import { BOTTOM_DRAWER_CLOSE_UNMOUNT_MS } from "../../components/ui/BottomDrawer";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("resolveGroupTapAction — entry overlay", () => {
  it("zero groups → overlay; active owner → manage", () => {
    expect(
      resolveGroupTapAction({ ownsActiveGroup: false, discoverableCount: 0 })
    ).toBe("overlay");
    expect(
      resolveGroupTapAction({ ownsActiveGroup: true, discoverableCount: 2 })
    ).toBe("manage");
  });
});

describe("sourceGroupsEntryCopy — V5 labels", () => {
  it("Create Group button + shared description", () => {
    expect(sourceGroupsEntryCopy("hangout").createTitle).toBe("Create Group");
    expect(sourceGroupsEntryCopy("experience").createTitle).toBe(
      "Create Group"
    );
    expect(sourceGroupsEntryCopy("hangout").createDescription).toBe(
      "Start a group and invite others to join."
    );
    expect(sourceGroupsEntryCopy("hangout").listTitle).toBe(
      socialUiCopy.sourceGroupsForEvent
    );
  });

  it("browse zero / one / multiple — event", () => {
    expect(sourceGroupsBrowseEntryCopy("hangout", 0)).toEqual({
      kind: "event",
      description: "No groups for this event yet.",
      buttonLabel: "No Groups Yet",
      empty: true,
    });
    expect(sourceGroupsBrowseEntryCopy("hangout", 1)).toEqual({
      kind: "event",
      description: "See groups for this event.",
      buttonLabel: "1 Group",
      empty: false,
    });
    expect(sourceGroupsBrowseEntryCopy("hangout", 3).buttonLabel).toBe(
      "3 Groups"
    );
  });

  it("browse zero / multiple — post", () => {
    expect(sourceGroupsBrowseEntryCopy("experience", 0)).toEqual({
      kind: "post",
      description: "No groups for this post yet.",
      buttonLabel: "No Groups Yet",
      empty: true,
    });
    expect(sourceGroupsBrowseCountHeading(2)).toBe("2 Groups");
    expect(sourceGroupsBrowseEntryCopy("experience", 2).description).toBe(
      "See groups for this post."
    );
  });
});

describe("SourceGroupsOverlay entry V5 structure", () => {
  const overlay = read("src/components/social/SourceGroupsOverlay.tsx");

  it("uses one shared outer panel with two sections and a divider", () => {
    expect(overlay).toContain("data-source-groups-entry-panel");
    expect(overlay).toContain('data-source-groups-entry-section="create"');
    expect(overlay).toContain('data-source-groups-entry-section="browse"');
    expect(overlay).toContain("data-source-groups-entry-divider");
    expect(overlay).not.toContain('data-source-groups-entry-layout="row"');
  });

  it("orders icon → description → raised button in each section", () => {
    const create = overlay.slice(
      overlay.indexOf('data-source-groups-entry-section="create"'),
      overlay.indexOf("data-source-groups-entry-divider")
    );
    expect(create.indexOf("PiPlusBold")).toBeLessThan(
      create.indexOf("entryCopy.createDescription")
    );
    expect(create.indexOf("entryCopy.createDescription")).toBeLessThan(
      create.indexOf("data-source-groups-entry-create")
    );
    const browse = overlay.slice(
      overlay.indexOf('data-source-groups-entry-section="browse"'),
      overlay.indexOf('data-source-groups-entry-btn="browse"') +
        'data-source-groups-entry-btn="browse"'.length
    );
    expect(browse.indexOf("PiUsersThreeBold")).toBeLessThan(
      browse.indexOf("browseCopy.description")
    );
    expect(browse.indexOf("browseCopy.description")).toBeLessThan(
      browse.indexOf('data-source-groups-entry-btn="browse"')
    );
  });

  it("anchors panel above the centered X", () => {
    expect(overlay).toContain('data-source-groups-entry-anchor="above-close"');
    expect(overlay).toContain("justify-end");
    expect(overlay).toContain("max-w-[min(100%,19rem)]");
  });

  it("uses inverse raised buttons with readable disabled styling", () => {
    expect(overlay).toContain("entryRaisedBtnClass");
    expect(overlay).toContain("app-dark:bg-[#f7f7f8]");
    expect(overlay).toContain("bg-[#111114]");
    expect(overlay).toContain("disabled:text-white/88");
    expect(overlay).toContain("h-11 w-full max-w-[15.5rem]");
    expect(overlay).not.toContain("opacity-55");
  });

  it("create/browse actions and video obscuring unchanged", () => {
    expect(overlay).toContain("openGroupUpCreate(");
    expect(overlay).toContain('setSourceGroupsOverlayView("list")');
    expect(overlay).toContain("useOverlayContentSwipeDismiss");
    expect(overlay).toContain("data-source-groups-close");
    expect(overlay).toContain(
      'usePublishedVideoObscuringOverlay(obscureHold, "source-groups-overlay")'
    );
    expect(BOTTOM_DRAWER_CLOSE_UNMOUNT_MS).toBeGreaterThan(0);
  });

  it("hook still opens entry overlay (not direct create)", () => {
    const hook = read("src/hooks/useGroupSocialAction.ts");
    expect(hook).toContain('view: "entry"');
    expect(hook).not.toContain("openGroupUpCreate(");
  });
});
