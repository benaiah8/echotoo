/**
 * Home browse scroll restore — HomePage wiring contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("homeBrowseScrollPositionWiring", () => {
  const home = read("pages/HomePage.tsx");
  const ptc = read("router/PersistentTabContainer.new.tsx");

  it("saves browse Y on Home shell leave using leave resolver", () => {
    expect(home).toContain("wasHomeShellVisibleForScrollRef");
    expect(home).toContain("useTabShellVisible");
    expect(home).toContain("resolveHomeBrowseScrollYForLeave");
    expect(home).toContain("wasVisible && !nowVisible");
    expect(home).toContain("saveScrollPosition(browseFeedCacheKey, y)");
  });

  it("gates window scroll tracking with shouldTrackHomeBrowseWindowScroll", () => {
    expect(home).toContain("shouldTrackHomeBrowseWindowScroll");
    expect(home).toContain("isHomeTabActive: isHomeShellVisibleRef.current");
    expect(home).toContain(
      "homePostSearchActive: homePostSearchActiveRef.current"
    );
  });

  it("restores on shell-hidden → shell-visible without feed refetch", () => {
    expect(home).toContain("!wasVisible && nowVisible");
    expect(home).toContain("resolveHomeBrowseScrollYForRestore");
    expect(home).toContain("applyHomeBrowseScrollRestore");
    expect(home).not.toMatch(
      /!wasVisible && nowVisible[\s\S]{0,800}(?:getPublicFeed|runUnseenHomeReplacement|setHomeRefreshEpoch)/
    );
  });

  it("paint-first: shell-visible restore is independent of useTabActive lifecycle", () => {
    expect(home).toContain("isHomeShellVisible");
    expect(home).toContain('useTabShellVisible("home")');
    // Scroll leave/restore edges must not key off URL lifecycle alone.
    expect(home).not.toContain("wasHomeTabActiveForScrollRef");
    expect(ptc).toContain("export function useTabShellVisible");
    expect(ptc).toContain("displayTab");
    // Lifecycle gating for fetches / video remains useTabActive.
    expect(home).toContain('const isHomeTabActive = useTabActive("home")');
    expect(home).toContain("const isHomeVisible = isHomeTabActive");
    expect(read("sections/home/HomePostsSection.tsx")).toContain(
      "slideshowHostVisible={isVisible}"
    );
  });

  it("invalidates restore generation when Home leaves the shell", () => {
    expect(home).toMatch(
      /wasVisible && !nowVisible[\s\S]{0,200}browseScrollRestoreGenRef\.current \+= 1/
    );
  });

  it("intentional top clears saved Y and suppresses stale restore", () => {
    expect(home).toContain("skipBrowseScrollRestoreRef");
    expect(home).toMatch(
      /scrollHomeFeedToTop[\s\S]*?skipBrowseScrollRestoreRef\.current = true[\s\S]*?saveScrollPosition\(browseFeedCacheKey, 0\)/
    );
  });

  it("document reload starts at top once without wiping all feed keys", () => {
    expect(home).toContain("isDocumentReloadNavigation");
    expect(home).toContain("homeReloadTopAppliedRef");
    expect(home).toContain("homeReloadScrollInitCompleteRef");
    expect(home).toContain("isHomeBrowseReloadScrollInitActive");
    expect(home).toContain("shouldCompleteHomeBrowseReloadScrollInit");
    expect(home).toContain("planHomeBrowseReloadInitFeedKeyScroll");
    expect(home).toContain("blockStoredMountRestoreOnceRef");
    expect(home).toContain("shouldRestoreHomeBrowseScrollFromStorageOnMount");
    expect(home).toContain("homeDocumentIsReloadRef");
    expect(home).toContain("interestPrefsReady");
    // Current browse key only — not a localStorage sweep of home_scroll:*.
    expect(home).toMatch(
      /homeReloadTopAppliedRef\.current = true[\s\S]*?saveScrollPosition\(browseFeedCacheKey, 0\)/
    );
    expect(home).not.toContain("HOME_BROWSE_SCROLL_STORAGE_PREFIX");
    // No global history.scrollRestoration override in this fix.
    expect(home).not.toContain("scrollRestoration");
    // N3a activation gate must stay out of this scroll fix.
    expect(home).not.toContain("activationResumeEpoch");
    expect(home).not.toContain("activationReadyRef");
  });

  it("reload init blocks shell restore and keeps storage block across key hydration", () => {
    expect(home).toContain("reloadInitActive");
    expect(home).toMatch(
      /if \(reloadInitActive\) \{\s*noteHomeStoredScrollRestoreAttempt\(\{\s*source: "shell"/
    );
    expect(home).toContain(
      "Keep storage block for the whole reload-init window (N3b)."
    );
    expect(home).toContain(
      "homeReloadScrollInitCompleteRef.current = true"
    );
  });

  it("does not restore browse scroll while search is active", () => {
    expect(home).toContain(
      "if (homePostSearchActive || !isHomeShellVisible) return"
    );
    expect(home).toContain("!homePostSearchActiveRef.current");
  });

  it("F3 commits filter-to-top before feed identity updates", () => {
    const applyStart = home.indexOf("const applyHomeFilterAction");
    const applyEnd = home.indexOf("const handleCloseHomeFilters", applyStart);
    const applyFn = home.slice(applyStart, applyEnd);
    expect(applyFn.indexOf("commitFilterScrollToTop")).toBeGreaterThan(-1);
    expect(applyFn.indexOf("commitFilterScrollToTop")).toBeLessThan(
      applyFn.indexOf("setDateFilter")
    );
    expect(home).toContain("planHomeFilterScrollToTop");
    expect(home).toContain("isStaleHomeBrowseScrollRestore");
    expect(home).toContain("browseScrollRestoreGenRef");
    expect(home).toContain("saveScrollPosition(nextKey, 0)");
  });

  it("F3 keeps same-tab restore, search lock, and PTR wiring", () => {
    expect(home).toContain("!wasVisible && nowVisible");
    expect(home).toContain("useOverlayBackgroundScrollLock");
    expect(home).toContain('detail: { source: "pull" as const }');
    expect(home).toContain("scrollHomeFeedToTop");
  });

  it("F3 does not retune pagination or video ownership", () => {
    const feed = read("components/ProgressiveFeed.tsx");
    expect(feed).toContain('const rootMargin = "0px 0px 600px 0px"');
    expect(home).not.toContain("requestPublishedListVideoOwnership");
    expect(home).not.toContain("publishedListVideoCoordinator");
    expect(read("sections/home/HomePostsSection.tsx")).toContain(
      "slideshowHostVisible={isVisible}"
    );
    expect(read("sections/home/HomePostsSection.tsx")).toContain(
      "key={feedKey}"
    );
  });

  it("keeps per-feed-key helpers and Post Detail path unchanged", () => {
    expect(home).toContain("saveHomeBrowseScrollPosition");
    expect(home).toContain("getHomeBrowseScrollPosition");
    expect(home).toContain("isPostDetailRoutePath");
    expect(home).toContain("subscribeAndroidHardwareBack");
    // BottomTab / PersistentTab ownership stays out of this fix.
    expect(read("components/BottomTab.tsx")).not.toContain(
      "homeBrowseScrollPosition"
    );
    expect(read("router/PersistentTabContainer.new.tsx")).not.toContain(
      "homeBrowseScrollPosition"
    );
  });
});
