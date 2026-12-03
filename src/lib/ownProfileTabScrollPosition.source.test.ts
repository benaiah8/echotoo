/**
 * Own-profile tab scroll isolation — wiring contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("ownProfileTabScrollPositionWiring", () => {
  const profile = read("pages/OwnProfilePage.tsx");
  const helper = read("lib/ownProfileTabScrollPosition.ts");
  const homeHelper = read("lib/homeBrowseScrollPosition.ts");
  const publish = read("lib/profilePublishNavigation.ts");
  const bottom = read("components/BottomTab.tsx");

  it("uses shell visibility for Profile scroll ownership, not useTabActive", () => {
    expect(profile).toContain('useTabShellVisible("profile")');
    expect(profile).toContain("isProfileShellVisible");
    expect(profile).toContain("wasProfileShellVisibleForScrollRef");
    expect(profile).toContain("resolveOwnProfileScrollYForLeave");
    expect(profile).toContain("applyOwnProfileScrollRestore");
    expect(profile).toContain("useLayoutEffect");
    // Lifecycle (fetches / posts / PTR) stays on useTabActive.
    expect(profile).toContain('const isProfileTabVisible = useTabActive("profile")');
    expect(profile).toContain("visible={isProfileTabVisible}");
  });

  it("leave never trusts window.scrollY (Home restores first in tree order)", () => {
    expect(helper).toContain("resolveOwnProfileScrollYForLeave");
    expect(helper).toMatch(
      /resolveOwnProfileScrollYForLeave\(args:\s*\{\s*latestY: number;\s*\}\)/
    );
    expect(profile).toContain(
      "latestY: latestProfileScrollRef.current"
    );
    expect(profile).not.toMatch(
      /resolveOwnProfileScrollYForLeave\(\{[\s\S]*windowY/
    );
  });

  it("always restores including explicit 0 on shell show", () => {
    expect(profile).toContain("resolveOwnProfileScrollYForRestore");
    expect(helper).toContain("targetY <= 0");
    expect(helper).toContain("scrollTo(0)");
    expect(profile).toMatch(
      /!wasVisible && nowVisible[\s\S]{0,400}applyOwnProfileScrollRestore/
    );
  });

  it("invalidates restore generation on shell leave", () => {
    expect(profile).toMatch(
      /wasVisible && !nowVisible[\s\S]{0,200}profileScrollRestoreGenRef\.current \+= 1/
    );
    expect(helper).toContain("isStaleOwnProfileScrollRestore");
  });

  it("gates header chrome and scroll tracking while shell-hidden", () => {
    expect(profile).toContain("if (!isProfileShellVisibleRef.current) return");
    expect(profile).toContain("shouldTrackOwnProfileWindowScroll");
  });

  it("publish and re-tap clear saved Profile Y", () => {
    expect(publish).toContain("clearOwnProfileTabScrollPosition");
    expect(profile).toContain("clearOwnProfileTabScrollPosition");
    expect(bottom).toContain("clearOwnProfileTabScrollPosition");
    expect(bottom).toMatch(
      /onOwnProfile[\s\S]{0,300}clearOwnProfileTabScrollPosition/
    );
  });

  it("does not reuse Home feed-key scroll storage or F3/F4", () => {
    expect(helper).not.toContain("HOME_BROWSE_SCROLL");
    expect(helper).not.toContain("homeBrowseScrollStorageKey");
    expect(helper).not.toContain("saveHomeBrowseScrollPosition");
    expect(helper).not.toContain("planHomeFilterScrollToTop");
    expect(helper).not.toContain("browseFeedCacheKey");
    // Shared document max-scroll helper only — not feed-key persistence.
    expect(helper).toContain("getDocumentMaxScrollY");
    expect(homeHelper).not.toContain("own_profile_tab_scroll");
    expect(profile).not.toContain("homeBrowseScrollPosition");
    expect(profile).not.toContain("saveHomeBrowseScrollPosition");
  });
});
