import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
}

describe("peoplePhotoBrowseGate source wiring", () => {
  it("retired exact-three preview modules are gone", () => {
    const overlay = read("src/pages/people/MatchDeckOverlay.tsx");
    const combined = read("src/pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("src/pages/people/PeopleDiscoverTodayBody.tsx");

    for (const src of [overlay, combined, today]) {
      expect(src).not.toContain("peoplePhotoPreviewAllowance");
      expect(src).not.toContain("PeopleDiscoverPhotoPreviewContinuation");
      expect(src).not.toContain("shouldShowDiscoverPhotoPreviewContinuation");
      expect(src).not.toContain("filterDiscoveryPersonAppearancesForPreview");
      expect(src).not.toContain("tryPresentDiscoveryPerson");
      expect(src).not.toContain("isDiscoveryPersonContentAllowed");
      expect(src).not.toContain("openRequiredDiscoveryPhotoPrompt");
    }
  });

  it("Discover surfaces note browse scroll; Duo notes completed transitions", () => {
    const overlay = read("src/pages/people/MatchDeckOverlay.tsx");
    const combined = read("src/pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("src/pages/people/PeopleDiscoverTodayBody.tsx");
    const feed = read("src/components/people/PeopleFeedList.tsx");

    expect(combined).toContain("noteDiscoverBrowseScrollFromScroller");
    expect(today).toContain("noteDiscoverBrowseScrollFromScroller");
    expect(feed).toContain("noteDiscoverBrowseScrollFromScroller");
    expect(overlay).toContain("noteDuoCompletedCardTransition");
    expect(overlay).toContain("PeoplePhotoBrowseRequired");
    expect(overlay).toContain("bindPeoplePhotoBrowseGateViewer");
  });

  it("People-scoped required UI sits below BottomTab z-40", () => {
    const ui = read("src/components/people/PeoplePhotoBrowseRequired.tsx");
    expect(ui).toContain('z-[35]');
    expect(ui).toContain("REQUIRED_PHOTO_PROMPT_PRIMARY_LABEL");
    expect(ui).toContain('data-ios-frost=""');
    expect(ui).toContain('backdropFilter: "blur(10px)"');
  });

  it("Add Photo opens ProfilePhotoQuickSetup, not acquisition first", () => {
    const ui = read("src/components/people/PeoplePhotoBrowseRequired.tsx");
    expect(ui).toContain("ProfilePhotoQuickSetup");
    expect(ui).toContain("setSetupOpen(true)");
    expect(ui).toContain("data-people-photo-browse-setup-close");
    expect(ui).toContain("PEOPLE_PHOTO_BROWSE_CONTINUE_DISCOVER_LABEL");
    expect(ui).not.toContain("PEOPLE_PHOTO_BROWSE_GO_DISCOVER_LABEL");
    expect(ui).toContain("shellActive = open || setupOpen");
    expect(ui).not.toContain("MediaAcquisitionSheet");
    expect(ui).not.toContain("useProfilePhotoAddPipeline");
    expect(ui).not.toContain("preferChooser: true");
  });

  it("published snapshot is cached and excludes gesture counters", () => {
    const mod = read("src/lib/peoplePhotoBrowseGate.ts");
    expect(mod).toContain("EMPTY_SNAPSHOT");
    expect(mod).toContain("function publish(");
    expect(mod).toMatch(/export type PeoplePhotoBrowseGateSnapshot = \{[\s\S]*?userId:[\s\S]*?required:[\s\S]*?\}/);
    expect(mod).not.toMatch(
      /export type PeoplePhotoBrowseGateSnapshot = \{[^}]*scrollAccumPx/,
    );
    const overlay = read("src/pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("getPeoplePhotoBrowseGateSnapshot");
  });
});
