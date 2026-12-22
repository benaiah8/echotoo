import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Home subsystem isolation controls", () => {
  it("keeps ordinary Home rails and Post observers on the production path", () => {
    const home = read("src/pages/HomePage.tsx");
    const posts = read("src/sections/home/HomePostsSection.tsx");
    const post = read("src/components/Post.tsx");
    expect(home).toContain("<HomeHangoutSection");
    expect(posts).toContain("<HomeHangoutSection");
    expect(post).toContain("new ResizeObserver(update)");
    expect(post).toContain("new IntersectionObserver");
    expect(home).toContain("homeDiagnosticIsolation.railsOff");
    expect(posts).toContain("railsOff ?");
  });

  it("excludes the rail subtree before HomeHangoutSection can mount", () => {
    const home = read("src/pages/HomePage.tsx");
    const posts = read("src/sections/home/HomePostsSection.tsx");
    const placeholder = read("src/sections/home/HomeEventRailPlaceholder.tsx");
    expect(home).toContain("<HomeEventRailPlaceholder variant=\"top\" />");
    expect(posts).toContain("<HomeEventRailPlaceholder variant=\"injected\" />");
    expect(placeholder).not.toContain("useEffect");
    expect(placeholder).not.toContain("HomeHangoutSection");
    expect(placeholder).not.toContain("ProgressiveHorizontalRail");
    expect(placeholder).not.toContain("loadItems");
    expect(placeholder).toContain("data-home-rail-placeholder");
    expect(placeholder).not.toContain("overflow-x-auto");
  });

  it("suppresses only the selected Post observers and keeps feed activities batching", () => {
    const post = read("src/components/Post.tsx");
    const feed = read("src/components/ProgressiveFeed.tsx");
    expect(post).toContain("if (!postObserversEnabled)");
    expect(post).toContain("if (!postObserversEnabled) return;");
    expect(post).toContain("subscribeActivitiesCache");
    expect(feed).toContain("batchFetchActivitiesForPosts");
    expect(post).toContain("postObserversEnabled");
  });

  it("inherits Minimal media suppression for both new modes", () => {
    const presentation = read("src/lib/homeMinimalPresentation.tsx");
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    expect(presentation).toContain("isMinimalMediaIsolationMode(mode)");
    expect(diagnostics).toContain('"minimal-rails-off"');
    expect(diagnostics).toContain('"minimal-post-observers-off"');
    expect(diagnostics).toContain('"minimal-top-bar-off"');
    expect(diagnostics).toContain('"minimal-all-off"');
    expect(read("src/api/queries/getPublicFeed.ts")).toContain(
      "isMinimalMediaIsolationMode(getAppliedIsolationMode())",
    );
  });

  it("excludes HomeTopBar before its effects can run and keeps the notch scrim", () => {
    const home = read("src/pages/HomePage.tsx");
    expect(home).toContain("homeDiagnosticIsolation.topBarOff");
    expect(home).toContain('data-home-top-bar="excluded"');
    expect(home).toContain("<HomeTopBar");
    expect(home).toContain("capacitorNotchScrim");
    expect(home).toContain("enabled: isHomeTabActive && !homeDiagnosticIsolation.topBarOff");
  });

  it("combines All Off exclusions through the existing admission policy", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const presentation = read("src/lib/homeMinimalPresentation.tsx");
    const cluster = read("src/components/social/SocialActionCluster.tsx");
    expect(diagnostics).toContain('mode === "minimal-all-off"');
    expect(presentation).toContain("isHomeTopBarOffIsolationMode(mode)");
    expect(presentation).toContain("isHomeAttentionOffIsolationMode(mode)");
    expect(cluster).toContain("homePresentation.attentionEnabled");
  });

  it("releases attention listeners after a cue or acknowledged press", () => {
    const hook = read("src/hooks/useSocialActionAttention.ts");
    expect(hook).toContain("release()");
    expect(hook).toContain("finishAfterCue");
    expect(hook).toContain("if (!visibleRef.current) return;");
    expect(hook).not.toContain("querySelectorAll");
  });

  it("mounts reverse-isolation controls on the real host before HomePage can run", () => {
    const host = read("src/router/PersistentTabContainer.new.tsx");
    const home = read("src/pages/HomePage.tsx");
    const posts = read("src/sections/home/HomePostsSection.tsx");
    const inert = read("src/sections/home/HomeInertFeedPlaceholder.tsx");
    const routeInert = read("src/sections/home/HomeRouteInertFeed.tsx");
    expect(host).toContain("holdHomeUntilIsolationReady");
    expect(host).toContain("HomeHostInertControl");
    expect(host).toContain("<HomePage");
    expect(read("src/pages/internal/HomeHostInertControl.tsx")).not.toContain(
      'from "../../pages/HomePage"',
    );
    expect(read("src/pages/internal/HomeHostInertControl.tsx")).not.toContain(
      "<HomePage",
    );
    expect(read("src/pages/internal/HomeHostInertControl.tsx")).not.toContain(
      "ProgressiveFeed",
    );
    expect(home).toContain("HomeRouteInertFeed");
    expect(routeInert).not.toContain("<ProgressiveFeed");
    expect(routeInert).not.toContain('from "../../components/ProgressiveFeed"');
    expect(routeInert).not.toContain("<Post");
    expect(posts).toContain("progressiveInert");
    expect(posts).toContain("<HomeInertFeedPlaceholder");
    expect(inert).not.toContain("<Post");
    expect(inert).not.toContain("components/Post");
    expect(home).toContain('data-home-inner-scroll="true"');
    expect(host).toContain('tab === "home" && homeInnerScroll ? "hidden"');
  });

  it("applies shared Post isolation to Home and Profile Saved", () => {
    const post = read("src/components/Post.tsx");
    const carousel = read("src/components/MediaCarousel.tsx");
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const profile = read("src/sections/profile/OwnProfilePostsSection.tsx");
    const host = read("src/router/PersistentTabContainer.new.tsx");
    expect(post).toContain("keyDetailsScrollerEnabled");
    expect(post).toContain("<PostV4KeyDetailsFlat");
    expect(carousel).toContain("DiagnosticStaticMediaFrame");
    expect(carousel).toContain("if (!homeMinimal.swiperEnabled)");
    expect(surface).toContain("if (!homeMinimal.swiperEnabled)");
    expect(profile).toContain("HomeMinimalPresentationProvider");
    expect(profile).toContain("<HomeInertFeedPlaceholder");
    expect(host).toContain("parkHomeForSharedSavedTest");
    expect(read("src/components/PostV4KeyDetailsFeed.tsx")).toContain(
      "overflow-x-auto",
    );
    expect(read("src/components/PostV4KeyDetailsFlat.tsx")).not.toContain(
      "overflow-x-auto",
    );
    expect(read("src/components/PostV4KeyDetailsFlat.tsx")).not.toContain(
      "new ResizeObserver",
    );
  });

  it("keeps the iOS list media correction off Minimal suppression", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const page = read("src/pages/internal/IosStabilityDiagnosticsPage.tsx");
    expect(diagnostics).toContain('"corrected-feed-media"');
    expect(diagnostics).toContain('"original-swiper-feed"');
    expect(diagnostics).toContain("listMediaTracks");
    expect(diagnostics).toContain("directSingleMediaFrames");
    expect(diagnostics).toContain("listSwiperRoots");
    expect(page).toContain("Corrected Feed Media");
    expect(page).toContain("Original Swiper Feed");
    expect(read("src/components/PostMediaPager.tsx")).toContain(
      "data-post-media-pager",
    );
  });
});
