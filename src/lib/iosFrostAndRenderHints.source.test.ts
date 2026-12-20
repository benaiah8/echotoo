import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("iOS frost opt-in and static render hints", () => {
  it("keeps will-change on feed and rail shells only while a card is exiting", () => {
    const files = [
      "src/components/ProgressiveFeed.tsx",
      "src/sections/home/HomeHorizontalRail.tsx",
      "src/sections/home/HomeHangoutSection.tsx",
      "src/components/ProgressiveHorizontalRail.tsx",
    ];
    for (const file of files) {
      const src = read(file);
      expect(src).toMatch(
        /exitingPostIds\.has\(id\)[\s\S]{0,80}will-change-\[opacity,transform\]/,
      );
      expect(src).not.toContain("ease-out will-change-[opacity,transform]");
    }
  });

  it("opts intentional in-pane frost surfaces into the native iOS policy", () => {
    const consumers = [
      "src/components/people/PeoplePhotoBrowseRequired.tsx",
      "src/components/HomeTopBar.tsx",
      "src/components/home/HomeSearchDock.tsx",
      "src/pages/people/PeopleFeedTopNav.tsx",
      "src/components/people/PeopleDiscoverSegmentToggle.tsx",
      "src/components/people/PeopleGroupsBrowseToggle.tsx",
      "src/pages/people/MatchDeckOverlay.tsx",
    ];
    for (const file of consumers) {
      expect(read(file)).toContain("data-ios-frost");
    }
    expect(read("src/components/people/PeoplePhotoBrowseRequired.tsx")).toContain(
      'backdropFilter: "blur(10px)"',
    );
    expect(read("src/components/RailCardImageBackdrop.tsx")).not.toContain(
      "data-ios-frost",
    );
    expect(read("src/components/Hangout.tsx")).not.toContain("data-ios-frost");
    expect(read("src/pages/people/PeopleBottomDock.tsx")).not.toContain(
      "data-ios-frost",
    );
  });

  it("does not change Android or web frost class names", () => {
    expect(read("src/components/HomeTopBar.tsx")).toContain(
      "backdrop-blur-[var(--glass-blur)]",
    );
    expect(read("src/pages/people/PeopleFeedTopNav.tsx")).toContain(
      "[-webkit-backdrop-filter:blur(var(--glass-blur))]",
    );
    expect(read("src/index.css")).not.toContain("html.native-android");
  });
});
